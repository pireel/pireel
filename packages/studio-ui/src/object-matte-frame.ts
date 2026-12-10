import { studioProviders } from '@pireel/studio-engine/providers';
import { matteJob, OBJECT_MATTE_SIZE, type ObjectMatte, type ObjectTrackSummary } from '@pireel/studio-engine/object-matte';

const RETRY_MS = 150;
const MAX_KEYS = 64;
const runs = new Map<string, Promise<ObjectTrackSummary | null>>();
const keys = new Map<string, string>();
let alphaSize = 0;
let alphaPixels: Uint8ClampedArray<ArrayBuffer> | null = null;
let alphaImageData: ImageData | null = null;

function rememberKey(from: string, to: string): void {
  keys.delete(from);
  keys.set(from, to);
  while (keys.size > MAX_KEYS) keys.delete(keys.keys().next().value!);
}

export function objectMatteAvailable(): boolean {
  return !!studioProviders().objectMatte;
}

export function trackObjectMatte(matte: ObjectMatte): Promise<ObjectTrackSummary | null> {
  const provider = studioProviders().objectMatte;
  if (!provider) return Promise.resolve(null);
  const known = runs.get(matte.key);
  if (known) return known;
  const run = provider.track(matte.sig, matteJob(matte)).then((summary) => {
    if (summary && summary.key !== matte.key) rememberKey(matte.key, summary.key);
    return summary;
  }).finally(() => runs.delete(matte.key));
  runs.set(matte.key, run);
  return run;
}

export async function objectMatteAlpha(matte: ObjectMatte, t: number): Promise<Uint8Array | null> {
  const provider = studioProviders().objectMatte;
  if (!provider) return null;
  const keyOf = () => keys.get(matte.key) ?? matte.key;
  const first = await provider.frame(keyOf(), t);
  if (first) return first;
  let settled = false;
  const run = trackObjectMatte(matte).finally(() => { settled = true; });
  run.catch(() => undefined);
  while (!settled) {
    const alpha = await provider.frame(keyOf(), t);
    if (alpha) return alpha;
    await Promise.race([run.catch(() => null), new Promise((resolve) => setTimeout(resolve, RETRY_MS))]);
  }
  await run;
  return provider.frame(keyOf(), t);
}

export function alphaBitmap(alpha: Uint8Array, size = OBJECT_MATTE_SIZE): Promise<ImageBitmap> {
  const count = size * size;
  if (alphaSize !== size || !alphaPixels || !alphaImageData) {
    alphaSize = size;
    alphaPixels = new Uint8ClampedArray(count * 4);
    alphaPixels.fill(255);
    alphaImageData = new ImageData(alphaPixels, size, size);
  }
  for (let i = 0; i < count; i++) alphaPixels[i * 4 + 3] = alpha[i]!;
  return createImageBitmap(alphaImageData);
}

export async function objectMatteMask(matte: ObjectMatte, t: number): Promise<ImageBitmap | null> {
  const alpha = await objectMatteAlpha(matte, t);
  return alpha ? alphaBitmap(alpha) : null;
}

export function releaseObjectMatteScratch(): void {
  alphaSize = 0;
  alphaPixels = null;
  alphaImageData = null;
}
