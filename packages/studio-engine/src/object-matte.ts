export interface ObjectPromptPoint { x: number; y: number; keep: boolean }
export interface ObjectPromptBox { x: number; y: number; w: number; h: number }
export interface ObjectPromptAt { t: number; points?: ObjectPromptPoint[]; box?: ObjectPromptBox }
export interface ObjectMatteJob { from: number; to: number; objects: Array<{ prompts: ObjectPromptAt[] }> }

export interface ObjectMatte extends ObjectMatteJob {
  key: string;
  sig: string;
}

export interface ShotCutout {
  people: boolean;
  objects?: ObjectMatte;
}

export interface ObjectMaskReading { coverage: number; box: ObjectPromptBox | null }

export interface ObjectTrackSummary {
  key: string;
  from: number;
  step: number;
  count: number;
  objects: Array<{ present: number; lost: Array<[number, number]>; prompts: Array<{ t: number } & ObjectMaskReading> }>;
}

export interface ObjectMatteProvider {
  track(contentSig: string, job: ObjectMatteJob, signal?: AbortSignal): Promise<ObjectTrackSummary | null>;
  frame(key: string, t: number): Promise<Uint8Array | null>;
  at(key: string, t: number, x: number, y: number): Promise<number>;
}

export const OBJECT_MATTE_SIZE = 256;
export const OBJECT_MATTE_PAD_SEC = 1;

const share = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;

export function validObjectPrompt(value: unknown): value is Omit<ObjectPromptAt, 't'> {
  const prompt = value as Partial<ObjectPromptAt> | null;
  if (!prompt || typeof prompt !== 'object') return false;
  const points = prompt.points ?? [];
  const box = prompt.box;
  if (!Array.isArray(points) || points.length > 32) return false;
  if (!points.every((p) => !!p && share(p.x) && share(p.y) && typeof p.keep === 'boolean')) return false;
  if (box !== undefined && !(box && share(box.x) && share(box.y) && share(box.w) && share(box.h) && box.w > 0 && box.h > 0)) return false;
  return points.length > 0 || !!box;
}

export function isObjectMatte(value: unknown): value is ObjectMatte {
  const matte = value as Partial<ObjectMatte> | null;
  return !!matte && typeof matte === 'object' && typeof matte.key === 'string' && /^[0-9a-f]{32}$/.test(matte.key)
    && typeof matte.sig === 'string' && matte.sig.length > 0
    && typeof matte.from === 'number' && Number.isFinite(matte.from)
    && typeof matte.to === 'number' && Number.isFinite(matte.to) && matte.to > matte.from
    && Array.isArray(matte.objects) && matte.objects.length >= 1
    && matte.objects.every((object) => Array.isArray(object?.prompts) && object.prompts.length >= 1
      && object.prompts.every((prompt) => typeof prompt?.t === 'number' && Number.isFinite(prompt.t) && validObjectPrompt(prompt)));
}

export function matteJob(matte: ObjectMatte): ObjectMatteJob {
  return { from: matte.from, to: matte.to, objects: matte.objects };
}

export function matteSpan(sourceInSec: number, sourceOutSec: number, durationSec?: number): { from: number; to: number } {
  const rawFrom = Math.max(0, sourceInSec - OBJECT_MATTE_PAD_SEC);
  const rawTo = Math.max(rawFrom, sourceOutSec + OBJECT_MATTE_PAD_SEC);
  const to = durationSec && durationSec > 0 ? Math.min(rawTo, durationSec) : rawTo;
  return { from: Math.min(rawFrom, to), to };
}

export function matteCovers(matte: ObjectMatte, sourceInSec: number, sourceOutSec: number): boolean {
  return matte.from <= sourceInSec + 1e-3 && matte.to >= sourceOutSec - 1e-3;
}

export const OBJECT_MODEL_REV = 'edgetam-1';

export function canonicalMatteJob(sig: string, job: ObjectMatteJob): string {
  const r = (v: number) => Math.round(v * 10_000) / 10_000;
  return JSON.stringify({
    rev: OBJECT_MODEL_REV, sig, from: r(job.from), to: r(job.to),
    objects: job.objects.map((object) => object.prompts.map((prompt) => [
      r(prompt.t),
      (prompt.points ?? []).map((point) => [r(point.x), r(point.y), point.keep ? 1 : 0]),
      prompt.box ? [r(prompt.box.x), r(prompt.box.y), r(prompt.box.w), r(prompt.box.h)] : null,
    ])),
  });
}

export async function objectMatteKey(sig: string, job: ObjectMatteJob): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonicalMatteJob(sig, job)));
  return [...new Uint8Array(digest).slice(0, 16)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
