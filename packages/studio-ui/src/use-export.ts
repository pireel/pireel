'use client';


import { useRef, useState, type MutableRefObject } from 'react';
import { toast } from '@pireel/ui/toast';
import {
  type Composition,
  type EditorDocumentV2,
  type EditorMediaAsset,
  editorDocumentRenderPlan,
  videoTrackShots,
} from '@pireel/studio-engine/composition';
import { fileSig } from '@pireel/studio-ui/media-ai';
import { ExportCanceled, SOUND_ONLY_FORMATS, type ExportFrameRange, type ExportRenderOpts, type ExportStage, clientExportVideo, clientExportVideoNative, exportFrameCount, exportRenderOpts, measureExportLoudness } from '@pireel/studio-ui/client-export';
import { studioProviders, type NativeExportDone, type NativeExportFormat, type NativeExportJob, type NativeExportProvider, type NativeVideoFormat } from '@pireel/studio-engine/providers';
import { t, tEnglish } from '@pireel/studio-ui/i18n';
import { primaryNarrativeRenderPlan } from '@pireel/studio-ui/primary-render-plan';
import type { AudioExportEntry } from '@pireel/studio-ui/audio-export-payload';
import { exportInputOf } from '@pireel/studio-ui/export-input';
import { PARALLEL_EXPORT_MIN_SEC, exportInParts, exportPartChunkCount, exportPartRanges, exportPartSeams, exportTimelineLoad, partsExportable } from '@pireel/studio-ui/export-parts';
import { exportFileReadable, exportSavedToChosenFile, releaseExportFile } from '@pireel/studio-ui/export-file-sink';


export function downloadBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function downloadUrl(url: string, name: string) {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    downloadBlob(await response.blob(), name);
  } catch { window.open(url, '_blank', 'noopener'); }
}
export function downloadName(url: string, fallback: string) {
  const last = decodeURIComponent(new URL(url, 'https://x').pathname.split('/').pop() ?? '');
  const extension = /\.[a-z0-9]{2,5}$/i.exec(last)?.[0] ?? '';
  return `${fallback}${extension}`;
}

export interface ExportDelivery {
  delivered: 'local_sink' | 'browser_download' | 'saved_file';
  sinkError?: string;
}

export interface ExportClipRange {
  startSec: number;
  endSec: number;
  label?: string;
}

export interface ExportStart {
  chooseFile?: boolean;
  sinkOnly?: boolean;
  range?: ExportClipRange;
}

