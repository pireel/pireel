import { normalizePictureEffects, type PictureEffect } from '@pireel/studio-engine/picture-effects';
import type { ShotFilter } from '@pireel/studio-engine/composition';
import { gradedDrawable, type Drawable } from './color-lut-store';
import { createPictureEffectNode, type PictureEffectNode } from './picture-effect-node';

let node: PictureEffectNode | null | undefined;
function effectNode(): PictureEffectNode | null {
  if (node === undefined || node?.lost()) node = createPictureEffectNode();
  return node;
}

export function releasePictureEffectNode(): void {
  if (node) node.dispose();
  node = undefined;
}

export function pictureEffectsOf(color: ShotFilter | null | undefined): PictureEffect[] | null {
  return normalizePictureEffects(color?.effects) ?? null;
}

export function pictureEffectsBitmap(bitmap: ImageBitmap, color: ShotFilter | null | undefined, timeSec: number): ImageBitmap {
  const effects = pictureEffectsOf(color);
  if (!effects) return bitmap;
  const out = effectNode()?.bitmap(bitmap, bitmap.width, bitmap.height, effects, timeSec) ?? null;
  if (!out) return bitmap;
  bitmap.close();
  return out;
}

export function pictureEffectsDrawable(sample: Drawable, effects: readonly PictureEffect[] | null | undefined, timeSec: number, width: number, height: number, stage = new OffscreenCanvas(2, 2)): Drawable {
  const list = normalizePictureEffects(effects);
  if (!list) return sample;
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (stage.width !== w) stage.width = w;
  if (stage.height !== h) stage.height = h;
  const g = stage.getContext('2d');
  const current = effectNode();
  if (!g || !current) return sample;
  g.clearRect(0, 0, w, h);
  sample.draw(g, 0, 0, w, h);
  if (!current.render(stage, w, h, list, timeSec)) return sample;
  g.clearRect(0, 0, w, h);
  g.drawImage(current.canvas, 0, 0);
  return { draw: (ctx, x, y, dw, dh) => ctx.drawImage(stage, x, y, dw, dh) };
}

export interface TreatStages { grade: OffscreenCanvas; effects: OffscreenCanvas }

export function treatStages(): TreatStages {
  return { grade: new OffscreenCanvas(2, 2), effects: new OffscreenCanvas(2, 2) };
}

export function releaseTreatStages(stages: TreatStages): void {
  stages.grade.width = 0;
  stages.grade.height = 0;
  stages.effects.width = 0;
  stages.effects.height = 0;
}

export function treatedDrawable(sample: Drawable, width: number, height: number, color: ShotFilter | null | undefined, timeSec: number, stages: TreatStages = treatStages()): Drawable {
  return pictureEffectsDrawable(gradedDrawable(sample, width, height, color, stages.grade), color?.effects, timeSec, width, height, stages.effects);
}
