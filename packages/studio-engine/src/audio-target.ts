import type { EditorDocumentV2 } from './editor-document/types';

export interface AudioTargetResolution {
  clipIds: string[];
  laneId?: string;
}

export function resolveAudioTarget(
  document: EditorDocumentV2 | null | undefined,
  audioClipIds: ReadonlyArray<string>,
  id: string,
): AudioTargetResolution {
  if (audioClipIds.includes(id)) return { clipIds: [id] };
  const lane = document?.timeline.tracks.find((track) => track.id === id);
  if (!lane) return { clipIds: [] };
  const known = new Set(audioClipIds);
  return {
    laneId: lane.id,
    clipIds: [...lane.clips]
      .sort((left, right) => left.startFrame - right.startFrame)
      .filter((clip) => clip.kind === 'audio' && known.has(clip.id))
      .map((clip) => clip.id),
  };
}

export function describeAudioTargets(document: EditorDocumentV2 | null | undefined, audioClipIds: ReadonlyArray<string>): string {
  const lanes = (document?.timeline.tracks ?? [])
    .filter((track) => track.type === 'audio' && track.clips.some((clip) => clip.kind === 'audio' && audioClipIds.includes(clip.id)))
    .map((track) => track.id);
  return `audio clips: ${audioClipIds.join(', ') || '(none)'}${lanes.length ? ` · lanes: ${lanes.join(', ')}` : ''}`;
}
