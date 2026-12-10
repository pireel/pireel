'use client';


import type * as OrtNs from 'onnxruntime-web';
import type { MediaPictureScores } from '@pireel/studio-engine/media-search';
import { studioProviders } from '@pireel/studio-engine/providers';
import { siglipTokenizer, type TextTokenizer } from './siglip-tokenizer';
import { kvGet, kvSet } from './idb-kv';
import { FRAME_SEARCH_MODEL, FRAME_SEARCH_REV, frameSearchUrls, ortWasmUrls } from './matte-assets';

export const libraryPictureKey = (contentSig: string) => `lib:${contentSig}`;

export const LIBRARY_VIDEO_FRAMES = 900;

export const LIBRARY_STEP_SEC = 2;

export const FRAME_STEP_SEC = 1;

interface ClipConfig { imageSize: number; mean: number[]; std: number[]; contextLength: number; dim: number }
interface ClipVocabulary { config: ClipConfig; tokenizer: TextTokenizer }
interface ClipImageModel { ort: typeof OrtNs; image: OrtNs.InferenceSession; config: ClipConfig }
interface ClipTextModel { ort: typeof OrtNs; text: OrtNs.InferenceSession }

export interface FrameIndex { times: Float32Array; vectors: Float32Array; dim: number }

function retrying<T>(load: () => Promise<T | null>): () => Promise<T | null> {
  let loading: Promise<T | null> | null = null;
  return () => {
    if (loading) return loading;
    const attempt = load().catch((error: unknown) => {
      console.warn('[studio/frame-search] model failed to load', error);
      return null;
    });
    loading = attempt;
    void attempt.then((value) => { if (!value && loading === attempt) loading = null; });
    return attempt;
  };
}

async function onnxRuntime(): Promise<typeof OrtNs> {
  const ort = await import('onnxruntime-web');
  const wasm = ortWasmUrls(ort.env.versions?.web);
  ort.env.wasm.wasmPaths = { wasm: wasm.wasm, mjs: wasm.mjs };
  return ort;
}

const loadVocabulary = retrying(async (): Promise<ClipVocabulary> => {
  const urls = frameSearchUrls();
  const [config, pieces] = await Promise.all([
    fetch(urls.config).then((r) => { if (!r.ok) throw new Error(`config ${r.status}`); return r.json() as Promise<ClipConfig>; }),
    fetch(urls.vocab).then((r) => { if (!r.ok) throw new Error(`vocab ${r.status}`); return r.json() as Promise<string[]>; }),
  ]);
  return { config, tokenizer: siglipTokenizer(pieces, config.contextLength) };
});

const loadImageModel = retrying(async (): Promise<ClipImageModel | null> => {
  if (typeof navigator === 'undefined' || !('gpu' in navigator)) return null;
  const vocabulary = await loadVocabulary();
  if (!vocabulary) return null;
  const ort = await onnxRuntime();
  const image = await serial(() => ort.InferenceSession.create(frameSearchUrls().image, { executionProviders: ['webgpu'], graphOptimizationLevel: 'all' }));
  return { ort, image, config: vocabulary.config };
});

const loadTextModel = retrying(async (): Promise<ClipTextModel> => {
  const ort = await onnxRuntime();
  const text = await serial(() => ort.InferenceSession.create(frameSearchUrls().text, { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }));
  return { ort, text };
});

let queue: Promise<unknown> = Promise.resolve();
function serial<T>(run: () => Promise<T>): Promise<T> {
  const next = queue.then(run, run);
  queue = next.catch(() => undefined);
  return next;
}

function embedImage(model: ClipImageModel, pixels: Uint8ClampedArray): Promise<Float32Array> {
  return serial(async () => {
    const { imageSize: S, mean, std } = model.config;
    const n = S * S;
    const chw = new Float32Array(3 * n);
    for (let i = 0; i < n; i++) for (let c = 0; c < 3; c++) chw[c * n + i] = (pixels[i * 4 + c]! / 255 - mean[c]!) / std[c]!;
    const input = new model.ort.Tensor('float32', chw, [1, 3, S, S]);
    try {
      const out = await model.image.run({ pixels: input });
      try { return new Float32Array((await out.embedding!.getData()) as Float32Array); }
      finally { for (const tensor of Object.values(out)) tensor.dispose(); }
    } finally { input.dispose(); }
  });
}

