import type { SceneCut, SceneSegment } from './types';


export const SCENE_DETECTION_VERSION = 2;

const DEFAULT_MIN_SCENE_LEN_SEC = 0.5;
const RUN_SPIKE_RATIO = 1.8;

export function consolidateSceneCuts(
  candidates: readonly SceneCut[],
  sampleIntervalSec: number,
  opts: { minSceneLenSec?: number } = {},
): SceneCut[] {
  const minSceneLen = opts.minSceneLenSec ?? DEFAULT_MIN_SCENE_LEN_SEC;
  const sorted = [...candidates].sort((a, b) => a.timestamp - b.timestamp);
  const runs: SceneCut[][] = [];
  for (const cut of sorted) {
    const run = runs[runs.length - 1];
    if (run && cut.timestamp - run[run.length - 1]!.timestamp <= sampleIntervalSec * 1.5) run.push(cut);
    else runs.push([cut]);
  }
  const kept: SceneCut[] = [];
  for (const run of runs) {
    if (run.length === 1) {
      kept.push(run[0]!);
      continue;
    }
    for (let i = 0; i < run.length; i++) {
      const neighbours = [run[i - 1], run[i + 1]].filter((c): c is SceneCut => !!c);
      const reference = neighbours.reduce((sum, c) => sum + c.score, 0) / neighbours.length;
      if (run[i]!.score >= reference * RUN_SPIKE_RATIO) kept.push(run[i]!);
    }
  }
  const out: SceneCut[] = [];
  for (const cut of kept) {
    const last = out[out.length - 1];
    if (last && cut.timestamp - last.timestamp < minSceneLen) continue;
    out.push(cut);
  }
  return out;
}
export const SCENE_SAMPLE = { fps: 5, size: 64 } as const;

export function sceneCutDetector(opts: { threshold?: number } = {}) {
  const threshold = opts.threshold ?? 27;
  const raw: SceneCut[] = [];
  let prev: HsvFrame | null = null;
  return {
    add(timestamp: number, rgba: Uint8ClampedArray | Uint8Array) {
      const curr = rgbaToHsv(rgba);
      if (prev) {
        const score = hsvFrameScore(prev, curr);
        if (score > threshold) raw.push({ timestamp, score });
      }
      prev = curr;
    },
    cuts(sampleIntervalSec: number, cutOpts: { minSceneLenSec?: number } = {}): SceneCut[] {
      return consolidateSceneCuts(raw, sampleIntervalSec, cutOpts);
    },
  };
}

export async function detectScenes(
  file: File,
  opts: {
    sampleFps?: number;
    threshold?: number;
    thumbSize?: number;
    minSceneLenSec?: number;
    onProgress?: (p: number) => void;
  } = {},
): Promise<SceneCut[]> {
  const sampleFps = opts.sampleFps ?? SCENE_SAMPLE.fps;
  const size = opts.thumbSize ?? SCENE_SAMPLE.size;

  const { ALL_FORMATS, BlobSource, Input, VideoSampleSink } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) return [];

    const t0 = Math.max(0, await input.getFirstTimestamp());
    const duration = (await input.computeDuration()) - t0;
    const sink = new VideoSampleSink(videoTrack);
    const interval = 1 / sampleFps;
    const timestamps: number[] = [];
    for (let t = 0; t < duration; t += interval) timestamps.push(t + t0);

    const canvas = new OffscreenCanvas(size, size);
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;

    const detector = sceneCutDetector({ threshold: opts.threshold });
    let idx = 0;

    for await (const sample of sink.samplesAtTimestamps(timestamps)) {
      idx++;
      opts.onProgress?.(idx / timestamps.length);
      if (!sample) continue;
      try {
        sample.draw(ctx, 0, 0, size, size);
        detector.add(sample.timestamp - t0, ctx.getImageData(0, 0, size, size).data);
      } finally {
        sample.close();
      }
    }
    return detector.cuts(interval, { minSceneLenSec: opts.minSceneLenSec });
  } finally {
    await input.dispose();
  }
}

export function cutsToSegments(cuts: SceneCut[], duration: number): SceneSegment[] {
  const segments: SceneSegment[] = [];
  let prev = 0;
  for (const cut of cuts) {
    segments.push({ start: prev, end: cut.timestamp });
    prev = cut.timestamp;
  }
  segments.push({ start: prev, end: duration });
  return segments;
}


type HsvFrame = { h: Uint8Array; s: Uint8Array; v: Uint8Array };

function rgbaToHsv(rgba: Uint8ClampedArray | Uint8Array): HsvFrame {
  const n = rgba.length >> 2;
  const h = new Uint8Array(n);
  const s = new Uint8Array(n);
  const v = new Uint8Array(n);
  for (let i = 0; i < n; i++) {
    const r = rgba[i * 4]! / 255;
    const g = rgba[i * 4 + 1]! / 255;
    const b = rgba[i * 4 + 2]! / 255;
    const mx = Math.max(r, g, b);
    const mn = Math.min(r, g, b);
    const d = mx - mn;
    let hh = 0;
    if (d > 0) {
      if (mx === r) hh = ((g - b) / d + 6) % 6;
      else if (mx === g) hh = (b - r) / d + 2;
      else hh = (r - g) / d + 4;
    }
    h[i] = Math.round((hh / 6) * 255);
    s[i] = mx === 0 ? 0 : Math.round((d / mx) * 255);
    v[i] = Math.round(mx * 255);
  }
  return { h, s, v };
}

function hsvFrameScore(prev: HsvFrame, curr: HsvFrame): number {
  let sumH = 0;
  let sumS = 0;
  let sumV = 0;
  const n = prev.h.length;
  for (let i = 0; i < n; i++) {
    let dh = Math.abs(prev.h[i]! - curr.h[i]!);
    if (dh > 128) dh = 256 - dh;
    sumH += dh;
    sumS += Math.abs(prev.s[i]! - curr.s[i]!);
    sumV += Math.abs(prev.v[i]! - curr.v[i]!);
  }
  return (sumH + sumS + sumV) / (3 * n);
}
