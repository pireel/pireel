import type { ColorTriple, ShotFilter } from './composition-core';
import { sampleLut, type LutData } from './color-lut';
import { normalizePortrait } from './portrait';
import { normalizePictureEffects } from './picture-effects';

export type ClipColor = ShotFilter;

export const COLOR_LIMITS = {
  brightness: [0.2, 3],
  contrast: [0.2, 3],
  saturate: [0, 3],
  exposure: [-4, 4],
  temperature: [-100, 100],
  tint: [-100, 100],
  lift: [-0.5, 0.5],
  gamma: [0.25, 4],
  gain: [0, 2],
  lutMix: [0, 1],
} as const;

const NEUTRAL = { brightness: 1, contrast: 1, saturate: 1, exposure: 0, temperature: 0, tint: 0, lift: 0, gamma: 1, gain: 1, lutMix: 1 } as const;

type ScalarKey = 'brightness' | 'contrast' | 'saturate' | 'exposure' | 'temperature' | 'tint' | 'lutMix';
type TripleKey = 'lift' | 'gamma' | 'gain';
const SCALARS: readonly ScalarKey[] = ['brightness', 'contrast', 'saturate', 'exposure', 'temperature', 'tint', 'lutMix'];
const TRIPLES: readonly TripleKey[] = ['lift', 'gamma', 'gain'];

const round = (value: number, step: number) => Math.round(value / step) * step;
const clampTo = (value: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, value));
const STEP: Record<ScalarKey | TripleKey, number> = { brightness: 0.01, contrast: 0.01, saturate: 0.01, exposure: 0.01, temperature: 1, tint: 1, lutMix: 0.01, lift: 0.001, gamma: 0.001, gain: 0.001 };

export const LUT_REF = /^(builtin|lut):[a-z0-9][a-z0-9_.-]{0,79}$/i;

