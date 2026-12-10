import {
  atomicMediaFramingFromTreatment,
  normalizeAtomicMediaFraming,
  sourceDrawRect,
  type AtomicMediaFraming,
  type ShotPreciseFraming,
  type ShotTreatment,
} from './legacy-framing';

export interface PictureRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ClipPlacement {
  box?: PictureRect;
  crop?: PictureRect;
  radius?: number;
}

export interface PictureSize {
  width: number;
  height: number;
}

export interface PictureDrawResult {
  window: PictureRect;
  region: PictureRect;
  radius: number;
}

const MIN_FRACTION = 0.0001;
const SAME_TOLERANCE = 0.0005;
const FULL_RECT: PictureRect = { x: 0, y: 0, w: 1, h: 1 };

const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
const r4 = (value: number) => Math.round(value * 10000) / 10000;
const finite = (value: number | undefined, fallback: number) => (typeof value === 'number' && Number.isFinite(value) ? value : fallback);

export function pictureDraw(source: PictureSize, canvas: PictureSize, placement: ClipPlacement): PictureDrawResult {
  const sw = Math.max(1, finite(source.width, 1));
  const sh = Math.max(1, finite(source.height, 1));
  const cw = Math.max(1, finite(canvas.width, 1));
  const ch = Math.max(1, finite(canvas.height, 1));
  const box = placement.box;
  const crop = placement.crop;
  const wx = box ? finite(box.x, 0) * cw : 0;
  const wy = box ? finite(box.y, 0) * ch : 0;
  const ww = box ? Math.max(1, finite(box.w, 1) * cw) : cw;
  const wh = box ? Math.max(1, finite(box.h, 1) * ch) : ch;
  let rx = crop ? clamp(finite(crop.x, 0) * sw, 0, sw - 1) : 0;
  let ry = crop ? clamp(finite(crop.y, 0) * sh, 0, sh - 1) : 0;
  let rw = crop ? clamp(finite(crop.w, 1) * sw, 1, sw - rx) : sw;
  let rh = crop ? clamp(finite(crop.h, 1) * sh, 1, sh - ry) : sh;
  const target = ww / wh;
  if (rw / rh > target) {
    const w = rh * target;
    rx += (rw - w) / 2;
    rw = w;
  } else {
    const h = rw / target;
    ry += (rh - h) / 2;
    rh = h;
  }
  const radius = Math.max(0, Math.min(finite(placement.radius, 0) * ch, ww / 2, wh / 2));
  return { window: { x: wx, y: wy, w: ww, h: wh }, region: { x: rx, y: ry, w: rw, h: rh }, radius };
}

export const PICTURE_DRAW_FUNCTION = `function(sw0, sh0, cw0, ch0, placement) {
  var clamp = function (v, lo, hi) { return Math.min(hi, Math.max(lo, v)); };
  var finite = function (v, d) { return typeof v === 'number' && isFinite(v) ? v : d; };
  var sw = Math.max(1, finite(sw0, 1)), sh = Math.max(1, finite(sh0, 1)), cw = Math.max(1, finite(cw0, 1)), ch = Math.max(1, finite(ch0, 1));
  var p = placement || {};
  var box = p.box, crop = p.crop;
  var wx = box ? finite(box.x, 0) * cw : 0, wy = box ? finite(box.y, 0) * ch : 0;
  var ww = box ? Math.max(1, finite(box.w, 1) * cw) : cw, wh = box ? Math.max(1, finite(box.h, 1) * ch) : ch;
  var rx = crop ? clamp(finite(crop.x, 0) * sw, 0, sw - 1) : 0, ry = crop ? clamp(finite(crop.y, 0) * sh, 0, sh - 1) : 0;
  var rw = crop ? clamp(finite(crop.w, 1) * sw, 1, sw - rx) : sw, rh = crop ? clamp(finite(crop.h, 1) * sh, 1, sh - ry) : sh;
  var target = ww / wh;
  if (rw / rh > target) { var w = rh * target; rx += (rw - w) / 2; rw = w; }
  else { var h = rw / target; ry += (rh - h) / 2; rh = h; }
  var radius = Math.max(0, Math.min(finite(p.radius, 0) * ch, ww / 2, wh / 2));
  return { window: { x: wx, y: wy, w: ww, h: wh }, region: { x: rx, y: ry, w: rw, h: rh }, radius: radius };
}`;

