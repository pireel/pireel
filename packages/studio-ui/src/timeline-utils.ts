
import type { BlockKind } from '@pireel/studio-engine/composition';
import { describePlacement, type ClipPlacement, type CornerPosition, type HalfSide } from '@pireel/studio-engine/placement';
import type { FilmstripFrame } from '@pireel/studio-ui/media';

export const PREVIEW_W = 108;

export const ROW_H = 30;
export const AUDIO_ROW_H = 44;
export const SCENE_H = 72;
export const VISUAL_SCENE_H = 56;
export const SCENE_PAD_T = 8;
export const SCENE_PAD_B = 6;
export const VISUAL_SCENE_PAD_T = 3;
export const VISUAL_SCENE_PAD_B = 3;
export const ROW_GAP = 2;
export const RULER_H = 24;

export type TimelineDensity = 'comfortable' | 'compact';
export interface TimelineMetrics {
  rowH: number;
  audioRowH: number;
  sceneH: number;
  visualSceneH: number;
  scenePadT: number;
  scenePadB: number;
  visualScenePadT: number;
  visualScenePadB: number;
  rowGap: number;
  rulerH: number;
  sceneWaveH: number;
}
export const TIMELINE_METRICS: Record<TimelineDensity, TimelineMetrics> = {
  comfortable: {
    rowH: ROW_H, audioRowH: AUDIO_ROW_H, sceneH: SCENE_H, visualSceneH: VISUAL_SCENE_H,
    scenePadT: SCENE_PAD_T, scenePadB: SCENE_PAD_B, visualScenePadT: VISUAL_SCENE_PAD_T, visualScenePadB: VISUAL_SCENE_PAD_B,
    rowGap: ROW_GAP, rulerH: RULER_H, sceneWaveH: 18,
  },
  compact: {
    rowH: 22, audioRowH: 30, sceneH: 44, visualSceneH: 36,
    scenePadT: 4, scenePadB: 3, visualScenePadT: 2, visualScenePadB: 2,
    rowGap: 1, rulerH: 20, sceneWaveH: 10,
  },
};
export const TIMELINE_DENSITY_STORAGE_KEY = 'pireel.studio.timelineDensity';
export const TIMELINE_COLLAPSED_STORAGE_KEY = 'pireel.studio.timelineCollapsed';
export function isTimelineDensity(value: unknown): value is TimelineDensity {
  return value === 'comfortable' || value === 'compact';
}
export const GUTTER = 68;
export const EDGE_PAD = 4;
export const CAP_LANE = -1;
export const SHOT_GAP = 2;
export const MIN_PPS = 2;
export const MAX_PPS = 260;
export const DEFAULT_PPS = 78;

export function fitPps(durationSec: number, viewportPx: number): number | null {
  const lanes = viewportPx - GUTTER - EDGE_PAD * 2 - 8;
  if (!(durationSec > 0) || !(lanes > 0)) return null;
  return Math.max(0.01, Math.min(MAX_PPS, lanes / durationSec));
}
export const MIN_DUR = 0.3;
export const SNAP_PX = 8;

export function timelinePointerSecond(rawSec: number, durationSec: number, allowAfterEnd = false): number {
  const second = Math.max(0, Number.isFinite(rawSec) ? rawSec : 0);
  const duration = Math.max(0, Number.isFinite(durationSec) ? durationSec : 0);
  return allowAfterEnd ? second : Math.min(duration, second);
}

export function timelineResizeSurfaceDuration(durationSec: number, pps: number, resizeEndSec?: number): number {
  const duration = Math.max(0, Number.isFinite(durationSec) ? durationSec : 0);
  const tailSec = Math.max(2, 160 / Math.max(1, Number.isFinite(pps) ? pps : 1));
  const pointer = resizeEndSec == null
    ? duration
    : Math.max(0, Number.isFinite(resizeEndSec) ? resizeEndSec : 0);
  return Math.max(duration, pointer) + tailSec;
}

export function timelineSourceResizeEnd(
  startSec: number,
  endSec: number,
  sourceInSec: number,
  sourceOutSec: number,
  sourceDurationSec?: number,
): number {
  if (sourceDurationSec == null || !Number.isFinite(sourceDurationSec)) return Number.POSITIVE_INFINITY;
  const timelineSpan = endSec - startSec;
  const sourceSpan = sourceOutSec - sourceInSec;
  if (timelineSpan <= 0 || sourceSpan <= 0) return endSec;
  const sourceRate = sourceSpan / timelineSpan;
  return endSec + Math.max(0, sourceDurationSec - sourceOutSec) / sourceRate;
}