export function normalizeColor(input: ShotFilter | null | undefined): ShotFilter | null {
  if (!input) return null;
  const out: ShotFilter = {};
  for (const key of SCALARS) {
    const value = input[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const next = round(clampTo(value, COLOR_LIMITS[key]), STEP[key]);
    if (key !== 'lutMix' && next === NEUTRAL[key]) continue;
    out[key] = Math.round(next * 1000) / 1000;
  }
  for (const key of TRIPLES) {
    const value = input[key];
    if (!Array.isArray(value) || value.length !== 3 || !value.every((part) => typeof part === 'number' && Number.isFinite(part))) continue;
    const next = value.map((part) => Math.round(round(clampTo(part, COLOR_LIMITS[key]), STEP[key]) * 1000) / 1000) as ColorTriple;
    if (next.every((part) => part === NEUTRAL[key])) continue;
    out[key] = next;
  }
  if (typeof input.input === 'string' && LUT_REF.test(input.input)) out.input = input.input;
  if (typeof input.lut === 'string' && LUT_REF.test(input.lut)) out.lut = input.lut;
  if (!out.lut || out.lutMix === 1) delete out.lutMix;
  const portrait = normalizePortrait(input.portrait);
  if (portrait) out.portrait = portrait;
  const effects = normalizePictureEffects(input.effects);
  if (effects) out.effects = effects;
  return Object.keys(out).length ? out : null;
}

export function colorIsNeutral(input: ShotFilter | null | undefined): boolean {
  return normalizeColor(input) === null;
}

export function gradeOf(input: ShotFilter | null | undefined): ShotFilter | null {
  const f = normalizeColor(input);
  if (!f?.portrait && !f?.effects) return f;
  const { portrait: _portrait, effects: _effects, ...grade } = f;
  return Object.keys(grade).length ? grade : null;
}

export function gradeIsNeutral(input: ShotFilter | null | undefined): boolean {
  return gradeOf(input) === null;
}

export function colorLutRefs(input: ShotFilter | null | undefined): string[] {
  return [input?.input, input?.lut].filter((ref): ref is string => typeof ref === 'string' && LUT_REF.test(ref));
}

export function whiteBalanceGains(temperature: number, tint: number): ColorTriple {
  const t = clampTo(temperature, COLOR_LIMITS.temperature) / 100;
  const g = clampTo(tint, COLOR_LIMITS.tint) / 100;
  const r = 2 ** (0.3 * t);
  const green = 2 ** (-0.3 * g);
  const b = 2 ** (-0.3 * t);
  const luma = 0.2126 * r + 0.7152 * green + 0.0722 * b;
  return [r / luma, green / luma, b / luma];
}

export interface ColorUniforms {
  linear: boolean;
  scale: ColorTriple;
  brightness: number;
  contrast: number;
  saturate: number;
  lift: ColorTriple;
  invGamma: ColorTriple;
  gain: ColorTriple;
  input: string | null;
  lut: string | null;
  lutMix: number;
}

export function colorUniforms(input: ShotFilter | null | undefined): ColorUniforms | null {
  const f = gradeOf(input);
  if (!f) return null;
  const exposure = 2 ** (f.exposure ?? 0);
  const wb = whiteBalanceGains(f.temperature ?? 0, f.tint ?? 0);
  return {
    linear: (f.exposure ?? 0) !== 0 || (f.temperature ?? 0) !== 0 || (f.tint ?? 0) !== 0,
    scale: [wb[0] * exposure, wb[1] * exposure, wb[2] * exposure],
    brightness: f.brightness ?? 1,
    contrast: f.contrast ?? 1,
    saturate: f.saturate ?? 1,
    lift: f.lift ?? [0, 0, 0],
    invGamma: (f.gamma ?? [1, 1, 1]).map((value) => 1 / value) as ColorTriple,
    gain: f.gain ?? [1, 1, 1],
    input: f.input ?? null,
    lut: f.lut ?? null,
    lutMix: f.lut ? f.lutMix ?? 1 : 0,
  };
}

export function saturateMatrix(s: number): number[] {
  return [
    0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s,
    0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s,
  ];
}

const unit = (value: number) => Math.min(1, Math.max(0, value));
export const srgbToLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export const linearToSrgb = (l: number) => (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);

export type LutLookup = (ref: string) => LutData | null;

export function gradeWith(u: ColorUniforms, rgb: ColorTriple, luts: LutLookup): ColorTriple {
  let c: ColorTriple = [rgb[0], rgb[1], rgb[2]];
  const inLut = u.input ? luts(u.input) : null;
  if (inLut) c = sampleLut(inLut, c);
  if (u.linear) c = c.map((value, i) => unit(linearToSrgb(unit(srgbToLinear(unit(value)) * u.scale[i]!)))) as ColorTriple;
  c = c.map((value) => unit(value * u.brightness)) as ColorTriple;
  c = c.map((value) => unit((value - 0.5) * u.contrast + 0.5)) as ColorTriple;
  const m = saturateMatrix(u.saturate);
  c = [
    unit(m[0]! * c[0] + m[1]! * c[1] + m[2]! * c[2]),
    unit(m[3]! * c[0] + m[4]! * c[1] + m[5]! * c[2]),
    unit(m[6]! * c[0] + m[7]! * c[1] + m[8]! * c[2]),
  ];
  c = c.map((value, i) => unit(u.lift[i]! * (1 - value) + u.gain[i]! * value) ** u.invGamma[i]!) as ColorTriple;
  const look = u.lut ? luts(u.lut) : null;
  if (look && u.lutMix > 0) {
    const graded = sampleLut(look, c);
    c = c.map((value, i) => value + (graded[i]! - value) * u.lutMix) as ColorTriple;
  }
  return c.map(unit) as ColorTriple;
}

export function gradePixel(rgb: ColorTriple, color: ShotFilter | null | undefined, luts: LutLookup = () => null): ColorTriple {
  const u = colorUniforms(color);
  return u ? gradeWith(u, rgb, luts) : [unit(rgb[0]), unit(rgb[1]), unit(rgb[2])];
}

export const COLOR_VERTEX_GLSL = `#version 300 es
in vec2 a;
out vec2 uv;
void main(){ uv = vec2(a.x * 0.5 + 0.5, 0.5 - a.y * 0.5); gl_Position = vec4(a, 0.0, 1.0); }`;

export const COLOR_FRAGMENT_GLSL = `#version 300 es
precision highp float;
precision highp sampler3D;
in vec2 uv;
out vec4 outColor;
uniform sampler2D src;
uniform sampler3D inLut;
uniform sampler3D lookLut;
uniform vec3 inMin; uniform vec3 inMax; uniform float inSize; uniform bool hasIn;
uniform vec3 lookMin; uniform vec3 lookMax; uniform float lookSize; uniform float lookMix;
uniform bool linearStep;
uniform vec3 scale;
uniform float brightness;
uniform float contrast;
uniform mat3 saturation;
uniform vec3 lift; uniform vec3 invGamma; uniform vec3 gain;
vec3 lut3(sampler3D t, vec3 c, vec3 mn, vec3 mx, float n){
  vec3 u = clamp((c - mn) / (mx - mn), 0.0, 1.0);
  return texture(t, (u * (n - 1.0) + 0.5) / n).rgb;
}
vec3 toLinear(vec3 c){ return mix(c / 12.92, pow((c + 0.055) / 1.055, vec3(2.4)), step(vec3(0.04045), c)); }
vec3 toSrgb(vec3 l){ return mix(l * 12.92, 1.055 * pow(l, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), l)); }
void main(){
  vec4 s = texture(src, uv);
  vec3 c = clamp(s.rgb, 0.0, 1.0);
  if (hasIn) c = lut3(inLut, c, inMin, inMax, inSize);
  if (linearStep) c = clamp(toSrgb(clamp(toLinear(clamp(c, 0.0, 1.0)) * scale, 0.0, 1.0)), 0.0, 1.0);
  c = clamp(c * brightness, 0.0, 1.0);
  c = clamp((c - 0.5) * contrast + 0.5, 0.0, 1.0);
  c = clamp(saturation * c, 0.0, 1.0);
  c = pow(clamp(lift * (1.0 - c) + gain * c, 0.0, 1.0), invGamma);
  if (lookMix > 0.0) c = mix(c, lut3(lookLut, c, lookMin, lookMax, lookSize), lookMix);
  outColor = vec4(clamp(c, 0.0, 1.0), s.a);
}`;
