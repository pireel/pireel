import type { AsrSegment } from '../build-blocks';
import type { EditorDocumentV2, NarrativeTimelineClip } from './types';
import { firstNarrativeAssetId } from './read-model';
import { canonicalEqual } from '../stable-json';

function sameTranscript(left: readonly AsrSegment[] | undefined, right: readonly AsrSegment[]): boolean {
  return left === right || canonicalEqual(left ?? [], right);
}

const CAPTION_EDIT_KEYS = ['sub', 'cueSubs', 'subLang', 'wordDecorations'] as const;

export function carryCaptionEdits(existing: readonly AsrSegment[] | undefined, incoming: readonly AsrSegment[]): AsrSegment[] {
  if (!existing?.length) return [...incoming];
  return incoming.map((segment, index) => {
    const previous = existing[index];
    if (!previous || previous.text !== segment.text) return segment;
    let merged: AsrSegment | null = null;
    for (const key of CAPTION_EDIT_KEYS) {
      if (previous[key] === undefined || segment[key] !== undefined) continue;
      merged ??= { ...segment };
      (merged as unknown as Record<string, unknown>)[key] = previous[key];
    }
    return merged ?? segment;
  });
}

function withDocumentLayout(existing: readonly AsrSegment[] | undefined, incoming: readonly AsrSegment[]): AsrSegment[] {
  return carryCaptionEdits(existing, incoming).map((segment, index) => (
    existing?.[index]?.cueLayout === undefined
      ? segment
      : { ...segment, cueLayout: existing[index]!.cueLayout }
  ));
}

export function syncCaptionTranscripts(
  document: EditorDocumentV2,
  mainTranscript: readonly AsrSegment[] | null,
  clipTranscripts: Readonly<Record<string, readonly AsrSegment[]>>,
): EditorDocumentV2 {
  const narrative = document.timeline.tracks
    .find((track) => track.id === document.semantics.primaryNarrativeTrackId)
    ?.clips.filter((clip): clip is NarrativeTimelineClip => clip.kind === 'narrative') ?? [];
  const narrativeAssetIds = new Set(narrative.map((clip) => clip.assetId));
  const assetBySourceKey = new Map<string, string>();
  for (const assetId of narrativeAssetIds) {
    assetBySourceKey.set(assetId, assetId);
    const url = document.assets[assetId]?.locator.remoteUrl;
    if (url) assetBySourceKey.set(url, assetId);
    assetBySourceKey.set(`blob:pireel-offline/${assetId}`, assetId);
  }
  const managedTrack = document.semantics.managedCaptionTrackId
    ? document.timeline.tracks.find((track) => track.id === document.semantics.managedCaptionTrackId)
    : undefined;
  const captionSourceAssetIds = new Set<string>();
  for (const clip of managedTrack?.clips ?? []) {
    if (clip.kind !== 'caption' || !clip.sourceRef) continue;
    captionSourceAssetIds.add(clip.sourceRef.assetId);
    assetBySourceKey.set(clip.sourceRef.assetId, clip.sourceRef.assetId);
    const ref = clip.block.slots.ref as { src?: unknown } | undefined;
    if (typeof ref?.src === 'string' && ref.src) assetBySourceKey.set(ref.src, clip.sourceRef.assetId);
  }

  const original = document.semantics.transcripts;
  const ownTranscript = (assetId: string): AsrSegment[] | undefined => (
    Object.prototype.hasOwnProperty.call(original, assetId) ? original[assetId] as AsrSegment[] | undefined : undefined
  );
  const transcripts = { ...original };
  const mainAssetId = firstNarrativeAssetId(document);
  const mainOwned = Boolean(mainAssetId && mainTranscript?.length);
  if (mainAssetId && mainTranscript?.length) {
    transcripts[mainAssetId] = withDocumentLayout(ownTranscript(mainAssetId), mainTranscript);
  }
  for (const [sourceKey, segments] of Object.entries(clipTranscripts)) {
    const assetId = assetBySourceKey.get(sourceKey);
    if (!assetId || !(narrativeAssetIds.has(assetId) || captionSourceAssetIds.has(assetId)) || !segments.length) continue;
    if (mainOwned && assetId === mainAssetId) continue;
    transcripts[assetId] = withDocumentLayout(ownTranscript(assetId), segments);
  }
  const changed = Object.keys(transcripts).some((assetId) => !sameTranscript(ownTranscript(assetId), transcripts[assetId]!));
  if (!changed) return document;
  return { ...document, semantics: { ...document.semantics, transcripts } };
}
