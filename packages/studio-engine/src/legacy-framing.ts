export type ShotTreatment =
  | 'full'
  | 'punch-in'
  | 'corner-tl'
  | 'corner-tr'
  | 'corner-bl'
  | 'corner-br'
  | 'split-l'
  | 'split-r'
  | 'split-t'
  | 'split-b';

export interface ShotPreciseFraming {
  scale: number;
  anchorX: number;
  anchorY: number;
  coordinateSpace?: 'source-normalized';
}

export interface AtomicMediaFraming {
  transform: { scale: number; offsetX: number; offsetY: number };
  crop: { top: number; right: number; bottom: number; left: number };
  rounding: number;
}

interface LegacyFramingVars {
  scale: number;
  xPercent: number;
  yPercent: number;
  borderRadius: number;
  clipPath: string;
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const r4 = (value: number) => Math.round(value * 10000) / 10000;

const TREAT_SIZE_DEFAULT: Record<ShotTreatment, number> = {
  full: 0,
  'punch-in': 18,
  'corner-tl': 35,
  'corner-tr': 35,
  'corner-bl': 35,
  'corner-br': 35,
  'split-l': 50,
  'split-r': 50,
  'split-t': 50,
  'split-b': 50,
};

function treatmentScale(tr: ShotTreatment, size?: number): number {
  const v = Math.max(0, Math.min(100, size ?? TREAT_SIZE_DEFAULT[tr] ?? 0)) / 100;
  if (tr === 'punch-in') return 1.05 + v * 0.95;
  if (tr.startsWith('corner-')) return 0.2 + v * 0.4;
  if (tr.startsWith('split-')) return 0.3 + v * 0.4;
  return 1;
}

function legacyShotTransformVars(tr: ShotTreatment, size?: number, crop?: number, precise?: ShotPreciseFraming): LegacyFramingVars {
  const s = treatmentScale(tr, size);
  const r3 = (x: number) => Math.round(x * 1000) / 1000;
  const NONE = 'inset(0% 0% 0% 0%)';
  if (precise?.coordinateSpace === 'source-normalized' && (tr === 'full' || tr === 'punch-in')) {
    return { scale: 1, xPercent: 0, yPercent: 0, borderRadius: 0, clipPath: NONE };
  }
  if (precise && (tr === 'full' || tr === 'punch-in')) {
    const ps = clamp(precise.scale, 1, 4);
    const maxShift = ((ps - 1) / 2) * 100;
    const xPercent = clamp((0.5 - clamp(precise.anchorX, 0, 1)) * ps * 100, -maxShift, maxShift);
    const yPercent = clamp((0.5 - clamp(precise.anchorY, 0, 1)) * ps * 100, -maxShift, maxShift);
    return { scale: r3(ps), xPercent: r3(xPercent), yPercent: r3(yPercent), borderRadius: 0, clipPath: NONE };
  }
  const corner = r3(((1 - s) / 2 - 0.02) * 100);
  const gap = 1 - s;
  const o = Math.min(1, Math.max(0, (typeof crop === 'number' ? crop : 50) / 100));
  const near = r3(-o * gap * 100);
  const far = r3((1 - o) * gap * 100);
  const cutNear = r3(o * gap * 100);
  const cutFar = r3((1 - o) * gap * 100);
  switch (tr) {
    case 'punch-in':
      return { scale: r3(s), xPercent: 0, yPercent: 0, borderRadius: 0, clipPath: NONE };
    case 'corner-br':
      return { scale: r3(s), xPercent: corner, yPercent: corner, borderRadius: 54, clipPath: NONE };
    case 'corner-tl':
      return { scale: r3(s), xPercent: -corner, yPercent: -corner, borderRadius: 54, clipPath: NONE };
    case 'corner-tr':
      return { scale: r3(s), xPercent: corner, yPercent: -corner, borderRadius: 54, clipPath: NONE };
    case 'corner-bl':
      return { scale: r3(s), xPercent: -corner, yPercent: corner, borderRadius: 54, clipPath: NONE };
    case 'split-l':
      return { scale: 1, xPercent: near, yPercent: 0, borderRadius: 0, clipPath: `inset(0% ${cutFar}% 0% ${cutNear}%)` };
    case 'split-r':
      return { scale: 1, xPercent: far, yPercent: 0, borderRadius: 0, clipPath: `inset(0% ${cutFar}% 0% ${cutNear}%)` };
    case 'split-t':
      return { scale: 1, xPercent: 0, yPercent: near, borderRadius: 0, clipPath: `inset(${cutNear}% 0% ${cutFar}% 0%)` };
    case 'split-b':
      return { scale: 1, xPercent: 0, yPercent: far, borderRadius: 0, clipPath: `inset(${cutNear}% 0% ${cutFar}% 0%)` };
    default:
      return { scale: 1, xPercent: 0, yPercent: 0, borderRadius: 0, clipPath: NONE };
  }
}

const IDENTITY: AtomicMediaFraming = {
  transform: { scale: 1, offsetX: 0, offsetY: 0 },
  crop: { top: 0, right: 0, bottom: 0, left: 0 },
  rounding: 0,
};

export function normalizeAtomicMediaFraming(framing: Partial<AtomicMediaFraming> | undefined): AtomicMediaFraming {
  const fallback = IDENTITY;
  const sourceTransform = framing?.transform ?? fallback.transform;
  const sourceCrop = framing?.crop ?? fallback.crop;
  const pick = (value: number | undefined, otherwise: number) => (typeof value === 'number' && Number.isFinite(value) ? value : otherwise);
  const scale = clamp(pick(sourceTransform.scale, 1), 0.05, 20);
  const offsetX = clamp(pick(sourceTransform.offsetX, 0), -20, 20);
  const offsetY = clamp(pick(sourceTransform.offsetY, 0), -20, 20);
  let top = clamp(pick(sourceCrop.top, 0), 0, 0.999);
  let right = clamp(pick(sourceCrop.right, 0), 0, 0.999);
  let bottom = clamp(pick(sourceCrop.bottom, 0), 0, 0.999);
  let left = clamp(pick(sourceCrop.left, 0), 0, 0.999);
  if (left + right >= 0.999) {
    const factor = 0.998 / (left + right || 1);
    left *= factor;
    right *= factor;
  }
  if (top + bottom >= 0.999) {
    const factor = 0.998 / (top + bottom || 1);
    top *= factor;
    bottom *= factor;
  }
  return {
    transform: { scale: r4(scale), offsetX: r4(offsetX), offsetY: r4(offsetY) },
    crop: { top: r4(top), right: r4(right), bottom: r4(bottom), left: r4(left) },
    rounding: r4(clamp(pick(framing?.rounding, 0), 0, 10000)),
  };
}

export function parseClipInset(clipPath: string | undefined): { t: number; r: number; b: number; l: number } {
  const none = { t: 0, r: 0, b: 0, l: 0 };
  const m = clipPath ? /inset\(([^)]+)\)/.exec(clipPath) : null;
  if (!m) return none;
  const parts = m[1]!.trim().split(/\s+/);
  const roundIdx = parts.indexOf('round');
  const vals = (roundIdx >= 0 ? parts.slice(0, roundIdx) : parts).map((v) => (v.endsWith('%') ? parseFloat(v) / 100 : 0));
  if (!vals.length || vals.some((v) => !Number.isFinite(v))) return none;
  const [a, b = a, c = a, d = b] = vals as [number, number?, number?, number?];
  return { t: a, r: b!, b: c!, l: d! };
}

