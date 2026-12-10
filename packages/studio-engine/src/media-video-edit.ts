import { normalizeColor } from './color-grade';
import {
  patchShotAudio,
  type ShotFilter,
  type VideoShot,
} from './composition-core';
import type { ClipPlacement, PlacementKey } from './placement';
import {
  applyEditorCommand,
  patchNarrativeClips,
  type EditorDocumentV2,
  type MediaTimelineClip,
  type MediaVideoProperties,
} from './editor-document';

export interface MediaVideoSettingsPatch {
  placement?: ClipPlacement;
  filter?: ShotFilter | null;
  audio?: { volumeDb?: number; mute?: boolean; fadeInSec?: number; fadeOutSec?: number };
  placementKeys?: PlacementKey[] | null;
  cutout?: boolean;
}

export type MediaVideoShot = VideoShot & { personMatte?: boolean };

export type MediaVideoEditResult =
  | { ok: true; document: EditorDocumentV2; shot: MediaVideoShot }
  | { ok: false; error: string; data?: unknown };

export interface MediaVideoClipEntry {
  trackId: string;
  clip: MediaTimelineClip;
  shot: MediaVideoShot;
}

export interface VideoClipSettingsPatchUpdate {
  clipId: string;
  patch: MediaVideoSettingsPatch;
}

export type VideoClipSettingsBatchResult =
  | { ok: true; document: EditorDocumentV2 }
  | { ok: false; error: string; data?: unknown };

export function mediaTimelineClipAsVideoShot(clip: MediaTimelineClip): MediaVideoShot {
  return {
    id: clip.id,
    srcStart: clip.sourceInSec,
    srcEnd: clip.sourceOutSec,
    ...(clip.video ?? {}),
    ...(clip.box ? { box: clip.box } : {}),
    ...(clip.crop ? { crop: clip.crop } : {}),
    ...(clip.radius ? { radius: clip.radius } : {}),
  };
}

export function mediaVideoClipEntries(document: EditorDocumentV2): MediaVideoClipEntry[] {
  const entries: MediaVideoClipEntry[] = [];
  for (const track of document.timeline.tracks) {
    for (const clip of track.clips) {
      if (clip.kind !== 'media' || document.assets[clip.assetId]?.kind !== 'video') continue;
      entries.push({ trackId: track.id, clip, shot: mediaTimelineClipAsVideoShot(clip) });
    }
  }
  return entries;
}

export function mediaVideoPropertiesFromShot(shot: MediaVideoShot): MediaVideoProperties {
  return {
    ...(shot.personMatte ? { personMatte: true } : {}),
    ...(shot.filter ? { filter: shot.filter } : {}),
    ...(shot.volumeDb != null ? { volumeDb: shot.volumeDb } : {}),
    ...(shot.audioMuted ? { audioMuted: true } : {}),
    ...(shot.audioFadeInSec ? { audioFadeInSec: shot.audioFadeInSec } : {}),
    ...(shot.audioFadeOutSec ? { audioFadeOutSec: shot.audioFadeOutSec } : {}),
  };
}

