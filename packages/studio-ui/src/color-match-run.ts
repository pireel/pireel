import { clipColorOf } from '@pireel/studio-engine/agent-surface-v3/clip-color';
import { locatedClip } from '@pireel/studio-engine/agent-timeline';
import { matchColor, type ColorMatch, type MatchFrame } from '@pireel/studio-engine/color-match';
import { colorForRange, FULL_RANGE_SUFFIX } from '@pireel/studio-engine/color-luts';
import type { SupplementalVisualMediaClip, VideoShot } from '@pireel/studio-engine/composition';
import type { EditorDocumentV2 } from '@pireel/studio-engine/editor-document/types';
import { loadLutsFor, lutLookup } from './color-lut-store';
import { loadExportVideoFile, loadVisualImageFile } from './export-visual-media';
import { disposeSourceRig, openSource, sampleAt } from './export-video-source';

const LONG_EDGE = 320;
const FRAMES_PER_CLIP = 3;

export interface ColorMatchDeps {
  document: EditorDocumentV2;
  shots: readonly (VideoShot & { src?: string })[];
  visuals: readonly SupplementalVisualMediaClip[];
  videoFile: File | null;
  clipFiles: Map<string, File>;
}

type Item = Record<string, unknown>;
const r3 = (value: number) => Math.round(value * 1000) / 1000;
const rounded = (s: ColorMatch['reference']): ColorMatch['reference'] => ({ p05: r3(s.p05), p50: r3(s.p50), p95: r3(s.p95), rg: r3(s.rg), bg: r3(s.bg), chroma: r3(s.chroma) });
export interface MatchedClip { clipId: string; to: string; reference: ColorMatch['reference']; before: ColorMatch['before']; after: ColorMatch['after'] }

function stage(width: number, height: number) {
  const scale = Math.min(1, LONG_EDGE / Math.max(width, height));
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  return { canvas, ctx: canvas.getContext('2d', { willReadFrequently: true })! };
}

interface ClipPictures { frames: MatchFrame[]; fullRange: boolean }

async function videoFrames(file: File, fromSec: number, toSec: number): Promise<ClipPictures> {
  const times = Array.from({ length: FRAMES_PER_CLIP }, (_, i) => fromSec + ((toSec - fromSec) * (i + 0.5)) / FRAMES_PER_CLIP);
  const rig = await openSource(file, Math.max(0, times[0]! - 0.1), times[times.length - 1]!);
  try {
    const { canvas, ctx } = stage(rig.sw, rig.sh);
    const frames: MatchFrame[] = [];
    for (const at of times) {
      const sample = await sampleAt(rig, at);
      if (!sample) continue;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      sample.draw(ctx as unknown as CanvasRenderingContext2D, 0, 0, canvas.width, canvas.height);
      const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
      frames.push({ data, width: canvas.width, height: canvas.height });
    }
    return { frames, fullRange: !!rig.fullRange };
  } finally {
    disposeSourceRig(rig);
  }
}

async function imageFrames(file: Blob): Promise<ClipPictures> {
  const bitmap = await createImageBitmap(file);
  try {
    const { canvas, ctx } = stage(bitmap.width, bitmap.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return { frames: [{ data, width: canvas.width, height: canvas.height }], fullRange: false };
  } finally {
    bitmap.close();
  }
}

async function clipFrames(deps: ColorMatchDeps, clipId: string): Promise<ClipPictures | null> {
  const shot = deps.shots.find((candidate) => candidate.id === clipId);
  if (shot) {
    const file = shot.src ? deps.clipFiles.get(shot.src) ?? null : deps.videoFile;
    return file ? videoFrames(file, shot.srcStart, shot.srcEnd) : null;
  }
  const visual = deps.visuals.find((candidate) => candidate.clipId === clipId);
  if (!visual) return null;
  if (visual.kind === 'image') return imageFrames(await loadVisualImageFile(visual));
  return videoFrames(await loadExportVideoFile(visual.source, deps.clipFiles), visual.sourceInSec, visual.sourceOutSec);
}

export async function resolveColorMatches(deps: ColorMatchDeps, items: readonly Item[]): Promise<{ items: Item[]; matched: MatchedClip[] } | { error: string; path: string }> {
  const out: Item[] = [];
  const matched: MatchedClip[] = [];
  const frames = new Map<string, Promise<ClipPictures | null>>();
  const framesOf = (clipId: string) => {
    let pending = frames.get(clipId);
    if (!pending) frames.set(clipId, (pending = clipFrames(deps, clipId).catch(() => null)));
    return pending;
  };
  for (const [index, item] of items.entries()) {
    if (item.matchTo === undefined) {
      out.push(item);
      continue;
    }
    const path = `items[${index}].matchTo`;
    const { matchTo, ...rest } = item;
    if (typeof matchTo !== 'string' || !matchTo) return { error: 'matchTo is the id of the clip whose look this clip takes', path };
    if (rest.copyFrom !== undefined || rest.reset !== undefined) return { error: 'matchTo writes the whole grade itself: pass it without copyFrom or reset', path };
    const clipId = typeof rest.clipId === 'string' ? rest.clipId : '';
    if (matchTo === clipId) return { error: 'a clip cannot be matched to itself', path };
    const target = locatedClip(deps.document, clipId);
    const reference = locatedClip(deps.document, matchTo);
    if (!target) {
      out.push(rest);
      continue;
    }
    if (!reference) return { error: `clip not found: ${matchTo}`, path };
    const [referencePictures, targetPictures] = await Promise.all([framesOf(matchTo), framesOf(clipId)]);
    if (!referencePictures?.frames.length) return { error: `${matchTo} has no picture this editor can read (hidden, disabled, or its media is not on this device)`, path };
    if (!targetPictures?.frames.length) return { error: `${clipId} has no picture this editor can read (hidden, disabled, or its media is not on this device)`, path };
    const referenceColor = colorForRange(clipColorOf(reference.clip), referencePictures.fullRange);
    const targetColor = colorForRange(clipColorOf(target.clip), targetPictures.fullRange);
    await loadLutsFor([referenceColor, targetColor], deps.document);
    const match = matchColor({ reference: { frames: referencePictures.frames, color: referenceColor }, target: { frames: targetPictures.frames, color: targetColor }, luts: lutLookup });
    const input = match.color?.input;
    const color = { ...match.color, ...(input?.endsWith(FULL_RANGE_SUFFIX) ? { input: input.slice(0, -FULL_RANGE_SUFFIX.length) } : {}) };
    out.push({ reset: true, ...color, ...rest });
    matched.push({ clipId, to: matchTo, reference: rounded(match.reference), before: rounded(match.before), after: rounded(match.after) });
  }
  return { items: out, matched };
}
