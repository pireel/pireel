import {
  parseLocalImageLocator,
  shotFilterCss,
  supplementalVisualDraw,
  type PictureDrawResult,
  type PictureRect,
  type SupplementalVisualMediaClip,
} from '@pireel/studio-engine/composition';
import { normalizeColor } from '@pireel/studio-engine/color-grade';
import { colorForRange } from '@pireel/studio-engine/color-luts';
import { PICTURE_EFFECT_STILL_SEC } from '@pireel/studio-engine/picture-effects';
import { t } from './i18n';
import { materializeRemoteMedia } from './remote-media';
import { loadLocalVideo } from './local-media';
import { gradedBitmap } from './color-lut-store';
import { pictureEffectsBitmap, treatedDrawable, treatStages, type TreatStages } from './picture-effects-frame';

export interface SampledVisualVideo {
  sourceWidth: number;
  sourceHeight: number;
  fullRange?: boolean;
  sample: { draw: (ctx: VisualCanvasContext, x: number, y: number, width: number, height: number) => void };
}

type VisualCanvasContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type PortraitFrameModule = typeof import('./portrait-frame');
type PersonCutoutModule = typeof import('./person-cutout-frame');

const MAX_MATTE_POOL = 4;
const mattePool: OffscreenCanvas[] = [];
let tintCanvas: OffscreenCanvas | null = null;
let portraitFramePromise: Promise<PortraitFrameModule> | null = null;
let personCutoutPromise: Promise<PersonCutoutModule> | null = null;
let loadedPersonCutout: PersonCutoutModule | null = null;

function loadPortraitFrame(): Promise<PortraitFrameModule> {
  if (!portraitFramePromise) {
    portraitFramePromise = import('./portrait-frame').catch((error: unknown) => {
      portraitFramePromise = null;
      throw error;
    });
  }
  return portraitFramePromise;
}

function loadPersonCutout(): Promise<PersonCutoutModule> {
  if (!personCutoutPromise) {
    personCutoutPromise = import('./person-cutout-frame')
      .then((mod) => {
        loadedPersonCutout = mod;
        return mod;
      })
      .catch((error: unknown) => {
        personCutoutPromise = null;
        throw error;
      });
  }
  return personCutoutPromise;
}

function acquireMatteCanvas(width: number, height: number): OffscreenCanvas {
  const canvas = mattePool.pop() ?? new OffscreenCanvas(width, height);
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  return canvas;
}

