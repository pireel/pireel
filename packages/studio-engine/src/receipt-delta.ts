import { type Composition, isSentenceCaption, totalDuration } from './composition-core';

export interface BlockShiftGroup {
  by: number;
  count: number;
  fromSec: number;
  ids?: string[];
}

export interface BlockResize {
  id: string;
  from: [number, number];
  to: [number, number];
}

export interface ReceiptDelta {
  canvas?: { from: [number, number]; to: [number, number] };
  compositionUpdated?: string[];
  durationSec?: [number, number];
  shotCount?: [number, number];
  shotsUpdated?: { count: number; ids?: string[] };
  shotsAdded?: string[];
  shotsDropped?: string[];
  blocksShifted?: BlockShiftGroup[];
  blocksResized?: BlockResize[];
  blocksUpdated?: { count: number; ids?: string[] };
  blocksAdded?: string[];
  blocksDropped?: string[];
  captionLayer?: 'relaid' | 'shifted' | 'removed';
}

const r2 = (x: number) => Math.round(x * 100) / 100;

export function compReceiptDelta(before: Composition, after: Composition): ReceiptDelta | null {
  const delta: ReceiptDelta = {};

  if (before.width !== after.width || before.height !== after.height) {
    delta.canvas = { from: [before.width, before.height], to: [after.width, after.height] };
  }
  const topLevel = ['theme', 'palette', 'captionStyle', 'audioTracks', 'audioDenoise', 'audioLoudness', 'video'] as const;
  const compositionUpdated = topLevel.filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
  if (compositionUpdated.length) delta.compositionUpdated = [...compositionUpdated];

  const dur0 = r2(totalDuration(before));
  const dur1 = r2(totalDuration(after));
  if (Math.abs(dur0 - dur1) > 0.05) delta.durationSec = [dur0, dur1];

  const sc0 = before.shots?.length ?? 0;
  const sc1 = after.shots?.length ?? 0;
  if (sc0 !== sc1) delta.shotCount = [sc0, sc1];

  const beforeShots = new Map((before.shots ?? []).map((s) => [s.id, s]));
  const afterShots = new Map((after.shots ?? []).map((s) => [s.id, s]));
  const shotAdded = [...afterShots.keys()].filter((id) => !beforeShots.has(id));
  const shotDropped = [...beforeShots.keys()].filter((id) => !afterShots.has(id));
  const shotUpdated = [...beforeShots.entries()]
    .filter(([id, shot]) => afterShots.has(id) && JSON.stringify(shot) !== JSON.stringify(afterShots.get(id)))
    .map(([id]) => id);
  if (shotAdded.length) delta.shotsAdded = shotAdded;
  if (shotDropped.length) delta.shotsDropped = shotDropped;
  if (shotUpdated.length) delta.shotsUpdated = { count: shotUpdated.length, ...(shotUpdated.length <= 4 ? { ids: shotUpdated } : {}) };

  const caps0 = before.blocks.filter(isSentenceCaption);
  const caps1 = after.blocks.filter(isSentenceCaption);
  if (caps0.length && !caps1.length) delta.captionLayer = 'removed';
  else if (caps0.length || caps1.length) {
    const sameIds = caps0.length === caps1.length && caps0.every((b, i) => caps1[i]!.id === b.id);
    const moved = (a: typeof caps0, b: typeof caps1) =>
      a.some((x, i) => Math.abs(b[i]!.startSec - x.startSec) > 0.01 || Math.abs(b[i]!.durationSec - x.durationSec) > 0.01);
    if (!sameIds) delta.captionLayer = 'relaid';
    else if (moved(caps0, caps1)) delta.captionLayer = 'shifted';
  }

  const afterById = new Map(after.blocks.filter((b) => !isSentenceCaption(b)).map((b) => [b.id, b]));
  const shiftGroups = new Map<number, { count: number; fromSec: number; ids: string[] }>();
  const resized: BlockResize[] = [];
  const dropped: string[] = [];
  const updated: string[] = [];
  for (const b of before.blocks) {
    if (isSentenceCaption(b)) continue;
    const o = afterById.get(b.id);
    if (!o) {
      dropped.push(b.id);
      continue;
    }
    const dStart = r2(o.startSec - b.startSec);
    const dDur = r2(o.durationSec - b.durationSec);
    if (Math.abs(dDur) > 0.01) {
      resized.push({ id: b.id, from: [r2(b.startSec), r2(b.startSec + b.durationSec)], to: [r2(o.startSec), r2(o.startSec + o.durationSec)] });
    } else if (Math.abs(dStart) > 0.01) {
      const g = shiftGroups.get(dStart) ?? { count: 0, fromSec: Infinity, ids: [] };
      g.count++;
      g.fromSec = Math.min(g.fromSec, r2(b.startSec));
      g.ids.push(b.id);
      shiftGroups.set(dStart, g);
    }
    const { startSec: _bs, durationSec: _bd, ...beforeRest } = b;
    const { startSec: _as, durationSec: _ad, ...afterRest } = o;
    if (JSON.stringify(beforeRest) !== JSON.stringify(afterRest)) updated.push(b.id);
  }
  const beforeBlockIds = new Set(before.blocks.map((b) => b.id));
  const added = after.blocks.filter((b) => !isSentenceCaption(b) && !beforeBlockIds.has(b.id)).map((b) => b.id);
  if (dropped.length) delta.blocksDropped = dropped;
  if (added.length) delta.blocksAdded = added;
  if (updated.length) delta.blocksUpdated = { count: updated.length, ...(updated.length <= 4 ? { ids: updated } : {}) };
  if (resized.length) delta.blocksResized = resized;
  if (shiftGroups.size) {
    delta.blocksShifted = [...shiftGroups.entries()].map(([by, g]) => ({
      by,
      count: g.count,
      fromSec: g.fromSec,
      ...(g.count <= 3 ? { ids: g.ids } : {}),
    }));
  }

  return Object.keys(delta).length ? delta : null;
}