export function defaultCrop(source: PictureSize, canvas: PictureSize, box?: PictureRect): PictureRect {
  const sw = Math.max(1, source.width);
  const sh = Math.max(1, source.height);
  const bw = Math.max(1e-9, (box ?? FULL_RECT).w * Math.max(1, canvas.width));
  const bh = Math.max(1e-9, (box ?? FULL_RECT).h * Math.max(1, canvas.height));
  const target = bw / bh;
  if (sw / sh > target) {
    const w = (sh * target) / sw;
    return { x: (1 - w) / 2, y: 0, w, h: 1 };
  }
  const h = sw / target / sh;
  return { x: 0, y: (1 - h) / 2, w: 1, h };
}

const sameRect = (a: PictureRect, b: PictureRect) =>
  Math.abs(a.x - b.x) <= SAME_TOLERANCE && Math.abs(a.y - b.y) <= SAME_TOLERANCE && Math.abs(a.w - b.w) <= SAME_TOLERANCE && Math.abs(a.h - b.h) <= SAME_TOLERANCE;

export function isFullBox(box: PictureRect | undefined): boolean {
  return !box || sameRect(box, FULL_RECT);
}

function normalizeSpan(start: number, size: number): [number, number] {
  const lo = r4(clamp(start, 0, 1 - MIN_FRACTION));
  const hi = r4(clamp(start + size, lo + MIN_FRACTION, 1));
  const span = Math.max(MIN_FRACTION, r4(hi - lo));
  return [Math.min(lo, r4(1 - span)), span];
}

function normalizeRect(rect: PictureRect | undefined): PictureRect | undefined {
  if (!rect || ![rect.x, rect.y, rect.w, rect.h].every((value) => typeof value === 'number' && Number.isFinite(value))) return undefined;
  const [x, w] = normalizeSpan(rect.x, rect.w);
  const [y, h] = normalizeSpan(rect.y, rect.h);
  return { x, y, w, h };
}

export function normalizePlacement(placement: ClipPlacement, source?: PictureSize, canvas?: PictureSize): ClipPlacement {
  const out: ClipPlacement = {};
  const box = normalizeRect(placement.box);
  if (box && !isFullBox(box)) out.box = box;
  const crop = normalizeRect(placement.crop);
  if (crop && !(source && canvas && sameRect(crop, defaultCrop(source, canvas, out.box)))) out.crop = crop;
  const radius = typeof placement.radius === 'number' && Number.isFinite(placement.radius) ? r4(Math.max(0, placement.radius)) : 0;
  if (radius > 0) out.radius = radius;
  return out;
}

export type PlacementEase = 'linear' | 'in' | 'out' | 'in-out' | 'hold';
export const PLACEMENT_EASES: readonly PlacementEase[] = ['linear', 'in', 'out', 'in-out', 'hold'];

export interface PlacementKey {
  frame: number;
  box?: PictureRect;
  crop?: PictureRect;
  ease?: PlacementEase;
}

export interface PlacementKeyed extends ClipPlacement {
  keyframes?: { placement?: readonly PlacementKey[] };
}

export function placementEase(ease: PlacementEase | undefined, progress: number): number {
  const t = clamp(progress, 0, 1);
  if (ease === 'hold') return 0;
  if (ease === 'in') return t * t * t;
  if (ease === 'out') return 1 - (1 - t) ** 3;
  if (ease === 'in-out') return t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
  return t;
}

