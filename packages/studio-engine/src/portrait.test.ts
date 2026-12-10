import { describe, expect, it } from 'vitest';
import { normalizeColor, gradeOf } from './color-grade';
import { normalizePortrait, PORTRAIT_POINT_NAMES, PORTRAIT_PARTS_SIZE, type PortraitFace, type PortraitReading } from './portrait';
import { planPortrait, renderPortraitCpu } from './portrait-render';

const W = 320;
const H = 240;
const S = PORTRAIT_PARTS_SIZE;

function scene(): { rgba: Uint8Array; reading: PortraitReading } {
  const rgba = new Uint8Array(W * H * 4);
  const depth = new Uint8Array(W * H);
  const parts = new Uint8Array(S * S * 4);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const o = (y * W + x) * 4;
      const stripe = (Math.floor(x / 4) % 2) * 120;
      rgba.set([60 + stripe, 80 + stripe, 100 + stripe, 255], o);
      depth[y * W + x] = x < W / 2 ? 230 : 40;
    }
  }
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const person = x < S / 2 - 8 ? 255 : 0;
      const face = Math.hypot(x - S / 4, y - S / 2) < S / 6 ? 255 : 0;
      parts.set([0, face, 0, person], (y * S + x) * 4);
    }
  }
  return { rgba, reading: { depth, depthWidth: W, depthHeight: H, parts, focus: 230, face: null } };
}

function faceAt(cx: number, cy: number, r: number): PortraitFace {
  const at: Record<string, [number, number]> = {
    eyeAOuter: [cx - r * 0.6, cy - r * 0.25], eyeAInner: [cx - r * 0.2, cy - r * 0.25], eyeAUpper: [cx - r * 0.4, cy - r * 0.3], eyeALower: [cx - r * 0.4, cy - r * 0.2],
    eyeBOuter: [cx + r * 0.6, cy - r * 0.25], eyeBInner: [cx + r * 0.2, cy - r * 0.25], eyeBUpper: [cx + r * 0.4, cy - r * 0.3], eyeBLower: [cx + r * 0.4, cy - r * 0.2],
    browAOuter: [cx - r * 0.65, cy - r * 0.45], browAMid: [cx - r * 0.4, cy - r * 0.5], browAInner: [cx - r * 0.15, cy - r * 0.45],
    browBOuter: [cx + r * 0.65, cy - r * 0.45], browBMid: [cx + r * 0.4, cy - r * 0.5], browBInner: [cx + r * 0.15, cy - r * 0.45],
    noseTip: [cx, cy + r * 0.1], noseBase: [cx, cy + r * 0.2], nostrilA: [cx - r * 0.12, cy + r * 0.18], nostrilB: [cx + r * 0.12, cy + r * 0.18],
    mouthA: [cx - r * 0.3, cy + r * 0.45], mouthB: [cx + r * 0.3, cy + r * 0.45], lipTop: [cx, cy + r * 0.4], lipBottom: [cx, cy + r * 0.5],
    forehead: [cx, cy - r], chin: [cx, cy + r], cheekA: [cx - r * 0.8, cy], cheekB: [cx + r * 0.8, cy], jawA: [cx - r * 0.6, cy + r * 0.6], jawB: [cx + r * 0.6, cy + r * 0.6],
  };
  return { points: Float32Array.from(PORTRAIT_POINT_NAMES.flatMap((name) => [at[name]![0] / W, at[name]![1] / H])) };
}

const pixel = (rgba: Uint8Array, x: number, y: number) => Array.from(rgba.subarray((y * W + x) * 4, (y * W + x) * 4 + 3));

describe('portrait looks', () => {
  it('keep only the effects that are on, rounded, and ride in the clip filter without making a grade', () => {
    expect(normalizePortrait({ blur: 0.6049, smooth: 0, blemish: 2, eyes: 1 })).toEqual({ blur: 0.6 });
    expect(normalizePortrait({ blur: 0 })).toBeUndefined();
    expect(normalizeColor({ portrait: { smooth: 0.5 } })).toEqual({ portrait: { smooth: 0.5 } });
    expect(gradeOf({ portrait: { smooth: 0.5 } })).toBeNull();
    expect(gradeOf({ exposure: 1, portrait: { smooth: 0.5 } })).toEqual({ exposure: 1 });
  });

  it('plans nothing when every effect is off or skin work has no face', () => {
    const { reading } = scene();
    expect(planPortrait({}, reading, W, H)).toBeNull();
    expect(planPortrait({ smooth: 1 }, reading, W, H)).toBeNull();
    expect(planPortrait({ blur: 1 }, reading, W, H)?.blur).toBeTruthy();
  });
});

describe('the portrait render', () => {
  it('blurs what lies behind the person and leaves the person sharp', () => {
    const { rgba, reading } = scene();
    const out = renderPortraitCpu(rgba, planPortrait({ blur: 1 }, reading, W, H)!, reading);
    for (const x of [20, 21, 22, 23, 24]) expect(pixel(out, x, 120)).toEqual(pixel(rgba, x, 120));
    const contrast = (img: Uint8Array) => Math.abs(pixel(img, 250, 120)[0]! - pixel(img, 254, 120)[0]!);
    expect(contrast(rgba)).toBe(120);
    expect(contrast(out)).toBeLessThan(20);
  });

  it('lightens a small dark spot on the skin, keeps fine texture and leaves the rest alone', () => {
    const { reading } = scene();
    const flat = new Uint8Array(W * H * 4);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) flat.set([200, 160, 140, 255], (y * W + x) * 4);
    const cx = 160, cy = 120;
    for (let y = -2; y <= 2; y++) for (let x = -2; x <= 2; x++) flat.set([178, 138, 120, 255], ((cy + 20 + y) * W + cx + 40 + x) * 4);
    flat.set([214, 174, 154, 255], ((cy - 40) * W + cx) * 4);
    const parts = new Uint8Array(S * S * 4);
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) parts.set([0, x > S / 8 && x < (7 * S) / 8 ? 255 : 0, 0, 255], (y * S + x) * 4);
    const withFace = { ...reading, parts, depth: new Uint8Array(W * H).fill(230), face: faceAt(cx, cy, 100) };
    const plan = planPortrait({ blemish: 1, smooth: 0.5 }, withFace, W, H)!;
    expect(plan.skin).toBeTruthy();
    const out = renderPortraitCpu(flat, plan, withFace);
    const spotBefore = pixel(flat, cx + 40, cy + 20)[0]!, spotAfter = pixel(out, cx + 40, cy + 20)[0]!;
    expect(spotAfter - spotBefore).toBeGreaterThan(10);
    expect(pixel(out, cx, cy - 40)[0]).toBeGreaterThan(205);
    expect(pixel(out, 5, 5)).toEqual(pixel(flat, 5, 5));
  });
});
