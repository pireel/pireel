import { t } from './i18n';

const MAX_CANVAS_POOL = 4;
const canvasPool: OffscreenCanvas[] = [];

type GeometryModule = typeof import('./geometry');
type ObjectMatteModule = typeof import('./object-matte-frame');

let geometryPromise: Promise<GeometryModule> | null = null;
let objectMattePromise: Promise<ObjectMatteModule> | null = null;
let loadedObjectMatte: ObjectMatteModule | null = null;

function loadGeometry(): Promise<GeometryModule> {
  if (!geometryPromise) {
    geometryPromise = import('./geometry').catch((error: unknown) => {
      geometryPromise = null;
      throw error;
    });
  }
  return geometryPromise;
}

function loadObjectMatte(): Promise<ObjectMatteModule> {
  if (!objectMattePromise) {
    objectMattePromise = import('./object-matte-frame')
      .then((mod) => {
        loadedObjectMatte = mod;
        return mod;
      })
      .catch((error: unknown) => {
        objectMattePromise = null;
        throw error;
      });
  }
  return objectMattePromise;
}

function acquireCanvas(width: number, height: number): OffscreenCanvas {
  const canvas = canvasPool.pop() ?? new OffscreenCanvas(width, height);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  return canvas;
}

function shrinkCanvas(canvas: OffscreenCanvas): void {
  canvas.width = 0;
  canvas.height = 0;
}

function recycleCanvas(canvas: OffscreenCanvas | null): void {
  if (!canvas) return;
  if (canvasPool.length < MAX_CANVAS_POOL) canvasPool.push(canvas);
  else shrinkCanvas(canvas);
}

function closeSafe(bitmap: ImageBitmap | null | undefined): void {
  if (!bitmap) return;
  try {
    bitmap.close();
  } catch {
  }
}

function stageFrame(frame: ImageBitmap): { canvas: OffscreenCanvas; ctx: OffscreenCanvasRenderingContext2D; width: number; height: number } | null {
  if (typeof OffscreenCanvas === 'undefined' || !(frame.width > 0 && frame.height > 0)) return null;
  const width = frame.width;
  const height = frame.height;
  const canvas = acquireCanvas(width, height);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    recycleCanvas(canvas);
    throw new Error(t('ui.personCutout.canvasUnavailable'));
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.clearRect(0, 0, width, height);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(frame, 0, 0);
  return { canvas, ctx, width, height };
}

export function releaseCutoutScratch(): void {
  while (canvasPool.length) shrinkCanvas(canvasPool.pop()!);
  loadedObjectMatte?.releaseObjectMatteScratch();
}

export async function personCutoutFrame(frame: ImageBitmap, stream?: import('./person-matte').MatteStream): Promise<ImageBitmap> {
  let mask: ImageBitmap | null = null;
  let staged: ReturnType<typeof stageFrame> = null;
  try {
    const { segmentPersonMask } = await loadGeometry();
    staged = stageFrame(frame);
    mask = await segmentPersonMask(frame, stream);
    if (!mask) throw new Error(t('ui.personCutout.unavailable'));
    if (!staged) throw new Error(t('ui.personCutout.canvasUnavailable'));
    staged.ctx.globalCompositeOperation = 'destination-in';
    staged.ctx.drawImage(mask, 0, 0, staged.width, staged.height);
    return staged.canvas.transferToImageBitmap();
  } finally {
    recycleCanvas(staged?.canvas ?? null);
    closeSafe(mask);
    closeSafe(frame);
  }
}

export interface CutoutKeep {
  people?: boolean;
  objects?: import('@pireel/studio-engine/object-matte').ObjectMatte;
}

export async function cutoutFrame(frame: ImageBitmap, keep: CutoutKeep, srcT: number, stream?: import('./person-matte').MatteStream): Promise<ImageBitmap> {
  if (keep.people && !keep.objects) return personCutoutFrame(frame, stream);
  const masks: ImageBitmap[] = [];
  let staged: ReturnType<typeof stageFrame> = null;
  let union: OffscreenCanvas | null = null;
  try {
    const tasks: Array<Promise<void>> = [];
    staged = stageFrame(frame);
    if (keep.people) {
      tasks.push(
        loadGeometry()
          .then(({ segmentPersonMask }) => segmentPersonMask(frame, stream))
          .then((people) => {
            if (!people) throw new Error(t('ui.personCutout.unavailable'));
            masks.push(people);
          }),
      );
    }
    if (keep.objects) {
      const matte = keep.objects;
      tasks.push(
        loadObjectMatte()
          .then(({ objectMatteMask }) => objectMatteMask(matte, srcT))
          .then((objects) => {
            if (!objects) throw new Error(t('ui.objectCutout.unavailable'));
            masks.push(objects);
          }),
      );
    }
    const settled = await Promise.allSettled(tasks);
    const failed = settled.find((entry): entry is PromiseRejectedResult => entry.status === 'rejected');
    if (failed) throw failed.reason;
    if (!staged) throw new Error(t('ui.personCutout.canvasUnavailable'));
    const { canvas, ctx, width, height } = staged;
    if (masks.length > 1) {
      union = acquireCanvas(width, height);
      const uctx = union.getContext('2d');
      if (!uctx) throw new Error(t('ui.personCutout.canvasUnavailable'));
      uctx.globalCompositeOperation = 'source-over';
      uctx.clearRect(0, 0, width, height);
      uctx.imageSmoothingEnabled = true;
      uctx.imageSmoothingQuality = 'high';
      uctx.globalCompositeOperation = 'lighter';
      for (const mask of masks) uctx.drawImage(mask, 0, 0, width, height);
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(union, 0, 0);
    } else {
      ctx.globalCompositeOperation = 'destination-in';
      ctx.drawImage(masks[0]!, 0, 0, width, height);
    }
    return canvas.transferToImageBitmap();
  } finally {
    recycleCanvas(union);
    recycleCanvas(staged?.canvas ?? null);
    for (const mask of masks) closeSafe(mask);
    closeSafe(frame);
  }
}
