
import type { EditorDocumentV2, EditorTrack } from './types';

export function managedCaptionTrack(document: EditorDocumentV2): EditorTrack | undefined {
  const byId = document.semantics.managedCaptionTrackId
    ? document.timeline.tracks.find((track) => track.id === document.semantics.managedCaptionTrackId)
    : undefined;
  return byId ?? document.timeline.tracks.find((track) => track.type === 'caption' && track.role === 'managedCaptions');
}

export function captionsAreTopmost(document: EditorDocumentV2, captions = managedCaptionTrack(document)): boolean {
  if (!captions) return false;
  return document.timeline.tracks.every(
    (track) => track.id === captions.id || track.type === 'audio' || track.stackOrder < captions.stackOrder,
  );
}

export function pinCaptionsOnTop(document: EditorDocumentV2): EditorDocumentV2 {
  const captions = managedCaptionTrack(document);
  if (!captions || captionsAreTopmost(document, captions)) return document;
  const top = document.timeline.tracks.reduce(
    (max, track) => (track.id === captions.id || track.type === 'audio' ? max : Math.max(max, track.stackOrder)),
    0,
  );
  return {
    ...document,
    timeline: {
      ...document.timeline,
      tracks: document.timeline.tracks.map((track) => (track.id === captions.id ? { ...track, stackOrder: top + 1 } : track)),
    },
  };
}
