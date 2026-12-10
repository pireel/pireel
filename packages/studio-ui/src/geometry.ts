'use client';


import { GRID_H, GRID_W, type FrameGeom, type SafeZone, safeZoneForRange } from '@pireel/studio-engine/geometry-math';
import { EDITORIAL_FACE_LONG_EDGE, GEOMETRY_LONG_EDGE, geometryFrame, geometryQuality, geometryStamps, measureFrameQuality, MESH_JAW_OPEN, mouthObservation, QUALITY_LONG_EDGE, readingFromMesh, type CropScale, type FaceBox, type FaceReading, type Rgba } from '@pireel/studio-engine/frame-analysis';
import type { EditorialFaceObservation } from '@pireel/studio-engine/mouth-state';
import type { FrameMotionVector, FrameQualityObservation } from '@pireel/studio-engine/visual-quality';
import type { StudioProviders } from '@pireel/studio-engine/providers';
import { editorSignal } from './editor-lifetime';
import { t } from './i18n';

export type { NRect, FrameGeom, FacesFrame, SafeZone } from '@pireel/studio-engine/geometry-math';
export { safeZoneForRange } from '@pireel/studio-engine/geometry-math';
export { readingFromMesh, type FaceReading } from '@pireel/studio-engine/frame-analysis';


let _note: string | null = null;
export function geomNote(): string {
  return _note ?? t('common.notRunYet');
}

interface FaceTasks {
  label: string;
  editorial: ((frame: Rgba) => Promise<FaceBox[]>) | null;
  geometry: ((frame: Rgba) => Promise<FaceBox[]>) | null;
  read: ((face: Rgba) => Promise<FaceReading | null>) | null;
  segment: ((frame: Rgba) => Promise<(x: number, y: number) => number>) | null;
}

const bytes = (frame: Rgba): Uint8Array => (frame.data instanceof Uint8Array ? frame.data : new Uint8Array(frame.data.buffer, frame.data.byteOffset, frame.data.byteLength));

const imageData = (frame: Rgba): ImageData =>
  new ImageData(frame.data instanceof Uint8ClampedArray ? frame.data as Uint8ClampedArray<ArrayBuffer> : new Uint8ClampedArray(frame.data.buffer as ArrayBuffer, frame.data.byteOffset, frame.data.byteLength), frame.width, frame.height);

const frameCanvases = new WeakMap<Rgba, HTMLCanvasElement>();

function canvasFrame(canvas: HTMLCanvasElement): Rgba {
  const frame = { data: canvas.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height };
  frameCanvases.set(frame, canvas);
  return frame;
}

const canvasCrop: CropScale = (image, x, y, w, h, width, height) => {
  let source = frameCanvases.get(image);
  if (!source) {
    source = document.createElement('canvas');
    source.width = image.width;
    source.height = image.height;
    source.getContext('2d')!.putImageData(imageData(image), 0, 0);
  }
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx = out.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(source, x, y, w, h, 0, 0, width, height);
  return { data: ctx.getImageData(0, 0, width, height).data, width, height };
};

const pixelBox = (rel: { x: number; y: number; w: number; h: number }, score: number, width: number, height: number): FaceBox => {
  const bound = (v: number, max: number) => Math.max(0, Math.min(max, Math.trunc(v)));
  return { originX: bound(rel.x * width, width), originY: bound(rel.y * height, height), width: bound(rel.w * width, width), height: bound(rel.h * height, height), score };
};

function maskSampler(mask: Float32Array, mw: number, mh: number, width: number, height: number): (x: number, y: number) => number {
  return (x, y) => {
    const fx = Math.min(mw - 1, Math.max(0, (x + 0.5) * (mw / width) - 0.5));
    const fy = Math.min(mh - 1, Math.max(0, (y + 0.5) * (mh / height) - 0.5));
    const x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(mw - 1, x0 + 1), y1 = Math.min(mh - 1, y0 + 1);
    const wx = fx - x0, wy = fy - y0;
    return (mask[y0 * mw + x0]! * (1 - wx) + mask[y0 * mw + x1]! * wx) * (1 - wy) + (mask[y1 * mw + x0]! * (1 - wx) + mask[y1 * mw + x1]! * wx) * wy;
  };
}

