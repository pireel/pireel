import { directorPlanAfterRippleInsertion, directorPlanAfterRippleRemoval, withAdjustedDirectorPlan } from '../../director-plan-timing';
import { transitionsAfterRetime } from '../transitions';
import {
  directorPlanFromDocument,
  withoutDirectorPlanInSemantics,
} from '../../director-plan-artifact';
import type { EditorDocumentV2, EditorTrack, MediaTimelineClip, TimelineClip } from '../types';
import { validateEditorDocumentV2 } from '../validation';
import { clearRangeFromClip, clipOverlapsRange } from './clip-geometry';
import { detachDanglingClipAnchors, updateScenesForClipChanges } from './clip-references';
import { commandFailure, emptyCommandReceipt, type EditorCommandResult } from './types';
import { normalizePlacementKeys, type PlacementKey } from '../../placement';

export interface RetimeEditorClipOptions {
  trackId: string;
  clipId: string;
  durationFrames: number;
  ripple?: boolean;
  rippleFromFrame?: number;
}

function retimedPlacementKeys(keys: readonly PlacementKey[] | undefined, from: number, to: number): PlacementKey[] | undefined {
  if (!keys?.length) return undefined;
  return normalizePlacementKeys(keys.map((key) => ({ ...key, frame: key.frame * to / from })), to);
}

function retimedMediaKeyframes(clip: MediaTimelineClip, durationFrames: number): MediaTimelineClip['keyframes'] {
  if (!clip.keyframes || durationFrames === clip.durationFrames) return clip.keyframes;
  const mapFrame = (frame: number) => Math.max(0, Math.min(durationFrames, Math.round(frame * durationFrames / clip.durationFrames)));
  const placement = retimedPlacementKeys(clip.keyframes.placement, clip.durationFrames, durationFrames);
  return {
    ...(placement?.length ? { placement } : {}),
    ...(clip.keyframes.opacity ? { opacity: clip.keyframes.opacity.map((row) => ({ ...row, frame: mapFrame(row.frame) })) } : {}),
    ...(clip.keyframes.follow ? { follow: clip.keyframes.follow } : {}),
  };
}

function withDuration(clip: TimelineClip, durationFrames: number): TimelineClip {
  if (clip.kind === 'narrative' && clip.keyframes?.placement?.length && durationFrames !== clip.durationFrames) {
    const placement = retimedPlacementKeys(clip.keyframes.placement, clip.durationFrames, durationFrames);
    const { keyframes: _keyframes, ...rest } = clip;
    return { ...rest, durationFrames, ...(placement?.length ? { keyframes: { placement } } : {}) };
  }
  if (clip.kind !== 'media') return { ...clip, durationFrames };
  return { ...clip, durationFrames, keyframes: retimedMediaKeyframes(clip, durationFrames) };
}

