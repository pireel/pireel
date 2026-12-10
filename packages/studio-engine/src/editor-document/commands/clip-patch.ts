import type { EditorDocumentV2, TimelineClip } from '../types';
import { isFullBox, normalizePlacement, normalizePlacementKeys, type ClipPlacement } from '../../placement';
import { validateEditorDocumentV2 } from '../validation';
import { commandFailure, emptyCommandReceipt, type ClipPatch, type EditorCommandResult } from './types';
import { structuralEqual } from '../../structural-equal';

export function speakerWindowRun(clips: readonly TimelineClip[], at: number): number[] {
  const order = clips.map((clip, index) => ({ clip, index })).sort((a, b) => a.clip.startFrame - b.clip.startFrame);
  const position = order.findIndex((entry) => entry.index === at);
  const anchor = clips[at];
  if (position < 0 || !anchor || anchor.kind !== 'narrative' || isFullBox(anchor.box)) return [at];
  const sameWindow = (clip: TimelineClip) => clip.kind === 'narrative' && !isFullBox(clip.box) && structuralEqual(clip.box, anchor.box);
  const run = [at];
  for (let left = position - 1; left >= 0; left -= 1) {
    const clip = order[left]!.clip;
    const right = order[left + 1]!.clip;
    if (clip.startFrame + clip.durationFrames !== right.startFrame || !sameWindow(clip)) break;
    run.push(order[left]!.index);
  }
  for (let right = position + 1; right < order.length; right += 1) {
    const clip = order[right]!.clip;
    const left = order[right - 1]!.clip;
    if (left.startFrame + left.durationFrames !== clip.startFrame || !sameWindow(clip)) break;
    run.push(order[right]!.index);
  }
  return run;
}

function sourceSize(document: EditorDocumentV2, assetId: string) {
  const metadata = document.assets[assetId]?.metadata;
  return metadata?.width && metadata.height ? { width: metadata.width, height: metadata.height } : { width: document.canvas.width, height: document.canvas.height };
}

