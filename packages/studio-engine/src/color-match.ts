import { COLOR_LIMITS, colorUniforms, gradeWith, normalizeColor, type LutLookup } from './color-grade';
import type { ColorTriple, ShotFilter } from './composition-core';

export interface MatchFrame { data: ArrayLike<number>; width: number; height: number }

export interface ColorStats { p05: number; p50: number; p95: number; rg: number; bg: number; chroma: number }

export interface ColorMatch {
  color: ShotFilter | null;
  reference: ColorStats;
  before: ColorStats;
  after: ColorStats;
}

const MATCH_SAMPLES = 3000;
const unit = (value: number) => Math.min(1, Math.max(0, value));
const luma = (c: ColorTriple) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

export function matchSamples(frames: readonly MatchFrame[], limit = MATCH_SAMPLES): ColorTriple[] {
  const total = frames.reduce((sum, frame) => sum + frame.width * frame.height, 0);
  const step = Math.max(1, total / limit);
  const out: ColorTriple[] = [];
  let next = 0;
  let index = 0;
  for (const frame of frames) {
    const count = frame.width * frame.height;
    for (let i = 0; i < count; i++, index++) {
      if (index < next) continue;
      next += step;
      if (frame.data[i * 4 + 3]! < 128) continue;
      out.push([frame.data[i * 4]! / 255, frame.data[i * 4 + 1]! / 255, frame.data[i * 4 + 2]! / 255]);
    }
  }
  return out;
}

const quantile = (sorted: readonly number[], q: number) => {
  if (!sorted.length) return 0;
  const at = q * (sorted.length - 1);
  const lo = Math.floor(at);
  const hi = Math.min(sorted.length - 1, lo + 1);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
};

export function colorStats(pixels: readonly ColorTriple[]): ColorStats {
  const lumas = pixels.map(luma).sort((a, b) => a - b);
  const mid = pixels.filter((c) => {
    const l = luma(c);
    return l >= 0.12 && l <= 0.88;
  });
  const pool = mid.length >= pixels.length * 0.05 ? mid : pixels;
  const trimmed = (values: number[]) => {
    const sorted = values.sort((a, b) => a - b);
    const kept = sorted.slice(Math.floor(sorted.length * 0.1), Math.ceil(sorted.length * 0.9));
    return kept.length ? kept.reduce((sum, v) => sum + v, 0) / kept.length : 0;
  };
  return {
    p05: quantile(lumas, 0.05),
    p50: quantile(lumas, 0.5),
    p95: quantile(lumas, 0.95),
    rg: trimmed(pool.map((c) => c[0] - c[1])),
    bg: trimmed(pool.map((c) => c[2] - c[1])),
    chroma: trimmed(pool.map((c) => Math.max(c[0], c[1], c[2]) - Math.min(c[0], c[1], c[2]))),
  };
}

const graded = (pixels: readonly ColorTriple[], color: ShotFilter | null, luts: LutLookup) => {
  const u = colorUniforms(color);
  return u ? pixels.map((c) => gradeWith(u, c, luts)) : pixels.map((c) => c.map(unit) as ColorTriple);
};

const residual = (got: ColorStats, want: ColorStats) => [
  (got.p50 - want.p50) * 2, got.p05 - want.p05, got.p95 - want.p95,
  (got.rg - want.rg) * 2, (got.bg - want.bg) * 2, (got.chroma - want.chroma) * 1.5,
];

const BOUNDS: Array<[number, number]> = [
  [COLOR_LIMITS.exposure[0], COLOR_LIMITS.exposure[1]],
  [COLOR_LIMITS.temperature[0] / 100, COLOR_LIMITS.temperature[1] / 100],
  [COLOR_LIMITS.tint[0] / 100, COLOR_LIMITS.tint[1] / 100],
  [Math.log(0.05), Math.log(COLOR_LIMITS.saturate[1])],
  [Math.log(0.5), Math.log(2)],
  [-0.2, 0.2],
];

