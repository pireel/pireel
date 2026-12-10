import { pictureDraw, placementEase, type ClipPlacement, type PictureRect, type PictureSize, type PlacementEase, type PlacementKey } from './placement';

export type CameraMovePreset = 'punch' | 'instant' | 'slow-push' | 'in-out';

export const CAMERA_MOVES: { id: CameraMovePreset; name: string; scale: number }[] = [
  { id: 'punch', name: 'common.zoomPunch', scale: 1.25 },
  { id: 'instant', name: 'common.zoomInstant', scale: 1.25 },
  { id: 'slow-push', name: 'common.zoomSlowPush', scale: 1.15 },
  { id: 'in-out', name: 'common.zoomInOut', scale: 1.2 },
];
export const CAMERA_MOVE_SCALE_MIN = 1.02;
export const CAMERA_MOVE_SCALE_MAX = 4;
export const CAMERA_MOVE_PUNCH_SEC = 0.25;

export interface CameraMove {
  preset: CameraMovePreset;
  atFrame: number;
  durationFrames?: number;
  scale: number;
  fromScale?: number;
  anchorX?: number;
  anchorY?: number;
}

interface CameraStep { at: number; duration: number; ease: PlacementEase; scale: number }

const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
const finite = (value: number | undefined, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

export function zoomedCrop(source: PictureSize, canvas: PictureSize, placement: ClipPlacement, scale: number, anchorX?: number, anchorY?: number): PictureRect {
  const sw = Math.max(1, finite(source.width, 1));
  const sh = Math.max(1, finite(source.height, 1));
  const { region } = pictureDraw(source, canvas, placement);
  const k = Math.min(1 / Math.max(1e-6, finite(scale, 1)), sw / region.w, sh / region.h);
  const ax = clamp(finite(anchorX, 0.5), 0, 1);
  const ay = clamp(finite(anchorY, 0.5), 0, 1);
  const w = region.w * k;
  const h = region.h * k;
  const x = clamp(region.x + ax * (region.w - w), 0, sw - w);
  const y = clamp(region.y + ay * (region.h - h), 0, sh - h);
  return { x: x / sw, y: y / sh, w: w / sw, h: h / sh };
}

function cameraSteps(move: CameraMove, clipFrames: number, fps: number): CameraStep[] {
  if (!Number.isFinite(clipFrames) || !(clipFrames > 0) || !Number.isFinite(fps) || !(fps > 0)) return [];
  const scale = clamp(finite(move.scale, 1), CAMERA_MOVE_SCALE_MIN, CAMERA_MOVE_SCALE_MAX);
  const at = clamp(finite(move.atFrame, 0), 0, clipFrames);
  const end = move.durationFrames != null && Number.isFinite(move.durationFrames) && move.durationFrames > 0 ? at + move.durationFrames : clipFrames;
  const span = Math.max(0, end - at);
  const holdsToEnd = end >= clipFrames - 1e-6 * fps;
  const steps: CameraStep[] = [];
  switch (move.preset) {
    case 'instant':
      steps.push({ at, duration: 0, ease: 'linear', scale });
      if (!holdsToEnd) steps.push({ at: end, duration: 0, ease: 'linear', scale: 1 });
      break;
    case 'punch': {
      const ease = Math.min(CAMERA_MOVE_PUNCH_SEC * fps, span / 2);
      steps.push({ at, duration: ease, ease: 'out', scale });
      if (!holdsToEnd) steps.push({ at: end - ease, duration: ease, ease: 'in-out', scale: 1 });
      break;
    }
    case 'slow-push':
      steps.push({ at, duration: span, ease: 'linear', scale });
      break;
    case 'in-out':
      steps.push({ at, duration: span / 2, ease: 'in-out', scale });
      steps.push({ at: at + span / 2, duration: span / 2, ease: 'in-out', scale: 1 });
      break;
  }
  return steps;
}

export function cameraMoveKeys(placement: ClipPlacement, source: PictureSize, canvas: PictureSize, fps: number, clipFrames: number, move: CameraMove): PlacementKey[] {
  const steps = cameraSteps(move, clipFrames, fps);
  if (!steps.length) return [];
  const scaled: Array<{ frame: number; scale: number; ease?: PlacementEase }> = [];
  let current = move.fromScale != null && Number.isFinite(move.fromScale) ? clamp(move.fromScale, 1, CAMERA_MOVE_SCALE_MAX) : 1;
  for (const step of steps) {
    const last = scaled[scaled.length - 1];
    if (step.duration <= 0) {
      if (step.at <= 1e-6) scaled.splice(0, scaled.length, { frame: 0, scale: step.scale });
      else if (last && Math.abs(last.frame - step.at) <= 1e-6) {
        last.scale = step.scale;
      } else {
        if (!last) scaled.push({ frame: 0, scale: current, ease: 'hold' });
        else last.ease = 'hold';
        scaled.push({ frame: step.at, scale: step.scale });
      }
    } else {
      if (!last || last.frame < step.at - 1e-6) scaled.push({ frame: step.at, scale: current });
      scaled[scaled.length - 1]!.ease = step.ease;
      scaled.push({ frame: step.at + step.duration, scale: step.scale });
    }
    current = step.scale;
  }
  const beyond = scaled.findIndex((key) => key.frame > clipFrames + 1e-6);
  if (beyond > 0) {
    const previous = scaled[beyond - 1]!;
    const next = scaled[beyond]!;
    const progress = (clipFrames - previous.frame) / Math.max(1e-9, next.frame - previous.frame);
    const scale = previous.scale + (next.scale - previous.scale) * placementEase(previous.ease, progress);
    scaled.splice(beyond, scaled.length - beyond, { frame: clipFrames, scale });
  }
  const out: PlacementKey[] = [];
  for (const key of scaled) {
    const frame = Math.round(key.frame * 1000) / 1000 || 0;
    const entry: PlacementKey = {
      frame,
      crop: zoomedCrop(source, canvas, placement, key.scale, move.anchorX, move.anchorY),
      ...(key.ease && key.ease !== 'linear' ? { ease: key.ease } : {}),
    };
    const previous = out[out.length - 1];
    if (previous && previous.frame === frame) out[out.length - 1] = entry;
    else out.push(entry);
  }
  return out;
}

const sameCrop = (a: PictureRect | undefined, b: PictureRect | undefined) =>
  !!a && !!b && Math.abs(a.x - b.x) <= 2e-3 && Math.abs(a.y - b.y) <= 2e-3 && Math.abs(a.w - b.w) <= 2e-3 && Math.abs(a.h - b.h) <= 2e-3;

export function describeCameraMove(
  keys: readonly PlacementKey[] | undefined,
  placement: ClipPlacement,
  source: PictureSize,
  canvas: PictureSize,
  fps: number,
  clipFrames: number,
): CameraMove | null {
  if (!keys?.length || keys.some((key) => key.box || !key.crop)) return null;
  const ordered = [...keys].sort((a, b) => a.frame - b.frame);
  const base = zoomedCrop(source, canvas, placement, 1);
  const scaleOf = (crop: PictureRect) => base.w / Math.max(1e-6, crop.w);
  let top = ordered[0]!;
  for (const key of ordered) if (scaleOf(key.crop!) > scaleOf(top.crop!)) top = key;
  const tidy = (value: number) => {
    const coarse = Math.round(value * 100) / 100;
    return Math.abs(coarse - value) < 3e-3 ? coarse : Math.round(value * 1000) / 1000;
  };
  const scale = tidy(scaleOf(top.crop!));
  if (scale < CAMERA_MOVE_SCALE_MIN - 1e-3) return null;
  const along = (start: number, size: number, baseStart: number, baseSize: number) => (baseSize - size > 1e-6 ? clamp((start - baseStart) / (baseSize - size), 0, 1) : 0.5);
  const anchorX = tidy(along(top.crop!.x, top.crop!.w, base.x, base.w));
  const anchorY = tidy(along(top.crop!.y, top.crop!.h, base.y, base.h));
  const changing = ordered.findIndex((key, index) => index < ordered.length - 1 && !sameCrop(key.crop, ordered[index + 1]!.crop));
  const atFrame = changing < 0 ? 0 : ordered[changing]!.ease === 'hold' && sameCrop(ordered[changing]!.crop, base) ? ordered[changing + 1]!.frame : ordered[changing]!.frame;
  const last = ordered[ordered.length - 1]!.frame;
  const lengths = [undefined, last - atFrame];
  for (const preset of CAMERA_MOVES.map((entry) => entry.id)) {
    for (const length of lengths) {
      const move: CameraMove = { preset, atFrame, ...(length != null && length > 0 ? { durationFrames: Math.round(length * 1000) / 1000 } : {}), scale, anchorX, anchorY };
      const expected = cameraMoveKeys(placement, source, canvas, fps, clipFrames, move);
      if (expected.length !== ordered.length) continue;
      const same = expected.every((key, index) => {
        const actual = ordered[index]!;
        return Math.abs(key.frame - actual.frame) <= 0.01 && (key.ease ?? 'linear') === (actual.ease ?? 'linear') && sameCrop(key.crop, actual.crop);
      });
      if (same) return move;
    }
  }
  return null;
}