function recycleMatteCanvas(canvas: OffscreenCanvas): void {
  if (mattePool.length < MAX_MATTE_POOL) {
    mattePool.push(canvas);
  } else {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function releaseExportVisualScratch(): void {
  while (mattePool.length) {
    const canvas = mattePool.pop()!;
    canvas.width = 0;
    canvas.height = 0;
  }
  if (tintCanvas) {
    tintCanvas.width = 0;
    tintCanvas.height = 0;
    tintCanvas = null;
  }
  gradedBlobs.clear();
  loadedPersonCutout?.releaseCutoutScratch?.();
}

export async function loadExportVideoFile(source: string, localFiles: Map<string, File>): Promise<File> {
  const local = localFiles.get(source);
  if (local) return local;
  try {
    return (await materializeRemoteMedia(source, { name: 'visual-clip.mp4', type: 'video/mp4' })).file;
  } catch {
    throw new Error(t('workbench.failedFetchInsertClip'));
  }
}

export async function loadVisualImageFile(visual: Pick<SupplementalVisualMediaClip, 'clipId' | 'source'>): Promise<File> {
  const localSig = parseLocalImageLocator(visual.source);
  const file = localSig
    ? await loadLocalVideo(localSig)
    : (await materializeRemoteMedia(visual.source, {
        name: `visual-${visual.clipId}.image`,
        type: 'image/png',
      })).file;
  if (!file) throw new Error(`Local image is unavailable on this device: ${localSig}`);
  return file;
}

const gradedImages = new WeakSet<ImageBitmap>();

export function gradeImageBitmap(bitmap: ImageBitmap, filter: SupplementalVisualMediaClip['filter']): ImageBitmap {
  const graded = filter ? gradedBitmap(bitmap, bitmap.width, bitmap.height, filter) : null;
  if (graded) bitmap.close();
  const treated = pictureEffectsBitmap(graded ?? bitmap, filter, PICTURE_EFFECT_STILL_SEC);
  if (treated === bitmap) return bitmap;
  gradedImages.add(treated);
  return treated;
}

const gradedBlobs = new Map<string, Promise<Blob | null>>();
const GRADED_BLOBS_KEPT = 24;

export function gradedImageBlob(visual: Pick<SupplementalVisualMediaClip, 'clipId' | 'source' | 'filter'>): Promise<Blob | null> {
  const color = normalizeColor(visual.filter);
  if (!color) return Promise.resolve(null);
  const key = `${visual.source}\n${JSON.stringify(color)}`;
  const hit = gradedBlobs.get(key);
  if (hit) return hit;
  const work = loadVisualImageFile(visual)
    .then((file) => createImageBitmap(file))
    .then(async (bitmap) => {
      const graded = gradeImageBitmap(bitmap, color);
      if (!gradedImages.has(graded)) {
        graded.close();
        return null;
      }
      const canvas = new OffscreenCanvas(graded.width, graded.height);
      try {
        const renderer = canvas.getContext('bitmaprenderer');
        if (!renderer) {
          graded.close();
          return null;
        }
        renderer.transferFromImageBitmap(graded);
        return await canvas.convertToBlob({ type: 'image/png' });
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    })
    .catch((error: unknown) => {
      console.warn('[studio] a graded picture could not be made', visual.clipId, error);
      gradedBlobs.delete(key);
      return null;
    });
  gradedBlobs.set(key, work);
  while (gradedBlobs.size > GRADED_BLOBS_KEPT) gradedBlobs.delete(gradedBlobs.keys().next().value!);
  return work;
}

export async function loadVisualImageBitmaps(
  visuals: readonly SupplementalVisualMediaClip[],
): Promise<Map<string, ImageBitmap>> {
  const images = new Map<string, ImageBitmap>();
  await Promise.all(visuals.filter((visual) => visual.kind === 'image').map(async (visual) => {
    images.set(visual.clipId, gradeImageBitmap(await createImageBitmap(await loadVisualImageFile(visual)), visual.filter));
  }));
  return images;
}

export function activeVisualMedia(
  visuals: readonly SupplementalVisualMediaClip[],
  timelineTime: number,
): SupplementalVisualMediaClip[] {
  return visuals.filter((visual) => (
    timelineTime >= visual.startSec - 1e-6 && timelineTime < visual.endSec - 1e-6
  ));
}

export function regionPlacement(draw: Pick<PictureDrawResult, 'window' | 'region'>, sourceWidth: number, sourceHeight: number): PictureRect {
  const kx = draw.window.w / Math.max(1e-9, draw.region.w);
  const ky = draw.window.h / Math.max(1e-9, draw.region.h);
  return { x: draw.window.x - draw.region.x * kx, y: draw.window.y - draw.region.y * ky, w: Math.max(1, sourceWidth) * kx, h: Math.max(1, sourceHeight) * ky };
}

export function clipToWindow(ctx: VisualCanvasContext, draw: Pick<PictureDrawResult, 'window' | 'radius'>): void {
  ctx.beginPath();
  if (draw.radius > 0) ctx.roundRect(draw.window.x, draw.window.y, draw.window.w, draw.window.h, draw.radius);
  else ctx.rect(draw.window.x, draw.window.y, draw.window.w, draw.window.h);
  ctx.clip();
}

export function drawSupplementalVisualMedia(args: {
  ctx: VisualCanvasContext;
  visuals: readonly SupplementalVisualMediaClip[];
  timelineTime: number;
  imageBitmaps: ReadonlyMap<string, ImageBitmap>;
  videoSamples: ReadonlyMap<string, SampledVisualVideo>;
  targetWidth: number;
  targetHeight: number;
  scaleX: number;
  scaleY: number;
  outline?: { ids: ReadonlySet<string>; kept: Map<string, number> };
}): void {
  const { ctx, visuals, timelineTime, imageBitmaps, videoSamples, targetWidth, targetHeight, scaleX, scaleY, outline } = args;
  const canvas = { width: targetWidth, height: targetHeight };
  for (const visual of activeVisualMedia(visuals, timelineTime)) {
    const image = imageBitmaps.get(visual.clipId);
    const video = image ? undefined : videoSamples.get(visual.clipId);
    const source = image ? { width: image.width, height: image.height } : video ? { width: video.sourceWidth, height: video.sourceHeight } : null;
    if (!source) continue;
    const draw = supplementalVisualDraw(visual, timelineTime, source, canvas);
    if (draw.opacity <= 0.0001) continue;
    const rect = regionPlacement(draw, source.width, source.height);
    ctx.save();
    ctx.setTransform(scaleX, 0, 0, scaleY, 0, 0);
    ctx.globalAlpha *= draw.opacity;
    ctx.filter = visual.kind === 'image' && !(image && gradedImages.has(image)) ? shotFilterCss(visual.filter) : 'none';
    clipToWindow(ctx, draw);
    if (image) {
      ctx.drawImage(image, rect.x, rect.y, rect.w, rect.h);
    } else if (video) {
      video.sample.draw(ctx, rect.x, rect.y, rect.w, rect.h);
      if (outline?.ids.has(visual.clipId)) {
        const tint = tintedKeep(video, outline.kept, visual.clipId);
        if (tint) ctx.drawImage(tint, rect.x, rect.y, rect.w, rect.h);
      }
    }
    ctx.restore();
  }
}

const TINT_SIDE = 640;

function tintedKeep(video: SampledVisualVideo, kept: Map<string, number>, clipId: string): OffscreenCanvas | null {
  const scale = Math.min(1, TINT_SIDE / Math.max(video.sourceWidth, video.sourceHeight));
  const width = Math.max(1, Math.round(video.sourceWidth * scale));
  const height = Math.max(1, Math.round(video.sourceHeight * scale));
  const canvas = tintCanvas ?? (tintCanvas = new OffscreenCanvas(width, height));
  if (canvas.width !== width) canvas.width = width;
  if (canvas.height !== height) canvas.height = height;
  const tctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!tctx) return null;
  tctx.globalCompositeOperation = 'source-over';
  tctx.clearRect(0, 0, width, height);
  video.sample.draw(tctx, 0, 0, width, height);
  const alpha = tctx.getImageData(0, 0, width, height).data;
  let solid = 0;
  for (let i = 3; i < alpha.length; i += 4) if (alpha[i]! >= 128) solid++;
  kept.set(clipId, Math.round((solid / (width * height)) * 1000) / 1000);
  tctx.globalCompositeOperation = 'source-in';
  tctx.fillStyle = 'rgba(255,0,255,0.55)';
  tctx.fillRect(0, 0, width, height);
  return canvas;
}

export function disposeVisualImageBitmaps(images: ReadonlyMap<string, ImageBitmap>): void {
  for (const image of images.values()) image.close();
}

export async function prepareVisualPortraits(visuals: readonly SupplementalVisualMediaClip[], samples: Map<string, SampledVisualVideo>, time: number): Promise<() => void> {
  const releases: Array<() => void> = [];
  const release = () => releases.forEach((done) => done());
  try {
    let mod: PortraitFrameModule | null = null;
    for (const visual of activeVisualMedia(visuals, time)) {
      const source = samples.get(visual.clipId);
      if (!source || !visual.filter?.portrait) continue;
      const srcT = visual.sourceInSec + (time - visual.startSec) * ((visual.sourceOutSec - visual.sourceInSec) / Math.max(1e-9, visual.endSec - visual.startSec));
      mod ??= await loadPortraitFrame();
      const portrayed = await mod.portraitDrawable(source.sample, source.sourceWidth, source.sourceHeight, visual.filter, mod.portraitKey(visual.source, srcT));
      releases.push(portrayed.release);
      samples.set(visual.clipId, { ...source, sample: portrayed.drawable });
    }
    return release;
  } catch (error) { release(); throw error; }
}

export async function prepareVisualPersonMattes(visuals: readonly SupplementalVisualMediaClip[], samples: Map<string, SampledVisualVideo>, time: number): Promise<() => void> {
  const owned: ImageBitmap[] = [];
  const release = () => owned.forEach(bitmap => bitmap.close());
  try {
    let cut: PersonCutoutModule | null = null;
    for (const visual of activeVisualMedia(visuals, time)) {
      if (!visual.personMatte && !visual.objectMatte) continue;
      const source = samples.get(visual.clipId);
      if (!source) throw new Error(t('ui.personCutout.sourceUnreadable'));
      const canvas = acquireMatteCanvas(source.sourceWidth, source.sourceHeight);
      let input: ImageBitmap | null = null;
      try {
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error(t('ui.personCutout.canvasUnavailable'));
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        source.sample.draw(ctx, 0, 0, canvas.width, canvas.height);
        input = canvas.transferToImageBitmap();
      } finally {
        recycleMatteCanvas(canvas);
      }
      const srcT = visual.sourceInSec + (time - visual.startSec) * ((visual.sourceOutSec - visual.sourceInSec) / Math.max(1e-9, visual.endSec - visual.startSec));
      let handoff: ImageBitmap | null = input;
      try {
        cut ??= await loadPersonCutout();
        const stream = { id: `export:${visual.clipId}`, t: time };
        const frame = handoff;
        handoff = null;
        const bitmap = visual.objectMatte
          ? await cut.cutoutFrame(frame, { people: !!visual.personMatte, objects: visual.objectMatte }, srcT, stream)
          : await cut.personCutoutFrame(frame, stream);
        owned.push(bitmap);
        samples.set(visual.clipId, { ...source, sample: { draw: (target, x, y, width, height) => target.drawImage(bitmap, x, y, width, height) } });
      } finally {
        handoff?.close?.();
      }
    }
    return release;
  } catch (error) { release(); throw error; }
}

export function gradeVisualVideos(visuals: readonly SupplementalVisualMediaClip[], samples: Map<string, SampledVisualVideo>, time: number, stages: Map<string, TreatStages>): void {
  for (const visual of activeVisualMedia(visuals, time)) {
    const source = samples.get(visual.clipId);
    if (!source || !visual.filter) continue;
    let stage = stages.get(visual.clipId);
    if (!stage) stages.set(visual.clipId, (stage = treatStages()));
    samples.set(visual.clipId, { ...source, sample: treatedDrawable(source.sample, source.sourceWidth, source.sourceHeight, colorForRange(visual.filter, !!source.fullRange), time - visual.startSec, stage) });
  }
}