const mixBox = (a: PictureRect, b: PictureRect, e: number): PictureRect => ({
  x: a.x + (b.x - a.x) * e,
  y: a.y + (b.y - a.y) * e,
  w: a.w + (b.w - a.w) * e,
  h: a.h + (b.h - a.h) * e,
});

function zoomSpan(start0: number, size0: number, start1: number, size1: number, e: number): [number, number] {
  if (Math.abs(size1 - size0) < 1e-9 || !(size0 > 0 && size1 > 0)) return [start0 + (start1 - start0) * e, size0 + (size1 - size0) * e];
  const size = 1 / (1 / size0 + (1 / size1 - 1 / size0) * e);
  return [start0 + (start1 - start0) * ((size - size0) / (size1 - size0)), size];
}

const mixCrop = (a: PictureRect, b: PictureRect, e: number): PictureRect => {
  const [x, w] = zoomSpan(a.x, a.w, b.x, b.w, e);
  const [y, h] = zoomSpan(a.y, a.h, b.y, b.h, e);
  return { x, y, w, h };
};

function keyedValue(keys: readonly PlacementKey[], pick: 'box' | 'crop', frame: number, mix: (a: PictureRect, b: PictureRect, e: number) => PictureRect): PictureRect | undefined {
  let previous: PlacementKey | undefined;
  for (const key of keys) {
    const value = key[pick];
    if (!value) continue;
    if (frame < key.frame) {
      if (!previous) return value;
      if (previous.ease === 'hold') return previous[pick];
      const span = key.frame - previous.frame;
      return mix(previous[pick]!, value, placementEase(previous.ease, span > 0 ? (frame - previous.frame) / span : 1));
    }
    previous = key;
  }
  return previous?.[pick];
}

export function placementAtKeys(base: ClipPlacement, keys: readonly PlacementKey[] | undefined, frame: number): ClipPlacement {
  if (!keys?.length) return base;
  const ordered = keys.every((key, index) => index === 0 || keys[index - 1]!.frame <= key.frame) ? keys : [...keys].sort((a, b) => a.frame - b.frame);
  const box = keyedValue(ordered, 'box', frame, mixBox) ?? base.box;
  const crop = keyedValue(ordered, 'crop', frame, mixCrop) ?? base.crop;
  return { ...(box ? { box } : {}), ...(crop ? { crop } : {}), ...(base.radius ? { radius: base.radius } : {}) };
}

export function placementAt(clip: PlacementKeyed, frame: number): ClipPlacement {
  const base: ClipPlacement = {
    ...(clip.box ? { box: clip.box } : {}),
    ...(clip.crop ? { crop: clip.crop } : {}),
    ...(clip.radius ? { radius: clip.radius } : {}),
  };
  return placementAtKeys(base, clip.keyframes?.placement, frame);
}