const EXPORT_MIME = { mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm' } as const;

type SaveFilePicker = (options: {
  suggestedName?: string;
  id?: string;
  startIn?: string;
  types?: { accept: Record<string, string[]> }[];
}) => Promise<FileSystemFileHandle>;

export const canChooseExportFile = () =>
  typeof window !== 'undefined' && typeof (window as unknown as { showSaveFilePicker?: SaveFilePicker }).showSaveFilePicker === 'function';

function hostFormat(format: ExportRenderOpts['format'], sinkUrl?: string): NativeExportFormat | null {
  if (format === 'prores' || format === 'hevc' || format === 'h264' || format === 'wav' || format === 'm4a' || format === 'mp3') return format;
  return format === 'mp4' && !sinkUrl && studioProviders().nativeExport.formats.includes('h264') ? 'h264' : null;
}

async function chooseExportFile(name: string, format: 'mp4' | 'mov' | 'webm'): Promise<FileSystemFileHandle | 'canceled' | null> {
  if (!canChooseExportFile()) return null;
  try {
    return await (window as unknown as { showSaveFilePicker: SaveFilePicker }).showSaveFilePicker({
      suggestedName: name,
      id: 'pireel-export',
      startIn: 'downloads',
      types: [{ accept: { [EXPORT_MIME[format]]: [`.${format}`] } }],
    });
  } catch (error) {
    return error instanceof DOMException && error.name === 'AbortError' ? 'canceled' : null;
  }
}

async function writeExportTo(handle: FileSystemFileHandle, blob: Blob): Promise<void> {
  const writable = await handle.createWritable();
  try {
    await blob.stream().pipeTo(writable);
  } catch (error) {
    await writable.abort().catch(() => {});
    throw error;
  }
}

const isOutOfSpace = (error: unknown) => error instanceof DOMException && error.name === 'QuotaExceededError';

async function dropEmptyChosenFile(handle: FileSystemFileHandle): Promise<void> {
  try {
    if ((await handle.getFile()).size === 0) await (handle as FileSystemFileHandle & { remove?: () => Promise<void> }).remove?.();
  } catch {}
}

async function deliverBlob(blob: Blob, name: string, sinkUrl?: string, sinkOnly = false): Promise<ExportDelivery> {
  if (sinkUrl) {
    try {
      const r = await fetch(sinkUrl, {
        method: 'PUT',
        headers: { 'content-type': blob.type || 'video/mp4', 'x-pireel-filename': encodeURIComponent(name) },
        body: blob,
      });
      if (r.ok) return { delivered: 'local_sink' };
      throw new Error(`sink responded HTTP ${r.status}`);
    } catch (e) {
      if (sinkOnly) throw e;
      downloadBlob(blob, name);
      return { delivered: 'browser_download', sinkError: e instanceof Error ? e.message : String(e) };
    }
  }
  downloadBlob(blob, name);
  return { delivered: 'browser_download' };
}

const stamp = () => new Date().toISOString().slice(11, 19).replace(/:/g, '');
export const filenameFor = (o: ExportRenderOpts, title?: string) => {
  const name = [...(title ?? '')].map((char) => (char.charCodeAt(0) < 32 || '\\/:*?"<>|'.includes(char) ? '-' : char)).join('').replace(/-+/g, '-').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (SOUND_ONLY_FORMATS.has(o.format)) {
    return name ? t('common.exportSoundFilenameTitled', { title: name, stamp: stamp(), format: o.format }) : t('common.exportSoundFilename', { stamp: stamp(), format: o.format });
  }
  return name
    ? t('common.exportFilenameTitled', { title: name, res: o.res, stamp: stamp(), format: o.format })
    : t('common.exportFilename', { res: o.res, stamp: stamp(), format: o.format });
};

const SOUND_SHARE_PCT = 10;

export function useStudioExport(deps: {
  compRef: MutableRefObject<Composition>;
  documentRef: MutableRefObject<EditorDocumentV2>;
  resolveAssetUrl: (asset: EditorMediaAsset) => string | null | undefined;
  videoFileRef: MutableRefObject<File | null>;
  clipFilesRef?: MutableRefObject<Map<string, File>>;
  audioExportRef?: MutableRefObject<(() => Promise<AudioExportEntry[] | null>) | null>;
  denoiseExportRef?: MutableRefObject<(() => Map<string, File> | null) | null>;
  prepareExportAssets?: (document: EditorDocumentV2) => Promise<void>;
  exportCover?: (document: EditorDocumentV2) => Promise<Blob | null>;
  outputTitle?: () => string | undefined;
  projectId?: string;
}) {
  const { compRef, documentRef, resolveAssetUrl, videoFileRef, clipFilesRef, audioExportRef, denoiseExportRef, prepareExportAssets, exportCover, outputTitle, projectId } = deps;
  const [exporting, setExporting] = useState(false);
  const busyRef = useRef(false);
  const [framesPct, setExportPct] = useState(0);
  const [exportStage, setExportStage] = useState<{ stage: ExportStage; pct: number }>({ stage: 'preparing', pct: 0 });
  const exportPct = exportStage.stage === 'preparing'
    ? 0
    : exportStage.stage === 'sound'
      ? Math.round((exportStage.pct * SOUND_SHARE_PCT) / 100)
      : SOUND_SHARE_PCT + Math.round((framesPct * (100 - SOUND_SHARE_PCT)) / 100);
  const exportCancelRef = useRef(false);
  const lastExportRef = useRef<{ key: string; blob?: Blob; opts: ExportRenderOpts; handle?: FileSystemFileHandle } | null>(null);
  const forgetLastExport = () => {
    releaseExportFile(lastExportRef.current?.blob);
    lastExportRef.current = null;
  };

  const exportKey = (
    document: EditorDocumentV2,
    plan: ReturnType<typeof editorDocumentRenderPlan>,
    opts: ExportRenderOpts,
    audio: AudioExportEntry[] | null,
    range?: ExportFrameRange,
  ): string => {
    const resolvedSources = plan.tracks.flatMap((track) => track.clips.flatMap((entry) => (
      entry.resolvedSource ? [[entry.clipId, entry.resolvedSource]] : []
    )));
    const audioFiles = audio?.map((entry) => [entry.clip.id, fileSig(entry.file)]) ?? [];
    return `${videoFileRef.current ? fileSig(videoFileRef.current) : ''}|${JSON.stringify(audioFiles)}|${JSON.stringify(opts)}|${JSON.stringify(range ?? null)}|${JSON.stringify(document)}|${JSON.stringify(resolvedSources)}`;
  };

  const needsMainSource = (c: Composition, plan: ReturnType<typeof editorDocumentRenderPlan>) => {
    const placedIds = new Set(primaryNarrativeRenderPlan(plan).activeEntries.map((entry) => entry.clipId));
    return videoTrackShots(c).some((shot) => placedIds.has(shot.id) && !shot.src);
  };
  const canClientExport = (c: Composition, plan: ReturnType<typeof editorDocumentRenderPlan>) =>
    typeof window !== 'undefined' && 'VideoEncoder' in window && (!needsMainSource(c, plan) || !!videoFileRef.current);
  const noExportReason = (c: Composition, plan: ReturnType<typeof editorDocumentRenderPlan>) =>
    needsMainSource(c, plan) && !videoFileRef.current ? t('common.localSourceVideoMissing') : t('workbench.browserCannotExport');

  const exportInput = (c: Composition, plan: ReturnType<typeof editorDocumentRenderPlan>, audio: AudioExportEntry[] | null) => exportInputOf(c, documentRef.current, plan, {
    videoFile: videoFileRef.current,
    clipFiles: clipFilesRef?.current ?? new Map(),
    audio,
    denoise: denoiseExportRef?.current?.() ?? null,
  });

  const exportNativeInParts = async (
    host: NativeExportProvider,
    format: NativeVideoFormat,
    input: ReturnType<typeof exportInput>,
    document: EditorDocumentV2,
    c: Composition,
    opts: ExportRenderOpts,
    cover: Blob | null,
    openJob: (size: { width: number; height: number; fps: number }) => Promise<NativeExportJob | null>,
  ): Promise<NativeExportDone | null | 'single'> => {
    if (!projectId || !host.workers || (input.timelineDurationSec ?? 0) < PARALLEL_EXPORT_MIN_SEC) return 'single';
    if (!partsExportable(document, c, resolveAssetUrl)) {
      console.info('[export] drawing the picture in one page: the composition is not the document\'s projection');
      return 'single';
    }
    const render = await exportRenderOpts(opts);
    const load = exportTimelineLoad(input.comp, {
      render,
      visualMediaClips: input.visualMediaClips,
      timelineDurationSec: input.timelineDurationSec,
    });
    const workers = await host.workers(load).catch(() => 1);
    if (workers < 2) return 'single';
    const size = { width: load.width, height: load.height, fps: load.fps };
    const total = exportFrameCount(load.durationSec, render.fps);
    const chunkCount = host.pooledParts
      ? exportPartChunkCount({ workers, durationSec: load.durationSec, heavy: load.heavy })
      : workers;
    const ranges = exportPartRanges({ total, fps: render.fps, parts: chunkCount, ...exportPartSeams(input) });
    if (ranges.length < 2) return 'single';
    const actualWorkers = Math.min(workers, ranges.length);
    const job = await openJob(size);
    if (!job) return null;
    const progress = (finished: number, all: number) => setExportPct(Math.round((finished / all) * 100));
    const stageOf = (stage: ExportStage, fraction: number) => setExportStage({ stage, pct: Math.round(fraction * 100) });
    const shouldCancel = () => exportCancelRef.current;
    if (job.parts) {
      const parts = job.parts;
      const done = await exportInParts({
        job: { ...job, parts },
        request: {
          projectId,
          document,
          render: { res: render.res, fps: render.fps, format, ...(render.prores ? { prores: render.prores } : {}), ...(render.bitrateMbps ? { bitrateMbps: render.bitrateMbps } : {}) },
          parts: ranges,
          ...(host.pooledParts ? { workers: actualWorkers } : {}),
          ...(cover ? { cover: new Uint8Array(await cover.arrayBuffer()) } : {}),
        },
        sound: input,
        onProgress: progress,
        onStage: stageOf,
        shouldCancel,
      }).catch(async (error: unknown) => {
        await job.abort().catch(() => {});
        throw error;
      });
      if (done !== 'fallback') return done;
      console.info('[export] the export windows did not start; drawing the picture in this page');
    }
    return clientExportVideoNative({ ...input, cover, render: opts, onProgress: progress, onStage: stageOf, shouldCancel }, async () => job);
  };

  const measureMixLoudness = async (shouldCancel?: () => boolean): Promise<number | null> => {
    if (busyRef.current || shouldCancel?.()) return null;
    await prepareExportAssets?.(documentRef.current);
    if (busyRef.current || shouldCancel?.()) return null;
    const c = compRef.current;
    const plan = editorDocumentRenderPlan(documentRef.current, { resolveAssetUrl });
    if (plan.durationFrames === 0) return null;
    if (!canClientExport(c, plan)) throw new Error(noExportReason(c, plan));
    const audio = await (audioExportRef?.current?.() ?? Promise.resolve(null));
    if (busyRef.current || shouldCancel?.()) return null;
    try {
      return await measureExportLoudness({
        ...exportInput(c, plan, audio),
        shouldCancel: () => busyRef.current || Boolean(shouldCancel?.()),
      });
    } catch (error) {
      if (error instanceof ExportCanceled) return null;
      throw error;
    }
  };

  const renderBlob = async (
    c: Composition,
    plan: ReturnType<typeof editorDocumentRenderPlan>,
    key: string,
    opts: ExportRenderOpts,
    audio: AudioExportEntry[] | null,
    saveTo: FileSystemFileHandle | null,
    cover: Blob | null,
    range?: ExportFrameRange,
  ): Promise<Blob> => {
    forgetLastExport();
    const blob = await clientExportVideo({
      ...exportInput(c, plan, audio),
      cover,
      render: opts,
      ...(range ? { range } : {}),
      saveTo,
      onProgress: (done, total) => setExportPct(Math.round((done / total) * 100)),
      onStage: (stage, fraction) => setExportStage({ stage, pct: Math.round(fraction * 100) }),
      shouldCancel: () => exportCancelRef.current,
    });
    lastExportRef.current = { key, blob, opts, ...(saveTo && exportSavedToChosenFile(blob) ? { handle: saveTo } : {}) };
    return blob;
  };

  const keptExport = async (key: string) => {
    const kept = lastExportRef.current;
    if (!kept || kept.key !== key || !kept.blob) return null;
    if (await exportFileReadable(kept.blob)) return { blob: kept.blob, handle: kept.handle };
    forgetLastExport();
    return null;
  };

  type ExportResult = { ok: boolean; filename?: string; error?: string; dismissed?: boolean } & Partial<ExportDelivery>;

  async function exportVideo(opts: ExportRenderOpts, sinkUrl?: string, start?: ExportStart): Promise<ExportResult> {
    if (busyRef.current) return { ok: false, error: tEnglish('common.exportAlreadyProgress') };
    busyRef.current = true;
    let saveTo: FileSystemFileHandle | null = null;
    let result: ExportResult | undefined;
    try {
      const rangeTitle = start?.range?.label ? `${outputTitle?.() ?? ''}-${start.range.label}`.replace(/^-/, '') : outputTitle?.();
      if (start?.chooseFile && !sinkUrl && !hostFormat(opts.format) && typeof window !== 'undefined' && 'VideoEncoder' in window
        && editorDocumentRenderPlan(documentRef.current, { resolveAssetUrl }).durationFrames > 0) {
        const picked = await chooseExportFile(filenameFor(opts, rangeTitle), opts.format as 'mp4' | 'mov' | 'webm');
        if (picked === 'canceled') return { ok: false, error: tEnglish('common.exportWasCanceled'), dismissed: true };
        saveTo = picked;
      }
      result = await runExport(opts, sinkUrl, saveTo, start?.sinkOnly === true, start?.range);
      return result;
    } finally {
      if (saveTo && result?.delivered !== 'saved_file') await dropEmptyChosenFile(saveTo);
      busyRef.current = false;
    }
  }
  async function runExport(opts: ExportRenderOpts, sinkUrl: string | undefined, saveTo: FileSystemFileHandle | null, sinkOnly = false, clipRange?: ExportClipRange): Promise<ExportResult> {
    setExporting(true);
    setExportPct(0);
    setExportStage({ stage: 'preparing', pct: 0 });
    exportCancelRef.current = false;
    try {
      await prepareExportAssets?.(documentRef.current);
      const c = compRef.current;
      const document = documentRef.current;
      const plan = editorDocumentRenderPlan(document, { resolveAssetUrl });
      if (plan.durationFrames === 0) {
        toast.error(t('common.nothingToExport'));
        return { ok: false, error: tEnglish('common.nothingToExport') };
      }
      if (!canClientExport(c, plan)) {
        toast.error(noExportReason(c, plan));
        return { ok: false, error: noExportReason(c, plan) };
      }
      const total = exportFrameCount(plan.durationSec, opts.fps);
      const frameRange: ExportFrameRange | undefined = clipRange && clipRange.endSec > clipRange.startSec
        ? {
            startFrame: Math.max(0, Math.min(total - 1, Math.round(clipRange.startSec * opts.fps))),
            endFrame: Math.max(1, Math.min(total, Math.round(clipRange.endSec * opts.fps))),
            includeAudio: true,
          }
        : undefined;
      const rangeTitle = clipRange?.label ? `${outputTitle?.() ?? ''}-${clipRange.label}`.replace(/^-/, '') : outputTitle?.();
      const name = filenameFor(opts, rangeTitle);
      const audio = await (audioExportRef?.current?.() ?? Promise.resolve(null));
      const format = hostFormat(opts.format, sinkUrl);
      let key = '';
      if (!format) {
        key = exportKey(document, plan, opts, audio, frameRange);
        const kept = await keptExport(key);
        if (kept && saveTo) {
          const alreadyThere = !!kept.handle && await saveTo.isSameEntry(kept.handle).catch(() => false);
          const copied = alreadyThere || await writeExportTo(saveTo, kept.blob).then(() => true, (error) => {
            if (isOutOfSpace(error)) throw error;
            return false;
          });
          if (copied) {
            toast.success(t('common.exportCompleteSaved'));
            return { ok: true, filename: saveTo.name, delivered: 'saved_file' };
          }
          forgetLastExport();
        } else if (kept) {
          toast.success(t('common.downloadedPreviousExport'));
          const delivery = await deliverBlob(kept.blob, name, sinkUrl, sinkOnly);
          return { ok: true, filename: name, ...delivery };
        }
      }
      let cover: Blob | null = null;
      if (opts.cover) {
        try { cover = await exportCover?.(document) ?? null; }
        catch (error) {
          console.warn('[studio] export cover unreadable', error);
          toast.error(t('common.exportCoverUnreadable'));
          return { ok: false, error: tEnglish('common.exportCoverUnreadable') };
        }
      }
      if (format) {
        const host = studioProviders().nativeExport;
        (host as NativeExportProvider & { clearCache?: () => void }).clearCache?.();
        const offered: readonly NativeExportFormat[] = [...host.formats, ...(host.audioFormats ?? [])];
        if (!offered.includes(format)) {
          toast.error(t('common.exportFormatUnavailable'));
          return { ok: false, error: tEnglish('common.exportFormatUnavailable') };
        }
        const openJob = (size: { width: number; height: number; fps: number }) => host.open({
          suggestedName: name,
          format,
          ...size,
          ...(opts.prores && format === 'prores' ? { prores: opts.prores } : {}),
          ...(opts.bitrateMbps && (format === 'h264' || format === 'hevc') ? { bitrate: Math.round(opts.bitrateMbps * 1_000_000) } : {}),
        });
        const input = exportInput(c, plan, audio);
        const inParts = SOUND_ONLY_FORMATS.has(format) || frameRange ? 'single' : await exportNativeInParts(host, format as NativeVideoFormat, input, document, c, opts, cover, openJob);
        const done = inParts !== 'single' ? inParts : await clientExportVideoNative({
          ...input,
          cover,
          render: opts,
          ...(frameRange ? { range: frameRange } : {}),
          onProgress: (finished, total) => setExportPct(Math.round((finished / total) * 100)),
          onStage: (stage, fraction) => setExportStage({ stage, pct: Math.round(fraction * 100) }),
          shouldCancel: () => exportCancelRef.current,
        }, openJob);
        if (!done) return { ok: false, error: tEnglish('common.exportWasCanceled'), dismissed: true };
        toast.success(t('common.exportCompleteSaved'));
        return { ok: true, filename: done.path.split(/[\\/]/).pop() ?? done.path, delivered: 'saved_file' };
      }
      const blob = await renderBlob(c, plan, key, opts, audio, saveTo, cover, frameRange);
      if (saveTo && exportSavedToChosenFile(blob)) {
        toast.success(t('common.exportCompleteSaved'));
        return { ok: true, filename: saveTo.name, delivered: 'saved_file' };
      }
      const delivery = await deliverBlob(blob, name, sinkUrl, sinkOnly);
      toast.success(delivery.delivered === 'local_sink' ? t('common.exportCompleteDelivered') : t('common.exportCompleteDownloadStarted'));
      return { ok: true, filename: name, ...delivery };
    } catch (e) {
      if (e instanceof ExportCanceled) {
        toast.info(t('common.exportCanceled'));
        return { ok: false, error: tEnglish('common.exportWasCanceled') };
      }
      console.warn('[studio] client export failed', e);
      if (isOutOfSpace(e)) {
        toast.error(t('common.exportNoSpace'));
        return { ok: false, error: tEnglish('common.exportNoSpace') };
      }
      toast.error(t('common.exportFailedTryAgain'));
      return { ok: false, error: e instanceof Error ? e.message : t('common.exportFailed') };
    } finally {
      setExporting(false);
    }
  }

  return {
    exporting,
    exportPct,
    exportStage: exportStage.stage,
    exportVideo,
    measureMixLoudness,
    cancelExport: () => {
      exportCancelRef.current = true;
    },
    resetExport: forgetLastExport,
  };
}
