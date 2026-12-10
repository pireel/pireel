import { audioClipWindow, type AudioClip } from '@pireel/studio-engine/composition';
import { SNAP_PX } from './timeline-utils';

export interface TimelineSnapSpan {
  start: number;
  end: number;
}

export interface TimelineSnapBlock {
  startSec: number;
  durationSec: number;
}

export function draggedPlayheadSecond(pointerSecond: number, grabOffset: number, durationSec: number): number {
  if (pointerSecond <= 0) return 0;
  if (pointerSecond >= durationSec) return durationSec;
  return Math.max(0, Math.min(durationSec, pointerSecond - grabOffset));
}

export function timelineSnapPoints(
  durationSec: number,
  scenes: readonly TimelineSnapSpan[],
  blocks: readonly TimelineSnapBlock[],
  audioClips: readonly AudioClip[],
): number[] {
  const points = new Set<number>([0, durationSec]);
  for (const span of scenes) {
    points.add(span.start);
    points.add(span.end);
  }
  for (const block of blocks) {
    points.add(block.startSec);
    points.add(block.startSec + block.durationSec);
  }
  for (const clip of audioClips) {
    const window = audioClipWindow(clip, durationSec);
    points.add(window.start);
    points.add(window.end);
  }
  return [...points].filter(Number.isFinite).sort((left, right) => left - right);
}

export interface SnapTimelineSecondOptions {
  pps: number;
  dynamicPoints?: readonly number[];
  exclude?: readonly number[];
  lockedPoint?: number | null;
}

export function snapTimelineSecond(
  second: number,
  points: readonly number[],
  options: SnapTimelineSecondOptions,
): { second: number; hit: number | null } {
  const tolerance = SNAP_PX / options.pps;
  const lockedPoint = options.lockedPoint;
  if (lockedPoint != null && Math.abs(lockedPoint - second) < tolerance * 1.5) {
    return { second: Math.round(lockedPoint * 100) / 100, hit: lockedPoint };
  }
  let best = second;
  let bestDistance = Infinity;
  let hit: number | null = null;
  const targets = [
    ...points.map((point) => ({ point, tolerance })),
    ...(options.dynamicPoints ?? []).map((point) => ({ point, tolerance: tolerance * 1.5 })),
  ];
  for (const target of targets) {
    const { point } = target;
    if (options.exclude?.some((excluded) => Math.abs(excluded - point) < 1e-3)) continue;
    const distance = Math.abs(point - second);
    if (distance <= target.tolerance && distance < bestDistance) {
      bestDistance = distance;
      best = point;
      hit = point;
    }
  }
  return { second: Math.round(best * 100) / 100, hit };
}