export const PLACEMENT_AT_FUNCTION = `function(base, keys, frame) {
  base = base || {};
  if (!keys || !keys.length) return base;
  var clamp = function (v, lo, hi) { return Math.min(hi, Math.max(lo, v)); };
  var ease = function (name, p) {
    var t = clamp(p, 0, 1);
    if (name === 'hold') return 0;
    if (name === 'in') return t * t * t;
    if (name === 'out') return 1 - Math.pow(1 - t, 3);
    if (name === 'in-out') return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    return t;
  };
  var mixBox = function (a, b, e) { return { x: a.x + (b.x - a.x) * e, y: a.y + (b.y - a.y) * e, w: a.w + (b.w - a.w) * e, h: a.h + (b.h - a.h) * e }; };
  var span = function (s0, z0, s1, z1, e) {
    if (Math.abs(z1 - z0) < 1e-9 || !(z0 > 0 && z1 > 0)) return [s0 + (s1 - s0) * e, z0 + (z1 - z0) * e];
    var z = 1 / (1 / z0 + (1 / z1 - 1 / z0) * e);
    return [s0 + (s1 - s0) * ((z - z0) / (z1 - z0)), z];
  };
  var mixCrop = function (a, b, e) { var h = span(a.x, a.w, b.x, b.w, e), v = span(a.y, a.h, b.y, b.h, e); return { x: h[0], y: v[0], w: h[1], h: v[1] }; };
  var ordered = keys;
  for (var o = 1; o < keys.length; o++) if (keys[o - 1].frame > keys[o].frame) { ordered = keys.slice().sort(function (a, b) { return a.frame - b.frame; }); break; }
  var keyed = function (pick, mix) {
    var previous = null;
    for (var i = 0; i < ordered.length; i++) {
      var key = ordered[i], value = key[pick];
      if (!value) continue;
      if (frame < key.frame) {
        if (!previous) return value;
        if (previous.ease === 'hold') return previous[pick];
        var gap = key.frame - previous.frame;
        return mix(previous[pick], value, ease(previous.ease, gap > 0 ? (frame - previous.frame) / gap : 1));
      }
      previous = key;
    }
    return previous ? previous[pick] : undefined;
  };
  var box = keyed('box', mixBox) || base.box;
  var crop = keyed('crop', mixCrop) || base.crop;
  var out = {};
  if (box) out.box = box;
  if (crop) out.crop = crop;
  if (base.radius) out.radius = base.radius;
  return out;
}`;

const KEY_FRAME_TOLERANCE = 1e-3;
const r3f = (value: number) => Math.round(value * 1000) / 1000;

function keyBox(rect: PictureRect | undefined): PictureRect | undefined {
  if (!rect || ![rect.x, rect.y, rect.w, rect.h].every((value) => typeof value === 'number' && Number.isFinite(value)) || !(rect.w > 0 && rect.h > 0)) return undefined;
  return { x: r4(rect.x), y: r4(rect.y), w: Math.max(MIN_FRACTION, r4(rect.w)), h: Math.max(MIN_FRACTION, r4(rect.h)) };
}

export function normalizePlacementKeys(keys: readonly PlacementKey[] | undefined, clipFrames: number): PlacementKey[] {
  const out: PlacementKey[] = [];
  const limit = Number.isFinite(clipFrames) ? Math.max(0, clipFrames) : 0;
  const finiteKeys = (keys ?? []).filter((key) => key && typeof key.frame === 'number' && Number.isFinite(key.frame));
  for (const key of finiteKeys.sort((a, b) => a.frame - b.frame)) {
    const box = keyBox(key.box);
    const crop = normalizeRect(key.crop);
    if (!box && !crop) continue;
    const frame = r3f(clamp(key.frame, 0, limit)) || 0;
    const ease = key.ease && key.ease !== 'linear' && PLACEMENT_EASES.includes(key.ease) ? key.ease : undefined;
    const previous = out[out.length - 1];
    if (previous && Math.abs(previous.frame - frame) <= KEY_FRAME_TOLERANCE && previous.ease === ease) {
      if (box) previous.box = box;
      if (crop) previous.crop = crop;
      continue;
    }
    out.push({ frame, ...(box ? { box } : {}), ...(crop ? { crop } : {}), ...(ease ? { ease } : {}) });
  }
  return out;
}

export function withPlacementKey(keys: readonly PlacementKey[] | undefined, key: PlacementKey): PlacementKey[] {
  const list = [...(keys ?? [])];
  const index = list.findIndex((candidate) => Math.abs(candidate.frame - key.frame) <= 0.5);
  if (index < 0) return [...list, key].sort((a, b) => a.frame - b.frame);
  const current = list[index]!;
  list[index] = {
    ...current,
    ...(key.box ? { box: key.box } : {}),
    ...(key.crop ? { crop: key.crop } : {}),
    ...(key.ease ? { ease: key.ease } : {}),
  };
  return list.sort((a, b) => a.frame - b.frame);
}

