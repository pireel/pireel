import type { AsrSegment } from '@pireel/studio-engine/build-blocks';
import type {
  Composition,
  EditorDocumentV2,
  NarrativeTimelineClip,
} from '@pireel/studio-engine/composition';
import { firstNarrativeAssetId } from '@pireel/studio-engine/editor-document';

export function captionTranscriptsByAsset(
  document: EditorDocumentV2,
  composition: Composition,
  transcripts: Readonly<Record<string, readonly AsrSegment[]>>,
): Record<string, readonly AsrSegment[]> {
  const primary = document.timeline.tracks.find(
    (track) => track.id === document.semantics.primaryNarrativeTrackId,
  );
  const assetIdByClipId = new Map(
    (primary?.clips ?? [])
      .filter((clip): clip is NarrativeTimelineClip => clip.kind === 'narrative')
      .map((clip) => [clip.id, clip.assetId] as const),
  );
  const bridged = { ...transcripts };
  for (const shot of composition.shots ?? []) {
    if (!shot.src) continue;
    const assetId = assetIdByClipId.get(shot.id);
    const segments = transcripts[shot.src];
    if (assetId && segments?.length) bridged[assetId] = segments;
  }
  return bridged;
}

export function captionTranscriptForEdit(
  document: EditorDocumentV2,
  assetId: string,
  runtimeSegments: readonly AsrSegment[] | null | undefined,
): AsrSegment[] | undefined {
  if (runtimeSegments?.length) return runtimeSegments as AsrSegment[];
  const stored = document.semantics.transcripts[assetId];
  return stored?.length ? stored as AsrSegment[] : undefined;
}

export function captionTranscriptsFromDocument(
  document: EditorDocumentV2,
  composition: Composition,
  currentClipTranscripts: Readonly<Record<string, AsrSegment[]>>,
): { main: AsrSegment[] | null; clips: Record<string, AsrSegment[]> } {
  const primary = document.timeline.tracks.find(
    (track) => track.id === document.semantics.primaryNarrativeTrackId,
  );
  const assetIdByClipId = new Map(
    (primary?.clips ?? [])
      .filter((clip): clip is NarrativeTimelineClip => clip.kind === 'narrative')
      .map((clip) => [clip.id, clip.assetId] as const),
  );
  const clips = { ...currentClipTranscripts };
  for (const shot of composition.shots ?? []) {
    if (!shot.src) continue;
    const assetId = assetIdByClipId.get(shot.id);
    const segments = assetId ? document.semantics.transcripts[assetId] : undefined;
    if (segments) clips[shot.src] = segments as AsrSegment[];
  }
  return { main: null, clips };
}

export function captionTranslationSources(
  document: EditorDocumentV2,
  composition: Composition,
  runtimeMain: readonly AsrSegment[] | null,
  runtimeClips: Readonly<Record<string, AsrSegment[]>>,
): { main: AsrSegment[] | null; clips: Record<string, AsrSegment[]> } {
  const { clips } = captionTranscriptsFromDocument(document, composition, runtimeClips);
  const shots = composition.shots ?? [];
  const needsMain = shots.length === 0 || shots.some((shot) => !shot.src);
  if (!needsMain) return { main: null, clips };
  const mainAssetId = firstNarrativeAssetId(document);
  const stored = mainAssetId ? document.semantics.transcripts[mainAssetId] : undefined;
  const main = stored?.length ? (stored as AsrSegment[]) : runtimeMain?.length ? [...runtimeMain] : null;
  return { main, clips };
}
