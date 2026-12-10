import type { ColorTriple, ShotFilter } from './composition-core';
import { lutFromFunction, type LutData } from './color-lut';
import { saturateMatrix } from './color-grade';

type Xy = [number, number];
interface Gamut { r: Xy; g: Xy; b: Xy; white: Xy }

const D65: Xy = [0.3127, 0.329];
export const GAMUTS = {
  rec709: { r: [0.64, 0.33], g: [0.3, 0.6], b: [0.15, 0.06], white: D65 },
  rec2020: { r: [0.708, 0.292], g: [0.17, 0.797], b: [0.131, 0.046], white: D65 },
  sGamut3Cine: { r: [0.766, 0.275], g: [0.225, 0.8], b: [0.089, -0.087], white: D65 },
  sGamut3: { r: [0.73, 0.28], g: [0.14, 0.855], b: [0.1, -0.05], white: D65 },
  vGamut: { r: [0.73, 0.28], g: [0.165, 0.84], b: [0.1, -0.03], white: D65 },
  cinemaGamut: { r: [0.74, 0.27], g: [0.17, 1.14], b: [0.08, -0.1], white: D65 },
  dGamut: { r: [0.71, 0.31], g: [0.21, 0.88], b: [0.09, -0.08], white: D65 },
  appleWideGamut: { r: [0.725, 0.301], g: [0.221, 0.814], b: [0.068, -0.076], white: D65 },
} satisfies Record<string, Gamut>;

type Matrix = [number, number, number, number, number, number, number, number, number];

function invert(m: Matrix): Matrix {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  return [A / det, -(b * i - c * h) / det, (b * f - c * e) / det, B / det, (a * i - c * g) / det, -(a * f - c * d) / det, C / det, -(a * h - b * g) / det, (a * e - b * d) / det];
}

function multiply(m: Matrix, n: Matrix): Matrix {
  const out = new Array<number>(9);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out[r * 3 + c] = m[r * 3]! * n[c]! + m[r * 3 + 1]! * n[3 + c]! + m[r * 3 + 2]! * n[6 + c]!;
  return out as Matrix;
}

export function apply(m: readonly number[], v: ColorTriple): ColorTriple {
  return [m[0]! * v[0] + m[1]! * v[1] + m[2]! * v[2], m[3]! * v[0] + m[4]! * v[1] + m[5]! * v[2], m[6]! * v[0] + m[7]! * v[1] + m[8]! * v[2]];
}

export function rgbToXyz(gamut: Gamut): Matrix {
  const col = ([x, y]: Xy): ColorTriple => [x / y, 1, (1 - x - y) / y];
  const r = col(gamut.r), g = col(gamut.g), b = col(gamut.b);
  const p: Matrix = [r[0], g[0], b[0], r[1], g[1], b[1], r[2], g[2], b[2]];
  const s = apply(invert(p), col(gamut.white));
  return [p[0] * s[0], p[1] * s[1], p[2] * s[2], p[3] * s[0], p[4] * s[1], p[5] * s[2], p[6] * s[0], p[7] * s[1], p[8] * s[2]];
}

export function gamutToRec709(gamut: Gamut): Matrix {
  return multiply(invert(rgbToXyz(GAMUTS.rec709)), rgbToXyz(gamut));
}

export interface CameraProfile {
  id: string;
  name: string;
  gamut: keyof typeof GAMUTS;
  decode: (code: number) => number;
  encode: (linear: number) => number;
}

const log10 = Math.log10;

const APPLE = { R0: -0.05641088, Rt: 0.01, c: 47.28711236, beta: 0.00964052, gamma: 0.08550479, delta: 0.69336945 };
function appleLogDecode(p: number): number {
  const { R0, Rt, c, beta, gamma, delta } = APPLE;
  if (p >= c * (Rt - R0) ** 2) return 2 ** ((p - delta) / gamma) - beta;
  return p >= 0 ? Math.sqrt(p / c) + R0 : R0;
}
function appleLogEncode(r: number): number {
  const { R0, Rt, c, beta, gamma, delta } = APPLE;
  if (r >= Rt) return gamma * Math.log2(r + beta) + delta;
  return r >= R0 ? c * (r - R0) ** 2 : 0;
}

function slog3Decode(v: number): number {
  const code = v * 1023;
  return code >= 171.2102946929 ? 10 ** ((code - 420) / 261.5) * (0.18 + 0.01) - 0.01 : ((code - 95) * 0.01125) / (171.2102946929 - 95);
}
function slog3Encode(x: number): number {
  return x >= 0.01125 ? (420 + log10((x + 0.01) / (0.18 + 0.01)) * 261.5) / 1023 : (x * (171.2102946929 - 95) / 0.01125 + 95) / 1023;
}

