import type { EditorDocumentV2, MediaTimelineClip, NarrativeTimelineClip, TimelineClip } from './editor-document/types';
import { isObjectMatte, type ShotCutout } from './object-matte';
import { placementKeysInSpan } from './placement';
import { laneBeside } from './track-stack';

export function clipCutout(clip: TimelineClip): ShotCutout | null {
  if (clip.kind !== 'media' || !clip.video) return null;
  if (!clip.video.personMatte && !clip.video.objectMatte) return null;
  return { people: !!clip.video.personMatte, ...(clip.video.objectMatte ? { objects: clip.video.objectMatte } : {}) };
}

export type SetClipCutoutResult = { ok: true; document: EditorDocumentV2 } | { ok: false; error: string };

export function setClipCutout(document: EditorDocumentV2, clipId: string, cutout: ShotCutout | null): SetClipCutoutResult {
  if (cutout?.objects && !isObjectMatte(cutout.objects)) return { ok: false, error: 'The chosen objects are not a valid selection.' };
  const keep = cutout && (cutout.people || cutout.objects) ? cutout : null;
  let found = false;
  let error: string | null = null;
  const tracks = document.timeline.tracks.map((track) => {
    if (!track.clips.some((clip) => clip.id === clipId)) return track;
    return { ...track, clips: track.clips.map((clip): TimelineClip => {
      if (clip.id !== clipId) return clip;
      found = true;
      if (clip.kind === 'narrative') { error = 'A story-spine clip is not cut out itself: make a cut-out copy of it on a lane over the talk, then change that clip.'; return clip; }
      if (clip.kind !== 'media' || document.assets[clip.assetId]?.kind !== 'video') { error = 'Only a video clip is cut out.'; return clip; }
      const { personMatte: _people, objectMatte: _objects, ...video } = clip.video ?? {};
      return { ...clip, video: { ...video, ...(keep?.people ? { personMatte: true } : {}), ...(keep?.objects ? { objectMatte: keep.objects } : {}) } };
    }) };
  });
  if (!found) return { ok: false, error: `Clip does not exist: ${clipId}` };
  if (error) return { ok: false, error };
  return { ok: true, document: { ...document, timeline: { ...document.timeline, tracks } } };
}

export function cutoutCopy(id: string, narration: NarrativeTimelineClip, from: number, to: number, keep: ShotCutout): MediaTimelineClip {
  const rate = (narration.sourceOutSec - narration.sourceInSec) / narration.durationFrames;
  const filter = narration.properties.filter;
  const placement = placementKeysInSpan(narration, from - narration.startFrame, to - narration.startFrame);
  return {
    id, kind: 'media', assetId: narration.assetId, enabled: true, startFrame: from, durationFrames: to - from,
    sourceInSec: narration.sourceInSec + (from - narration.startFrame) * rate,
    sourceOutSec: narration.sourceInSec + (to - narration.startFrame) * rate,
    ...(narration.box ? { box: narration.box } : {}),
    ...(narration.crop ? { crop: narration.crop } : {}),
    ...(narration.radius ? { radius: narration.radius } : {}),
    ...(placement ? { keyframes: { placement } } : {}),
    video: { audioMuted: true, ...(filter ? { filter } : {}), ...(keep.people ? { personMatte: true } : {}), ...(keep.objects ? { objectMatte: keep.objects } : {}) },
  };
}

export function cutoutCopyId(document: EditorDocumentV2, clipId: string): string {
  const used = new Set(document.timeline.tracks.flatMap((track) => track.clips.map((clip) => clip.id)));
  const base = `${clipId}-cutout`;
  if (!used.has(base)) return base;
  for (let index = 2; ; index++) if (!used.has(`${base}-${index}`)) return `${base}-${index}`;
}

export type CutOutCopyResult = { ok: true; document: EditorDocumentV2; clipId: string; trackId: string } | { ok: false; error: string };

export function cutOutCopy(document: EditorDocumentV2, clipId: string): CutOutCopyResult {
  const primaryId = document.semantics.primaryNarrativeTrackId;
  const primary = document.timeline.tracks.find((track) => track.id === primaryId);
  const clip = primary?.clips.find((candidate) => candidate.id === clipId);
  if (!clip || clip.kind !== 'narrative') return { ok: false, error: `Story-spine clip does not exist: ${clipId}` };
  if (document.assets[clip.assetId]?.kind !== 'video') return { ok: false, error: 'Only a video clip is cut out.' };
  const from = clip.startFrame;
  const to = clip.startFrame + clip.durationFrames;
  const lane = laneBeside(document, 'visual', primaryId, 'above', from, to);
  if (!lane) return { ok: false, error: 'There is no lane over the talk for the cut-out copy.' };
  const copy = cutoutCopy(cutoutCopyId(document, clip.id), clip, from, to, { people: true });
  const tracks = lane.document.timeline.tracks.map((track) => (track.id === lane.trackId ? { ...track, clips: [...track.clips, copy].sort((a, b) => a.startFrame - b.startFrame) } : track));
  return { ok: true, document: { ...lane.document, timeline: { ...lane.document.timeline, tracks } }, clipId: copy.id, trackId: lane.trackId };
}