export async function imageEmbedder(): Promise<{ size: number; embed: (pixels: Uint8ClampedArray) => Promise<Float32Array> } | null> {
  const vocabulary = await loadVocabulary();
  if (!vocabulary) return null;
  const size = vocabulary.config.imageSize;
  const own = async (pixels: Uint8ClampedArray) => {
    const model = await loadImageModel();
    if (!model) throw new Error('no image encoder');
    return embedImage(model, pixels);
  };
  const host = studioProviders().frameSearchImage;
  if (!host) return (await loadImageModel()) ? { size, embed: own } : null;
  let hostFailed = false;
  return {
    size,
    embed: async (pixels) => {
      if (!hostFailed) {
        const embedded = await host(new Uint8Array(pixels.buffer, pixels.byteOffset, pixels.byteLength), size).catch((error: unknown) => {
          console.warn('[studio/frame-search] the host could not embed a frame, embedding here', error);
          return null;
        });
        if (embedded) return embedded;
        hostFailed = true;
      }
      return own(pixels);
    },
  };
}

export async function embedText(query: string): Promise<Float32Array | null> {
  const vocabulary = await loadVocabulary();
  if (!vocabulary) return null;
  const ids = vocabulary.tokenizer.encode(query);
  const host = studioProviders().frameSearchText;
  if (host) {
    const embedded = await host(ids).catch((error: unknown) => {
      console.warn('[studio/frame-search] the host could not embed the query, embedding it here', error);
      return null;
    });
    if (embedded) return embedded;
  }
  const model = await loadTextModel();
  if (!model) return null;
  return serial(async () => {
    const input = new model.ort.Tensor('int64', BigInt64Array.from(ids, (id) => BigInt(id)), [1, ids.length]);
    const out = await model.text.run({ tokens: input });
    return new Float32Array((await out.embedding!.getData()) as Float32Array);
  });
}

const indexes = new Map<string, FrameIndex>();
const running = new Map<string, Promise<FrameIndex | null>>();
const storeKey = (sig: string) => `frames:${FRAME_SEARCH_MODEL}:${FRAME_SEARCH_REV}:${sig}${sig.startsWith('lib:') ? ':dense' : ''}`;

export interface IndexProgress { done: number; total: number }
const IDLE: IndexProgress = { done: 0, total: 0 };
let progress = IDLE;
const progressWatchers = new Set<() => void>();
export const indexProgress = {
  get: (): IndexProgress => progress,
  set(next: IndexProgress): void {
    progress = next.total > next.done ? next : IDLE;
    for (const watcher of progressWatchers) watcher();
  },
  subscribe(watcher: () => void): () => void {
    progressWatchers.add(watcher);
    return () => void progressWatchers.delete(watcher);
  },
};

export async function cachedFrameIndex(sig: string): Promise<FrameIndex | null> {
  const known = indexes.get(sig);
  if (known) return known;
  try {
    const stored = (await kvGet(storeKey(sig))) as FrameIndex | undefined;
    if (stored?.times instanceof Float32Array && stored.vectors instanceof Float32Array && stored.dim > 0) {
      indexes.set(sig, stored);
      return stored;
    }
  } catch {}
  return null;
}

function remember(sig: string, index: FrameIndex): FrameIndex {
  indexes.set(sig, index);
  void kvSet(storeKey(sig), index).catch(() => undefined);
  return index;
}

async function hostIndex(sig: string, step: number, maxFrames?: number, signal?: AbortSignal): Promise<FrameIndex | null> {
  const host = studioProviders().frameSearchIndex;
  const contentSig = sig.startsWith('lib:') ? sig.slice(4) : sig;
  if (!host || !contentSig.startsWith('pireel2:')) return null;
  const built = await host(contentSig, step, maxFrames, signal).catch((error: unknown) => {
    if (!signal?.aborted) console.warn('[studio/frame-search] the host could not index the video, indexing it here', error);
    return null;
  });
  return built?.times.length ? { times: built.times, vectors: built.vectors, dim: built.dim } : null;
}

export const isIndexing = (sig: string): boolean => running.has(sig);

