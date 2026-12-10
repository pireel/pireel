import { isFinitePositive } from './time';
import { withMigratedTransitions } from './transitions';
import { normalizeEditorDocumentArtifacts } from '../director-plan-artifact';
import { normalizePeerNarrativeSources } from './source-peer-normalization';
import { pinCaptionsOnTop } from './caption-stack';
import {
  EDITOR_DOCUMENT_VERSION,
  type EditorDocumentIssue,
  type EditorDocumentV2,
  type EditorTrackRole,
  type TimelineClip,
} from './types';
import { normalizeLook } from '../look';
import { validFollow } from '../follow-track';
import { normalizeCaptionTemplate } from '../caption-template';
import { editorTrackAcceptsClip } from './track-compatibility';
import { pictureEffectsProblem, withPictureEffectAreaLists } from '../picture-effects';
import { withoutLayoutLabels, withSpineLayouts } from '../pip-layout';
import { withPlacements } from './placements';
import { withPlacementKeys } from './placement-keys';
import { PLACEMENT_EASES } from '../placement';
import { withStackedTalk } from '../track-stack';

const RECT_TOLERANCE = 0.0005;

const validUnit = (value: number) => Number.isFinite(value) && value >= 0 && value <= 1;

const validBox = (box: { x: number; y: number; w: number; h: number }) => (
  Number.isFinite(box.x) && Number.isFinite(box.y) && isFinitePositive(box.w) && isFinitePositive(box.h)
);

const validRect = (rect: { x: number; y: number; w: number; h: number }) => (
  Number.isFinite(rect.x) && Number.isFinite(rect.y) && Number.isFinite(rect.w) && Number.isFinite(rect.h)
  && rect.w > 0 && rect.h > 0
  && rect.x >= -RECT_TOLERANCE && rect.y >= -RECT_TOLERANCE
  && rect.x + rect.w <= 1 + RECT_TOLERANCE && rect.y + rect.h <= 1 + RECT_TOLERANCE
);

const finiteOptional = (value: number | undefined) => value == null || Number.isFinite(value);

export function isEditorDocumentV2(value: unknown): value is EditorDocumentV2 {
  if (!value || typeof value !== 'object') return false;
  const document = value as Partial<EditorDocumentV2>;
  if (
    document.version !== EDITOR_DOCUMENT_VERSION
    || !document.canvas || typeof document.canvas !== 'object'
    || !document.appearance || typeof document.appearance !== 'object'
    || !document.assets || typeof document.assets !== 'object' || Array.isArray(document.assets)
    || !document.timeline || !Array.isArray(document.timeline.tracks)
    || !document.semantics || typeof document.semantics !== 'object'
    || typeof document.semantics.primaryNarrativeTrackId !== 'string'
    || !document.semantics.transcripts || typeof document.semantics.transcripts !== 'object' || Array.isArray(document.semantics.transcripts)
    || !Array.isArray(document.semantics.scenes)
  ) return false;
  if (Object.values(document.assets).some((asset) => (
    !asset || typeof asset !== 'object'
    || !asset.locator || typeof asset.locator !== 'object'
    || !asset.metadata || typeof asset.metadata !== 'object'
  ))) return false;
  if (document.timeline.tracks.some((track) => (
    !track || typeof track !== 'object'
    || !Array.isArray(track.clips)
    || track.clips.some((clip) => (
      !clip || typeof clip !== 'object'
      || ('anchor' in clip && (!clip.anchor || typeof clip.anchor !== 'object'))
    ))
  ))) return false;
  if (Object.values(document.semantics.transcripts).some((segments) => !Array.isArray(segments))) return false;
  if (document.semantics.scenes.some((scene) => !scene || typeof scene !== 'object' || !Array.isArray(scene.clipIds))) return false;
  if (document.appearance.look !== undefined && !normalizeLook(document.appearance.look).look) return false;
  if (document.appearance.captionStyle?.template !== undefined && !normalizeCaptionTemplate(document.appearance.captionStyle.template).template) return false;
  if (document.appearance.backdrop !== undefined && document.appearance.backdrop !== 'blur') return false;
  return true;
}

