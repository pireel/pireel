import {
  type Composition,
  type EditorDocumentV2,
  type EditorMediaAsset,
  type SupplementalVisualMediaClip,
  editorDocumentRenderPlan,
  firstNarrativeAssetId,
  projectDocumentToComposition,
  totalDuration,
  transitionWindows,
  videoShotTimelineSpans,
  videoTrackShots,
} from '@pireel/studio-engine/composition';
import { normalizePortrait } from '@pireel/studio-engine/portrait';
import { canonicalEqual } from '@pireel/studio-engine/stable-json';
import type { NativeExportDone, NativeExportJob, NativeExportPartRange, NativeExportParts, NativeExportPartsRequest, NativeExportWorkersHint } from '@pireel/studio-engine/providers';
import {
  ExportCanceled,
  clientExportSoundNative,
  clientExportVideoNative,
  exportFrameSize,
  type ClientExportOpts,
  type ExportFrameRange,
  type ExportRenderOpts,
  type ExportStage,
} from './client-export';
import { exportInputOf } from './export-input';
import { resolveAssetUrlFrom } from './live-project-document';
import { LocalAssetRuntime } from './local-asset-runtime';
import { resolveAssetBytes } from './local-media';
import { notePortraitSource } from './portrait-frame';
import { playableAssetFile } from './use-clip-insert';

export const PARALLEL_EXPORT_MIN_SEC = 60;
const CUT_REACH = 0.05;
const MIN_CHUNK_SEC = 15;
const LIGHT_MULTI_CHUNK_MIN_SEC = 120;
const TARGET_LIGHT_CHUNK_SEC = 180;
const TARGET_HEAVY_CHUNK_SEC = 20;
const MAX_EXPORT_CHUNKS = 32;

export interface ExportTimelineLoad extends NativeExportWorkersHint {
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  heavy: boolean;
}

export function exportTimelineLoad(
  comp: Composition,
  options: {
    render?: Pick<ExportRenderOpts, 'res' | 'fps'>;
    visualMediaClips?: readonly SupplementalVisualMediaClip[];
    timelineDurationSec?: number;
  } = {},
): ExportTimelineLoad {
  const render = options.render ?? { res: Math.min(comp.width, comp.height), fps: 30 };
  const size = exportFrameSize(comp, render);
  const durationSec = Math.max(0.5, options.timelineDurationSec ?? totalDuration(comp));
  const visuals = options.visualMediaClips ?? [];
  const shots = videoTrackShots(comp);
  const hasPortrait = shots.some((shot) => Boolean(normalizePortrait(shot.filter?.portrait)))
    || visuals.some((visual) => Boolean(normalizePortrait(visual.filter?.portrait)));
  const hasCutout = shots.some((shot) => Boolean(shot.objectMatte))
    || visuals.some((visual) => Boolean(visual.personMatte || visual.objectMatte));
  let mgDurationSec = 0;
  let typingCodeSec = 0;
  for (const block of comp.blocks) {
    if (block.templateId === 'caption') continue;
    const dur = Math.max(0, Math.min(durationSec, block.durationSec));
    mgDurationSec += dur;
    if (block.templateId === 'kit:code') {
      const props = block.slots?.props as { variant?: string } | undefined;
      if (props?.variant === 'typing') typingCodeSec += dur;
    }
  }
  const heavy = hasPortrait
    || hasCutout
    || (typingCodeSec >= 10 && typingCodeSec / durationSec >= 0.15)
    || mgDurationSec / durationSec >= 0.35;
  return {
    width: size.width,
    height: size.height,
    fps: size.fps,
    durationSec,
    heavy,
  };
}

export function exportPartChunkCount(input: {
  workers: number;
  durationSec: number;
  heavy?: boolean;
}): number {
  const workers = Math.max(1, Math.floor(input.workers));
  if (workers <= 1 || !Number.isFinite(input.durationSec) || input.durationSec <= 0) return 1;
  if (!input.heavy && input.durationSec < LIGHT_MULTI_CHUNK_MIN_SEC) return workers;
  const maxByMinLen = Math.floor(input.durationSec / MIN_CHUNK_SEC);
  if (maxByMinLen <= workers) return workers;
  const targetSec = input.heavy ? TARGET_HEAVY_CHUNK_SEC : TARGET_LIGHT_CHUNK_SEC;
  const desired = Math.max(workers * 3, Math.ceil(input.durationSec / targetSec));
  return Math.max(workers, Math.min(MAX_EXPORT_CHUNKS, maxByMinLen, desired));
}