export function indexSource(sig: string, open: () => Promise<Blob | string | null>, signal?: AbortSignal, options: { maxFrames?: number; step?: number } = {}): Promise<FrameIndex | null> {
  const pending = running.get(sig);
  if (pending) return pending;
  const job = (async (): Promise<FrameIndex | null> => {
    const cached = await cachedFrameIndex(sig);
    if (cached) return cached;
    const every = options.step ?? FRAME_STEP_SEC;
    const built = await hostIndex(sig, every, options.maxFrames, signal);
    if (signal?.aborted) return null;
    if (built) return remember(sig, built);
    const embedder = await imageEmbedder();
    const source = embedder ? await open() : null;
    if (!embedder || !source || signal?.aborted) return null;
    const { ALL_FORMATS, BlobSource, Input, UrlSource, VideoSampleSink } = await import('mediabunny');
    const input = new Input({ source: typeof source === 'string' ? new UrlSource(source) : new BlobSource(source), formats: ALL_FORMATS });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) return null;
      const t0 = Math.max(0, await input.getFirstTimestamp());
      const duration = (await input.computeDuration()) - t0;
      const S = embedder.size;
      const canvas = new OffscreenCanvas(S, S);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      const step = options.maxFrames ? Math.max(every, duration / options.maxFrames) : every;
      const stamps: number[] = [];
      for (let t = step / 2; t < duration; t += step) stamps.push(t);
      if (!stamps.length) stamps.push(0);
      const times: number[] = [];
      const vectors: Float32Array[] = [];
      const sink = new VideoSampleSink(track);
      for await (const sample of sink.samplesAtTimestamps(stamps.map((t) => t + t0))) {
        if (signal?.aborted) { sample?.close(); return null; }
        if (!sample) continue;
        const w = sample.displayWidth;
        const h = sample.displayHeight;
        const side = Math.min(w, h);
        ctx.clearRect(0, 0, S, S);
        const scale = S / side;
        sample.draw(ctx as unknown as CanvasRenderingContext2D, (S - w * scale) / 2, (S - h * scale) / 2, w * scale, h * scale);
        const t = sample.timestamp - t0;
        sample.close();
        vectors.push(await embedder.embed(ctx.getImageData(0, 0, S, S).data));
        times.push(t);
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      if (!vectors.length) return null;
      const dim = vectors[0]!.length;
      const flat = new Float32Array(vectors.length * dim);
      vectors.forEach((vector, i) => flat.set(vector, i * dim));
      return remember(sig, { times: Float32Array.from(times), vectors: flat, dim });
    } catch (error) {
      console.warn('[studio/frame-search] indexing failed', error);
      return null;
    } finally {
      await input.dispose();
    }
  })();
  running.set(sig, job);
  void job.finally(() => running.delete(sig));
  return job;
}

export function indexImage(key: string, open: () => Promise<Blob | null>): Promise<FrameIndex | null> {
  const pending = running.get(key);
  if (pending) return pending;
  const job = (async (): Promise<FrameIndex | null> => {
    const cached = await cachedFrameIndex(key);
    if (cached) return cached;
    const embedder = await imageEmbedder();
    const blob = embedder ? await open() : null;
    if (!embedder || !blob) return null;
    try {
      const bitmap = await createImageBitmap(blob);
      const S = embedder.size;
      const canvas = new OffscreenCanvas(S, S);
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) { bitmap.close(); return null; }
      const scale = S / Math.min(bitmap.width, bitmap.height);
      ctx.drawImage(bitmap, (S - bitmap.width * scale) / 2, (S - bitmap.height * scale) / 2, bitmap.width * scale, bitmap.height * scale);
      bitmap.close();
      const vector = await embedder.embed(ctx.getImageData(0, 0, S, S).data);
      const index: FrameIndex = { times: Float32Array.of(0), vectors: vector, dim: vector.length };
      indexes.set(key, index);
      void kvSet(storeKey(key), index).catch(() => undefined);
      return index;
    } catch (error) {
      console.warn('[studio/frame-search] image indexing failed', error);
      return null;
    }
  })();
  running.set(key, job);
  void job.finally(() => running.delete(key));
  return job;
}

export const PICTURE_FLOOR = 0.045;

