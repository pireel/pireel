import { pictureDraw, type ClipPlacement, type PictureDrawResult, type PictureSize } from '@pireel/studio-engine/placement';

export interface MediaCanvasBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PictureCanvasGeometry {
  draw: PictureDrawResult;
  source: PictureSize;
  canvas: PictureSize;
}

const clean = (value: number) => {
  const rounded = Math.round(value * 10000) / 10000;
  return rounded === 0 ? 0 : rounded;
};
const snap = (value: number, targets: readonly number[], threshold: number) => {
  if (!(threshold > 0)) return value;
  const target = targets.find((candidate) => Math.abs(candidate - value) <= threshold);
  return target ?? value;
};

export const FULL_MEDIA_CANVAS_BOX: MediaCanvasBox = { x: 0, y: 0, w: 1, h: 1 };

export function resolveBufferedMediaSelection<T extends { clipId: string }>({
  live,
  displayed,
  activeCanvas,
  liveCanvas,
}: {
  live: T | null;
  displayed: T | null;
  activeCanvas: { width: number; height: number };
  liveCanvas: { width: number; height: number };
}): { selection: T | null; settled: boolean } {
  const settled = activeCanvas.width === liveCanvas.width && activeCanvas.height === liveCanvas.height;
  if (settled) return { selection: live, settled: true };
  return {
    selection: live && displayed?.clipId === live.clipId ? displayed : null,
    settled: false,
  };
}

export function pictureCanvasGeometry(
  sourceWidth: number | undefined,
  sourceHeight: number | undefined,
  canvas: PictureSize,
  placement: ClipPlacement,
): PictureCanvasGeometry {
  const sized = !!sourceWidth && !!sourceHeight && sourceWidth > 0 && sourceHeight > 0;
  const source = sized ? { width: sourceWidth, height: sourceHeight } : { width: canvas.width, height: canvas.height };
  return { draw: pictureDraw(source, canvas, placement), source, canvas };
}

export function pictureWindowBox(geometry: PictureCanvasGeometry): MediaCanvasBox {
  const { window } = geometry.draw;
  const cw = Math.max(1, geometry.canvas.width);
  const ch = Math.max(1, geometry.canvas.height);
  return { x: clean(window.x / cw), y: clean(window.y / ch), w: clean(window.w / cw), h: clean(window.h / ch) };
}

export function moveMediaCanvasBox(
  box: MediaCanvasBox,
  dx: number,
  dy: number,
  snapX = 0,
  snapY = 0,
): MediaCanvasBox {
  let x = box.x + dx;
  let y = box.y + dy;
  const snappedLeft = snap(x, [0], snapX);
  const snappedRight = snap(x + box.w, [1], snapX);
  const snappedCenterX = snap(x + box.w / 2, [0.5], snapX);
  if (snappedLeft !== x) x = snappedLeft;
  else if (snappedRight !== x + box.w) x = snappedRight - box.w;
  else if (snappedCenterX !== x + box.w / 2) x = snappedCenterX - box.w / 2;
  const snappedTop = snap(y, [0], snapY);
  const snappedBottom = snap(y + box.h, [1], snapY);
  const snappedCenterY = snap(y + box.h / 2, [0.5], snapY);
  if (snappedTop !== y) y = snappedTop;
  else if (snappedBottom !== y + box.h) y = snappedBottom - box.h;
  else if (snappedCenterY !== y + box.h / 2) y = snappedCenterY - box.h / 2;
  return {
    x: clean(x),
    y: clean(y),
    w: box.w,
    h: box.h,
  };
}

export function scaleMediaCanvasBox(
  box: MediaCanvasBox,
  dx: number,
  dy: number,
  directionX: -1 | 1,
  directionY: -1 | 1,
  minWidth = 0.06,
  minHeight = 0.06,
  stageAspect = 1,
): MediaCanvasBox {
  const wPx = box.w * stageAspect;
  const dxPx = dx * directionX * stageAspect;
  const requested = 1 + (dxPx * wPx + dy * directionY * box.h) / (wPx * wPx + box.h * box.h);
  const minFactor = Math.max(minWidth / box.w, minHeight / box.h, 0.01);
  const factor = Math.max(requested, minFactor);
  const w = box.w * factor;
  const h = box.h * factor;
  return {
    x: clean(directionX > 0 ? box.x : box.x + box.w - w),
    y: clean(directionY > 0 ? box.y : box.y + box.h - h),
    w: clean(w),
    h: clean(h),
  };
}

