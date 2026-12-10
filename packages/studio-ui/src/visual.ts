'use client';
import { editorRequest } from '@pireel/studio-ui/host-request';


import { sceneCutTimes } from './host-measure';
import { analysisSegmentsFromCuts, capSegments } from '@pireel/studio-engine/video-edit/footage-windows';
import { extractThumbnails } from '@pireel/studio-engine/video-edit/thumbnails';
import { type NRect, analyzeGeometryAndQuality, analyzeQualityAtTimes, geomNote, safeZoneForRange } from '@pireel/studio-ui/geometry';
import { type DerivedPalette, extractPalette } from '@pireel/studio-ui/palette';
import { fileSig } from '@pireel/studio-ui/media';
import { buildVisualQualityWindows, fineQualitySampleTimes, type VisualQualityWindow } from '@pireel/studio-engine/visual-quality';

export type { VisualLabel, VisualSegment, VisualTimeline } from '@pireel/studio-engine/visual-types';
import type { VisualLabel, VisualSegment, VisualTimeline } from '@pireel/studio-engine/visual-types';

const MAX_VLM = 8;
const VLM_CONCURRENCY = 2;
const CAPTION_RESERVE = 0.16;
const DEFAULT_LABEL: VisualLabel = { content: 'talkinghead', person: 'center', safe: 'full', hasText: false, desc: '' };
const geometryCache = new Map<string, VisualTimeline>();

export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  requestedConcurrency: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  if (items.length === 0) return [];
  const concurrency = Math.max(1, Math.min(items.length, Math.floor(requestedConcurrency) || 1));
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const run = async () => {
    while (nextIndex < items.length) {
      const index = nextIndex;
      nextIndex += 1;
      results[index] = await worker(items[index]!, index);
    }
  };
  await Promise.all(Array.from({ length: concurrency }, () => run()));
  return results;
}

const VPREFIX = 'pinshot:studio:visual:v7:';
export function getCachedVisual(sig: string): VisualTimeline | null {
  if (!sig || typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(VPREFIX + sig);
    return raw ? (JSON.parse(raw) as VisualTimeline) : null;
  } catch {
    return null;
  }
}
function setCachedVisual(sig: string, v: VisualTimeline): void {
  if (!sig || typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(VPREFIX + sig, JSON.stringify(v));
  } catch {
  }
}

export function clearVisualCache(sig?: string): void {
  if (sig) geometryCache.delete(sig);
  else geometryCache.clear();
  if (typeof localStorage === 'undefined') return;
  try {
    if (sig) {
      localStorage.removeItem(VPREFIX + sig);
      return;
    }
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const k = localStorage.key(i);
      if (k && k.startsWith(VPREFIX)) localStorage.removeItem(k);
    }
  } catch {
  }
}

async function blobToBase64(blob: Blob): Promise<{ base64: string; mime: string }> {
  const buf = new Uint8Array(await blob.arrayBuffer());
  let bin = '';
  for (let i = 0; i < buf.length; i++) bin += String.fromCharCode(buf[i]!);
  return { base64: btoa(bin), mime: blob.type || 'image/jpeg' };
}

export { analysisSegmentsFromCuts };

function personFromSubject(subject: NRect | null): VisualLabel['person'] {
  if (!subject || subject.w * subject.h < 0.02) return 'none';
  const cx = subject.x + subject.w / 2;
  return cx < 0.4 ? 'left' : cx > 0.6 ? 'right' : 'center';
}


export interface VisualPrep {
  sig: string;
  durationSec: number;
  cuts: number[];
  segsAll: { start: number; end: number }[];
  frames: { timestamp: number; base64: string; mime: string }[];
  geomFrames: Awaited<ReturnType<typeof analyzeGeometryAndQuality>>['frames'];
  qualityWindows: VisualQualityWindow[];
  palette: DerivedPalette | null;
}

