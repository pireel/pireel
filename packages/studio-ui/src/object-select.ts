import { clipCutout, setClipCutout } from '@pireel/studio-engine/clip-cutout';
import type { EditorDocumentV2, MediaTimelineClip } from '@pireel/studio-engine/editor-document/types';
import {
  matteSpan, objectMatteKey, validObjectPrompt,
  type ObjectMatte, type ObjectMatteProvider, type ObjectPromptAt, type ObjectTrackSummary,
} from '@pireel/studio-engine/object-matte';

export interface ObjectPick { points?: ObjectPromptAt['points']; box?: ObjectPromptAt['box'] }

export interface SelectObjectsInput {
  clipId: string;
  frame?: number;
  objects?: readonly ObjectPick[];
  people?: boolean;
  mode?: 'replace' | 'add';
}

export interface SelectionTarget { clip: MediaTimelineClip; sig: string; srcT: number; frame: number; durationSec?: number }

export type Located = { ok: true; target: SelectionTarget } | { ok: false; error: string; fix?: string; elsewhere?: true };

export function locateSelection(document: EditorDocumentV2, clipId: string, frame?: number): Located {
  for (const track of document.timeline.tracks) {
    const clip = track.clips.find((candidate) => candidate.id === clipId);
    if (!clip) continue;
    if (clip.kind === 'narrative') return { ok: false, error: `${clipId} is a story-spine clip: cut it out first, then choose objects on the cut-out copy.`, fix: 'set_clip_properties cutout true on the spine clip makes a cut-out copy on a lane over the talk (the reply names it); call select_objects on that clip.' };
    if (clip.kind !== 'media') return { ok: false, error: `${clipId} has no footage to cut out.` };
    const asset = document.assets[clip.assetId];
    if (asset?.kind !== 'video') return { ok: false, error: `${clipId} is not a video clip.`, fix: 'A still picture is cut out with prepare_local_asset treatment subject-cutout.' };
    const sig = asset.locator.localSig;
    if (!sig) return { ok: false, elsewhere: true, error: `The footage of ${clipId} is not on this computer.`, fix: 'Objects are followed in footage stored on this device; import the file here first.' };
    const at = frame ?? clip.startFrame;
    if (!Number.isInteger(at) || at < clip.startFrame || at >= clip.startFrame + clip.durationFrames) {
      return { ok: false, error: `frame ${String(frame)} is outside ${clipId} (frames ${clip.startFrame}–${clip.startFrame + clip.durationFrames - 1}).` };
    }
    const rate = (clip.sourceOutSec - clip.sourceInSec) / Math.max(1, clip.durationFrames);
    return { ok: true, target: { clip, sig, frame: at, srcT: clip.sourceInSec + (at - clip.startFrame + 0.5) * rate, ...(asset.metadata?.durationSec ? { durationSec: asset.metadata.durationSec } : {}) } };
  }
  return { ok: false, error: `Clip does not exist: ${clipId}` };
}

export function parsePicks(raw: unknown): { picks: ObjectPick[] } | { error: string } {
  if (raw === undefined) return { picks: [] };
  if (!Array.isArray(raw)) return { error: 'objects is a list of {box} or {points} entries.' };
  const picks: ObjectPick[] = [];
  for (const [index, entry] of raw.entries()) {
    const item = (entry ?? {}) as Record<string, unknown>;
    const points = Array.isArray(item.points) ? (item.points as Array<Record<string, unknown>>).map((point) => ({ x: Number(point?.x), y: Number(point?.y), keep: point?.keep !== false })) : undefined;
    const box = item.box && typeof item.box === 'object' ? item.box as ObjectPick['box'] : undefined;
    const pick = { ...(points?.length ? { points } : {}), ...(box ? { box } : {}) };
    if (!validObjectPrompt(pick)) return { error: `objects[${index}] needs a box {x,y,w,h} or points [{x,y}] with every number in 0–1.` };
    picks.push(pick);
  }
  return { picks };
}

export async function plannedMatte(target: SelectionTarget, picks: readonly ObjectPick[], mode: 'replace' | 'add'): Promise<ObjectMatte | null> {
  const before = clipCutout(target.clip)?.objects;
  const fresh = picks.map((pick) => ({ prompts: [{ t: target.srcT, ...pick }] }));
  const kept = mode === 'add' && before ? before.objects : [];
  const objects = [...kept, ...fresh];
  if (!objects.length) return null;
  const span = mode === 'add' && before ? { from: before.from, to: before.to } : matteSpan(target.clip.sourceInSec, target.clip.sourceOutSec, target.durationSec);
  const job = { ...span, objects };
  return { key: await objectMatteKey(target.sig, job), sig: target.sig, ...job };
}

