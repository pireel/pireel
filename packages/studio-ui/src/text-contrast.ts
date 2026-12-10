import { contrastRatio, hex } from '@pireel/studio-engine/color-measure';
import { firstWords, type CutOffGraphic, type TextLine, type TextRect } from './text-cut-off';

export type Rgb = readonly [number, number, number];

export interface TextHalo { color: Rgb; alpha: number }

export interface TextInk { color: Rgb; alpha: number; halo?: TextHalo }

export interface FramePixels { data: Uint8ClampedArray | Uint8Array; width: number; height: number; scale: number }

export interface TextContrast { text: string; ratio: number; color: string; ground: string }

export interface LowContrastGraphic { clipId: string; piece: string; frame: number; texts: TextContrast[] }

export interface CaptionContrast extends TextContrast { frame: number }

export interface TextOnScreen { cutOff: CutOffGraphic[]; lowContrast: LowContrastGraphic[]; captions: CaptionContrast[] }

export const NO_TEXT_FINDINGS: TextOnScreen = { cutOff: [], lowContrast: [], captions: [] };

export const READS_WELL = 4.5;
export const READABLE = 3;

const SEGMENT_SAMPLES = 1200;

export function shownRatio(ratio: number): number {
  return Math.floor(ratio * 10) / 10;
}

function median(hist: Uint32Array, count: number): number {
  const half = (count - 1) / 2;
  let seen = 0;
  for (let v = 0; v < 256; v++) {
    seen += hist[v]!;
    if (seen > half) return v;
  }
  return 255;
}

function groundOf(pixels: FramePixels, x0: number, y0: number, x1: number, y1: number): Rgb | null {
  const w = x1 - x0, h = y1 - y0;
  if (w < 1 || h < 1) return null;
  const step = Math.max(1, Math.floor(Math.sqrt((w * h) / SEGMENT_SAMPLES)));
  const hr = new Uint32Array(256), hg = new Uint32Array(256), hb = new Uint32Array(256);
  let count = 0;
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
    const i = (y * pixels.width + x) * 4;
    hr[pixels.data[i]!]!++; hg[pixels.data[i + 1]!]!++; hb[pixels.data[i + 2]!]!++;
    count++;
  }
  return count >= 4 ? [median(hr, count), median(hg, count), median(hb, count)] : null;
}

const over = (top: Rgb, alpha: number, under: Rgb): Rgb => [0, 1, 2].map((c) => top[c]! * alpha + under[c]! * (1 - alpha)) as unknown as Rgb;

export function inkAgainst(ink: TextInk, ground: Rgb): { ratio: number; color: Rgb; ground: Rgb } {
  const color = over(ink.color, ink.alpha, ground);
  const plain = contrastRatio(color, ground);
  if (!ink.halo) return { ratio: plain, color, ground };
  const halo = over(ink.halo.color, ink.halo.alpha, ground);
  const ringed = contrastRatio(over(ink.color, ink.alpha, halo), halo);
  return ringed > plain ? { ratio: ringed, color: over(ink.color, ink.alpha, halo), ground: halo } : { ratio: plain, color, ground };
}

function clipped(rect: TextRect, visible: TextRect | null): TextRect | null {
  if (!visible) return null;
  const x = Math.max(rect.x, visible.x), y = Math.max(rect.y, visible.y);
  const r = Math.min(rect.x + rect.w, visible.x + visible.w), b = Math.min(rect.y + rect.h, visible.y + visible.h);
  return r - x > 0.5 && b - y > 0.5 ? { x, y, w: r - x, h: b - y } : null;
}

export function lineContrast(line: TextLine, pixels: FramePixels): { ratio: number; color: Rgb; ground: Rgb } | null {
  const ink = line.ink;
  if (!ink || ink.alpha < 0.1) return null;
  const area = clipped(line.rect, line.visible);
  if (!area) return null;
  const k = pixels.scale;
  const x0 = Math.max(0, Math.floor(area.x * k)), x1 = Math.min(pixels.width, Math.ceil((area.x + area.w) * k));
  const y0 = Math.max(0, Math.floor(area.y * k)), y1 = Math.min(pixels.height, Math.ceil((area.y + area.h) * k));
  if (x1 - x0 < 1 || y1 - y0 < 1) return null;
  const segments = Math.min(4, Math.max(1, Math.round((x1 - x0) / Math.max(1, y1 - y0))));
  let worst: { ratio: number; color: Rgb; ground: Rgb } | null = null;
  for (let s = 0; s < segments; s++) {
    const sx0 = x0 + Math.floor(((x1 - x0) * s) / segments), sx1 = x0 + Math.floor(((x1 - x0) * (s + 1)) / segments);
    const ground = groundOf(pixels, sx0, y0, sx1, y1);
    if (!ground) continue;
    const reading = inkAgainst(ink, ground);
    if (!worst || reading.ratio < worst.ratio) worst = reading;
  }
  return worst;
}

