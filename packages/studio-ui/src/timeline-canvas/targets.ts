import type { TimelineMediaDropTarget, TimelineVisualDropTarget } from '../timeline-asset-drop';
import { type TimelineTrackDropRow, type TimelineTrackDropTarget, timelineCompatibleTrackDropTarget, timelineTrackDropTarget } from '../timeline-audio-tracks';
import { CAP_LANE } from '../timeline-utils';
import { type LaneKey, type TimelineItem, type TimelineLane, type TimelineLayout, itemBox } from './layout';

const edgeGrab = (item: TimelineItem) => (item.kind === 'shot' ? 8 : 6);

export function edgeAt(item: TimelineItem, contentX: number, pps: number): 'left' | 'right' | null {
  if (item.kind === 'pending' || item.kind === 'audio' || item.kind === 'transition') return null;
  const { left, width } = itemBox(item, pps);
  if (item.kind === 'caption' && width < 18) return null;
  const grab = edgeGrab(item);
  if (contentX >= left + width - grab) return 'right';
  if (contentX <= left + grab) return 'left';
  return null;
}

export const trimHandleWidth = edgeGrab;

export function slipButtonBox(card: { x: number; y: number; w: number }): { x: number; y: number; size: number } | null {
  return card.w >= 44 ? { x: card.x + card.w - 28, y: card.y + 2, size: 16 } : null;
}

export function dropRows(layout: TimelineLayout): TimelineTrackDropRow[] {
  return layout.lanes.flatMap((lane) => lane.trackId != null && lane.track && lane.track.timelineIndex >= 0
    ? [{ trackId: lane.trackId, trackIndex: lane.track.timelineIndex, top: lane.top, height: lane.height }]
    : []);
}

export const captionLane = (lane: Pick<TimelineLane, 'key' | 'track'>): boolean => lane.key === CAP_LANE || lane.track?.role === 'managedCaptions';

export function laneDropIndex(others: readonly Pick<TimelineLane, 'key' | 'track' | 'audio'>[], wish: number, audio: boolean): number {
  const captions = others.reduce((last, lane, index) => (captionLane(lane) ? index : last), -1);
  const firstAudio = others.findIndex((lane) => lane.audio);
  const audioFrom = firstAudio < 0 ? others.length : firstAudio;
  return audio ? Math.max(wish, audioFrom) : Math.max(captions + 1, Math.min(wish, audioFrom));
}

export const stackBetween = (above: number | undefined, below: number | undefined): number => (above == null
  ? (below ?? 1) + 1
  : below == null
    ? above - 1
    : (above + below) / 2);

export function newVisualTarget(layout: TimelineLayout, rows: readonly TimelineTrackDropRow[], indexWish: number): Extract<TimelineVisualDropTarget, { kind: 'visual-new' }> {
  const slot = Math.max(0, Math.min(rows.length, indexWish));
  const layerOf = new Map(layout.lanes.flatMap((lane) => ((lane.layer || lane.key === 0) && lane.trackId != null ? [[lane.trackId, lane] as const] : [])));
  const layerRows = rows.filter((row) => layerOf.has(row.trackId));
  const layerSlot = layerRows.filter((row) => row.trackIndex < slot).length;
  const above = layerOf.get(layerRows[layerSlot - 1]?.trackId ?? '')?.stackOrder;
  const below = layerOf.get(layerRows[layerSlot]?.trackId ?? '')?.stackOrder;
  return { kind: 'visual-new', stackOrder: stackBetween(above, below), slot };
}

export function insertionLineTop(rows: readonly TimelineTrackDropRow[], indexWish: number): number {
  const index = Math.max(0, Math.min(rows.length, indexWish));
  const below = rows.find((row) => row.trackIndex >= index);
  const above = [...rows].reverse().find((row) => row.trackIndex < index);
  if (below && above) return (above.top + above.height + below.top) / 2;
  if (below) return below.top;
  return above ? above.top + above.height : 0;
}

export function visualMoveTarget(layout: TimelineLayout, rows: readonly TimelineTrackDropRow[], y: number, allowPrimary: boolean, ghostHeight: number): TimelineMediaDropTarget {
  const primaryId = layout.primaryTrack?.trackId;
  const mediaIds = new Set(layout.lanes.flatMap((lane) => (lane.layer && lane.track?.type === 'visual' && lane.trackId != null ? [lane.trackId] : [])));
  const compatible = new Set([...mediaIds, ...(allowPrimary && primaryId ? [primaryId] : [])]);
  const target = timelineCompatibleTrackDropTarget(rows, y, ghostHeight, compatible);
  if (target?.kind === 'new-track') return newVisualTarget(layout, rows, target.newTrackIndex);
  if (target?.kind === 'existing-track') {
    if (target.trackId === primaryId && allowPrimary) return { kind: 'primary' };
    if (mediaIds.has(target.trackId)) return { kind: 'visual', trackId: target.trackId };
  }
  const physical = timelineTrackDropTarget(rows, y, ghostHeight);
  return newVisualTarget(layout, rows, physical?.kind === 'new-track' ? physical.newTrackIndex : physical?.trackIndex ?? rows.length);
}

export type BlockMoveTarget = { to: LaneKey; gap: null } | { to: null; gap: Extract<TimelineTrackDropTarget, { kind: 'new-track' }> };

export function blockMoveTarget(layout: TimelineLayout, rows: readonly TimelineTrackDropRow[], y: number, ghostHeight: number, allowNewLane: boolean): BlockMoveTarget | null {
  const graphicsIds = new Set(layout.lanes.flatMap((lane) => (lane.track?.type === 'graphics' && lane.trackId != null ? [lane.trackId] : [])));
  const target = timelineCompatibleTrackDropTarget(rows, y, ghostHeight, graphicsIds);
  if (!target || (target.kind === 'new-track' && !allowNewLane)) return null;
  if (target.kind === 'new-track') return { to: null, gap: target };
  const lane = layout.lanes.find((candidate) => candidate.trackId === target.trackId && candidate.track && candidate.track.timelineIndex >= 0);
  return lane ? { to: lane.key, gap: null } : null;
}

export type AudioMoveTarget =
  | { kind: 'track'; trackId: string; newTrackIndex: number; top: number }
  | { kind: 'new-track'; newTrackIndex: number; lineTop: number; top: number };

export function audioMoveTarget(layout: TimelineLayout, rows: readonly TimelineTrackDropRow[], y: number, ghostHeight: number): AudioMoveTarget | null {
  const primaryId = layout.primaryTrack?.trackId;
  const audioIds = new Set(layout.lanes.flatMap((lane) => (lane.audio && lane.track && lane.trackId != null ? [lane.trackId] : [])));
  const target = timelineCompatibleTrackDropTarget(rows, y, ghostHeight, audioIds, new Set(primaryId ? [primaryId] : []));
  if (!target) return null;
  if (target.kind === 'new-track') return target;
  return audioIds.has(target.trackId) ? { kind: 'track', trackId: target.trackId, newTrackIndex: target.trackIndex + 1, top: target.top } : null;
}
