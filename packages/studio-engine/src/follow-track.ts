import type { EditorRenderClip, EditorRenderPlan } from './editor-document/render-plan';
import type { MediaFollow, MediaTimelineClip, NarrativeTimelineClip } from './editor-document/types';
import { pictureDraw, placementAt, type ClipPlacement } from './placement';

export const FOLLOW_MAX_GAP_SEC = 0.3;
export const FOLLOW_MAX_ROWS = 20_000;

type Box = { x: number; y: number; w: number; h: number };
type Footage = EditorRenderClip<NarrativeTimelineClip | MediaTimelineClip>;

export function validFollow(follow: unknown): follow is MediaFollow {
  if (!follow || typeof follow !== 'object') return false;
  const value = follow as MediaFollow;
  if (typeof value.assetId !== 'string' || !value.assetId || !Array.isArray(value.track)) return false;
  if (value.track.length % 3 !== 0 || value.track.length / 3 > FOLLOW_MAX_ROWS || !value.track.every((n) => typeof n === 'number' && Number.isFinite(n))) return false;
  for (let i = 3; i < value.track.length; i += 3) if (value.track[i]! < value.track[i - 3]!) return false;
  if (value.offset && !(Number.isFinite(value.offset.x) && Number.isFinite(value.offset.y))) return false;
  return value.point === undefined || typeof value.point === 'string';
}

export function followPointAt(track: readonly number[], sourceSec: number): { x: number; y: number } | null {
  const rows = Math.floor(track.length / 3);
  if (!rows || !Number.isFinite(sourceSec)) return null;
  let lo = 0, hi = rows - 1;
  if (sourceSec < track[0]! - FOLLOW_MAX_GAP_SEC / 2 || sourceSec > track[(rows - 1) * 3]! + FOLLOW_MAX_GAP_SEC / 2) return null;
  if (sourceSec <= track[0]!) return { x: track[1]!, y: track[2]! };
  if (sourceSec >= track[(rows - 1) * 3]!) return { x: track[(rows - 1) * 3 + 1]!, y: track[(rows - 1) * 3 + 2]! };
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (track[mid * 3]! <= sourceSec) lo = mid; else hi = mid;
  }
  const t0 = track[lo * 3]!, t1 = track[hi * 3]!;
  if (t1 - t0 > FOLLOW_MAX_GAP_SEC) return null;
  const k = t1 > t0 ? (sourceSec - t0) / (t1 - t0) : 0;
  return { x: track[lo * 3 + 1]! + (track[hi * 3 + 1]! - track[lo * 3 + 1]!) * k, y: track[lo * 3 + 2]! + (track[hi * 3 + 2]! - track[lo * 3 + 2]!) * k };
}

export function sourcePointOnCanvas(
  point: { x: number; y: number }, placement: ClipPlacement, source: { width: number; height: number }, canvas: { width: number; height: number },
): { x: number; y: number } {
  const sw = Math.max(1, Number.isFinite(source.width) ? source.width : 1);
  const sh = Math.max(1, Number.isFinite(source.height) ? source.height : 1);
  const cw = Math.max(1, Number.isFinite(canvas.width) ? canvas.width : 1);
  const ch = Math.max(1, Number.isFinite(canvas.height) ? canvas.height : 1);
  const { window: win, region } = pictureDraw({ width: sw, height: sh }, { width: cw, height: ch }, placement);
  const x = win.x + ((point.x * sw - region.x) / region.w) * win.w;
  const y = win.y + ((point.y * sh - region.y) / region.h) * win.h;
  return { x: x / cw, y: y / ch };
}

function footageAt(plan: EditorRenderPlan, assetId: string, sec: number, belowOrder: number): Footage | null {
  let best: Footage | null = null;
  for (const track of plan.tracks) {
    if (track.hidden || track.type === 'audio' || track.stackOrder > belowOrder) continue;
    for (const entry of track.clips) {
      const clip = entry.clip;
      if ((clip.kind !== 'narrative' && clip.kind !== 'media') || !clip.enabled || clip.assetId !== assetId) continue;
      if (sec < entry.startSec - 1e-6 || sec >= entry.endSec - 1e-6) continue;
      if (!best || entry.stackOrder >= best.stackOrder) best = entry as Footage;
    }
  }
  return best;
}

export interface FollowRows {
  placement: Array<{ atSec: number; box: Box }>;
  opacity: Array<{ atSec: number; value: number }>;
}

export function followRows(
  plan: EditorRenderPlan, sticker: { startSec: number; endSec: number; stackOrder: number; box: Box; opacity: number; follow: MediaFollow }, canvas: { width: number; height: number },
): FollowRows {
  const box: Array<{ atSec: number; x: number; y: number; w: number; h: number }> = [];
  const opacity: FollowRows['opacity'] = [];
  const frames = Math.max(1, Math.round((sticker.endSec - sticker.startSec) * plan.fps));
  const offset = sticker.follow.offset ?? { x: 0, y: 0 };
  let last: { x: number; y: number } | null = null;
  let firstSeen = -1;
  let shown: boolean | null = null;
  for (let f = 0; f <= frames; f++) {
    const local = f / plan.fps;
    const at = sticker.startSec + local;
    const footage = footageAt(plan, sticker.follow.assetId, Math.min(at, sticker.endSec - 1e-6), sticker.stackOrder);
    const asset = footage?.asset;
    let spot: { x: number; y: number } | null = null;
    if (footage && asset?.metadata.width && asset.metadata.height) {
      const clip = footage.clip;
      const rate = (clip.sourceOutSec - clip.sourceInSec) / Math.max(1e-9, footage.endSec - footage.startSec);
      const sourceSec = clip.sourceInSec + (at - footage.startSec) * rate;
      const point = followPointAt(sticker.follow.track, sourceSec);
      if (point) spot = sourcePointOnCanvas(point, placementAt(clip, (at - footage.startSec) * plan.fps), { width: asset.metadata.width, height: asset.metadata.height }, canvas);
    }
    if (spot) {
      last = { x: spot.x + offset.x, y: spot.y + offset.y };
      if (firstSeen < 0) firstSeen = f;
    }
    const anchor = last ?? { x: sticker.box.x + sticker.box.w / 2, y: sticker.box.y + sticker.box.h / 2 };
    box.push({ atSec: local, x: anchor.x - sticker.box.w / 2, y: anchor.y - sticker.box.h / 2, w: sticker.box.w, h: sticker.box.h });
    const visible = !!spot;
    if (visible !== shown) {
      if (shown !== null && local > 0) opacity.push({ atSec: Math.max(0, local - 1e-3), value: shown ? sticker.opacity : 0 });
      opacity.push({ atSec: local, value: visible ? sticker.opacity : 0 });
      shown = visible;
    }
  }
  for (let f = 0; f < firstSeen; f++) box[f] = { ...box[firstSeen]!, atSec: box[f]!.atSec };
  return { placement: box.map(({ atSec, ...rect }) => ({ atSec, box: rect })), opacity };
}
