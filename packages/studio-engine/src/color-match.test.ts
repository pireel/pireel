import { describe, expect, it } from 'vitest';
import { gradePixel } from './color-grade';
import { builtinLut } from './color-luts';
import { colorStats, matchColor, matchSamples, type MatchFrame } from './color-match';
import type { ColorTriple, ShotFilter } from './composition-core';

const luts = (ref: string) => (ref.startsWith('builtin:') ? builtinLut(ref.slice(8)) : null);

function scene(width = 96, height = 64): MatchFrame {
  const data = new Uint8ClampedArray(width * height * 4);
  const patches: ColorTriple[] = [[0.78, 0.55, 0.42], [0.2, 0.45, 0.25], [0.35, 0.5, 0.75], [0.5, 0.5, 0.5], [0.9, 0.88, 0.8], [0.12, 0.1, 0.1], [0.65, 0.3, 0.25], [0.55, 0.6, 0.35]];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const patch = patches[Math.floor((x / width) * 4) + Math.floor((y / height) * 2) * 4]!;
    const shade = 0.75 + 0.5 * (x % 24) / 24;
    const i = (y * width + x) * 4;
    for (let k = 0; k < 3; k++) data[i + k] = Math.round(Math.min(1, patch[k]! * shade) * 255);
    data[i + 3] = 255;
  }
  return { data, width, height };
}

function through(frame: MatchFrame, color: ShotFilter): MatchFrame {
  const data = new Uint8ClampedArray(frame.data.length);
  for (let i = 0; i < frame.data.length; i += 4) {
    const out = gradePixel([frame.data[i]! / 255, frame.data[i + 1]! / 255, frame.data[i + 2]! / 255], color, luts);
    for (let k = 0; k < 3; k++) data[i + k] = Math.round(out[k]! * 255);
    data[i + 3] = 255;
  }
  return { data, width: frame.width, height: frame.height };
}

const meanError = (a: MatchFrame, b: MatchFrame) => {
  let sum = 0;
  for (let i = 0; i < a.data.length; i += 4) for (let k = 0; k < 3; k++) sum += Math.abs(a.data[i + k]! - b.data[i + k]!);
  return sum / ((a.data.length / 4) * 3) / 255;
};

describe('shot matching', () => {
  it('samples evenly and skips transparent pixels', () => {
    const frame = scene(10, 10);
    expect(matchSamples([frame], 50)).toHaveLength(50);
    const clear = { ...frame, data: new Uint8ClampedArray(frame.data.length) };
    expect(matchSamples([clear])).toHaveLength(0);
  });

  it('reads exposure, balance and saturation off a picture', () => {
    const plain = colorStats(matchSamples([scene()]));
    const warm = colorStats(matchSamples([through(scene(), { temperature: 40 })]));
    const dark = colorStats(matchSamples([through(scene(), { exposure: -1 })]));
    const grey = colorStats(matchSamples([through(scene(), { saturate: 0.3 })]));
    expect(warm.rg).toBeGreaterThan(plain.rg + 0.01);
    expect(warm.bg).toBeLessThan(plain.bg - 0.01);
    expect(dark.p50).toBeLessThan(plain.p50 - 0.1);
    expect(grey.chroma).toBeLessThan(plain.chroma * 0.5);
  });

  it('brings a shot with a known colour difference back to the reference, as an ordinary grade', () => {
    const reference = scene();
    const target = through(reference, { exposure: -0.7, temperature: -30, tint: 12, saturate: 0.75, contrast: 0.9 });
    const before = meanError(target, reference);
    const match = matchColor({ reference: { frames: [reference], color: null }, target: { frames: [target], color: null }, luts });
    expect(match.color).not.toBeNull();
    const after = meanError(through(target, match.color!), reference);
    expect(before).toBeGreaterThan(0.08);
    expect(after).toBeLessThan(0.01);
    expect(match.color!.exposure).toBeGreaterThan(0.3);
    expect(match.color!.temperature).toBeGreaterThan(10);
    expect(match.color!.saturate).toBeGreaterThan(1.1);
    expect(Math.abs(match.after.p50 - match.reference.p50)).toBeLessThan(0.01);
    expect(Math.abs(match.after.rg - match.reference.rg)).toBeLessThan(0.01);
  });

  it('matches what the reference shows after its own grade, keeps the target camera LUT and shares the look', () => {
    const source = scene();
    const referenceGrade: ShotFilter = { exposure: 0.4, temperature: 20, lut: 'builtin:look-teal-orange', lutMix: 0.5 };
    const shown = through(source, referenceGrade);
    const target = through(source, { exposure: -0.3, temperature: -15 });
    const match = matchColor({ reference: { frames: [source], color: referenceGrade }, target: { frames: [target], color: { input: 'builtin:look-mono', exposure: 2 } }, luts });
    expect(match.color!.input).toBe('builtin:look-mono');
    expect(match.color!.lut).toBe('builtin:look-teal-orange');
    expect(match.color!.lutMix).toBe(0.5);
    const unmatched = matchColor({ reference: { frames: [source], color: referenceGrade }, target: { frames: [target], color: null }, luts });
    expect(meanError(through(target, unmatched.color!), shown)).toBeLessThan(0.03);
  });
});