export function resizeMediaCanvasBox(
  box: MediaCanvasBox,
  delta: number,
  side: 'l' | 'r' | 't' | 'b',
  minWidth = 0.06,
  minHeight = 0.06,
): MediaCanvasBox {
  const next = { ...box };
  if (side === 'r') next.w = Math.max(minWidth, box.w + delta);
  else if (side === 'l') {
    next.w = Math.max(minWidth, box.w - delta);
    next.x = box.x + box.w - next.w;
  } else if (side === 'b') next.h = Math.max(minHeight, box.h + delta);
  else {
    next.h = Math.max(minHeight, box.h - delta);
    next.y = box.y + box.h - next.h;
  }
  return { x: clean(next.x), y: clean(next.y), w: clean(next.w), h: clean(next.h) };
}

export function pictureRegionCanvasBox(geometry: PictureCanvasGeometry, region: MediaCanvasBox): MediaCanvasBox {
  const { window, region: shown } = geometry.draw;
  const kx = window.w / Math.max(1e-9, shown.w);
  const ky = window.h / Math.max(1e-9, shown.h);
  const cw = Math.max(1, geometry.canvas.width);
  const ch = Math.max(1, geometry.canvas.height);
  const sw = Math.max(1, geometry.source.width);
  const sh = Math.max(1, geometry.source.height);
  return {
    x: clean((window.x + (region.x * sw - shown.x) * kx) / cw),
    y: clean((window.y + (region.y * sh - shown.y) * ky) / ch),
    w: clean((region.w * sw * kx) / cw),
    h: clean((region.h * sh * ky) / ch),
  };
}

export function canvasBoxPictureRegion(geometry: PictureCanvasGeometry, box: MediaCanvasBox): MediaCanvasBox {
  const { window, region: shown } = geometry.draw;
  const kx = window.w / Math.max(1e-9, shown.w);
  const ky = window.h / Math.max(1e-9, shown.h);
  const cw = Math.max(1, geometry.canvas.width);
  const ch = Math.max(1, geometry.canvas.height);
  const sw = Math.max(1, geometry.source.width);
  const sh = Math.max(1, geometry.source.height);
  return {
    x: clean((shown.x + (box.x * cw - window.x) / kx) / sw),
    y: clean((shown.y + (box.y * ch - window.y) / ky) / sh),
    w: clean((box.w * cw) / kx / sw),
    h: clean((box.h * ch) / ky / sh),
  };
}

export function canvasBoxPlacement(geometry: PictureCanvasGeometry, placement: ClipPlacement, box: MediaCanvasBox): { box: MediaCanvasBox; crop?: MediaCanvasBox } {
  const { source, canvas } = geometry;
  const cw = Math.max(1, canvas.width);
  const ch = Math.max(1, canvas.height);
  const draw = pictureDraw(source, canvas, { ...placement, box });
  const { window, region } = draw;
  const x = Math.max(0, window.x);
  const y = Math.max(0, window.y);
  const right = Math.min(cw, window.x + window.w);
  const bottom = Math.min(ch, window.y + window.h);
  const inside = x - window.x < 0.5 && y - window.y < 0.5 && window.x + window.w - right < 0.5 && window.y + window.h - bottom < 0.5;
  if (inside || right - x < 1 || bottom - y < 1) return { box };
  const kx = window.w / Math.max(1e-9, region.w);
  const ky = window.h / Math.max(1e-9, region.h);
  const sw = Math.max(1, source.width);
  const sh = Math.max(1, source.height);
  return {
    box: { x: clean(x / cw), y: clean(y / ch), w: clean((right - x) / cw), h: clean((bottom - y) / ch) },
    crop: {
      x: clean((region.x + (x - window.x) / kx) / sw),
      y: clean((region.y + (y - window.y) / ky) / sh),
      w: clean((right - x) / kx / sw),
      h: clean((bottom - y) / ky / sh),
    },
  };
}