const ITEM_FROM_Z = 2;
const ITEM_SPAN_Z = 2.5;

export async function pictureMatches(query: string, keys: readonly string[]): Promise<Map<string, number>> {
  const ready = (await Promise.all(keys.map(async (key) => ({ key, index: await cachedFrameIndex(key) })))).filter((item) => item.index);
  const out = new Map<string, number>();
  if (!ready.length) return out;
  const q = await embedText(query);
  if (!q) return out;
  const all: number[] = [];
  const best = ready.map(({ key, index }) => {
    const { times, vectors, dim } = index!;
    let top = -Infinity;
    for (let f = 0; f < times.length; f++) {
      let dot = 0;
      for (let d = 0; d < dim; d++) dot += vectors[f * dim + d]! * q[d]!;
      all.push(dot);
      top = Math.max(top, dot);
    }
    return { key, top };
  });
  if (all.length < 3) return out;
  const mean = all.reduce((a, b) => a + b, 0) / all.length;
  const sd = Math.sqrt(all.reduce((a, b) => a + (b - mean) ** 2, 0) / all.length) || 1;
  for (const { key, top } of best) {
    if (top < PICTURE_FLOOR) continue;
    const strength = Math.max(0, Math.min(1, ((top - mean) / sd - ITEM_FROM_Z) / ITEM_SPAN_Z));
    if (strength > 0) out.set(key, strength);
  }
  return out;
}

export interface PictureMoment { id: string; at: number; from: number; to: number; score: number }

const MOMENT_KEEP = 0.85;
const MOMENT_LIMIT = 12;

export async function pictureMoments(query: string, sources: readonly { id: string; keys: readonly string[] }[], limit = MOMENT_LIMIT): Promise<PictureMoment[]> {
  const ready: { id: string; index: FrameIndex }[] = [];
  for (const source of sources) {
    for (const key of source.keys) {
      const index = await cachedFrameIndex(key);
      if (!index) continue;
      ready.push({ id: source.id, index });
      break;
    }
  }
  if (!ready.length) return [];
  const q = await embedText(query);
  if (!q) return [];
  const scored = ready.map(({ id, index }) => {
    const { times, vectors, dim } = index;
    const scores = new Float32Array(times.length);
    for (let f = 0; f < times.length; f++) {
      let dot = 0;
      for (let d = 0; d < dim; d++) dot += vectors[f * dim + d]! * q[d]!;
      scores[f] = dot;
    }
    return { id, times, scores };
  });
  let top = -Infinity;
  for (const { scores } of scored) for (const score of scores) top = Math.max(top, score);
  if (top < PICTURE_FLOOR) return [];
  const floor = Math.max(PICTURE_FLOOR, top * MOMENT_KEEP);
  const moments: PictureMoment[] = [];
  for (const { id, times, scores } of scored) {
    const half = times.length > 1 ? (times[1]! - times[0]!) / 2 : 0;
    let open: PictureMoment | null = null;
    for (let f = 0; f < times.length; f++) {
      const score = scores[f]!;
      if (score < floor) {
        open = null;
        continue;
      }
      if (!open) {
        open = { id, at: times[f]!, from: Math.max(0, times[f]! - half), to: times[f]! + half, score };
        moments.push(open);
      } else {
        open.to = times[f]! + half;
        if (score > open.score) {
          open.score = score;
          open.at = times[f]!;
        }
      }
    }
  }
  return moments.sort((a, b) => b.score - a.score).slice(0, limit);
}

export async function pictureScores(query: string, sources: readonly { source: string; sig: string }[]): Promise<MediaPictureScores[]> {
  const ready = (await Promise.all(sources.map(async (item) => ({ ...item, index: await cachedFrameIndex(item.sig) })))).filter((item) => item.index);
  if (!ready.length) return [];
  const q = await embedText(query);
  if (!q) return [];
  return ready.map(({ source, index }) => {
    const { times, vectors, dim } = index!;
    const scores = new Array<number>(times.length);
    for (let f = 0; f < times.length; f++) {
      let dot = 0;
      for (let d = 0; d < dim; d++) dot += vectors[f * dim + d]! * q[d]!;
      scores[f] = dot;
    }
    return { source, times: Array.from(times), scores, floor: PICTURE_FLOOR };
  });
}