export function placementKeysInSpan(clip: PlacementKeyed, fromFrame: number, toFrame: number): PlacementKey[] | undefined {
  const keys = clip.keyframes?.placement;
  if (!keys?.length || !Number.isFinite(fromFrame) || !Number.isFinite(toFrame)) return undefined;
  const base: ClipPlacement = { ...(clip.box ? { box: clip.box } : {}), ...(clip.crop ? { crop: clip.crop } : {}) };
  const ordered = keys.filter((key) => key && typeof key.frame === 'number' && Number.isFinite(key.frame)).sort((a, b) => a.frame - b.frame);
  if (!ordered.length) return undefined;
  const edge = (frame: number, eased: boolean): PlacementKey | null => {
    const at = placementAtKeys(base, ordered, frame);
    const box = ordered.some((key) => key.box) ? at.box : undefined;
    const crop = ordered.some((key) => key.crop) ? at.crop : undefined;
    if (!box && !crop) return null;
    const ease = eased ? [...ordered].reverse().find((key) => key.frame <= frame + KEY_FRAME_TOLERANCE)?.ease : undefined;
    return { frame, ...(box ? { box } : {}), ...(crop ? { crop } : {}), ...(ease ? { ease } : {}) };
  };
  const inside = ordered.filter((key) => key.frame > fromFrame + KEY_FRAME_TOLERANCE && key.frame < toFrame - KEY_FRAME_TOLERANCE);
  const first = ordered[0]!.frame;
  const last = ordered[ordered.length - 1]!.frame;
  const start = fromFrame >= first - KEY_FRAME_TOLERANCE ? edge(fromFrame, true) : null;
  const end = toFrame <= last + KEY_FRAME_TOLERANCE ? edge(toFrame, false) : null;
  const span = [...(start ? [start] : []), ...inside, ...(end ? [end] : [])].map((key) => ({ ...key, frame: key.frame - fromFrame }));
  const kept = normalizePlacementKeys(span, toFrame - fromFrame);
  if (!kept.length) return undefined;
  const still = kept.every((key) => JSON.stringify([key.box, key.crop]) === JSON.stringify([kept[0]!.box, kept[0]!.crop]));
  if (!still) return kept;
  const { ease: _ease, ...only } = kept[0]!;
  return [{ ...only, frame: 0 }];
}

export function fullPlacement(): ClipPlacement {
  return {};
}

export function zoomedPlacement(source: PictureSize, canvas: PictureSize, options: { scale: number; anchorX?: number; anchorY?: number }): ClipPlacement {
  const scale = clamp(finite(options.scale, 1), 1, 4);
  const ax = clamp(finite(options.anchorX, 0.5), 0, 1);
  const ay = clamp(finite(options.anchorY, 0.5), 0, 1);
  const base = defaultCrop(source, canvas);
  const w = base.w / scale;
  const h = base.h / scale;
  const crop = { x: clamp(base.x + ax * (base.w - w), 0, 1 - w), y: clamp(base.y + ay * (base.h - h), 0, 1 - h), w, h };
  return normalizePlacement({ crop }, source, canvas);
}

export function fittedPlacement(
  source: PictureSize,
  canvas: PictureSize,
  options: { fit: 'contain' | 'cover'; area?: PictureRect; anchorX?: number; anchorY?: number },
): ClipPlacement {
  const sw = Math.max(1, source.width);
  const sh = Math.max(1, source.height);
  const cw = Math.max(1, canvas.width);
  const ch = Math.max(1, canvas.height);
  const area = options.area ?? FULL_RECT;
  const ax = clamp(finite(options.anchorX, 0.5), 0, 1);
  const ay = clamp(finite(options.anchorY, 0.5), 0, 1);
  const aw = Math.max(1e-9, area.w * cw);
  const ah = Math.max(1e-9, area.h * ch);
  if (options.fit === 'cover') {
    const k = Math.max(aw / sw, ah / sh);
    const vw = aw / k;
    const vh = ah / k;
    const crop = { x: clamp(ax * sw - vw / 2, 0, sw - vw) / sw, y: clamp(ay * sh - vh / 2, 0, sh - vh) / sh, w: vw / sw, h: vh / sh };
    return normalizePlacement({ box: area, crop }, source, canvas);
  }
  const k = Math.min(aw / sw, ah / sh);
  const pw = sw * k;
  const ph = sh * k;
  const box = { x: (area.x * cw + (aw - pw) * ax) / cw, y: (area.y * ch + (ah - ph) * ay) / ch, w: pw / cw, h: ph / ch };
  return normalizePlacement({ box }, source, canvas);
}