export const CAMERA_PROFILES: readonly CameraProfile[] = [
  { id: 'apple-log', name: 'Apple Log', gamut: 'rec2020', decode: appleLogDecode, encode: appleLogEncode },
  { id: 'apple-log-2', name: 'Apple Log 2', gamut: 'appleWideGamut', decode: appleLogDecode, encode: appleLogEncode },
  { id: 'slog3-sgamut3cine', name: 'S-Log3 / S-Gamut3.Cine', gamut: 'sGamut3Cine', decode: slog3Decode, encode: slog3Encode },
  { id: 'slog3-sgamut3', name: 'S-Log3 / S-Gamut3', gamut: 'sGamut3', decode: slog3Decode, encode: slog3Encode },
  {
    id: 'vlog-vgamut', name: 'V-Log / V-Gamut', gamut: 'vGamut',
    decode: (v) => (v < 0.181 ? (v - 0.125) / 5.6 : 10 ** ((v - 0.598206) / 0.241514) - 0.00873),
    encode: (x) => (x < 0.01 ? 5.6 * x + 0.125 : 0.241514 * log10(x + 0.00873) + 0.598206),
  },
  {
    id: 'nlog', name: 'N-Log', gamut: 'rec2020',
    decode: (v) => {
      const code = v * 1023;
      return code < 452 ? (code / 650) ** 3 - 0.0075 : Math.exp((code - 619) / 150);
    },
    encode: (x) => (x < 0.328 ? (650 * Math.cbrt(x + 0.0075)) / 1023 : (150 * Math.log(x) + 619) / 1023),
  },
  {
    id: 'clog3-cinema', name: 'Canon Log 3 / Cinema Gamut', gamut: 'cinemaGamut',
    decode: (x) => {
      const y = x < 0.097465473
        ? -(10 ** ((0.12783901 - x) / 0.36726845) - 1) / 14.98325
        : x <= 0.15277891 ? (x - 0.12512219) / 1.9754798 : (10 ** ((x - 0.12240537) / 0.36726845) - 1) / 14.98325;
      return y * 0.9;
    },
    encode: (linear) => {
      const y = linear / 0.9;
      if (y < -0.014) return -0.36726845 * log10(-y * 14.98325 + 1) + 0.12783901;
      if (y <= 0.014) return 1.9754798 * y + 0.12512219;
      return 0.36726845 * log10(y * 14.98325 + 1) + 0.12240537;
    },
  },
  {
    id: 'flog-fgamut', name: 'F-Log / F-Gamut', gamut: 'rec2020',
    decode: (v) => (v >= 0.100537775223865 ? (10 ** ((v - 0.790453) / 0.344676) - 0.009468) / 0.555556 : (v - 0.092864) / 8.735631),
    encode: (x) => (x >= 0.00089 ? 0.344676 * log10(0.555556 * x + 0.009468) + 0.790453 : 8.735631 * x + 0.092864),
  },
  {
    id: 'dlog-dgamut', name: 'D-Log / D-Gamut', gamut: 'dGamut',
    decode: (v) => (v <= 0.14 ? (v - 0.0929) / 6.025 : (10 ** (3.89616 * v - 2.27752) - 0.0108) / 0.9892),
    encode: (x) => (x <= 0.0078 ? 6.025 * x + 0.0929 : log10(x * 0.9892 + 0.0108) * 0.256663 + 0.584555),
  },
];

export const VIDEO_BLACK = 64 / 1023;
export const VIDEO_SPAN = 876 / 1023;
export const codeOfPicture = (value: number) => VIDEO_BLACK + value * VIDEO_SPAN;
export const pictureOfCode = (code: number) => (code - VIDEO_BLACK) / VIDEO_SPAN;

const SHOULDER = 0.6;
export function displayFromScene(x: number): number {
  if (!(x > 0)) return 0;
  const y = x <= SHOULDER ? x : SHOULDER + (1 - SHOULDER) * (1 - Math.exp(-(x - SHOULDER) / (1 - SHOULDER)));
  return Math.min(1, y) ** (1 / 2.4);
}

export function cameraToRec709(profile: CameraProfile, fullRange = false): (picture: ColorTriple) => ColorTriple {
  const m = gamutToRec709(GAMUTS[profile.gamut]);
  return (picture) => {
    const scene = picture.map((value) => profile.decode(fullRange ? value : codeOfPicture(value))) as ColorTriple;
    return apply(m, scene).map(displayFromScene) as ColorTriple;
  };
}

