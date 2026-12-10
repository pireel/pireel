import { pinCaptionsOnTop } from './editor-document/caption-stack';
import type { EditorDocumentV2, EditorTrack, TimelineClip } from './editor-document/types';

export const talkTrackOf = (document: EditorDocumentV2): EditorTrack | undefined =>
  document.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId);

export function stackCompare(document: EditorDocumentV2): (left: EditorTrack, right: EditorTrack) => number {
  const talkId = document.semantics.primaryNarrativeTrackId;
  const position = new Map(document.timeline.tracks.map((track, index) => [track.id, index] as const));
  return (left, right) => left.stackOrder - right.stackOrder
    || Number(right.id === talkId) - Number(left.id === talkId)
    || (position.get(left.id) ?? 0) - (position.get(right.id) ?? 0);
}

export function isUnderTalk(document: EditorDocumentV2, track: EditorTrack): boolean {
  const talk = talkTrackOf(document);
  return !!talk && track.id !== talk.id && track.type !== 'audio' && track.stackOrder < talk.stackOrder;
}

export function timelineTrackOrder(document: EditorDocumentV2): EditorTrack[] {
  const compare = stackCompare(document);
  const shown = document.timeline.tracks;
  return [
    ...shown.filter((track) => track.type !== 'audio').sort((left, right) => compare(right, left)),
    ...shown.filter((track) => track.type === 'audio'),
  ];
}

export function documentIndexAtTimelineSlot(document: EditorDocumentV2, slot: number): number {
  const at = timelineTrackOrder(document)[slot];
  return at ? document.timeline.tracks.indexOf(at) : document.timeline.tracks.length;
}

const ends = (clip: TimelineClip) => clip.startFrame + clip.durationFrames;
const freeOver = (track: EditorTrack, from: number, to: number, ignoreClipId?: string) =>
  track.clips.every((clip) => clip.id === ignoreClipId || ends(clip) <= from || clip.startFrame >= to);
const pictureLane = (document: EditorDocumentV2, track: EditorTrack) =>
  track.type === 'visual' && track.id !== document.semantics.primaryNarrativeTrackId && !track.locked && !track.hidden;
const withTracks = (document: EditorDocumentV2, tracks: EditorTrack[]): EditorDocumentV2 => ({ ...document, timeline: { ...document.timeline, tracks } });

function uniqueTrackId(document: EditorDocumentV2, base: string): string {
  const used = new Set(document.timeline.tracks.map((track) => track.id));
  if (!used.has(base)) return base;
  for (let index = 2; ; index++) if (!used.has(`${base}_${index}`)) return `${base}_${index}`;
}

const pictureTrack = (id: string, stackOrder: number): EditorTrack => ({
  id, type: 'visual', role: 'broll', name: 'Visual media', muted: false, hidden: false, locked: false, syncLocked: true, stackOrder, clips: [],
});
const graphicsTrack = (id: string, stackOrder: number): EditorTrack => ({
  id, type: 'graphics', role: 'graphics', name: 'Graphics', muted: false, hidden: false, locked: false, syncLocked: true, stackOrder, clips: [],
});
export type OverlayLaneType = 'visual' | 'graphics';
const overlayLane = (document: EditorDocumentV2, track: EditorTrack, type: OverlayLaneType) =>
  track.type === type && track.id !== document.semantics.primaryNarrativeTrackId && track.role !== 'managedCaptions'
  && (type === 'graphics' || track.role === 'broll') && !track.locked && !track.hidden;

export interface StackLane { document: EditorDocumentV2; trackId: string }

export function laneUnderTalk(document: EditorDocumentV2, from: number, to: number, ignoreClipId?: string): StackLane | null {
  const talk = talkTrackOf(document);
  if (!talk) return null;
  const under = document.timeline.tracks.filter((track) => isUnderTalk(document, track));
  const reuse = under
    .filter((track) => pictureLane(document, track) && freeOver(track, from, to, ignoreClipId))
    .sort((left, right) => right.stackOrder - left.stackOrder)[0];
  if (reuse) return { document, trackId: reuse.id };
  const id = uniqueTrackId(document, 'track_broll_under');
  const stackOrder = Math.min(talk.stackOrder, ...under.map((track) => track.stackOrder)) - 1;
  const tracks = [...document.timeline.tracks];
  tracks.splice(tracks.indexOf(talk) + 1, 0, pictureTrack(id, stackOrder));
  return { document: withTracks(document, tracks), trackId: id };
}

export function laneOverTalk(document: EditorDocumentV2, from: number, to: number, ignoreClipId?: string, type: OverlayLaneType = 'visual'): StackLane {
  const reuse = document.timeline.tracks.find((track) => overlayLane(document, track, type) && !isUnderTalk(document, track) && freeOver(track, from, to, ignoreClipId));
  if (reuse) return { document, trackId: reuse.id };
  const id = uniqueTrackId(document, type === 'visual' ? 'track_broll' : 'track_graphics');
  const top = Math.max(-1, ...document.timeline.tracks.filter((track) => track.type !== 'audio' && track.role !== 'managedCaptions').map((track) => track.stackOrder));
  const lane = type === 'visual' ? pictureTrack(id, top + 1) : graphicsTrack(id, top + 1);
  return { document: pinCaptionsOnTop(withTracks(document, [...document.timeline.tracks, lane])), trackId: id };
}

export type StackSide = 'above' | 'below';