export type CornerPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

export function cornerPlacement(
  source: PictureSize,
  canvas: PictureSize,
  options: { position: CornerPosition; width: number; margin?: number; aspect?: number; radius?: number },
): ClipPlacement {
  const cw = Math.max(1, canvas.width);
  const ch = Math.max(1, canvas.height);
  const margin = clamp(finite(options.margin, 0.02), 0, 0.25);
  const aspect = Math.max(1e-6, finite(options.aspect, Math.max(1, source.width) / Math.max(1, source.height)));
  let w = clamp(finite(options.width, 0.35), 0.01, 1 - 2 * margin);
  let h = (w * cw) / aspect / ch;
  if (h > 1 - 2 * margin) {
    h = 1 - 2 * margin;
    w = (h * ch * aspect) / cw;
  }
  const left = options.position.endsWith('left');
  const top = options.position.startsWith('top');
  const box = { x: left ? margin : 1 - margin - w, y: top ? margin : 1 - margin - h, w, h };
  return normalizePlacement({ box, ...(options.radius != null ? { radius: options.radius } : {}) }, source, canvas);
}

export type HalfSide = 'left' | 'right' | 'top' | 'bottom';

export function halfPlacement(source: PictureSize, canvas: PictureSize, options: { side: HalfSide; size?: number; focus?: number }): ClipPlacement {
  const size = clamp(finite(options.size, 0.5), 0.3, 0.7);
  const focus = clamp(finite(options.focus, 0.5), 0, 1);
  const box: PictureRect =
    options.side === 'left' ? { x: 0, y: 0, w: size, h: 1 }
      : options.side === 'right' ? { x: 1 - size, y: 0, w: size, h: 1 }
        : options.side === 'top' ? { x: 0, y: 0, w: 1, h: size }
          : { x: 0, y: 1 - size, w: 1, h: size };
  const crop = defaultCrop(source, canvas, box);
  if (options.side === 'left') crop.x = focus * (1 - crop.w);
  else if (options.side === 'right') crop.x = (1 - focus) * (1 - crop.w);
  else if (options.side === 'top') crop.y = focus * (1 - crop.h);
  else crop.y = (1 - focus) * (1 - crop.h);
  return normalizePlacement({ box, crop }, source, canvas);
}

export type PlacementDescription =
  | { kind: 'full' }
  | { kind: 'zoom'; scale: number; anchorX: number; anchorY: number }
  | { kind: 'corner'; position: CornerPosition; width: number }
  | { kind: 'half'; side: HalfSide; size: number }
  | { kind: 'custom' };

const DESCRIBE_TOLERANCE = 0.01;
const near = (a: number, b: number) => Math.abs(a - b) <= DESCRIBE_TOLERANCE;
const r3 = (value: number) => Math.round(value * 1000) / 1000;