export function applyMediaVideoSettingsPatch(
  document: EditorDocumentV2,
  input: { trackId: string; clipId: string; patch: MediaVideoSettingsPatch },
): MediaVideoEditResult {
  const track = document.timeline.tracks.find((candidate) => candidate.id === input.trackId);
  const clip = track?.clips.find((candidate): candidate is MediaTimelineClip => candidate.id === input.clipId && candidate.kind === 'media');
  if (!track) return { ok: false, error: `Track does not exist: ${input.trackId}` };
  if (!clip) return { ok: false, error: `Video media clip does not exist on track ${input.trackId}: ${input.clipId}` };
  const asset = document.assets[clip.assetId];
  if (asset?.kind !== 'video') return { ok: false, error: `Clip is not video media: ${input.clipId}` };

  let shot: MediaVideoShot = mediaTimelineClipAsVideoShot(clip);
  const placement = input.patch.placement;
  if (placement) {
    const { box: _box, crop: _crop, radius: _radius, ...rest } = shot;
    shot = { ...rest, ...placement };
  }
  if ('filter' in input.patch) {
    const { filter: _filter, ...withoutFilter } = shot;
    const color = normalizeColor(input.patch.filter);
    shot = color ? { ...withoutFilter, filter: color } : withoutFilter as VideoShot;
  }
  if (input.patch.audio) shot = patchShotAudio(shot, input.patch.audio);
  if (input.patch.cutout !== undefined) {
    const { personMatte: _matte, ...withoutMatte } = shot;
    shot = input.patch.cutout ? { ...withoutMatte, personMatte: true } : withoutMatte;
  }

  const result = applyEditorCommand(document, {
    type: 'clip.patch',
    trackId: track.id,
    clipId: clip.id,
    patch: {
      ...(placement ? { box: placement.box ?? { x: 0, y: 0, w: 1, h: 1 }, crop: placement.crop ?? null, radius: placement.radius ?? null } : {}),
      ...('placementKeys' in input.patch ? { placementKeys: input.patch.placementKeys ?? null } : {}),
      video: mediaVideoPropertiesFromShot(shot),
    },
  });
  if (!result.ok) {
    return { ok: false, error: result.error.message, data: { code: result.error.code, trackIds: result.error.trackIds } };
  }
  return { ok: true, document: result.document, shot };
}

export function applyVideoClipSettingsPatches(
  document: EditorDocumentV2,
  updates: readonly VideoClipSettingsPatchUpdate[],
): VideoClipSettingsBatchResult {
  if (!updates.length) return { ok: false, error: 'At least one video clip settings patch is required.' };

  const locations = new Map(document.timeline.tracks.flatMap((track) =>
    track.clips.map((clip) => [clip.id, { trackId: track.id, clip }] as const),
  ));
  const seen = new Set<string>();
  const narrative = [] as Array<{ clipId: string; patch: MediaVideoSettingsPatch }>;
  const media = [] as Array<{ trackId: string; clipId: string; patch: MediaVideoSettingsPatch }>;
  const stills = [] as Array<{ trackId: string; clipId: string; placementKeys: PlacementKey[] | null }>;

  for (const update of updates) {
    if (seen.has(update.clipId)) return { ok: false, error: `Video clip is targeted more than once: ${update.clipId}` };
    seen.add(update.clipId);
    const found = locations.get(update.clipId);
    if (!found) return { ok: false, error: `Video clip does not exist: ${update.clipId}` };
    if (found.clip.kind === 'narrative') {
      narrative.push(update);
      continue;
    }
    const kind = found.clip.kind === 'media' ? document.assets[found.clip.assetId]?.kind : undefined;
    if (kind === 'image' && Object.keys(update.patch).every((key) => key === 'placementKeys')) {
      stills.push({ trackId: found.trackId, clipId: update.clipId, placementKeys: update.patch.placementKeys ?? null });
      continue;
    }
    if (kind !== 'video') {
      return { ok: false, error: `Clip is not video media: ${update.clipId}` };
    }
    media.push({ trackId: found.trackId, ...update });
  }

  let next = document;
  if (narrative.length) {
    const result = patchNarrativeClips(next, narrative.map(({ clipId, patch }) => ({ clipId, patch })));
    if (!result.ok) {
      return {
        ok: false,
        error: result.error.message,
        data: { code: result.error.code, trackIds: result.error.trackIds },
      };
    }
    next = result.document;
  }
  for (const update of media) {
    const result = applyMediaVideoSettingsPatch(next, update);
    if (!result.ok) return result;
    next = result.document;
  }
  for (const still of stills) {
    const result = applyEditorCommand(next, { type: 'clip.patch', trackId: still.trackId, clipId: still.clipId, patch: { placementKeys: still.placementKeys } });
    if (!result.ok) return { ok: false, error: result.error.message, data: { code: result.error.code, trackIds: result.error.trackIds } };
    next = result.document;
  }
  return { ok: true, document: next };
}
