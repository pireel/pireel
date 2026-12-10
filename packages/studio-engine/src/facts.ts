import { BASE_CAPTION_FONT_PX, getCaptionPreset } from './caption-presets';
import { resolveCaptionStyle, resolveSubCaptionStyle, type Composition } from './composition-core';

export interface CanvasRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export function captionBandRects(
  comp: Pick<Composition, 'captionStyle' | 'blocks' | 'width' | 'height'>,
  options: { lines?: number; withTranslation?: boolean } = {},
): { main: CanvasRect; translation?: CanvasRect } {
  const lines = Math.max(1, options.lines ?? 2);
  const band = (style: ReturnType<typeof resolveCaptionStyle>, lineCount: number): CanvasRect => {
    const fs = Math.max(10, Math.round(BASE_CAPTION_FONT_PX * style.scale));
    const preset = getCaptionPreset(style.preset);
    const plate = style.bg !== undefined ? style.bg != null : !!preset.bg;
    const pad = plate ? Math.round(fs * 0.22) * 2 : 0;
    const textH = fs * 1.2 * lineCount + Math.round(fs * 0.12) * (lineCount - 1) + pad;
    const h = Math.max(textH, ((style.hPct ?? 0) / 100) * comp.height);
    const w = ((style.wPct ?? 56) / 100) * comp.width;
    const bottom = (style.yPct / 100) * comp.height;
    return { x: Math.round(((style.xPct ?? 50) / 100) * comp.width - w / 2), y: Math.round(bottom - h), w: Math.round(w), h: Math.round(h) };
  };
  const main = band(resolveCaptionStyle(comp), lines);
  if (!options.withTranslation) return { main };
  return { main, translation: band(resolveSubCaptionStyle(comp as Composition), 1) };
}
