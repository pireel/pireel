export const PREVIEW_STAGE_VERTICAL_GUTTER_PX = 16;

const PREVIEW_STAGE_MIN_VISIBLE_HEIGHT_PX = 160;
const PREVIEW_STAGE_FALLBACK_WIDTH_PX = 320;

interface PreviewStageGeometryInput {
  areaW: number;
  areaH: number;
  canvasW: number;
  canvasH: number;
}

export function previewStageGeometry({
  areaW,
  areaH,
  canvasW,
  canvasH,
}: PreviewStageGeometryInput): { fit: number; width: number; height: number; gutterY: number } {
  if (![canvasW, canvasH].every((value) => Number.isFinite(value) && value > 0)) {
    return { fit: 1, width: 0, height: 0, gutterY: 0 };
  }

  if (!(areaW > 0 && areaH > 0)) {
    const fit = PREVIEW_STAGE_FALLBACK_WIDTH_PX / canvasW;
    return {
      fit,
      width: Math.round(canvasW * fit),
      height: Math.round(canvasH * fit),
      gutterY: 0,
    };
  }

  const gutterY = Math.min(
    PREVIEW_STAGE_VERTICAL_GUTTER_PX,
    Math.max(0, (areaH - PREVIEW_STAGE_MIN_VISIBLE_HEIGHT_PX) / 2),
  );
  const usableHeight = Math.max(1, areaH - gutterY * 2);
  const fit = Math.min(areaW / canvasW, usableHeight / canvasH);
  return {
    fit,
    width: Math.round(canvasW * fit),
    height: Math.round(canvasH * fit),
    gutterY,
  };
}