export interface TimelinePlacementSpan {
  id: string;
  startSec: number;
  endSec: number;
}

export function quantizeTimelineFrameSecond(rawSec: number, durationSec: number, rawFps: number): number {
  const fps = Math.max(1, Number.isFinite(rawFps) ? rawFps : 30);
  const duration = Math.max(0, Number.isFinite(durationSec) ? durationSec : 0);
  const second = Math.max(0, Number.isFinite(rawSec) ? rawSec : 0);
  return Math.min(Math.round(second * fps) / fps, Math.max(0, duration - 1 / fps));
}

export function timelinePlacementOverlaps(
  spans: readonly TimelinePlacementSpan[],
  startSec: number,
  durationSec: number,
  excludeId?: string,
): boolean {
  const endSec = startSec + durationSec;
  return spans.some((span) => span.id !== excludeId && span.startSec < endSec - 1e-4 && span.endSec > startSec + 1e-4);
}

export function packedPrimaryPlacement(
  spans: readonly TimelinePlacementSpan[],
  movingId: string,
  rawStartSec: number,
  durationSec: number,
): { index: number; startSec: number } {
  const others = spans
    .filter((span) => span.id !== movingId)
    .sort((left, right) => left.startSec - right.startSec || left.id.localeCompare(right.id));
  const movingCenter = rawStartSec + durationSec / 2;
  const index = others.findIndex((span) => movingCenter < (span.startSec + span.endSec) / 2);
  const resolvedIndex = index < 0 ? others.length : index;
  const startSec = others.slice(0, resolvedIndex).reduce((sum, span) => sum + Math.max(0, span.endSec - span.startSec), 0);
  return { index: resolvedIndex, startSec: Math.round(startSec * 1000) / 1000 };
}

export const TIMELINE_ITEM_RADIUS = 'rounded-sm';
export const TIMELINE_ITEM_FRAME = 'after:pointer-events-none after:absolute after:inset-0 after:z-[25] after:rounded-[inherit]';
export const TIMELINE_ITEM_EDGE_RADIUS = {
  left: 'rounded-l-sm',
  right: 'rounded-r-sm',
} as const;
const TRIM_HANDLE_HOVER = {
  'group-hover': 'bg-transparent group-hover:bg-ink/35',
  'group-hover/shot': 'bg-transparent group-hover/shot:bg-ink/35',
  'group-hover/aud': 'bg-transparent group-hover/aud:bg-ink/35',
} as const;
export function trimHandleClass(selected: boolean, tone: string, hover: keyof typeof TRIM_HANDLE_HOVER = 'group-hover'): string {
  return selected
    ? `${tone} after:absolute after:inset-y-1/4 after:left-1/2 after:w-0.5 after:-translate-x-1/2 after:rounded-full after:bg-panel`
    : TRIM_HANDLE_HOVER[hover];
}

export function stripTiles(strip: FilmstripFrame[], srcStart: number, srcEnd: number, tileDur: number, pps: number): { left: number; url: string }[] {
  if (!strip.length || tileDur <= 0 || srcEnd <= srcStart) return [];
  const tiles: { left: number; url: string }[] = [];
  for (let k = Math.floor(srcStart / tileDur); k * tileDur < srcEnd; k++) {
    tiles.push({ left: (k * tileDur - srcStart) * pps, url: stripFrameWithin(strip, (k + 0.5) * tileDur, srcStart, srcEnd).url });
  }
  return tiles;
}

function stripFrameWithin(strip: FilmstripFrame[], srcT: number, srcStart: number, srcEnd: number): FilmstripFrame {
  const target = Math.min(Math.max(srcT, srcStart), srcEnd);
  let closest: FilmstripFrame | null = null;
  let distance = Number.POSITIVE_INFINITY;
  for (const frame of strip) {
    if (frame.t < srcStart || frame.t >= srcEnd) continue;
    const candidate = Math.abs(frame.t - target);
    if (candidate < distance) { closest = frame; distance = candidate; }
  }
  if (closest) return closest;
  closest = strip[0]!;
  for (const frame of strip) if (Math.abs(frame.t - target) < Math.abs(closest.t - target)) closest = frame;
  return closest;
}

