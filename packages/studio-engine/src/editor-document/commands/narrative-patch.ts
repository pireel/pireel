import { normalizeColor } from '../../color-grade';
import { pictureEffectsProblem } from '../../picture-effects';
import { patchShotAudio, type VideoShot } from '../../composition-core';
import { normalizePlacement, normalizePlacementKeys, vacancyBox } from '../../placement';
import type {
  EditorDocumentV2,
  EditorTrack,
  NarrativeTimelineClip,
  TimelineClip,
} from '../types';
import { validateEditorDocumentV2 } from '../validation';
import {
  commandFailure,
  emptyCommandReceipt,
  type EditorCommandResult,
  type NarrativeClipPatch,
  type NarrativeClipPatchUpdate,
} from './types';

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function narrativeShot(clip: NarrativeTimelineClip): VideoShot {
  return {
    id: clip.id,
    srcStart: clip.sourceInSec,
    srcEnd: clip.sourceOutSec,
    ...clip.properties,
  };
}

function narrativeProperties(shot: VideoShot): NarrativeTimelineClip['properties'] {
  const { id: _id, srcStart: _sourceIn, srcEnd: _sourceOut, src: _src, srcSig: _srcSig, box: _box, crop: _crop, radius: _radius, placementKeys: _keys, ...properties } = shot;
  return properties;
}

function validatePatch(patch: NarrativeClipPatch): string | null {
  if (!('properties' in patch) && !('placement' in patch) && !('placementKeys' in patch) && !('partnerBlockId' in patch) && !('filter' in patch) && !('audio' in patch)) return 'Narrative patch is empty.';
  if ('properties' in patch) {
    if (!patch.properties || typeof patch.properties !== 'object' || Array.isArray(patch.properties)) return 'properties must be an object.';
    if (!Object.keys(patch.properties).length) return 'Narrative properties patch is empty.';
  }
  if ('placement' in patch && (!patch.placement || typeof patch.placement !== 'object' || Array.isArray(patch.placement))) return 'placement must be an object.';
  if ('partnerBlockId' in patch && patch.partnerBlockId != null
    && (typeof patch.partnerBlockId !== 'string' || !patch.partnerBlockId.trim())) {
    return 'partnerBlockId must be a non-empty string or null.';
  }
  if ('filter' in patch && patch.filter != null) {
    if (typeof patch.filter !== 'object' || Array.isArray(patch.filter)) return 'filter must be an object or null.';
    for (const key of ['brightness', 'contrast', 'saturate', 'exposure', 'temperature', 'tint', 'lutMix'] as const) {
      if (patch.filter[key] != null && !finite(patch.filter[key])) return `${key} must be a finite number.`;
    }
    const effects = pictureEffectsProblem(patch.filter.effects);
    if (effects) return `${effects}.`;
  }
  if ('audio' in patch) {
    if (!patch.audio || typeof patch.audio !== 'object' || Array.isArray(patch.audio)) return 'audio must be an object.';
    if (!Object.keys(patch.audio).length) return 'Shot audio patch is empty.';
    for (const key of ['volumeDb', 'fadeInSec', 'fadeOutSec'] as const) {
      if (patch.audio[key] != null && !finite(patch.audio[key])) return `${key} must be a finite number.`;
    }
    if (patch.audio.mute != null && typeof patch.audio.mute !== 'boolean') return 'mute must be a boolean.';
  }
  return null;
}

function patchedNarrativeClip(clip: NarrativeTimelineClip, patch: NarrativeClipPatch): NarrativeTimelineClip {
  const properties = { ...clip.properties, ...(patch.properties ?? {}) };
  if (patch.properties) {
    for (const key of Object.keys(patch.properties) as (keyof NarrativeTimelineClip['properties'])[]) {
      if (patch.properties[key] === undefined) delete properties[key];
    }
  }
  let shot = narrativeShot({ ...clip, properties });
  if ('partnerBlockId' in patch) {
    if (patch.partnerBlockId == null) delete shot.partnerBlockId;
    else shot.partnerBlockId = patch.partnerBlockId;
  }
  if ('filter' in patch) {
    const { filter: _filter, ...withoutFilter } = shot;
    const color = normalizeColor(patch.filter);
    shot = color ? { ...withoutFilter, filter: color } : withoutFilter as VideoShot;
  }
  if (patch.audio) shot = patchShotAudio(shot, patch.audio);
  let next: NarrativeTimelineClip = { ...clip, properties: narrativeProperties(shot) };
  if (patch.placement) {
    const { box: _box, crop: _crop, radius: _radius, ...rest } = next;
    next = { ...rest, ...normalizePlacement(patch.placement) };
  }
  if ('placementKeys' in patch) {
    const keys = normalizePlacementKeys(patch.placementKeys ?? [], clip.durationFrames);
    const { keyframes: _keyframes, ...rest } = next;
    next = keys.length ? { ...rest, keyframes: { placement: keys } } : rest;
  }
  return next;
}