export function patchEditorClip(
  document: EditorDocumentV2,
  trackId: string,
  clipId: string,
  patch: ClipPatch,
): EditorCommandResult {
  const issue = validateEditorDocumentV2(document).find((candidate) => candidate.severity === 'error');
  if (issue) return commandFailure(document, 'invalid-document', issue.message, { path: issue.path });
  const trackIndex = document.timeline.tracks.findIndex((track) => track.id === trackId);
  if (trackIndex < 0) {
    return commandFailure(document, 'track-not-found', `Track does not exist: ${trackId}`, { trackIds: [trackId] });
  }
  const track = document.timeline.tracks[trackIndex]!;
  if (track.locked) {
    return commandFailure(document, 'track-locked', `Track is locked: ${trackId}`, { trackIds: [trackId] });
  }
  const clipIndex = track.clips.findIndex((clip) => clip.id === clipId);
  if (clipIndex < 0) {
    return commandFailure(document, 'clip-not-found', `Clip does not exist on track ${trackId}: ${clipId}`, { trackIds: [trackId] });
  }
  const current = track.clips[clipIndex]!;
  const patchesSourceRange = patch.sourceInSec != null || patch.sourceOutSec != null;
  if (patchesSourceRange) {
    if ((current.kind !== 'media' && current.kind !== 'narrative') || document.assets[current.assetId]?.kind !== 'video') {
      return commandFailure(document, 'invalid-command', 'Source-clock video trim is only valid for video narrative/media clips.', { path: 'patch' });
    }
    const sourceInSec = patch.sourceInSec ?? current.sourceInSec;
    const sourceOutSec = patch.sourceOutSec ?? current.sourceOutSec;
    const sourceDurationSec = document.assets[current.assetId]?.metadata.durationSec;
    if (!Number.isFinite(sourceInSec) || !Number.isFinite(sourceOutSec) || sourceInSec < 0 || sourceOutSec <= sourceInSec || (sourceDurationSec != null && sourceOutSec > sourceDurationSec + 0.001)) {
      return commandFailure(document, 'invalid-command', 'Video source range must be finite, positive, ordered, and inside the asset duration.', { path: 'patch' });
    }
  }
  const placing = patch.box !== undefined || patch.crop !== undefined || patch.radius !== undefined;
  if (placing && current.kind !== 'media' && current.kind !== 'narrative') {
    return commandFailure(document, 'invalid-command', 'Canvas placement and framing are only valid for video and visual media clips.', { path: 'patch' });
  }
  if ((patch.opacity != null || patch.keyframes !== undefined || patch.video !== undefined || patch.filter !== undefined) && current.kind !== 'media') {
    return commandFailure(document, 'invalid-command', 'Opacity, keyframes and clip video settings are only valid for ordinary visual media clips.', { path: 'patch' });
  }
  if (patch.placementKeys !== undefined && current.kind !== 'media' && current.kind !== 'narrative') {
    return commandFailure(document, 'invalid-command', 'Placement keys are only valid for video and visual media clips.', { path: 'patch' });
  }
  const keyed = <C extends Extract<TimelineClip, { kind: 'media' | 'narrative' }>>(clip: C): C => {
    if (patch.placementKeys === undefined) return clip;
    const keys = normalizePlacementKeys(patch.placementKeys ?? [], clip.durationFrames);
    const { keyframes, ...rest } = clip;
    const { placement: _placement, ...others } = (keyframes ?? {}) as NonNullable<C['keyframes']> & { placement?: unknown };
    const next = { ...others, ...(keys.length ? { placement: keys } : {}) };
    return (Object.keys(next).length ? { ...rest, keyframes: next } : rest) as C;
  };
  const placed = (clip: Extract<TimelineClip, { kind: 'media' | 'narrative' }>) => {
    if (!placing) return clip;
    const { box: _box, crop: _crop, radius: _radius, ...rest } = clip;
    const placement: ClipPlacement = {
      ...(patch.box !== undefined ? { box: patch.box } : clip.box ? { box: clip.box } : {}),
      ...(patch.crop !== undefined ? (patch.crop ? { crop: patch.crop } : {}) : clip.crop ? { crop: clip.crop } : {}),
      ...(patch.radius !== undefined ? (patch.radius != null ? { radius: patch.radius } : {}) : clip.radius ? { radius: clip.radius } : {}),
    };
    return { ...rest, ...normalizePlacement(placement, sourceSize(document, clip.assetId), document.canvas) } as typeof clip;
  };
  const nextClip: TimelineClip = current.kind === 'media'
    ? placed(keyed({
        ...current,
        ...(patch.enabled != null ? { enabled: patch.enabled } : {}),
        ...(patch.sourceInSec != null ? { sourceInSec: patch.sourceInSec } : {}),
        ...(patch.sourceOutSec != null ? { sourceOutSec: patch.sourceOutSec } : {}),
        ...(patch.video === null ? { video: undefined } : patch.video ? { video: patch.video } : {}),
        ...(patch.filter === null ? { filter: undefined } : patch.filter ? { filter: patch.filter } : {}),
        ...(patch.opacity != null ? { opacity: patch.opacity } : {}),
        ...(patch.keyframes === null ? { keyframes: undefined } : patch.keyframes !== undefined ? { keyframes: patch.keyframes } : {}),
      }))
    : current.kind === 'narrative'
      ? placed(keyed({
          ...current,
          ...(patch.enabled != null ? { enabled: patch.enabled } : {}),
          ...(patch.sourceInSec != null ? { sourceInSec: patch.sourceInSec } : {}),
          ...(patch.sourceOutSec != null ? { sourceOutSec: patch.sourceOutSec } : {}),
        }))
      : { ...current, ...(patch.enabled != null ? { enabled: patch.enabled } : {}) };
  if (structuralEqual(current, nextClip)) {
    return { ok: true, document, receipt: emptyCommandReceipt('clip.patch') };
  }

  const clips = [...track.clips];
  clips[clipIndex] = nextClip;
  if (placing && nextClip.kind === 'narrative' && trackId === document.semantics.primaryNarrativeTrackId) {
    for (const index of speakerWindowRun(track.clips, clipIndex)) {
      if (index === clipIndex) continue;
      const { box: _box, crop: _crop, radius: _radius, ...rest } = clips[index] as Extract<TimelineClip, { kind: 'narrative' }>;
      const other = clips[index] as Extract<TimelineClip, { kind: 'narrative' }>;
      clips[index] = {
        ...rest,
        ...normalizePlacement({
          ...(nextClip.box ? { box: nextClip.box } : {}),
          ...(patch.crop !== undefined ? (nextClip.crop ? { crop: nextClip.crop } : {}) : other.crop ? { crop: other.crop } : {}),
          ...(patch.radius !== undefined ? (nextClip.radius ? { radius: nextClip.radius } : {}) : other.radius ? { radius: other.radius } : {}),
        }),
      } as TimelineClip;
    }
  }
  const tracks = [...document.timeline.tracks];
  tracks[trackIndex] = { ...track, clips };
  const receipt = emptyCommandReceipt('clip.patch');
  receipt.affectedTrackIds = [trackId];
  return { ok: true, document: { ...document, timeline: { ...document.timeline, tracks } }, receipt };
}
