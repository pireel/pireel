import { normalizePortrait, portraitWantsFace, PORTRAIT_FRAME_LONG, type PortraitLook, type PortraitReading, type PortraitTrackProvider } from '@pireel/studio-engine/portrait';
import { planPortrait } from '@pireel/studio-engine/portrait-render';
import { studioProviders } from '@pireel/studio-engine/providers';
import type { ShotFilter } from '@pireel/studio-engine/composition';
import { createPortraitNode, type PortraitNode } from './portrait-node';

const KEPT = 12;
const MAX_SOURCES = 64;
const MAX_SIGS = 64;
const MAX_STAGE_POOL = 2;
const readings = new Map<string, Promise<PortraitReading | null>>();
const sources = new Map<string, Promise<string | null>>();
const sigs = new Map<string, string>();
const stagePool: OffscreenCanvas[] = [];
let liveCanvas: OffscreenCanvas | null = null;
let node: PortraitNode | null | undefined;
let warned = false;

function acquireStage(width: number, height: number): OffscreenCanvas {
  const stage = stagePool.pop() ?? new OffscreenCanvas(width, height);
  if (stage.width !== width) stage.width = width;
  if (stage.height !== height) stage.height = height;
  return stage;
}

function recycleStage(stage: OffscreenCanvas): void {
  if (stagePool.length < MAX_STAGE_POOL) {
    stagePool.push(stage);
  } else {
    stage.width = 0;
    stage.height = 0;
  }
}

export function releasePortraitNode(options?: { clearSigs?: boolean }): void {
  if (node) node.dispose();
  node = undefined;
  readings.clear();
  sources.clear();
  if (options?.clearSigs) sigs.clear();
  while (stagePool.length) {
    const stage = stagePool.pop()!;
    stage.width = 0;
    stage.height = 0;
  }
  if (liveCanvas) {
    liveCanvas.width = 0;
    liveCanvas.height = 0;
    liveCanvas = null;
  }
}

export function notePortraitSource(url: string, sig: string): void {
  sigs.delete(url);
  sigs.set(url, sig);
  while (sigs.size > MAX_SIGS) sigs.delete(sigs.keys().next().value!);
}

export function portraitAvailable(): boolean {
  return !!studioProviders().portrait;
}

export function portraitOf(color: ShotFilter | null | undefined): PortraitLook | null {
  return normalizePortrait(color?.portrait) ?? null;
}

function nodeFor(): PortraitNode | null {
  if (node === undefined || node?.lost()) node = createPortraitNode();
  return node;
}

export function readPortrait(frame: ImageBitmap, key: string, face: boolean): Promise<PortraitReading | null> {
  const provider = studioProviders().portrait;
  if (!provider) return Promise.resolve(null);
  const cacheKey = `${key}|${face ? 1 : 0}`;
  const hit = readings.get(cacheKey) ?? (face ? null : readings.get(`${key}|1`));
  if (hit) {
    readings.delete(cacheKey);
    readings.set(cacheKey, hit);
    return hit;
  }
  const live = () => {
    const k = Math.min(1, PORTRAIT_FRAME_LONG / Math.max(frame.width, frame.height));
    const width = Math.max(1, Math.round(frame.width * k));
    const height = Math.max(1, Math.round(frame.height * k));
    const canvas = liveCanvas ?? (liveCanvas = new OffscreenCanvas(width, height));
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return Promise.resolve(null);
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(frame, 0, 0, width, height);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    return provider(new Uint8Array(rgba.buffer, rgba.byteOffset, rgba.byteLength), width, height, face);
  };
  const track = studioProviders().portraitTrack;
  const work = (track ? analysed(track, key).then((reading) => reading ?? live()) : live()).catch((error: unknown) => {
    readings.delete(cacheKey);
    if (!warned) {
      warned = true;
      console.warn('[studio] the portrait effects could not read a frame', error);
    }
    return null;
  });
  readings.set(cacheKey, work);
  while (readings.size > KEPT) readings.delete(readings.keys().next().value!);
  return work;
}

async function analysed(track: PortraitTrackProvider, key: string): Promise<PortraitReading | null> {
  const at = key.lastIndexOf('@');
  const source = key.slice(0, at);
  const t = Number(key.slice(at + 1));
  if (at <= 0 || !Number.isFinite(t)) return null;
  let known = sources.get(source);
  if (!known) {
    known = track.source(source, sigs.get(source)).catch(() => null);
    sources.set(source, known);
    while (sources.size > MAX_SOURCES) sources.delete(sources.keys().next().value!);
  }
  const sourceKey = await known;
  if (!sourceKey) return null;
  const answer = await track.at(sourceKey, t).catch(() => null);
  if (answer && 'reading' in answer) return answer.reading;
  if (answer && 'unknown' in answer) sources.delete(source);
  return null;
}

export async function portraitFrame(frame: ImageBitmap, color: ShotFilter | null | undefined, key: string): Promise<ImageBitmap> {
  const look = portraitOf(color);
  if (!look) return frame;
  const reading = await readPortrait(frame, key, portraitWantsFace(look));
  if (!reading) return frame;
  const plan = planPortrait(look, reading, frame.width, frame.height);
  if (!plan) return frame;
  const out = nodeFor()?.bitmap(frame, plan, reading) ?? null;
  if (!out) return frame;
  frame.close();
  return out;
}

export function portraitKey(source: string, srcT: number): string {
  return `${source}@${srcT.toFixed(4)}`;
}

type DrawContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export interface PortraitDrawable { draw: (ctx: DrawContext, x: number, y: number, width: number, height: number) => void }

export async function portraitDrawable<T extends PortraitDrawable>(sample: T, width: number, height: number, color: ShotFilter | null | undefined, key: string): Promise<{ drawable: T | PortraitDrawable; release: () => void }> {
  if (!portraitOf(color) || !portraitAvailable()) return { drawable: sample, release: () => {} };
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  const stage = acquireStage(w, h);
  let input: ImageBitmap | null = null;
  try {
    const ctx = stage.getContext('2d');
    if (!ctx) return { drawable: sample, release: () => {} };
    ctx.clearRect(0, 0, w, h);
    sample.draw(ctx, 0, 0, w, h);
    input = stage.transferToImageBitmap();
  } finally {
    recycleStage(stage);
  }
  let out: ImageBitmap;
  try {
    out = await portraitFrame(input, color, key);
  } catch (error) {
    input.close();
    throw error;
  }
  return {
    drawable: { draw: (target, x, y, dw, dh) => target.drawImage(out, x, y, dw, dh) },
    release: () => out.close(),
  };
}