export function validLoudness(value: unknown): value is { targetLufs: number; gainDb: number } {
  const row = value as { targetLufs?: unknown; gainDb?: unknown } | null;
  return !!row && typeof row.targetLufs === 'number' && typeof row.gainDb === 'number' && row.targetLufs >= -40 && row.targetLufs <= -5 && row.gainDb >= -24 && row.gainDb <= 30;
}

export function validateEditorDocumentV2(document: EditorDocumentV2): EditorDocumentIssue[] {
  const issues: EditorDocumentIssue[] = [];
  const push = (severity: EditorDocumentIssue['severity'], code: string, path: string, message: string) =>
    issues.push({ severity, code, path, message });

  if (document.version !== EDITOR_DOCUMENT_VERSION) push('error', 'unsupported-version', 'version', `Expected version ${EDITOR_DOCUMENT_VERSION}.`);
  if (!isFinitePositive(document.canvas.width)) push('error', 'invalid-canvas-width', 'canvas.width', 'Canvas width must be positive.');
  if (!isFinitePositive(document.canvas.height)) push('error', 'invalid-canvas-height', 'canvas.height', 'Canvas height must be positive.');
  if (!isFinitePositive(document.canvas.fps) || document.canvas.fps > 240) push('error', 'invalid-fps', 'canvas.fps', 'FPS must be within 1..240.');
  if (document.processing?.loudness !== undefined && !validLoudness(document.processing.loudness)) push('error', 'invalid-loudness', 'processing.loudness', 'Loudness needs a target within [-40, -5] LUFS and a gain within [-24, 30] dB.');

  const assets = document.assets;
  const assetOf = (id: string) => (Object.hasOwn(assets, id) ? assets[id] : undefined);
  const trackIds = new Set<string>();
  const clipIds = new Set<string>();
  const roleCounts = new Map<EditorTrackRole, number>();
  const tracks = document.timeline.tracks;
  for (let trackIndex = 0; trackIndex < tracks.length; trackIndex += 1) {
    const track = tracks[trackIndex]!;
    if (trackIds.has(track.id)) push('error', 'duplicate-track-id', `timeline.tracks[${trackIndex}].id`, `Duplicate track id: ${track.id}`);
    trackIds.add(track.id);
    if (track.role) roleCounts.set(track.role, (roleCounts.get(track.role) ?? 0) + 1);
    const clips = track.clips;
    for (let clipIndex = 0; clipIndex < clips.length; clipIndex += 1) {
      const clip = clips[clipIndex]!;
      const clipPath = () => `timeline.tracks[${trackIndex}].clips[${clipIndex}]`;
      if (clipIds.has(clip.id)) push('error', 'duplicate-clip-id', `${clipPath()}.id`, `Duplicate clip id: ${clip.id}`);
      clipIds.add(clip.id);
      if (!editorTrackAcceptsClip(track, clip)) push('error', 'clip-track-type-mismatch', `${clipPath()}.kind`, `${clip.kind} clips cannot live on a ${track.role ?? track.type} track.`);
      if (!Number.isInteger(clip.startFrame) || clip.startFrame < 0) push('error', 'invalid-clip-start', `${clipPath()}.startFrame`, 'Clip start must be a non-negative integral frame.');
      if (!Number.isInteger(clip.durationFrames) || clip.durationFrames <= 0) push('error', 'invalid-clip-duration', `${clipPath()}.durationFrames`, 'Clip duration must be a positive integral frame count.');
      if (clip.kind === 'caption' && clip.timingOverride && (
        !Number.isInteger(clip.timingOverride.startOffsetFrames)
        || !Number.isInteger(clip.timingOverride.endOffsetFrames)
      )) {
        push('error', 'invalid-caption-timing', `${clipPath()}.timingOverride`, 'Caption timing offsets must be integral frame counts.');
      }
      const clipAsset = 'assetId' in clip && clip.assetId ? assetOf(clip.assetId) : undefined;
      if ('assetId' in clip && clip.assetId && !clipAsset) push('error', 'dangling-asset', `${clipPath()}.assetId`, `Missing asset: ${clip.assetId}`);
      if ((clip.kind === 'narrative' || clip.kind === 'media') && clip.sourceOutSec <= clip.sourceInSec) push('error', 'invalid-source-range', clipPath(), 'Source out must be after source in.');
      if (clip.kind === 'media' || clip.kind === 'narrative') {
        if (clip.box && !validRect(clip.box)) push('error', 'invalid-media-box', `${clipPath()}.box`, 'A picture box is a rect inside the canvas (0–1) with positive size.');
        if (clip.crop && !validRect(clip.crop)) push('error', 'invalid-media-crop', `${clipPath()}.crop`, 'A picture crop is a rect inside the source (0–1) with positive size.');
        if (clip.radius !== undefined && !(Number.isFinite(clip.radius) && clip.radius >= 0)) push('error', 'invalid-media-radius', `${clipPath()}.radius`, 'A corner radius is a non-negative fraction of the canvas height.');
        if (clip.kind === 'media' && clip.filter && clipAsset?.kind !== 'image') {
          push('error', 'invalid-media-filter', `${clipPath()}.filter`, 'A clip-level grade belongs to an image clip; a video clip keeps its grade in video.filter.');
        }
        if (clip.kind === 'narrative') {
          const problem = pictureEffectsProblem(clip.properties.filter?.effects);
          if (problem) push('error', 'invalid-clip-effects', `${clipPath()}.properties.filter.effects`, `Clip effects: ${problem}.`);
        } else {
          const filterProblem = pictureEffectsProblem(clip.filter?.effects);
          if (filterProblem) push('error', 'invalid-clip-effects', `${clipPath()}.filter.effects`, `Clip effects: ${filterProblem}.`);
          const videoProblem = pictureEffectsProblem(clip.video?.filter?.effects);
          if (videoProblem) push('error', 'invalid-clip-effects', `${clipPath()}.video.filter.effects`, `Clip effects: ${videoProblem}.`);
        }
        if (clip.kind === 'media' && clip.video) {
          const video = clip.video;
          const validAudio = finiteOptional(video.volumeDb)
            && (video.volumeDb == null || (video.volumeDb >= -60 && video.volumeDb <= 20))
            && finiteOptional(video.audioFadeInSec) && (video.audioFadeInSec == null || (video.audioFadeInSec >= 0 && video.audioFadeInSec <= 10))
            && finiteOptional(video.audioFadeOutSec) && (video.audioFadeOutSec == null || (video.audioFadeOutSec >= 0 && video.audioFadeOutSec <= 10));
          const problem = clipAsset?.kind !== 'video' ? 'Video settings belong to a video clip; this clip shows no video.'
            : !validAudio ? 'Clip volume must be within -60..20 dB and audio fades within 0..10 s.'
            : null;
          if (problem) push('error', 'invalid-media-video-settings', `${clipPath()}.video`, problem);
        }
        const placementKeys = clip.keyframes?.placement;
        if (placementKeys) {
          for (let keyIndex = 0; keyIndex < placementKeys.length; keyIndex += 1) {
            const key = placementKeys[keyIndex];
            const keyPath = () => `${clipPath()}.keyframes.placement[${keyIndex}]`;
            if (!key || !Number.isFinite(key.frame) || key.frame < 0 || key.frame > clip.durationFrames) push('error', 'invalid-placement-key', keyPath(), 'A placement key sits at a clip-relative frame inside the clip.');
            else if (!key.box && !key.crop) push('error', 'invalid-placement-key', keyPath(), 'A placement key carries a box, a crop or both.');
            else if (key.box && !validBox(key.box)) push('error', 'invalid-placement-key', `${keyPath()}.box`, 'A key box is a finite canvas rect with positive size.');
            else if (key.crop && !validRect(key.crop)) push('error', 'invalid-placement-key', `${keyPath()}.crop`, 'A key crop is a rect inside the source (0–1) with positive size.');
            else if (key.ease !== undefined && !PLACEMENT_EASES.includes(key.ease)) push('error', 'invalid-placement-key', `${keyPath()}.ease`, `A key ease is one of ${PLACEMENT_EASES.join(', ')}.`);
          }
        }
        if (clip.kind === 'narrative') {
          if ('layer' in clip || 'backdrop' in clip) push('error', 'retired-spine-layer', clipPath(), 'A spine clip has no layer or backdrop: what is on top is decided by the tracks\' order.');
          continue;
        }
        if (clip.opacity != null && !validUnit(clip.opacity)) push('error', 'invalid-media-opacity', `${clipPath()}.opacity`, 'Media opacity must be within 0..1.');
        if (clip.keyframes?.follow !== undefined && !validFollow(clip.keyframes.follow)) {
          push('error', 'invalid-media-follow', `${clipPath()}.keyframes.follow`, 'A follow needs the footage asset id and its track as [sourceSec, x, y] rows in time order, 0–1 of the source picture.');
        }
        const opacityKeys = clip.keyframes?.opacity;
        if (opacityKeys) {
          for (let keyframeIndex = 0; keyframeIndex < opacityKeys.length; keyframeIndex += 1) {
            const row = opacityKeys[keyframeIndex]!;
            if (!Number.isInteger(row.frame) || row.frame < 0 || row.frame > clip.durationFrames || !validUnit(row.value)) {
              push('error', 'invalid-media-keyframe', `${clipPath()}.keyframes.opacity[${keyframeIndex}]`, 'Opacity keyframe must be an in-range integral clip-local frame with value 0..1.');
            }
          }
        }
      }
    }
  }

  for (const [role, count] of roleCounts) {
    if (count > 1 && (role === 'primaryNarrative' || role === 'managedCaptions')) {
      push('error', 'duplicate-semantic-role', 'timeline.tracks', `Only one ${role} track is allowed.`);
    }
  }

  const primary = document.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId);
  if (!primary) push('error', 'missing-primary-track', 'semantics.primaryNarrativeTrackId', 'Primary narrative track does not exist.');
  else if (primary.role !== 'primaryNarrative' || primary.type !== 'visual') push('error', 'invalid-primary-track', 'semantics.primaryNarrativeTrackId', 'Primary narrative must reference a visual track with the primaryNarrative role.');
  if (document.semantics.managedCaptionTrackId) {
    const captions = document.timeline.tracks.find((track) => track.id === document.semantics.managedCaptionTrackId);
    if (!captions || captions.role !== 'managedCaptions' || captions.type !== 'caption') push('error', 'invalid-caption-track', 'semantics.managedCaptionTrackId', 'Managed caption track reference is invalid.');
  }
  const captionSource = document.semantics.managedCaptionSource;
  if (captionSource?.mode === 'track' && !trackIds.has(captionSource.trackId)) {
    push('error', 'invalid-caption-source', 'semantics.managedCaptionSource.trackId', `Caption source track does not exist: ${captionSource.trackId}`);
  }
  if (captionSource?.mode === 'clip' && !clipIds.has(captionSource.clipId)) {
    push('error', 'invalid-caption-source', 'semantics.managedCaptionSource.clipId', `Caption source clip does not exist: ${captionSource.clipId}`);
  }
  for (const assetId of Object.keys(document.semantics.transcripts)) {
    if (!assetOf(assetId)) push('error', 'dangling-transcript-asset', `semantics.transcripts.${assetId}`, `Transcript references missing asset: ${assetId}`);
  }
  for (let sceneIndex = 0; sceneIndex < document.semantics.scenes.length; sceneIndex += 1) {
    const scene = document.semantics.scenes[sceneIndex]!;
    for (let clipIndex = 0; clipIndex < scene.clipIds.length; clipIndex += 1) {
      const clipId = scene.clipIds[clipIndex]!;
      if (!clipIds.has(clipId)) {
        push('error', 'dangling-scene-clip', `semantics.scenes[${sceneIndex}].clipIds[${clipIndex}]`, `Scene references missing clip: ${clipId}`);
      }
    }
  }
  for (let trackIndex = 0; trackIndex < tracks.length; trackIndex += 1) {
    const clips = tracks[trackIndex]!.clips;
    for (let clipIndex = 0; clipIndex < clips.length; clipIndex += 1) {
      const clip = clips[clipIndex]!;
      if (!('anchor' in clip)) continue;
      if (clip.anchor.type === 'clip' && !clipIds.has(clip.anchor.clipId)) {
        push('error', 'dangling-clip-anchor', `timeline.tracks[${trackIndex}].clips[${clipIndex}].anchor`, `Anchor references missing clip: ${clip.anchor.clipId}`);
      }
      if (clip.anchor.type === 'word' && !assetOf(clip.anchor.assetId)) {
        push('error', 'dangling-word-anchor', `timeline.tracks[${trackIndex}].clips[${clipIndex}].anchor`, `Word anchor references missing asset: ${clip.anchor.assetId}`);
      }
    }
  }
  return issues;
}