export function describePlacement(placement: ClipPlacement, source?: PictureSize, canvas?: PictureSize): PlacementDescription {
  const { box, crop } = placement;
  if (isFullBox(box)) {
    if (!crop) return { kind: 'full' };
    const base = source && canvas ? defaultCrop(source, canvas) : FULL_RECT;
    const scale = base.w / Math.max(MIN_FRACTION, crop.w);
    if (Math.abs(scale - base.h / Math.max(MIN_FRACTION, crop.h)) > DESCRIBE_TOLERANCE * scale || scale < 1 - DESCRIBE_TOLERANCE || scale > 4 + DESCRIBE_TOLERANCE) return { kind: 'custom' };
    if (near(scale, 1) && near(crop.x, base.x) && near(crop.y, base.y)) return { kind: 'full' };
    const along = (start: number, span: number, baseStart: number, baseSpan: number) => (baseSpan - span > 1e-6 ? clamp((start - baseStart) / (baseSpan - span), 0, 1) : 0.5);
    return { kind: 'zoom', scale: r3(scale), anchorX: r3(along(crop.x, crop.w, base.x, base.w)), anchorY: r3(along(crop.y, crop.h, base.y, base.h)) };
  }
  const b = box!;
  const right = b.x + b.w;
  const bottom = b.y + b.h;
  if (near(b.y, 0) && near(bottom, 1) && (near(b.x, 0) !== near(right, 1)) && b.w >= 0.3 - DESCRIBE_TOLERANCE && b.w <= 0.7 + DESCRIBE_TOLERANCE) {
    return { kind: 'half', side: near(b.x, 0) ? 'left' : 'right', size: r3(b.w) };
  }
  if (near(b.x, 0) && near(right, 1) && (near(b.y, 0) !== near(bottom, 1)) && b.h >= 0.3 - DESCRIBE_TOLERANCE && b.h <= 0.7 + DESCRIBE_TOLERANCE) {
    return { kind: 'half', side: near(b.y, 0) ? 'top' : 'bottom', size: r3(b.h) };
  }
  if (crop && !(source && canvas && sameRect(crop, defaultCrop(source, canvas, b)))) return { kind: 'custom' };
  const left = b.x + b.w / 2 < 0.5;
  const top = b.y + b.h / 2 < 0.5;
  const marginX = left ? b.x : 1 - right;
  const marginY = top ? b.y : 1 - bottom;
  if (marginX < -DESCRIBE_TOLERANCE || marginX > 0.25 || !near(marginX, marginY) || b.w >= 1 - DESCRIBE_TOLERANCE || b.h >= 1 - DESCRIBE_TOLERANCE) return { kind: 'custom' };
  return { kind: 'corner', position: `${top ? 'top' : 'bottom'}-${left ? 'left' : 'right'}`, width: r3(b.w) };
}

const VACANCY_CAPTION_FLOOR = 0.84;
const VACANCY_MIN = 0.2;

export function vacancyBox(box: PictureRect | undefined): PictureRect | null {
  if (isFullBox(box)) return null;
  const b = box!;
  const right = b.x + b.w;
  const bottom = b.y + b.h;
  const strips: PictureRect[] = [
    { x: 0.04, y: 0.06, w: Math.min(b.x, 1) - 0.08, h: 0.88 },
    { x: Math.max(0.04, right + 0.04), y: 0.06, w: 0.96 - Math.max(0.04, right + 0.04), h: 0.88 },
    { x: 0.06, y: 0.06, w: 0.88, h: Math.min(b.y, 1) - 0.08 },
    { x: 0.06, y: Math.max(0.04, bottom + 0.04), w: 0.88, h: 0.96 - Math.max(0.04, bottom + 0.04) },
  ].map((strip) => ({ ...strip, h: Math.min(strip.h, VACANCY_CAPTION_FLOOR - strip.y) }));
  const best = strips
    .filter((strip) => strip.w >= VACANCY_MIN && strip.h >= VACANCY_MIN)
    .sort((left, right) => right.w * right.h - left.w * left.h)[0];
  return best ? { x: r4(best.x), y: r4(best.y), w: r4(best.w), h: r4(best.h) } : null;
}

export interface LegacyPlacementInput {
  kind: 'narrative' | 'media';
  source: PictureSize;
  canvas: PictureSize;
  box?: PictureRect;
  fit?: 'contain' | 'cover';
  anchorX?: number;
  anchorY?: number;
  mediaFraming?: AtomicMediaFraming;
  treatment?: ShotTreatment;
  treatSize?: number;
  treatCrop?: number;
  preciseFraming?: ShotPreciseFraming;
}

