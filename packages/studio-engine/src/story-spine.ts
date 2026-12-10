import { applyEditorCommand, type EditorCommandReceipt, type EditorDocumentV2 } from '@pireel/studio-engine/editor-document';


export function storySpineIntact(document: EditorDocumentV2): boolean {
  const spine = document.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId);
  if (!spine?.clips.length) return true;
  let cursor = 0;
  for (const clip of [...spine.clips].sort((left, right) => left.startFrame - right.startFrame)) {
    if (clip.startFrame !== cursor) return false;
    cursor += clip.durationFrames;
  }
  return true;
}

export function packStorySpine(document: EditorDocumentV2, firstOnTie?: string): EditorDocumentV2 {
  const trackId = document.semantics.primaryNarrativeTrackId;
  const spine = document.timeline.tracks.find((track) => track.id === trackId);
  if (!spine?.clips.length) return document;
  const tie = (id: string) => (id === firstOnTie ? 0 : 1);
  const ordered = [...spine.clips].sort((left, right) => left.startFrame - right.startFrame || tie(left.id) - tie(right.id) || left.id.localeCompare(right.id));
  const delta = new Map<string, number>();
  const partnerDelta = new Map<string, number>();
  let cursor = 0;
  for (const clip of ordered) {
    if (clip.startFrame !== cursor) {
      delta.set(clip.id, cursor - clip.startFrame);
      if (clip.linkGroupId) partnerDelta.set(clip.linkGroupId, cursor - clip.startFrame);
    }
    cursor += clip.durationFrames;
  }
  if (!delta.size) return document;
  const tracks = document.timeline.tracks.map((track) => {
    if (track.id === trackId) {
      return { ...track, clips: ordered.map((clip) => (delta.has(clip.id) ? { ...clip, startFrame: clip.startFrame + delta.get(clip.id)! } : clip)) };
    }
    if (!partnerDelta.size || !track.clips.some((clip) => clip.linkGroupId && partnerDelta.has(clip.linkGroupId))) return track;
    return {
      ...track,
      clips: track.clips.map((clip) => {
        const shift = clip.linkGroupId ? partnerDelta.get(clip.linkGroupId) : undefined;
        return shift ? { ...clip, startFrame: Math.max(0, clip.startFrame + shift) } : clip;
      }),
    };
  });
  return { ...document, timeline: { ...document.timeline, tracks } };
}

function spineLayout(document: EditorDocumentV2): string {
  const spine = document.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId);
  return (spine?.clips ?? []).map((clip) => `${clip.id}@${clip.startFrame}+${clip.durationFrames}`).sort().join('|');
}

export function keepStorySpineWhole(before: EditorDocumentV2, document: EditorDocumentV2): { ok: true; document: EditorDocumentV2; receipts: EditorCommandReceipt[] } | { ok: false; error: string } {
  if (storySpineIntact(document) || spineLayout(before) === spineLayout(document)) return { ok: true, document, receipts: [] };
  const packed = packStorySpine(document);
  if (!packed.semantics.managedCaptionTrackId) return { ok: true, document: packed, receipts: [] };
  const relaid = applyEditorCommand(packed, { type: 'captions.relay' });
  if (!relaid.ok) return { ok: false, error: relaid.error.message };
  return { ok: true, document: relaid.document, receipts: [relaid.receipt] };
}