export function laneBeside(document: EditorDocumentV2, type: OverlayLaneType, refTrackId: string, side: StackSide, from: number, to: number, ignoreClipId?: string): StackLane | null {
  const talk = talkTrackOf(document);
  const ref = document.timeline.tracks.find((track) => track.id === refTrackId);
  if (!ref || ref.type === 'audio' || ref.role === 'managedCaptions') return null;
  const beyond = (track: EditorTrack) => (side === 'above' ? track.stackOrder > ref.stackOrder : track.stackOrder < ref.stackOrder);
  const nearest = (tracks: EditorTrack[]) => tracks.sort((left, right) => (side === 'above' ? left.stackOrder - right.stackOrder : right.stackOrder - left.stackOrder))[0];
  const layers = document.timeline.tracks.filter((track) => track.id !== ref.id && track.type !== 'audio' && beyond(track));
  const next = nearest(layers);
  if (ref.id === talk?.id && next && overlayLane(document, next, type) && freeOver(next, from, to, ignoreClipId)) return { document, trackId: next.id };
  const step = side === 'above' ? 1 : -1;
  const stackOrder = next ? (ref.stackOrder + next.stackOrder) / 2 : ref.stackOrder + step;
  const id = uniqueTrackId(document, type === 'visual' ? 'track_broll' : 'track_graphics');
  const lane = type === 'visual' ? pictureTrack(id, stackOrder) : graphicsTrack(id, stackOrder);
  const tracks = [...document.timeline.tracks];
  tracks.splice(tracks.indexOf(ref) + (side === 'above' ? 1 : 0), 0, lane);
  return { document: pinCaptionsOnTop(withTracks(document, tracks)), trackId: id };
}

export function moveClipToTrack(document: EditorDocumentV2, clipId: string, trackId: string): EditorDocumentV2 {
  const source = document.timeline.tracks.find((track) => track.clips.some((clip) => clip.id === clipId));
  if (!source || source.id === trackId || !document.timeline.tracks.some((track) => track.id === trackId)) return document;
  const clip = source.clips.find((candidate) => candidate.id === clipId)!;
  const left = source.clips.filter((candidate) => candidate.id !== clipId);
  return withTracks(document, document.timeline.tracks.flatMap((track) => {
    if (track === source) return left.length || track.keepEmpty ? [{ ...track, clips: left }] : [];
    if (track.id === trackId) return [{ ...track, clips: [...track.clips, clip].sort((a, b) => a.startFrame - b.startFrame) }];
    return [track];
  }));
}

function located(document: EditorDocumentV2, clipId: string) {
  for (const track of document.timeline.tracks) {
    const clip = track.clips.find((candidate) => candidate.id === clipId);
    if (clip) return { track, clip };
  }
  return null;
}

export function pictureUnderTalk(document: EditorDocumentV2, clipId: string): EditorDocumentV2 {
  const found = located(document, clipId);
  if (!found || found.clip.kind !== 'media' || found.track.id === document.semantics.primaryNarrativeTrackId || isUnderTalk(document, found.track)) return document;
  const lane = laneUnderTalk(document, found.clip.startFrame, ends(found.clip), clipId);
  return lane ? moveClipToTrack(lane.document, clipId, lane.trackId) : document;
}

export function pictureOverTalk(document: EditorDocumentV2, clipId: string): EditorDocumentV2 {
  const found = located(document, clipId);
  if (!found || found.clip.kind !== 'media' || !isUnderTalk(document, found.track)) return document;
  const lane = laneOverTalk(document, found.clip.startFrame, ends(found.clip), clipId);
  return moveClipToTrack(lane.document, clipId, lane.trackId);
}

export function moveClipBeside(document: EditorDocumentV2, clipId: string, refTrackId: string, side: StackSide): EditorDocumentV2 {
  const found = located(document, clipId);
  if (!found || (found.clip.kind !== 'media' && found.clip.kind !== 'graphic') || (found.track.type !== 'visual' && found.track.type !== 'graphics')) return document;
  if (found.track.id === document.semantics.primaryNarrativeTrackId || found.track.id === refTrackId) return document;
  const type = found.track.type;
  const alone = laneBeside(document, type, refTrackId, side, found.clip.startFrame, ends(found.clip), clipId);
  if (!alone) return document;
  const kept = document.timeline.tracks.some((track) => track.id === alone.trackId) && alone.trackId === found.track.id;
  return kept ? document : moveClipToTrack(alone.document, clipId, alone.trackId);
}

type RetiredSpineFields = { layer?: unknown; backdrop?: unknown };
const retired = (clip: TimelineClip) => clip.kind === 'narrative' && ('layer' in clip || 'backdrop' in clip);

export function withStackedTalk(document: EditorDocumentV2): EditorDocumentV2 {
  if (!document.timeline.tracks.some((track) => track.clips.some(retired))) return document;
  const talk = talkTrackOf(document);
  const lifted = (talk?.clips ?? []).filter((clip) => (clip as RetiredSpineFields).layer === 'above');
  let next = withTracks(document, document.timeline.tracks.map((track) => (track.clips.some(retired)
    ? { ...track, clips: track.clips.map((clip) => {
      if (!retired(clip)) return clip;
      const { layer: _layer, backdrop: _backdrop, ...rest } = clip as TimelineClip & RetiredSpineFields;
      return rest as TimelineClip;
    }) }
    : track)));
  const covered = (clip: TimelineClip) => lifted.some((piece) => piece.startFrame < ends(clip) && ends(piece) > clip.startFrame);
  const compare = stackCompare(next);
  const pictures = next.timeline.tracks
    .filter((track) => track.type === 'visual' && track.id !== talk?.id && !track.hidden && !isUnderTalk(next, track))
    .sort((left, right) => compare(right, left))
    .flatMap((track) => track.clips.filter((clip) => clip.kind === 'media' && covered(clip)).map((clip) => clip.id));
  for (const clipId of pictures) next = pictureUnderTalk(next, clipId);
  return next;
}