export function applySelection(document: EditorDocumentV2, clipId: string, matte: ObjectMatte | null, people: boolean | undefined): ReturnType<typeof setClipCutout> {
  const found = document.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === clipId);
  const keepPeople = people ?? (found ? !!clipCutout(found)?.people : false);
  return setClipCutout(document, clipId, matte || keepPeople ? { people: keepPeople, ...(matte ? { objects: matte } : {}) } : null);
}

export interface SelectionReport {
  objects: Array<{ coverage: number; box: { x: number; y: number; w: number; h: number } | null; lostFrames?: Array<[number, number]> }>;
  tracking: 'done' | 'running' | 'failed';
  error?: string;
}

export function selectionReport(target: SelectionTarget, matte: ObjectMatte, summary: ObjectTrackSummary | null, state: 'done' | 'running' | 'failed', fallback?: Array<{ coverage: number; box: SelectionReport['objects'][number]['box'] }>): SelectionReport {
  const { clip } = target;
  const rate = (clip.sourceOutSec - clip.sourceInSec) / Math.max(1, clip.durationFrames);
  const toFrame = (sec: number) => Math.min(clip.startFrame + clip.durationFrames, Math.max(clip.startFrame, Math.round(clip.startFrame + (sec - clip.sourceInSec) / rate)));
  const objects = matte.objects.map((object, index) => {
    const own = summary?.objects[index];
    const prompt = own?.prompts.find((reading) => Math.abs(reading.t - target.srcT) < 1e-3) ?? own?.prompts.at(-1);
    const lost = (own?.lost ?? []).map(([from, to]) => [toFrame(from), toFrame(to)] as [number, number]).filter(([from, to]) => to > from);
    return { coverage: prompt?.coverage ?? fallback?.[index]?.coverage ?? 0, box: prompt?.box ?? fallback?.[index]?.box ?? null, ...(lost.length ? { lostFrames: lost } : {}) };
  });
  return { objects, tracking: state };
}

export interface SelectDeps {
  document: () => EditorDocumentV2;
  commit: (next: EditorDocumentV2) => boolean;
  provider: ObjectMatteProvider;
  waitMs?: number;
}

export async function startSelection(deps: SelectDeps, target: SelectionTarget, matte: ObjectMatte): Promise<{ summary: ObjectTrackSummary | null; state: 'done' | 'running' | 'failed'; error?: string }> {
  const run = deps.provider.track(target.sig, { from: matte.from, to: matte.to, objects: matte.objects });
  let error: string | undefined;
  const settled = run.then((summary) => ({ summary, state: summary ? 'done' as const : 'failed' as const }), (reason: unknown) => {
    error = reason instanceof Error ? reason.message : String(reason);
    return { summary: null, state: 'failed' as const };
  });
  const waited = await Promise.race([settled, new Promise<null>((resolve) => setTimeout(() => resolve(null), deps.waitMs ?? 40_000))]);
  return waited ? { ...waited, ...(error ? { error } : {}) } : { summary: null, state: 'running' };
}

export function maskReading(alpha: Uint8Array | null, size: number): { coverage: number; box: { x: number; y: number; w: number; h: number } | null } {
  if (!alpha) return { coverage: 0, box: null };
  let count = 0, x0 = size, y0 = size, x1 = -1, y1 = -1;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    if (alpha[y * size + x]! < 128) continue;
    count++;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const r = (v: number) => Math.round(v * 1000) / 1000;
  return count ? { coverage: r(count / (size * size)), box: { x: r(x0 / size), y: r(y0 / size), w: r((x1 + 1 - x0) / size), h: r((y1 + 1 - y0) / size) } } : { coverage: 0, box: null };
}

function drawnBy(document: EditorDocumentV2, clipId: string): string[] {
  const clip = document.timeline.tracks.flatMap((track) => track.clips).find((candidate) => candidate.id === clipId);
  return clip?.kind === 'media' ? [clipId] : [];
}

export function outlinedVisualIds(document: EditorDocumentV2, clipIds: readonly string[]): string[] {
  return [...new Set(clipIds.slice(0, 4).flatMap((clipId) => drawnBy(document, clipId)))];
}

export function outlineReading(document: EditorDocumentV2, clipIds: readonly string[], shares: Readonly<Record<string, number>>): Record<string, { keptShareOfPicture: number } | 'not drawn cut out at this frame'> {
  const out: Record<string, { keptShareOfPicture: number } | 'not drawn cut out at this frame'> = {};
  for (const clipId of clipIds.slice(0, 4)) {
    const values = drawnBy(document, clipId).map((id) => shares[id]).filter((value): value is number => typeof value === 'number');
    out[clipId] = values.length ? { keptShareOfPicture: Math.max(...values) } : 'not drawn cut out at this frame';
  }
  return out;
}