export function textContrasts(groups: readonly string[], lines: readonly TextLine[], pixels: FramePixels): TextContrast[] {
  const out: TextContrast[] = [];
  groups.forEach((text, group) => {
    if (!text.trim()) return;
    let worst: { ratio: number; color: Rgb; ground: Rgb } | null = null;
    for (const line of lines) {
      if (line.group !== group) continue;
      const reading = lineContrast(line, pixels);
      if (reading && (!worst || reading.ratio < worst.ratio)) worst = reading;
    }
    if (worst) out.push({ text: firstWords(text), ratio: worst.ratio, color: hex(worst.color), ground: hex(worst.ground) });
  });
  return out;
}

function splitTop(value: string): string[] {
  const parts: string[] = [];
  let depth = 0, start = 0;
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === '(') depth++;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ',' && depth === 0) { parts.push(value.slice(start, i)); start = i + 1; }
  }
  parts.push(value.slice(start));
  return parts.map((part) => part.trim()).filter(Boolean);
}

export function haloOf(input: {
  textShadow: string;
  strokeWidthPx: number;
  strokeColor: string;
  fontPx: number;
  parseColor: (css: string) => { color: Rgb; alpha: number } | null;
}): TextHalo | undefined {
  const { fontPx, parseColor } = input;
  if (input.strokeWidthPx >= Math.max(1, fontPx * 0.02)) {
    const stroke = parseColor(input.strokeColor);
    if (stroke && stroke.alpha >= 0.5) return stroke;
  }
  if (!input.textShadow || input.textShadow === 'none') return undefined;
  for (const shadow of splitTop(input.textShadow)) {
    const token = /[a-z-]+\([^)]*\)|#[0-9a-f]{3,8}\b/i.exec(shadow)?.[0] ?? shadow.split(/\s+/).find((word) => /^[a-z]+$/i.test(word));
    if (!token) continue;
    const color = parseColor(token);
    if (!color || color.alpha < 0.5) continue;
    const [x = 0, y = 0, blur = 0] = (shadow.replace(token, '').match(/-?[\d.]+(?=px)/g) ?? []).map(Number);
    const reach = Math.max(Math.abs(x), Math.abs(y), blur);
    if (reach >= 1 && blur <= fontPx * 0.25 && Math.max(Math.abs(x), Math.abs(y)) <= fontPx * 0.2) return color;
  }
  return undefined;
}

export const CONTRAST_FIX = 'darken or lighten the text or its ground in the look\'s colour variables with set_look, or put a plate behind the text';
const CAPTION_FIX = 'choose a preset with a plate or an outline, or move them over a calmer part of the picture, with set_captions';

const reading = (text: TextContrast) => `"${text.text}" is ${text.color} on ${text.ground}, ${shownRatio(text.ratio).toFixed(1)}:1`;

export function lowContrastReceipt(graphics: readonly LowContrastGraphic[]): { graphics: Array<{ clipId: string; piece: string; frame: number; texts: TextContrast[] }>; fix: string } {
  return {
    graphics: graphics.map((graphic) => ({
      clipId: graphic.clipId, piece: graphic.piece, frame: graphic.frame,
      texts: graphic.texts.slice(0, 3).map((text) => ({ ...text, ratio: shownRatio(text.ratio) })),
    })),
    fix: `A viewer reads this text against what is behind it on the composed frame (contrast at the frame given; ${READS_WELL}:1 reads well, under ${READABLE}:1 a viewer cannot read it). For each graphic: ${CONTRAST_FIX}.`,
  };
}

export function unreadableFaults(graphics: readonly LowContrastGraphic[]): string[] {
  return graphics.flatMap((graphic) => {
    const faint = graphic.texts.filter((text) => text.ratio < READABLE);
    if (!faint.length) return [];
    return [`text too faint to read in ${graphic.clipId} (${graphic.piece}) at frame ${graphic.frame}: ${faint.slice(0, 3).map(reading).join(', ')} (a viewer needs ${READABLE}:1 at least, ${READS_WELL}:1 reads well): ${CONTRAST_FIX}`];
  });
}

export function contrastNotes(graphics: readonly LowContrastGraphic[], captions: readonly CaptionContrast[]): string[] {
  const weak = graphics.flatMap((graphic) => {
    const texts = graphic.texts.filter((text) => text.ratio >= READABLE && text.ratio < READS_WELL);
    return texts.length ? [`Worth a look: low contrast in ${graphic.clipId} (${graphic.piece}) at frame ${graphic.frame}: ${texts.slice(0, 3).map(reading).join(', ')} (${READS_WELL}:1 reads well): ${CONTRAST_FIX}.`] : [];
  });
  const shown = [...captions].filter((caption) => caption.ratio < READS_WELL).sort((a, b) => a.ratio - b.ratio).slice(0, 3);
  const captionNote = shown.length
    ? [`Worth a look: captions hard to read over the picture at ${shown.map((caption) => `frame ${caption.frame} (${reading(caption)})`).join(', ')} (${READS_WELL}:1 reads well): ${CAPTION_FIX}.`]
    : [];
  return [...weak, ...captionNote];
}
