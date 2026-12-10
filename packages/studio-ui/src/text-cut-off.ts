import type { TextInk } from './text-contrast';

export type CutSide = 'top' | 'bottom' | 'left' | 'right';

export interface TextRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface TextLine {
  group: number;
  rect: TextRect;
  visible: TextRect | null;
  fontPx: number;
  spacingPx: number;
  moved: boolean;
  ink?: TextInk;
}

export interface CutOffText {
  text: string;
  cut: Partial<Record<CutSide, number>>;
}

export interface CutOffGraphic {
  clipId: string;
  piece: string;
  frame: number;
  box: TextRect;
  texts: CutOffText[];
}

const SIDES: readonly CutSide[] = ['top', 'bottom', 'left', 'right'];

export function firstWords(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const words = flat.split(' ');
  let out = words.slice(0, 6).join(' ');
  if (out.length > 48) out = out.slice(0, 48).trimEnd();
  return out.length < flat.length ? `${out}…` : out;
}

function overlaps(a: TextRect, b: TextRect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

export function cutOffTexts(groups: readonly string[], lines: readonly TextLine[]): CutOffText[] {
  const out: CutOffText[] = [];
  groups.forEach((text, group) => {
    const mine = lines.filter((line) => line.group === group);
    if (!mine.length || !text.trim()) return;
    const hidden = mine.every((line) => !line.visible || !overlaps(line.rect, line.visible));
    if (hidden && mine.some((line) => line.moved || !line.visible)) return;
    const cut: Partial<Record<CutSide, number>> = {};
    for (const line of mine) {
      const { rect, visible } = line;
      if (!visible) continue;
      const vertical = 2 + Math.max(0, (rect.h - line.fontPx) / 2);
      const horizontal = 2 + Math.max(0, line.spacingPx) + line.fontPx * 0.03;
      const by: Record<CutSide, number> = {
        top: visible.y - rect.y,
        bottom: rect.y + rect.h - (visible.y + visible.h),
        left: visible.x - rect.x,
        right: rect.x + rect.w - (visible.x + visible.w),
      };
      for (const side of SIDES) {
        const tolerance = side === 'top' || side === 'bottom' ? vertical : horizontal;
        if (by[side] > tolerance) cut[side] = Math.max(cut[side] ?? 0, Math.round(by[side]));
      }
    }
    if (Object.keys(cut).length) out.push({ text: firstWords(text), cut });
  });
  return out;
}

const SIDE_WORDS: Record<CutSide, string> = { top: 'at the top', bottom: 'at the bottom', left: 'on the left', right: 'on the right' };

function cutWords(text: CutOffText, box: TextRect): string {
  const parts = SIDES.flatMap((side) => {
    const px = text.cut[side];
    if (px === undefined) return [];
    const span = side === 'top' || side === 'bottom' ? box.h : box.w;
    const pct = span > 0 ? Math.round((px / span) * 100) : 0;
    return [`${px}px ${SIDE_WORDS[side]} (${pct}% of its box)`];
  });
  return `"${text.text}" loses ${parts.join(' and ')}`;
}

function cutList(graphic: CutOffGraphic): string {
  return graphic.texts.slice(0, 3).map((text) => cutWords(text, graphic.box)).join(', ');
}

export const CUT_OFF_FIX = 'enlarge its box with set_clip_properties, shorten the text, or lower the type in the look\'s css with set_look';

export function cutOffReceipt(graphics: readonly CutOffGraphic[]): { graphics: Array<{ clipId: string; piece: string; frame: number; cut: string }>; fix: string } {
  return {
    graphics: graphics.map((graphic) => ({ clipId: graphic.clipId, piece: graphic.piece, frame: graphic.frame, cut: cutList(graphic) })),
    fix: `A viewer sees this text cut off at the edge of its box (measured at the frame given, after its entrance). For each graphic: ${CUT_OFF_FIX}.`,
  };
}

export function cutOffFaults(graphics: readonly CutOffGraphic[]): string[] {
  return graphics.map((graphic) => `text cut off in ${graphic.clipId} (${graphic.piece}) at frame ${graphic.frame}: ${cutList(graphic)}: ${CUT_OFF_FIX}`);
}