export function referencedLocalMedia(document: EditorDocumentV2): EditorMediaAsset[] {
  const ids = new Set(document.timeline.tracks.flatMap((track) => track.clips.flatMap((clip) =>
    'assetId' in clip && clip.assetId ? [clip.assetId] : [],
  )));
  return [...ids].map((id) => document.assets[id]).filter((asset): asset is EditorMediaAsset =>
    Boolean(asset?.locator.localSig) && asset.kind !== 'image',
  );
}

export function exportPartRanges(input: {
  total: number;
  fps: number;
  parts: number;
  cuts: readonly number[];
  windows: readonly { start: number; end: number }[];
}): NativeExportPartRange[] {
  const { total, fps } = input;
  const minFrames = Math.max(1, Math.round(fps));
  const count = Math.max(1, Math.floor(input.parts));
  if (count === 1 || total < minFrames * 2) return [{ startFrame: 0, endFrame: total }];
  const blocked = (frame: number) => input.windows.some((window) => Math.floor(window.start * fps) < frame && frame <= Math.ceil(window.end * fps));
  const cuts = [...new Set(input.cuts.map((sec) => Math.round(sec * fps)))]
    .filter((frame) => frame > 0 && frame < total && !blocked(frame))
    .sort((a, b) => a - b);
  const share = total / count;
  const reach = Math.max(minFrames, Math.floor(share * CUT_REACH));
  const bounds: number[] = [];
  let previous = 0;
  for (let k = 1; k < count; k++) {
    const target = Math.round((total * k) / count);
    const fits = (frame: number) => frame >= previous + minFrames && frame <= total - minFrames;
    let best: number | null = null;
    for (const cut of cuts) {
      if (!fits(cut) || Math.abs(cut - target) > reach || Math.abs((cut - previous) - share) > reach) continue;
      if (best === null || Math.abs(cut - target) < Math.abs(best - target)) best = cut;
    }
    for (let distance = 0; best === null && distance <= total; distance++) {
      for (const frame of [target - distance, target + distance]) {
        if (best === null && fits(frame) && !blocked(frame)) best = frame;
      }
      if (target - distance < previous + minFrames && target + distance > total - minFrames) break;
    }
    if (best === null) continue;
    bounds.push(best);
    previous = best;
  }
  const edges = [0, ...bounds, total];
  return edges.slice(1).map((endFrame, index) => ({ startFrame: edges[index]!, endFrame }));
}

export function exportPartSeams(input: Pick<ClientExportOpts, 'comp' | 'videoPlacements' | 'primaryVisualHidden'>): { cuts: number[]; windows: { start: number; end: number }[] } {
  const shots = videoTrackShots(input.comp);
  const spans = videoShotTimelineSpans(shots, input.videoPlacements);
  return {
    cuts: spans.slice(1).map((span) => span.editedStart),
    windows: transitionWindows(input.comp.transitions, shots, input.videoPlacements).map(({ start, end }) => ({ start, end })),
  };
}

export function partsExportable(document: EditorDocumentV2, comp: Composition, resolveAssetUrl: (asset: EditorMediaAsset) => string | null | undefined): boolean {
  const ids = new Set(document.timeline.tracks.flatMap((track) => track.clips.flatMap((clip) => ('assetId' in clip && clip.assetId ? [clip.assetId] : []))));
  for (const id of ids) {
    const asset = document.assets[id];
    if (!asset) continue;
    if (resolveAssetUrl(asset)?.startsWith('blob:') && !asset.locator.localSig) return false;
  }
  return canonicalEqual(projectDocumentToComposition(document, { resolveAssetUrl: (asset) => resolveAssetUrl(asset) ?? undefined }), comp);
}