function objectFitRect(sw: number, sh: number, ew: number, eh: number, fit: 'contain' | 'cover', anchorX: number, anchorY: number): PictureRect {
  const k = fit === 'cover' ? Math.max(ew / sw, eh / sh) : Math.min(ew / sw, eh / sh);
  const w = sw * k;
  const h = sh * k;
  const place = (frame: number, content: number, anchor: number) =>
    fit === 'cover' && content - frame >= 0.5 ? Math.min(0, Math.max(frame - content, frame / 2 - anchor * content)) : (frame - content) * anchor;
  return { x: place(ew, w, anchorX), y: place(eh, h, anchorY), w, h };
}

function intersect(a: PictureRect, b: PictureRect): PictureRect {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  return { x, y, w: Math.min(a.x + a.w, b.x + b.w) - x, h: Math.min(a.y + a.h, b.y + b.h) - y };
}

export function legacyPlacement(input: LegacyPlacementInput): ClipPlacement {
  const sw = Math.max(1, input.source.width);
  const sh = Math.max(1, input.source.height);
  const cw = Math.max(1, input.canvas.width);
  const ch = Math.max(1, input.canvas.height);
  const element = input.box ? { x: input.box.x * cw, y: input.box.y * ch, w: input.box.w * cw, h: input.box.h * ch } : { x: 0, y: 0, w: cw, h: ch };
  const framing = input.mediaFraming
    ? normalizeAtomicMediaFraming(input.mediaFraming)
    : input.kind === 'narrative'
      ? atomicMediaFramingFromTreatment(input.treatment ?? 'full', input.treatSize, input.treatCrop, input.preciseFraming)
      : normalizeAtomicMediaFraming(undefined);
  let picture: PictureRect;
  if (input.kind === 'narrative') {
    const drawn = sourceDrawRect(sw, sh, element.w, element.h, input.preciseFraming);
    picture = { x: drawn.x, y: drawn.y, w: drawn.width, h: drawn.height };
  } else {
    picture = objectFitRect(sw, sh, element.w, element.h, input.fit ?? 'contain', clamp(finite(input.anchorX, 0.5), 0, 1), clamp(finite(input.anchorY, 0.5), 0, 1));
  }
  const { crop: inset, transform } = framing;
  const inner = { x: inset.left * element.w, y: inset.top * element.h, w: element.w * (1 - inset.left - inset.right), h: element.h * (1 - inset.top - inset.bottom) };
  const visibleLocal = intersect(inner, picture);
  const s = transform.scale;
  const cx = element.w / 2;
  const cy = element.h / 2;
  const tx = element.x + cx + transform.offsetX * element.w;
  const ty = element.y + cy + transform.offsetY * element.h;
  const apply = (rect: PictureRect): PictureRect => ({ x: tx + s * (rect.x - cx), y: ty + s * (rect.y - cy), w: s * rect.w, h: s * rect.h });
  const drawn = apply(picture);
  const visible = visibleLocal.w > 0 && visibleLocal.h > 0 ? intersect(apply(visibleLocal), { x: 0, y: 0, w: cw, h: ch }) : { x: 0, y: 0, w: 0, h: 0 };
  if (!(visible.w > 1e-9 && visible.h > 1e-9)) {
    return normalizePlacement({ box: { x: tx / cw - MIN_FRACTION / 2, y: ty / ch - MIN_FRACTION / 2, w: MIN_FRACTION, h: MIN_FRACTION } }, input.source, input.canvas);
  }
  const box = { x: visible.x / cw, y: visible.y / ch, w: visible.w / cw, h: visible.h / ch };
  const crop = { x: (visible.x - drawn.x) / drawn.w, y: (visible.y - drawn.y) / drawn.h, w: visible.w / drawn.w, h: visible.h / drawn.h };
  return normalizePlacement({ box, crop, radius: (framing.rounding * s) / ch }, input.source, input.canvas);
}
