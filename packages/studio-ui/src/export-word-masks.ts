import type { AsrSegment } from '@pireel/studio-engine/build-blocks';
import { type Composition, videoTrackShots } from '@pireel/studio-engine/composition';
import type { EditorDocumentV2 } from '@pireel/studio-engine/editor-document/types';
import { type MaskedAudioRange, maskedAudioRanges } from '@pireel/studio-engine/word-masks';

export function clipAudioMasks(document: EditorDocumentV2): Map<string, MaskedAudioRange[]> {
  const byAsset = new Map<string, MaskedAudioRange[]>();
  const out = new Map<string, MaskedAudioRange[]>();
  for (const track of document.timeline.tracks) {
    for (const clip of track.clips) {
      if (clip.kind !== 'narrative' && clip.kind !== 'media' && clip.kind !== 'audio') continue;
      const segments = document.semantics.transcripts[clip.assetId] as AsrSegment[] | undefined;
      if (!segments?.length) continue;
      let ranges = byAsset.get(clip.assetId);
      if (!ranges) {
        ranges = maskedAudioRanges(segments);
        byAsset.set(clip.assetId, ranges);
      }
      if (ranges.length) out.set(clip.id, ranges);
    }
  }
  return out;
}

export function exportAudioMasks(document: EditorDocumentV2, comp: Composition): Map<string, MaskedAudioRange[]> {
  const byClip = clipAudioMasks(document);
  const out = new Map<string, MaskedAudioRange[]>();
  for (const shot of videoTrackShots(comp)) {
    const ranges = byClip.get(shot.id);
    if (ranges) out.set(shot.src ? `clip_${shot.id}` : 'main', ranges);
  }
  return out;
}

export function previewAudioMasks(document: EditorDocumentV2, comp: Composition): Map<string, MaskedAudioRange[]> {
  const byClip = clipAudioMasks(document);
  const out = new Map<string, MaskedAudioRange[]>();
  for (const shot of videoTrackShots(comp)) {
    const ranges = shot.src ? byClip.get(shot.id) : undefined;
    if (ranges && !out.has(shot.src!)) out.set(shot.src!, ranges);
  }
  return out;
}