export async function exportInParts(run: {
  job: NativeExportJob & { parts: NativeExportParts };
  request: NativeExportPartsRequest;
  sound: ClientExportOpts;
  onProgress: (done: number, total: number) => void;
  onStage: (stage: ExportStage, fraction: number) => void;
  shouldCancel: () => boolean;
}): Promise<NativeExportDone | 'fallback'> {
  const { job } = run;
  const started = await job.parts.start(run.request, run.onProgress).catch((error: unknown) => {
    console.warn('[export] the export windows could not be asked to draw', error);
    return false;
  });
  if (run.shouldCancel()) {
    await job.abort().catch(() => {});
    throw new ExportCanceled();
  }
  if (!started) return 'fallback';
  let partError: unknown = null;
  const drawn = job.parts.done();
  drawn.catch((error: unknown) => { partError ??= error; });
  const watch = setInterval(() => {
    if (run.shouldCancel()) void job.abort().catch(() => {});
  }, 250);
  try {
    try {
      await clientExportSoundNative({
        ...run.sound,
        onStage: (stage, fraction) => { if (stage !== 'preparing') run.onStage(stage, fraction); },
        shouldCancel: run.shouldCancel,
      }, job);
    } catch (error) {
      if (run.shouldCancel()) throw new ExportCanceled();
      const earlier = partError;
      await job.abort().catch(() => {});
      throw earlier ?? error;
    }
    run.onStage('picture', 0);
    await drawn.catch((error: unknown) => {
      throw run.shouldCancel() ? new ExportCanceled() : error;
    });
    if (run.shouldCancel()) {
      await job.abort().catch(() => {});
      throw new ExportCanceled();
    }
    return await job.finish();
  } finally {
    clearInterval(watch);
  }
}

export interface ExportPartWork {
  projectId: string;
  document: EditorDocumentV2;
  render: ExportRenderOpts;
  range: ExportFrameRange;
  cover: Blob | null;
}

export interface ExportPartSession {
  renderRange(
    range: ExportFrameRange,
    cover: Blob | null,
    open: (size: { width: number; height: number; fps: number }) => Promise<NativeExportJob | null>,
    onProgress: (done: number, total: number) => void,
  ): Promise<NativeExportDone | null>;
  dispose(): void;
}

export async function prepareExportPartSession(
  work: Omit<ExportPartWork, 'range' | 'cover'>,
): Promise<ExportPartSession> {
  const { document, projectId } = work;
  const urls = new Map<string, string>();
  const clipFiles = new Map<string, File>();
  const resolveAssetUrl = (asset: EditorMediaAsset) => resolveAssetUrlFrom(urls, asset);
  const runtime = new LocalAssetRuntime({
    load: async (asset) => playableAssetFile(asset, await resolveAssetBytes({
      assetId: asset.id,
      contentSig: asset.locator.localSig!,
      cloudKey: asset.locator.cloudKey,
      label: asset.label ?? asset.locator.localSig!,
    }, { projectId })),
    remoteIsLive: (asset) => {
      const source = resolveAssetUrl(asset);
      return Boolean(source && !source.startsWith('blob:'));
    },
    install: (asset, file) => {
      const url = URL.createObjectURL(file);
      clipFiles.set(url, file);
      if (asset.locator.localSig) notePortraitSource(url, asset.locator.localSig);
      urls.set(asset.id, url);
    },
    changed: () => {},
  });
  const dispose = () => {
    for (const url of urls.values()) if (url.startsWith('blob:')) URL.revokeObjectURL(url);
    urls.clear();
    clipFiles.clear();
  };
  try {
    const media = referencedLocalMedia(document);
    await runtime.prepareAll(media, true);
    const missing = media.find((asset) => runtime.status(asset) !== 'ready');
    if (missing) throw new Error(`Source unavailable: ${missing.label || missing.id}`);
    const comp = projectDocumentToComposition(document, { resolveAssetUrl });
    const plan = editorDocumentRenderPlan(document, { resolveAssetUrl });
    const primaryId = firstNarrativeAssetId(document);
    const input = exportInputOf(comp, document, plan, {
      videoFile: (primaryId ? runtime.files.get(primaryId) : undefined) ?? null,
      clipFiles,
      audio: null,
      denoise: null,
    });
    return {
      renderRange: (range, cover, open, onProgress) =>
        clientExportVideoNative({ ...input, cover, render: work.render, range, onProgress }, open),
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}

export async function renderExportPart(
  work: ExportPartWork,
  open: (size: { width: number; height: number; fps: number }) => Promise<NativeExportJob | null>,
  onProgress: (done: number, total: number) => void,
): Promise<NativeExportDone | null> {
  const session = await prepareExportPartSession({
    projectId: work.projectId,
    document: work.document,
    render: work.render,
  });
  try {
    return await session.renderRange(work.range, work.cover, open, onProgress);
  } finally {
    session.dispose();
  }
}