export async function faceTasks(): Promise<FaceTasks> {
  const host = (await import('@pireel/studio-engine/providers')).studioProviders().faceModels;
  if (!host) return { label: 'app', editorial: null, geometry: null, read: null, segment: null };
  const detect = (kind: 'editorial' | 'geometry') => async (frame: Rgba): Promise<FaceBox[]> => {
    const [detector, minScore, minSuppression] = kind === 'editorial' ? (['full', 0.35, 0.25] as const) : (['short', 0.5, 0.3] as const);
    const found = await host.detect(bytes(frame), frame.width, frame.height, detector, minScore, minSuppression);
    if (!found) throw new Error('no detector');
    return found.map((d) => pixelBox(d.rel, d.score, frame.width, frame.height));
  };
  return {
    label: 'app',
    editorial: detect('editorial'),
    geometry: detect('geometry'),
    read: async (face) => {
      const mesh = await host.mesh(bytes(face), face.width, face.height);
      if (!mesh) return null;
      const marks = mesh.landmarks;
      return readingFromMesh((index) => (index * 3 + 1 < marks.length ? { x: marks[index * 3]!, y: marks[index * 3 + 1]! } : undefined), mesh.blendshapes[MESH_JAW_OPEN] ?? null);
    },
    segment: async (frame) => {
      const mask = await host.segment(bytes(frame), frame.width, frame.height);
      if (!mask) throw new Error('no segmenter');
      const side = Math.round(Math.sqrt(mask.length));
      return maskSampler(mask, side, side, frame.width, frame.height);
    },
  };
}

async function hostScan<T>(file: File, run: (scans: NonNullable<StudioProviders['frameScans']>, sig: string, signal?: AbortSignal) => Promise<T | null>): Promise<T | null> {
  const signal = editorSignal();
  const scans = (await import('@pireel/studio-engine/providers')).studioProviders().frameScans;
  if (!scans) return null;
  const { durableFileSig } = await import('./media');
  const sig = await durableFileSig(file).catch(() => null);
  if (!sig?.startsWith('pireel2:')) return null;
  return run(scans, sig, signal).catch((error: unknown) => {
    if (signal?.aborted) throw error;
    console.warn('[studio/geometry] the host could not scan the video, scanning it here', error);
    return null;
  });
}