export function parseEditorDocumentV2(value: unknown): EditorDocumentV2 | null {
  if (!isEditorDocumentV2(value)) return null;
  return withoutLayoutLabels(withStackedTalk(withPlacements(withSpineLayouts(withPlacementKeys(withPlacements(withEffectAreaLists(withoutRetiredAppearance(withMigratedTransitions(pinCaptionsOnTop(normalizePeerNarrativeSources(normalizeEditorDocumentArtifacts(value).document)))))))))));
}

function withEffectAreaLists(document: EditorDocumentV2): EditorDocumentV2 {
  const listed = <T extends { effects?: unknown } | undefined>(filter: T): T => {
    if (!filter?.effects) return filter;
    const effects = withPictureEffectAreaLists(filter.effects);
    return effects === filter.effects ? filter : { ...filter, effects } as T;
  };
  const srcTracks = document.timeline.tracks;
  let nextTracks: EditorDocumentV2['timeline']['tracks'] | null = null;
  for (let ti = 0; ti < srcTracks.length; ti += 1) {
    const track = srcTracks[ti]!;
    const srcClips = track.clips;
    let nextClips: TimelineClip[] | null = null;
    for (let ci = 0; ci < srcClips.length; ci += 1) {
      const clip = srcClips[ci]!;
      let nextClip: TimelineClip = clip;
      if (clip.kind === 'narrative') {
        const filter = listed(clip.properties.filter);
        if (filter !== clip.properties.filter) {
          nextClip = { ...clip, properties: { ...clip.properties, filter } };
        }
      } else if (clip.kind === 'media') {
        const filter = listed(clip.filter);
        const video = clip.video ? listed(clip.video.filter) : undefined;
        if (filter !== clip.filter || video !== clip.video?.filter) {
          nextClip = { ...clip, ...(filter ? { filter } : {}), ...(clip.video ? { video: { ...clip.video, filter: video } } : {}) } as TimelineClip;
        }
      }
      if (nextClips) {
        nextClips[ci] = nextClip;
      } else if (nextClip !== clip) {
        nextClips = srcClips.slice(0, ci);
        nextClips.length = srcClips.length;
        nextClips[ci] = nextClip;
      }
    }
    const nextTrack = nextClips ? { ...track, clips: nextClips } : track;
    if (nextTracks) {
      nextTracks[ti] = nextTrack;
    } else if (nextTrack !== track) {
      nextTracks = srcTracks.slice(0, ti);
      nextTracks.length = srcTracks.length;
      nextTracks[ti] = nextTrack;
    }
  }
  return nextTracks ? { ...document, timeline: { ...document.timeline, tracks: nextTracks } } as EditorDocumentV2 : document;
}

function withoutRetiredAppearance(document: EditorDocumentV2): EditorDocumentV2 {
  const appearance = document.appearance as EditorDocumentV2['appearance'] & { frameId?: unknown; customVisualStyle?: unknown };
  if (!('frameId' in appearance) && !('customVisualStyle' in appearance)) return document;
  const { frameId: _frame, customVisualStyle: _style, ...kept } = appearance;
  return { ...document, appearance: kept };
}

export function editorTimelineTotalFrames(document: EditorDocumentV2): number {
  const primary = document.timeline.tracks.find(
    (track) => track.id === document.semantics.primaryNarrativeTrackId,
  );
  const primaryEnd = primary?.clips.reduce(
    (end, clip) => Math.max(end, clip.startFrame + clip.durationFrames),
    0,
  ) ?? 0;
  if (primaryEnd > 0) return primaryEnd;
  let end = 0;
  for (const track of document.timeline.tracks) {
    for (const clip of track.clips) end = Math.max(end, clip.startFrame + clip.durationFrames);
  }
  return end;
}