export function atomicMediaFramingFromTreatment(treatment: ShotTreatment, size?: number, crop?: number, precise?: ShotPreciseFraming): AtomicMediaFraming {
  const vars = legacyShotTransformVars(treatment, size, crop, precise);
  const inset = parseClipInset(vars.clipPath);
  return normalizeAtomicMediaFraming({
    transform: { scale: vars.scale, offsetX: vars.xPercent / 100, offsetY: vars.yPercent / 100 },
    crop: { top: inset.t, right: inset.r, bottom: inset.b, left: inset.l },
    rounding: vars.borderRadius,
  });
}

export function mediaFramingTransformVars(framing: AtomicMediaFraming): LegacyFramingVars {
  const normalized = normalizeAtomicMediaFraming(framing);
  const { crop } = normalized;
  return {
    scale: normalized.transform.scale,
    xPercent: r4(normalized.transform.offsetX * 100),
    yPercent: r4(normalized.transform.offsetY * 100),
    borderRadius: normalized.rounding,
    clipPath: `inset(${r4(crop.top * 100)}% ${r4(crop.right * 100)}% ${r4(crop.bottom * 100)}% ${r4(crop.left * 100)}%)`,
  };
}

export function sourceDrawRect(sourceWidth: number, sourceHeight: number, targetWidth: number, targetHeight: number, framing?: ShotPreciseFraming): { x: number; y: number; width: number; height: number } {
  const sw = Math.max(1, sourceWidth);
  const sh = Math.max(1, sourceHeight);
  const tw = Math.max(1, targetWidth);
  const th = Math.max(1, targetHeight);
  const sourceAware = framing?.coordinateSpace === 'source-normalized';
  const fit = sourceAware ? Math.max(tw / sw, th / sh) : Math.min(tw / sw, th / sh);
  const scale = sourceAware ? Math.max(1, Math.min(4, framing.scale)) : 1;
  const width = sw * fit * scale;
  const height = sh * fit * scale;
  const anchorX = sourceAware ? Math.max(0, Math.min(1, framing.anchorX)) : 0.5;
  const anchorY = sourceAware ? Math.max(0, Math.min(1, framing.anchorY)) : 0.5;
  const x = sourceAware ? Math.min(0, Math.max(tw - width, tw / 2 - anchorX * width)) : (tw - width) / 2;
  const y = sourceAware ? Math.min(0, Math.max(th - height, th / 2 - anchorY * height)) : (th - height) / 2;
  return { x, y, width, height };
}