export async function analyzeMouthAtTimes(
  file: File,
  requestedTimes: readonly number[],
): Promise<EditorialFaceObservation[]> {
  const stamps = [...new Set(requestedTimes
    .filter((time) => Number.isFinite(time) && time >= 0)
    .map((time) => Math.round(time * 1_000) / 1_000))]
    .sort((a, b) => a - b);
  if (!stamps.length) return [];
  const hosted = await hostScan(file, (scans, sig, signal) => scans.mouths(sig, stamps, signal));
  if (hosted?.length) return hosted;
  const { editorial: detectFaces, read: readFace } = await faceTasks();
  if (!detectFaces || !readFace) return [];
  const { ALL_FORMATS, BlobSource, Input, VideoSampleSink } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return [];
    const vw = track.displayWidth || 720;
    const vh = track.displayHeight || 1280;
    const scale = Math.min(1, EDITORIAL_FACE_LONG_EDGE / Math.max(vw, vh));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(8, Math.round(vw * scale));
    canvas.height = Math.max(8, Math.round(vh * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return [];
    const t0 = Math.max(0, await input.getFirstTimestamp());
    const sink = new VideoSampleSink(track);
    const observations: EditorialFaceObservation[] = [];
    for await (const sample of sink.samplesAtTimestamps(stamps.map((stamp) => stamp + t0))) {
      if (!sample) continue;
      const timeSec = sample.timestamp - t0;
      sample.draw(ctx as unknown as CanvasRenderingContext2D, 0, 0, canvas.width, canvas.height);
      sample.close();
      observations.push(await mouthObservation(timeSec, canvasFrame(canvas), { editorial: detectFaces, read: readFace }, canvasCrop));
    }
    return observations;
  } catch (error) {
    console.warn('[studio/geometry] mouth scan failed:', error instanceof Error ? error.message : String(error));
    return [];
  } finally {
    await input.dispose();
  }
}

type GeometryTasks = { label: string; geometry: NonNullable<FaceTasks['geometry']>; segment: NonNullable<FaceTasks['segment']> };
async function geometryTasks(): Promise<GeometryTasks | null> {
  const { label, geometry, segment } = await faceTasks();
  return geometry && segment ? { label, geometry, segment } : null;
}


export async function segmentPersonMask(src: ImageBitmap, stream?: import('./person-matte').MatteStream): Promise<ImageBitmap | null> {
  try {
    const host = (await import('@pireel/studio-engine/providers')).studioProviders().personMatte;
    return host ? await host(src, { still: !stream, ...(stream ? { stream } : {}) }).catch(() => null) : null;
  } catch {
    return null;
  } finally {
    try {
      src.close();
    } catch {
    }
  }
}

export async function analyzeGeometry(
  file: File,
  durationSec: number,
  onProgress?: (done: number, total: number) => void,
): Promise<FrameGeom[] | null> {
  return (await analyzeGeometryAndQuality(file, durationSec, onProgress)).frames;
}

export async function analyzeGeometryAndQuality(
  file: File,
  durationSec: number,
  onProgress?: (done: number, total: number) => void,
): Promise<{ frames: FrameGeom[] | null; quality: FrameQualityObservation[] }> {
  const hosted = await hostScan(file, (scans, sig, signal) => scans.geometry(sig, durationSec, signal));
  if (hosted?.frames.length) {
    onProgress?.(hosted.frames.length, hosted.frames.length);
    _note = t('common.analyzedFrames', { n: hosted.frames.length, delegate: 'app', subject: hosted.frames.filter((f) => f.occ.some((v) => v)).length, occ: hosted.frames.length ? Math.round((hosted.frames.reduce((s, f) => s + f.occ.reduce((a, v) => a + v, 0), 0) / hosted.frames.length / (GRID_W * GRID_H)) * 100) : 0, face: hosted.frames.filter((f) => f.face).length });
    return hosted;
  }
  const mp = await geometryTasks();

  const { ALL_FORMATS, BlobSource, Input, VideoSampleSink } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) {
      _note = t('common.noVideoTrackGeometry');
      return { frames: null, quality: [] };
    }
    const vw = track.displayWidth || 720;
    const vh = track.displayHeight || 1280;
    const scale = Math.min(1, GEOMETRY_LONG_EDGE / Math.max(vw, vh));
    const cw = Math.max(2, Math.round(vw * scale));
    const ch = Math.max(2, Math.round(vh * scale));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { frames: null, quality: [] };
    const qualityScale = Math.min(1, QUALITY_LONG_EDGE / Math.max(cw, ch));
    const qualityCanvas = document.createElement('canvas');
    qualityCanvas.width = Math.max(8, Math.round(cw * qualityScale));
    qualityCanvas.height = Math.max(8, Math.round(ch * qualityScale));

    const stamps = geometryStamps(durationSec);

    const t0 = Math.max(0, await input.getFirstTimestamp());
    const sink = new VideoSampleSink(track);
    const out: FrameGeom[] = [];
    const quality: FrameQualityObservation[] = [];
    let previousLuma: Float32Array | null = null;
    let previousMotion: FrameMotionVector | null = null;
    const total = stamps.length;
    let done = 0;
    for await (const sample of sink.samplesAtTimestamps(stamps.map((s) => s + t0))) {
      if (!sample) continue;
      const t = sample.timestamp - t0;
      sample.draw(ctx as unknown as CanvasRenderingContext2D, 0, 0, cw, ch);
      sample.close();
      const frame = canvasFrame(canvas);
      const measured = measureFrameQuality(canvasCrop(frame, 0, 0, cw, ch, qualityCanvas.width, qualityCanvas.height), previousLuma, previousMotion);
      previousLuma = measured.luma;
      previousMotion = measured.motion;
      const inferred = mp ? await geometryFrame(frame, mp) : null;
      if (inferred) out.push({ t, ...inferred });
      quality.push(geometryQuality(t, measured, inferred));
      done += 1;
      onProgress?.(done, total);
    }
    const withSubject = out.filter((f) => f.occ.some((v) => v)).length;
    const faceHits = out.filter((f) => f.face).length;
    const avgOcc = out.length ? Math.round((out.reduce((s, f) => s + f.occ.reduce((a, v) => a + v, 0), 0) / out.length / (GRID_W * GRID_H)) * 100) : 0;
    if (mp) _note = t('common.analyzedFrames', { n: out.length, delegate: mp.label, subject: withSubject, occ: avgOcc, face: faceHits });
    return { frames: mp ? out : null, quality };
  } catch (e) {
    _note = t('common.geometryPassErrorMsg', { msg: e instanceof Error ? e.message : String(e) });
    console.warn('[studio/geometry]', _note);
    return { frames: null, quality: [] };
  } finally {
    await input.dispose();
  }
}