export function retimeEditorClip(document: EditorDocumentV2, options: RetimeEditorClipOptions): EditorCommandResult {
  const issue = validateEditorDocumentV2(document).find((candidate) => candidate.severity === 'error');
  if (issue) return commandFailure(document, 'invalid-document', issue.message, { path: issue.path });
  if (!Number.isInteger(options.durationFrames) || options.durationFrames <= 0) {
    return commandFailure(document, 'invalid-range', 'Retimed duration must be a positive integral frame count.', { path: 'durationFrames' });
  }
  if (options.rippleFromFrame != null && (!Number.isInteger(options.rippleFromFrame) || options.rippleFromFrame < 0)) {
    return commandFailure(document, 'invalid-range', 'Ripple boundary must be a non-negative integral frame.', { path: 'rippleFromFrame' });
  }
  const track = document.timeline.tracks.find((candidate) => candidate.id === options.trackId);
  if (!track) return commandFailure(document, 'track-not-found', `Track does not exist: ${options.trackId}`, { trackIds: [options.trackId] });
  const target = track.clips.find((candidate) => candidate.id === options.clipId);
  if (!target) return commandFailure(document, 'clip-not-found', `Clip does not exist on track ${options.trackId}: ${options.clipId}`, { trackIds: [options.trackId] });
  if ((target.kind !== 'narrative' && target.kind !== 'media') || document.assets[target.assetId]?.kind !== 'video') {
    return commandFailure(document, 'invalid-command', `Clip is not video media: ${options.clipId}`, { path: 'clipId', trackIds: [options.trackId] });
  }
  if (target.durationFrames === options.durationFrames) {
    return { ok: true, document, receipt: emptyCommandReceipt('clip.retime') };
  }

  const ripple = options.ripple === true;
  const oldEndFrame = target.startFrame + target.durationFrames;
  const rippleFromFrame = options.rippleFromFrame ?? oldEndFrame;
  const deltaFrames = options.durationFrames - target.durationFrames;
  const clearStart = rippleFromFrame + deltaFrames;
  const clearEnd = rippleFromFrame;
  const shrinking = ripple && deltaFrames < 0;
  const spansCleared = (clip: TimelineClip) => shrinking && clip.id !== target.id && clip.startFrame < rippleFromFrame && clipOverlapsRange(clip, clearStart, clearEnd);
  const affectedTrackIds = new Set<string>([track.id]);
  if (ripple) {
    for (const candidate of document.timeline.tracks) {
      if (candidate.syncLocked && candidate.clips.some((clip) => clip.startFrame >= rippleFromFrame || spansCleared(clip))) affectedTrackIds.add(candidate.id);
    }
  }
  const lockedTrackIds = document.timeline.tracks
    .filter((candidate) => affectedTrackIds.has(candidate.id) && candidate.locked)
    .map((candidate) => candidate.id);
  if (lockedTrackIds.length) {
    return commandFailure(document, 'track-locked', `Clip retime touches locked track(s): ${lockedTrackIds.join(', ')}`, { trackIds: lockedTrackIds });
  }

  const shiftedClipIds: string[] = [];
  const removedClipIds = new Set<string>();
  const createdClipIds: string[] = [];
  const splitPairs = new Map<string, string[]>();
  const usedIds = new Set(document.timeline.tracks.flatMap((candidate) => candidate.clips.map((clip) => clip.id)));
  let tracks = document.timeline.tracks.map((candidate): EditorTrack => {
    if (!affectedTrackIds.has(candidate.id)) return candidate;
    const clips = candidate.clips.flatMap((clip): TimelineClip[] => {
      if (clip.id === target.id) return [withDuration(clip, options.durationFrames)];
      if (!spansCleared(clip)) return [clip];
      const edit = clearRangeFromClip(clip, clearStart, clearEnd, document.canvas.fps, usedIds);
      for (const id of edit.removedClipIds) removedClipIds.add(id);
      createdClipIds.push(...edit.createdClipIds);
      for (const [originalId, rightId] of edit.splitPairs) splitPairs.set(originalId, [...(splitPairs.get(originalId) ?? []), rightId]);
      return edit.clips;
    }).map((clip) => {
      if (clip.id === target.id || !ripple || clip.startFrame < rippleFromFrame) return clip;
      shiftedClipIds.push(clip.id);
      return { ...clip, startFrame: clip.startFrame + deltaFrames };
    }).sort((left, right) => left.startFrame - right.startFrame || left.id.localeCompare(right.id));
    return { ...candidate, clips };
  });
  if (removedClipIds.size || createdClipIds.length) {
    const survivingClipIds = new Set(tracks.flatMap((candidate) => candidate.clips.map((clip) => clip.id)));
    const detached = detachDanglingClipAnchors(tracks, survivingClipIds);
    if (detached.lockedTrackIds.length) {
      return commandFailure(document, 'track-locked', `Clip retime would detach anchors on locked track(s): ${detached.lockedTrackIds.join(', ')}`, { trackIds: detached.lockedTrackIds });
    }
    tracks = detached.tracks;
    for (const id of detached.changedTrackIds) affectedTrackIds.add(id);
  }

  let semantics = { ...document.semantics, scenes: updateScenesForClipChanges(document.semantics.scenes, removedClipIds, splitPairs) };
  delete semantics.plan;
  const directorPlan = directorPlanFromDocument(document);
  if (target.kind === 'narrative' && directorPlan) {
    if (!ripple) {
      semantics = withoutDirectorPlanInSemantics(semantics);
    } else if (deltaFrames > 0) {
      const sceneId = document.semantics.scenes.find((scene) => scene.clipIds.includes(target.id))?.id
        ?? directorPlan.scenes.find((scene) => (
          target.startFrame >= scene.startFrame && target.startFrame < scene.startFrame + scene.durationFrames
        ))?.id;
      const adjusted = directorPlanAfterRippleInsertion(directorPlan, rippleFromFrame, deltaFrames, sceneId);
      if (!adjusted.ok) return commandFailure(document, 'invalid-command', adjusted.error, { path: 'semantics.artifacts.directorPlan' });
      semantics = withAdjustedDirectorPlan(semantics, adjusted.plan);
    } else {
      semantics = withAdjustedDirectorPlan(
        semantics,
        directorPlanAfterRippleRemoval(directorPlan, rippleFromFrame + deltaFrames, rippleFromFrame),
      );
    }
  }

  const transitions = ripple && document.timeline.transitions?.length
    ? transitionsAfterRetime(document.timeline.transitions, rippleFromFrame, deltaFrames)
    : document.timeline.transitions;
  const next: EditorDocumentV2 = { ...document, timeline: { ...document.timeline, tracks, ...(transitions ? { transitions } : {}) }, semantics };
  const outputIssue = validateEditorDocumentV2(next).find((candidate) => candidate.severity === 'error');
  if (outputIssue) return commandFailure(document, 'invalid-command', outputIssue.message, { path: outputIssue.path });
  const receipt = emptyCommandReceipt('clip.retime');
  receipt.affectedTrackIds = [...affectedTrackIds];
  receipt.shiftedClipIds = shiftedClipIds;
  receipt.removedClipIds = [...removedClipIds];
  receipt.createdClipIds = createdClipIds;
  return { ok: true, document: next, receipt };
}
