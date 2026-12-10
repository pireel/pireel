
import type { RenderCtx } from './contract';

export interface TypeScale {
  hero: number;
  head: number;
  label: number;
  kicker: number;
  pad: number;
  gap: number;
  rule: number;
  wide: boolean;
}

const clamp = (v: number, lo: number, hi: number) => Math.round(Math.min(hi, Math.max(lo, v)));

export function isCjk(lang?: string): boolean {
  return !!lang && /^(zh|ja|ko)\b/i.test(lang);
}

export function typeScale(ctx: RenderCtx): TypeScale {
  const { w, h } = ctx.box;
  const base = Math.min(w, h) * 0.72 + Math.max(w, h) * 0.1;
  const cjk = isCjk(ctx.lang) ? 0.88 : 1;
  const k = ctx.textScale && ctx.textScale > 0 ? Math.min(1.5, Math.max(0.7, ctx.textScale)) : 1;
  return {
    hero: clamp(base * 0.38 * cjk, 64, 300) * k,
    head: clamp(base * 0.16 * cjk, 34, 120) * k,
    label: clamp(base * 0.088, 26, 54) * k,
    kicker: clamp(base * 0.066, 22, 38) * k,
    pad: clamp(base * 0.11, 28, 96),
    gap: clamp(base * 0.06, 14, 48),
    rule: base > 460 ? 3 : 2,
    wide: w / h > 1.35,
  };
}

export function fitDown(px: number, textLen: number, cjk: boolean, maxWidth: number, min: number): number {
  const emPerChar = cjk ? 1.02 : 0.6;
  const need = textLen * emPerChar * px;
  if (need <= maxWidth) return px;
  return Math.max(min, Math.floor(maxWidth / (textLen * emPerChar)));
}

export function fitWrap(
  px: number,
  textLen: number,
  cjk: boolean,
  maxW: number,
  maxH: number,
  opts: { lineH?: number; min?: number } = {},
): number {
  const { lineH = 1.16, min = 24 } = opts;
  const emPerChar = cjk ? 1.02 : 0.6;
  for (let p = px; p > min; p = Math.max(min, Math.floor(p * 0.92))) {
    const lines = Math.max(1, Math.ceil((textLen * emPerChar * p) / Math.max(1, maxW)));
    if (lines * p * lineH <= maxH) return p;
    if (p === min) break;
  }
  return min;
}