interface ResolvedUpdate {
  track: EditorTrack;
  clip: NarrativeTimelineClip;
  next: NarrativeTimelineClip;
  patch: NarrativeClipPatch;
}

function patchPartnerBlock(clip: TimelineClip, narrative: NarrativeTimelineClip): TimelineClip {
  if (clip.kind !== 'graphic' && clip.kind !== 'caption') return clip;
  const vacancy = vacancyBox(narrative.box);
  if (!vacancy) return clip;
  return {
    ...clip,
    startFrame: narrative.startFrame,
    durationFrames: narrative.durationFrames,
    block: { ...clip.block, box: vacancy },
  };
}

export function patchNarrativeClips(
  document: EditorDocumentV2,
  updates: readonly NarrativeClipPatchUpdate[],
): EditorCommandResult {
  const issue = validateEditorDocumentV2(document).find((candidate) => candidate.severity === 'error');
  if (issue) return commandFailure(document, 'invalid-document', issue.message, { path: issue.path });
  if (!updates.length) return commandFailure(document, 'invalid-command', 'At least one narrative patch is required.', { path: 'updates' });

  const clipLocations = new Map(document.timeline.tracks.flatMap((track) =>
    track.clips.map((clip) => [clip.id, { track, clip }] as const),
  ));
  const seen = new Set<string>();
  const resolved: ResolvedUpdate[] = [];
  for (const [index, update] of updates.entries()) {
    if (seen.has(update.clipId)) {
      return commandFailure(document, 'invalid-command', `Narrative clip is targeted more than once: ${update.clipId}`, { path: `updates[${index}].clipId` });
    }
    seen.add(update.clipId);
    const found = clipLocations.get(update.clipId);
    if (!found) return commandFailure(document, 'clip-not-found', `Clip does not exist: ${update.clipId}`, { path: `updates[${index}].clipId` });
    if (found.clip.kind !== 'narrative') {
      return commandFailure(document, 'invalid-command', `Clip is not narrative: ${update.clipId}`, { path: `updates[${index}].clipId`, trackIds: [found.track.id] });
    }
    const patchError = validatePatch(update.patch);
    if (patchError) return commandFailure(document, 'invalid-command', patchError, { path: `updates[${index}].patch`, trackIds: [found.track.id] });
    if (update.patch.partnerBlockId) {
      const partner = clipLocations.get(update.patch.partnerBlockId);
      if (!partner) {
        return commandFailure(document, 'clip-not-found', `Partner overlay does not exist: ${update.patch.partnerBlockId}`, {
          path: `updates[${index}].patch.partnerBlockId`,
        });
      }
      if (partner.clip.kind !== 'graphic' && partner.clip.kind !== 'caption') {
        return commandFailure(document, 'invalid-command', `Partner clip is not an overlay: ${update.patch.partnerBlockId}`, {
          path: `updates[${index}].patch.partnerBlockId`,
          trackIds: [partner.track.id],
        });
      }
    }
    const next = patchedNarrativeClip(found.clip, update.patch);
    resolved.push({ track: found.track, clip: found.clip, next, patch: update.patch });
  }

  const partnerNarrative = new Map<string, NarrativeTimelineClip>();
  for (const update of resolved) {
    const partnerId = update.patch.placement || 'partnerBlockId' in update.patch
      ? update.next.properties.partnerBlockId
      : undefined;
    if (partnerId && vacancyBox(update.next.box)) {
      partnerNarrative.set(partnerId, update.next);
    }
  }
  const affectedTrackIds = new Set(resolved.map((update) => update.track.id));
  for (const track of document.timeline.tracks) {
    if (track.clips.some((clip) => partnerNarrative.has(clip.id))) affectedTrackIds.add(track.id);
  }
  const lockedTrackIds = document.timeline.tracks
    .filter((track) => affectedTrackIds.has(track.id) && track.locked)
    .map((track) => track.id);
  if (lockedTrackIds.length) {
    return commandFailure(document, 'track-locked', `Narrative patch touches locked track(s): ${lockedTrackIds.join(', ')}`, { trackIds: lockedTrackIds });
  }

  const nextById = new Map(resolved.map((update) => [update.clip.id, update.next]));
  const tracks = document.timeline.tracks.map((track): EditorTrack => {
    if (!affectedTrackIds.has(track.id)) return track;
    return {
      ...track,
      clips: track.clips.map((clip) => {
        const narrative = nextById.get(clip.id);
        if (narrative) return narrative;
        const partner = partnerNarrative.get(clip.id);
        return partner ? patchPartnerBlock(clip, partner) : clip;
      }),
    };
  });
  const next: EditorDocumentV2 = { ...document, timeline: { ...document.timeline, tracks } };
  const outputIssue = validateEditorDocumentV2(next).find((candidate) => candidate.severity === 'error');
  if (outputIssue) return commandFailure(document, 'invalid-command', outputIssue.message, { path: outputIssue.path });
  const receipt = emptyCommandReceipt('narrative.patch');
  receipt.affectedTrackIds = [...affectedTrackIds];
  return { ok: true, document: next, receipt };
}