function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((row, i) => [...row, b[i]!]);
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let row = col + 1; row < n; row++) if (Math.abs(m[row]![col]!) > Math.abs(m[pivot]![col]!)) pivot = row;
    if (Math.abs(m[pivot]![col]!) < 1e-12) return null;
    [m[col], m[pivot]] = [m[pivot]!, m[col]!];
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const f = m[row]![col]! / m[col]![col]!;
      for (let k = col; k <= n; k++) m[row]![k]! -= f * m[col]![k]!;
    }
  }
  return m.map((row, i) => row[n]! / row[i]!);
}

export function matchColor(input: {
  reference: { frames: readonly MatchFrame[]; color: ShotFilter | null };
  target: { frames: readonly MatchFrame[]; color: ShotFilter | null };
  luts: LutLookup;
}): ColorMatch {
  const reference = colorStats(graded(matchSamples(input.reference.frames), input.reference.color, input.luts));
  const pixels = matchSamples(input.target.frames);
  const base: ShotFilter = {
    ...(input.target.color?.input ? { input: input.target.color.input } : {}),
    ...(input.reference.color?.lut ? { lut: input.reference.color.lut, ...(input.reference.color.lutMix !== undefined ? { lutMix: input.reference.color.lutMix } : {}) } : {}),
  };
  const before = colorStats(graded(pixels, input.target.color, input.luts));
  const colorOf = (x: readonly number[]): ShotFilter => ({
    ...base,
    exposure: x[0]!,
    temperature: x[1]! * 100,
    tint: x[2]! * 100,
    saturate: Math.exp(x[3]!),
    contrast: Math.exp(x[4]!),
    lift: [x[5]!, x[5]!, x[5]!],
  });
  const evaluate = (x: readonly number[]) => residual(colorStats(graded(pixels, colorOf(x), input.luts)), reference);
  const cost = (r: readonly number[]) => r.reduce((sum, v) => sum + v * v, 0);
  const clampX = (x: readonly number[]) => x.map((v, i) => Math.min(BOUNDS[i]![1], Math.max(BOUNDS[i]![0], v)));
  const start = colorStats(graded(pixels, base, input.luts));
  const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  let x = clampX([Math.log2(Math.max(1e-3, linear(reference.p50)) / Math.max(1e-3, linear(start.p50))), 0, 0, 0, 0, 0]);
  let r = evaluate(x);
  let lambda = 1e-2;
  const steps = [0.05, 0.03, 0.03, 0.03, 0.03, 0.006];
  for (let iteration = 0; iteration < 40 && cost(r) > 1e-7; iteration++) {
    const jacobian = x.map((_, k) => {
      const stepped = [...x];
      stepped[k] = stepped[k]! + steps[k]!;
      const rk = evaluate(stepped);
      return rk.map((v, i) => (v - r[i]!) / steps[k]!);
    });
    const jtj = x.map((_, a) => x.map((__, b) => jacobian[a]!.reduce((sum, v, i) => sum + v * jacobian[b]![i]!, 0)));
    const jtr = x.map((_, a) => jacobian[a]!.reduce((sum, v, i) => sum + v * r[i]!, 0));
    let improved = false;
    for (let attempt = 0; attempt < 8 && !improved; attempt++) {
      const damped = jtj.map((row, a) => row.map((v, b) => (a === b ? v + lambda * (v + 1e-6) : v)));
      const delta = solve(damped, jtr.map((v) => -v));
      if (!delta) { lambda *= 10; continue; }
      const candidate = clampX(x.map((v, k) => v + delta[k]!));
      const rc = evaluate(candidate);
      if (cost(rc) < cost(r)) {
        x = candidate;
        r = rc;
        lambda = Math.max(1e-6, lambda / 3);
        improved = true;
      } else lambda *= 10;
    }
    if (!improved) break;
  }
  const color = normalizeColor(colorOf(x));
  return { color, reference, before, after: colorStats(graded(pixels, color, input.luts)) };
}