export function visibleStripTiles(
  strip: FilmstripFrame[],
  srcStart: number,
  srcEnd: number,
  tileDur: number,
  pps: number,
  timelineStartSec: number,
  visibleStartSec: number,
  visibleEndSec: number,
  timelineEndSec: number = timelineStartSec + (srcEnd - srcStart),
): { left: number; width: number; url: string }[] {
  if (!strip.length || tileDur <= 0 || pps <= 0 || srcEnd <= srcStart || visibleEndSec < visibleStartSec) return [];
  const sourceDurationSec = srcEnd - srcStart;
  const timelineDurationSec = timelineEndSec - timelineStartSec;
  if (timelineDurationSec <= 0) return [];
  const sourceRate = sourceDurationSec / timelineDurationSec;
  const step = tileDur * sourceRate;
  const sourceFirst = Math.floor(srcStart / step);
  const sourceLast = Math.ceil(srcEnd / step) - 1;
  const visibleSourceStart = srcStart + (visibleStartSec - timelineStartSec) * sourceRate;
  const visibleSourceEnd = srcStart + (visibleEndSec - timelineStartSec) * sourceRate;
  const visibleFirst = Math.ceil((visibleSourceStart - step) / step);
  const visibleLast = Math.floor(visibleSourceEnd / step);
  const first = Math.max(sourceFirst, visibleFirst);
  const last = Math.min(sourceLast, visibleLast);
  const tiles: { left: number; width: number; url: string }[] = [];
  for (let k = first; k <= last; k++) {
    tiles.push({
      left: ((k * step - srcStart) / sourceRate) * pps,
      width: tileDur * pps,
      url: stripFrameWithin(strip, (k + 0.5) * step, srcStart, srcEnd).url,
    });
  }
  return tiles;
}

export const KIND_CHIP: Record<BlockKind, { chip: string; chipSel: string; handle: string }> = {
  caption: { chip: 'bg-rose-500/15 after:outline-rose-400/30 hover:bg-rose-500/25', chipSel: 'bg-rose-500/30 after:outline-rose-600 dark:after:outline-rose-400', handle: 'bg-rose-600 dark:bg-rose-400' },
  title: { chip: 'bg-amber-500/15 after:outline-amber-400/30 hover:bg-amber-500/25', chipSel: 'bg-amber-500/30 after:outline-amber-600 dark:after:outline-amber-400', handle: 'bg-amber-600 dark:bg-amber-400' },
  stat: { chip: 'bg-emerald-500/15 after:outline-emerald-400/30 hover:bg-emerald-500/25', chipSel: 'bg-emerald-500/30 after:outline-emerald-600 dark:after:outline-emerald-400', handle: 'bg-emerald-600 dark:bg-emerald-400' },
  list: { chip: 'bg-sky-500/15 after:outline-sky-400/30 hover:bg-sky-500/25', chipSel: 'bg-sky-500/30 after:outline-sky-600 dark:after:outline-sky-400', handle: 'bg-sky-600 dark:bg-sky-400' },
  transition: { chip: 'bg-violet-500/15 after:outline-violet-400/30 hover:bg-violet-500/25', chipSel: 'bg-violet-500/30 after:outline-violet-600 dark:after:outline-violet-400', handle: 'bg-violet-600 dark:bg-violet-400' },
  media: { chip: 'bg-teal-500/15 after:outline-teal-400/30 hover:bg-teal-500/25', chipSel: 'bg-teal-500/30 after:outline-teal-600 dark:after:outline-teal-400', handle: 'bg-teal-600 dark:bg-teal-400' },
  custom: { chip: 'bg-slate-400/15 after:outline-slate-300/30 hover:bg-slate-400/25', chipSel: 'bg-slate-400/30 after:outline-slate-600 dark:after:outline-slate-400', handle: 'bg-slate-600 dark:bg-slate-400' },
};
const CORNER_NAME: Record<CornerPosition, string> = {
  'top-left': 'common.cornerTopLeft',
  'top-right': 'common.cornerTopRight',
  'bottom-left': 'common.cornerBottomLeft',
  'bottom-right': 'common.cornerBottomRight',
};
const HALF_NAME: Record<HalfSide, string> = { left: 'common.leftHalf', right: 'common.rightHalf', top: 'common.topHalf', bottom: 'common.bottomHalf' };

export function placementName(placement: ClipPlacement): string {
  const described = describePlacement(placement);
  if (described.kind === 'full') return 'common.none';
  if (described.kind === 'zoom') return 'common.zoomIn';
  if (described.kind === 'corner') return CORNER_NAME[described.position];
  if (described.kind === 'half') return HALF_NAME[described.side];
  return 'common.customPlacement';
}

export function rulerStep(pps: number): number {
  const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1200, 1800, 3600, 7200];
  for (const s of steps) if (s * pps >= 64) return s;
  return 14400;
}

export function fmtTick(s: number): string {
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  const sec = Math.round(s % 60);
  return `${m}:${String(sec).padStart(2, '0')}`;
}