export async function prepareVisualAnalysis(
  file: File,
  durationSec: number,
  onProgress?: (done: number, total: number) => void,
): Promise<{ cached: VisualTimeline } | { prep: VisualPrep }> {
  const sig = fileSig(file);
  const cached = getCachedVisual(sig);
  if (cached) {
    onProgress?.(1, 1);
    return { cached };
  }

  const cuts = (await sceneCutTimes(file)).filter((t) => t > 0.3 && t < durationSec - 0.1);

  const segsAll = analysisSegmentsFromCuts(cuts, durationSec);
  const vlmSegs = capSegments(segsAll, MAX_VLM);

  const stamps = vlmSegs.map((s) => Math.min(s.end - 0.05, s.start + (s.end - s.start) / 2));
  const thumbs = await extractThumbnails(file, stamps, { width: 360 });
  const palettePromise = extractPalette(thumbs);
  const [local, palette] = await Promise.all([
    analyzeGeometryAndQuality(file, durationSec, (done, total) => {
      onProgress?.((total > 0 ? done / total : 0) * 0.72, 1);
    }).catch(() => ({ frames: null, quality: [] })),
    palettePromise,
  ]);
  const coarseWindows = buildVisualQualityWindows(local.quality, durationSec, cuts, {
    maxWindows: 12,
    enforceThresholds: false,
  });
  const fineTimes = fineQualitySampleTimes(coarseWindows, durationSec, {
    fps: 6,
    paddingSec: 0.25,
    maxFrames: 180,
  });
  const fineQuality = fineTimes.length
    ? await analyzeQualityAtTimes(file, fineTimes, (done, total) => {
        onProgress?.(0.72 + (total > 0 ? done / total : 0) * 0.28, 1);
      }).catch(() => [])
    : [];
  const qualityWindows = buildVisualQualityWindows(
    fineQuality.length ? fineQuality : local.quality,
    durationSec,
    cuts,
  );
  const frames = await Promise.all(
    thumbs.map(async (th) => {
      const img = await blobToBase64(th.blob);
      return { timestamp: th.timestamp, base64: img.base64, mime: img.mime };
    }),
  );
  thumbs.forEach((th) => URL.revokeObjectURL(th.url));
  return { prep: { sig, durationSec, cuts, segsAll, frames, geomFrames: local.frames, qualityWindows, palette } };
}

export function finishVisualAnalysis(
  prep: VisualPrep,
  labels: (VisualLabel | null)[],
  options: { cache?: boolean } = {},
): VisualTimeline {
  const { cuts, segsAll, frames, geomFrames, qualityWindows, palette } = prep;
  const vlmPts = frames.map((f, i) => ({ t: f.timestamp, label: labels[i] ?? DEFAULT_LABEL }));
  const nearestVlm = (t: number): VisualLabel => {
    let best = vlmPts[0]?.label ?? DEFAULT_LABEL;
    let bd = Infinity;
    for (const p of vlmPts) {
      const d = Math.abs(p.t - t);
      if (d < bd) {
        bd = d;
        best = p.label;
      }
    }
    return best;
  };

  const textBands: NRect[] = [{ x: 0, y: 1 - CAPTION_RESERVE, w: 1, h: CAPTION_RESERVE }];

  const segments: VisualSegment[] = segsAll.map((s) => {
    const geom = geomFrames ? safeZoneForRange(geomFrames, s.start, s.end, textBands) : undefined;
    const base = nearestVlm((s.start + s.end) / 2);
    const person = geom ? personFromSubject(geom.subject) : base.person;
    const label: VisualLabel = { ...base, person };
    return { ...s, label, ...(geom ? { geom } : {}) };
  });
  const result: VisualTimeline = {
    cuts,
    segments,
    geomNote: geomNote(),
    ...(qualityWindows.length ? { qualityWindows } : {}),
    ...(textBands.length ? { textBands } : {}),
    ...(palette ? { palette } : {}),
  };
  const vlmOk = labels.some((l) => l !== null);
  if (options.cache !== false && (vlmOk || geomFrames || qualityWindows.length)) setCachedVisual(prep.sig, result);
  return result;
}

export async function analyzeVisualGeometry(
  file: File,
  durationSec: number,
  onProgress?: (done: number, total: number) => void,
): Promise<VisualTimeline> {
  const sig = fileSig(file);
  const semantic = getCachedVisual(sig);
  if (semantic) {
    onProgress?.(1, 1);
    return semantic;
  }
  const cached = geometryCache.get(sig);
  if (cached) {
    onProgress?.(1, 1);
    return cached;
  }
  const prepared = await prepareVisualAnalysis(file, durationSec, onProgress);
  if ('cached' in prepared) return prepared.cached;
  const timeline = finishVisualAnalysis(prepared.prep, [], { cache: false });
  geometryCache.set(sig, timeline);
  return timeline;
}

export async function analyzeVisual(
  file: File,
  durationSec: number,
  onProgress?: (done: number, total: number) => void,
): Promise<VisualTimeline> {
  const r = await prepareVisualAnalysis(file, durationSec, onProgress);
  if ('cached' in r) return r.cached;
  const labels = await mapWithConcurrency(
    r.prep.frames,
    VLM_CONCURRENCY,
    async (f): Promise<VisualLabel | null> => {
      try {
        const resp = await editorRequest('/api/studio/vlm', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ image_base64: f.base64, mime: f.mime }),
        });
        if (!resp.ok) return null;
        return (await resp.json()) as VisualLabel;
      } catch {
        return null;
      }
    },
  );
  return finishVisualAnalysis(r.prep, labels);
}