export async function analyzeQualityAtTimes(
  file: File,
  requestedTimes: readonly number[],
  onProgress?: (done: number, total: number) => void,
): Promise<FrameQualityObservation[]> {
  const stamps = [...new Set(requestedTimes
    .filter((time) => Number.isFinite(time) && time >= 0)
    .map((time) => Math.round(time * 1_000) / 1_000))]
    .sort((a, b) => a - b);
  if (!stamps.length) return [];
  const { ALL_FORMATS, BlobSource, Input, VideoSampleSink } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return [];
    const vw = track.displayWidth || 720;
    const vh = track.displayHeight || 1280;
    const decodeScale = Math.min(1, 128 / Math.max(vw, vh));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(8, Math.round(vw * decodeScale));
    canvas.height = Math.max(8, Math.round(vh * decodeScale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return [];
    const qualityScale = Math.min(1, QUALITY_LONG_EDGE / Math.max(canvas.width, canvas.height));
    const qualityCanvas = document.createElement('canvas');
    qualityCanvas.width = Math.max(8, Math.round(canvas.width * qualityScale));
    qualityCanvas.height = Math.max(8, Math.round(canvas.height * qualityScale));
    const t0 = Math.max(0, await input.getFirstTimestamp());
    const sink = new VideoSampleSink(track);
    const quality: FrameQualityObservation[] = [];
    let previousLuma: Float32Array | null = null;
    let previousMotion: FrameMotionVector | null = null;
    let previousTime: number | null = null;
    let done = 0;
    for await (const sample of sink.samplesAtTimestamps(stamps.map((stamp) => stamp + t0))) {
      if (!sample) continue;
      const timeSec = sample.timestamp - t0;
      if (previousTime != null && timeSec - previousTime > 0.5) {
        previousLuma = null;
        previousMotion = null;
      }
      sample.draw(ctx as unknown as CanvasRenderingContext2D, 0, 0, canvas.width, canvas.height);
      sample.close();
      const measured = measureFrameQuality(canvasCrop(canvasFrame(canvas), 0, 0, canvas.width, canvas.height, qualityCanvas.width, qualityCanvas.height), previousLuma, previousMotion);
      const longEdge = Math.max(qualityCanvas.width, qualityCanvas.height);
      quality.push({
        timeSec,
        sharpness: measured.sharpness,
        exposure: measured.exposure,
        stability: measured.stability,
        brightness: measured.mean,
        ...(measured.motion ? { motion: { dx: measured.motion.dx / longEdge, dy: measured.motion.dy / longEdge } } : {}),
        ...(measured.change != null ? { change: measured.change } : {}),
      });
      previousLuma = measured.luma;
      previousMotion = measured.motion;
      previousTime = timeSec;
      done += 1;
      onProgress?.(done, stamps.length);
    }
    return quality;
  } catch (error) {
    console.warn('[studio/geometry] fine quality scan failed:', error instanceof Error ? error.message : String(error));
    return [];
  } finally {
    await input.dispose();
  }
}

export async function analyzeGeometryRange(file: File, start: number, end: number, frames = 6): Promise<FrameGeom[] | null> {
  const mp = await geometryTasks();
  if (!mp) return null;
  const { ALL_FORMATS, BlobSource, Input, VideoSampleSink } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return null;
    const vw = track.displayWidth || 720;
    const vh = track.displayHeight || 1280;
    const scale = Math.min(1, GEOMETRY_LONG_EDGE / Math.max(vw, vh));
    const cw = Math.max(2, Math.round(vw * scale));
    const ch = Math.max(2, Math.round(vh * scale));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    const span = Math.max(0, end - start);
    const n = Math.max(1, Math.round(frames));
    const stamps = Array.from({ length: n }, (_, i) => Math.max(0, start) + (span * (i + 0.5)) / n);
    const t0 = Math.max(0, await input.getFirstTimestamp());
    const sink = new VideoSampleSink(track);
    const out: FrameGeom[] = [];
    for await (const sample of sink.samplesAtTimestamps(stamps.map((s) => s + t0))) {
      if (!sample) continue;
      const t = sample.timestamp - t0;
      sample.draw(ctx as unknown as CanvasRenderingContext2D, 0, 0, cw, ch);
      sample.close();
      out.push({ t, ...(await geometryFrame(canvasFrame(canvas), mp)) });
    }
    return out.length ? out : null;
  } catch (e) {
    console.warn('[studio/geometry] interval geometry failed:', e instanceof Error ? e.message : String(e));
    return null;
  } finally {
    await input.dispose();
  }
}

export async function detectFrameAt(file: File, t: number): Promise<SafeZone | null> {
  const mp = await geometryTasks();
  if (!mp) return null;
  const { ALL_FORMATS, BlobSource, Input, VideoSampleSink } = await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return null;
    const vw = track.displayWidth || 720;
    const vh = track.displayHeight || 1280;
    const scale = Math.min(1, GEOMETRY_LONG_EDGE / Math.max(vw, vh));
    const cw = Math.max(2, Math.round(vw * scale));
    const ch = Math.max(2, Math.round(vh * scale));
    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return null;
    const t0 = Math.max(0, await input.getFirstTimestamp());
    const sink = new VideoSampleSink(track);
    for await (const sample of sink.samplesAtTimestamps([Math.max(0, t) + t0])) {
      if (!sample) continue;
      sample.draw(ctx as unknown as CanvasRenderingContext2D, 0, 0, cw, ch);
      sample.close();
      const fg: FrameGeom = { t, ...(await geometryFrame(canvasFrame(canvas), mp)) };
      return safeZoneForRange([fg], t, t);
    }
    return null;
  } catch {
    return null;
  } finally {
    await input.dispose();
  }
}
