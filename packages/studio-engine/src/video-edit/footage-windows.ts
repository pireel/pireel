
const MAX_SEMANTIC_SPAN_SEC = 12;
export const FOOTAGE_SHOT_SEC = 5;
export const FOOTAGE_FRAME = { width: 448, quality: 0.75 } as const;
const FRAME_AT = [0.15, 0.5, 0.85] as const;

export function analysisSegmentsFromCuts(cuts: number[], durationSec: number): { start: number; end: number }[] {
  const inner = cuts.filter((t) => t > 0.3 && t < durationSec - 0.1).sort((a, b) => a - b);
  const bounds = [0, ...inner, durationSec];
  const segs: { start: number; end: number }[] = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const start = bounds[i]!;
    const end = bounds[i + 1]!;
    const span = end - start;
    if (span <= 0.4) continue;
    const pieces = Math.max(1, Math.ceil(span / MAX_SEMANTIC_SPAN_SEC));
    for (let piece = 0; piece < pieces; piece++) {
      segs.push({
        start: start + (span * piece) / pieces,
        end: start + (span * (piece + 1)) / pieces,
      });
    }
  }
  return segs.length ? segs : [{ start: 0, end: durationSec }];
}

export function capSegments<T>(segs: T[], max: number): T[] {
  if (segs.length <= max) return segs;
  const step = segs.length / max;
  return Array.from({ length: max }, (_, i) => segs[Math.floor(i * step)]!);
}

export interface FootageWindow { start: number; end: number; frames: number[] }

export function footageWindows(cuts: number[], durationSec: number, maxShots: number): FootageWindow[] {
  const inner = cuts.filter((t) => t > 0.3 && t < durationSec - 0.1);
  return capSegments(analysisSegmentsFromCuts(inner, durationSec), maxShots).map((segment) => {
    const length = Math.min(FOOTAGE_SHOT_SEC, segment.end - segment.start);
    const start = segment.start + (segment.end - segment.start - length) / 2;
    return { start, end: start + length, frames: FRAME_AT.map((at) => start + length * at) };
  });
}