const luma709 = (c: ColorTriple) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const mixTriple = (a: ColorTriple, b: ColorTriple, t: number): ColorTriple => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const saturated = (c: ColorTriple, s: number) => apply(saturateMatrix(s), c).map(clamp01) as ColorTriple;
const sCurve = (v: number, k: number) => {
  const x = clamp01(v);
  const s = x * x * (3 - 2 * x);
  return x + (s - x) * k;
};
const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (l: number) => (l <= 0.0031308 ? l * 12.92 : 1.055 * Math.max(0, l) ** (1 / 2.4) - 0.055);
const balanced = (c: ColorTriple, gains: ColorTriple): ColorTriple => c.map((v, i) => clamp01(toSrgb(clamp01(toLinear(v) * gains[i]!)))) as ColorTriple;

export interface CreativeLook { id: string; fn: (c: ColorTriple) => ColorTriple }

export const CREATIVE_LOOKS: readonly CreativeLook[] = [
  { id: 'look-warm', fn: (c) => saturated(balanced(c, [1.07, 1, 0.9]), 1.04) },
  { id: 'look-cool', fn: (c) => balanced(c, [0.93, 1, 1.08]) },
  {
    id: 'look-teal-orange',
    fn: (c) => {
      const l = clamp01(luma709(c));
      const shadow = (1 - l) ** 2, high = l ** 2;
      const toned: ColorTriple = [c[0] - 0.035 * shadow + 0.045 * high, c[1] + 0.012 * shadow + 0.01 * high, c[2] + 0.045 * shadow - 0.05 * high];
      return saturated(toned.map(clamp01) as ColorTriple, 1.08);
    },
  },
  { id: 'look-fade', fn: (c) => saturated(c.map((v) => 0.06 + 0.88 * sCurve(v, -0.15)) as ColorTriple, 0.88) },
  {
    id: 'look-bleach',
    fn: (c) => {
      const l = luma709(c);
      const overlay = c.map((v) => (l < 0.5 ? 2 * v * l : 1 - 2 * (1 - v) * (1 - l))) as ColorTriple;
      return saturated(mixTriple(c, overlay, 0.6).map((v) => sCurve(v, 0.25)) as ColorTriple, 0.6);
    },
  },
  {
    id: 'look-mono',
    fn: (c) => {
      const v = sCurve(luma709(c), 0.2);
      return [v, v, v];
    },
  },
  { id: 'look-punch', fn: (c) => saturated(c.map((v) => sCurve(v, 0.45)) as ColorTriple, 1.12) },
];

export const BUILTIN_LUT_SIZE = 33;

export type BuiltinLutKind = 'camera' | 'look';
export interface BuiltinLut { id: string; kind: BuiltinLutKind; name?: string }

export const BUILTIN_LUTS: readonly BuiltinLut[] = [
  ...CAMERA_PROFILES.map((profile) => ({ id: profile.id, kind: 'camera' as const, name: profile.name })),
  ...CREATIVE_LOOKS.map((look) => ({ id: look.id, kind: 'look' as const })),
];

export const builtinRef = (id: string) => `builtin:${id}`;
export const builtinOf = (ref: string): BuiltinLut | undefined => (ref.startsWith('builtin:') ? BUILTIN_LUTS.find((lut) => lut.id === ref.slice(8)) : undefined);

const generated = new Map<string, LutData>();

export const FULL_RANGE_SUFFIX = '.full';

export function colorForRange<T extends ShotFilter | null | undefined>(color: T, fullRange: boolean): T {
  if (!fullRange || !color?.input || builtinOf(color.input)?.kind !== 'camera') return color;
  return { ...color, input: `${color.input}${FULL_RANGE_SUFFIX}` };
}

export function builtinLut(id: string, size = BUILTIN_LUT_SIZE): LutData | null {
  const key = `${id}@${size}`;
  const hit = generated.get(key);
  if (hit) return hit;
  const fullRange = id.endsWith(FULL_RANGE_SUFFIX);
  const base = fullRange ? id.slice(0, -FULL_RANGE_SUFFIX.length) : id;
  const camera = CAMERA_PROFILES.find((profile) => profile.id === base);
  const look = fullRange ? undefined : CREATIVE_LOOKS.find((entry) => entry.id === id);
  const fn = camera ? cameraToRec709(camera, fullRange) : look?.fn;
  if (!fn) return null;
  const lut = lutFromFunction(size, (c) => fn(c).map(clamp01) as ColorTriple, { title: camera ? `${camera.name}${fullRange ? ' (full range)' : ''} to Rec.709 (Pireel)` : `Pireel ${id}` });
  generated.set(key, lut);
  return lut;
}
