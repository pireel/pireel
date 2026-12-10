import type { Composition, EditorDocumentV2 } from '@pireel/studio-engine/composition';
import {
  sanitizeProjectContext,
  type LocalAssetIndexEntry,
  type StudioProjectContext,
  type TranscriptSegment,
} from '@pireel/studio-engine/project-dto';

export interface NativeProjectSessionMetadata {
  mainTranscript: TranscriptSegment[] | null;
  clipTranscripts: Record<string, TranscriptSegment[]>;
  localAssets: LocalAssetIndexEntry[];
  plan?: unknown;
}

export function nativeProjectSessionMetadata(
  document: EditorDocumentV2,
  composition?: Composition,
): NativeProjectSessionMetadata {
  const mainTranscript = null;
  const primaryTrack = document.timeline.tracks.find(
    (track) => track.id === document.semantics.primaryNarrativeTrackId,
  );
  const sourceByClipId = new Map((composition?.shots ?? []).map((shot) => [shot.id, shot.src] as const));
  const clipTranscripts: Record<string, TranscriptSegment[]> = {};
  for (const clip of primaryTrack?.clips ?? []) {
    if (clip.kind !== 'narrative') continue;
    const segments = document.semantics.transcripts[clip.assetId];
    if (!segments?.length) continue;
    clipTranscripts[sourceByClipId.get(clip.id) ?? clip.assetId] = segments;
  }

  const localAssets: LocalAssetIndexEntry[] = [];
  const referencedAssetIds = new Set(
    document.timeline.tracks.flatMap((track) => track.clips.flatMap((clip) => (
      'assetId' in clip && clip.assetId ? [clip.assetId] : []
    ))),
  );
  for (const asset of Object.values(document.assets)) {
    const sig = asset.locator.localSig;
    if (sig && (asset.library || referencedAssetIds.has(asset.id))) {
      localAssets.push({
        assetId: asset.id,
        contentSig: sig,
        sig,
        label: asset.label ?? sig,
        kind: asset.kind,
        w: asset.metadata.width ?? null,
        h: asset.metadata.height ?? null,
        ...(asset.library?.folder ? { folder: asset.library.folder } : {}),
        createdAt: asset.library?.createdAt ?? 0,
      });
    }
  }

  return {
    mainTranscript,
    clipTranscripts,
    localAssets: localAssets.sort((left, right) => right.createdAt - left.createdAt),
    ...(document.semantics.plan !== undefined ? { plan: document.semantics.plan } : {}),
  };
}

export function nativeProjectLocalAssets(document: EditorDocumentV2): LocalAssetIndexEntry[] {
  return nativeProjectSessionMetadata(document).localAssets;
}

export function nativeProjectSharedLocalAssets(
  activeDocument: EditorDocumentV2,
  context?: StudioProjectContext,
): LocalAssetIndexEntry[] {
  const canonicalContext = sanitizeProjectContext(context);
  const documents = [activeDocument, ...(canonicalContext.outputs?.inactive.map((output) => output.document) ?? [])];
  const merged = new Map<string, LocalAssetIndexEntry>(
    (canonicalContext.localAssets ?? []).map((entry) => [entry.assetId, entry]),
  );
  const mergeMetadata = (
    assetId: string,
    previous: LocalAssetIndexEntry,
    entry: LocalAssetIndexEntry,
  ) => {
    merged.set(assetId, {
      ...entry,
      ...previous,
      assetId,
      kind: previous.kind ?? entry.kind,
      w: previous.w ?? entry.w,
      h: previous.h ?? entry.h,
      folder: previous.folder ?? entry.folder,
    });
  };
  for (const document of documents) {
    for (const entry of nativeProjectLocalAssets(document)) {
      const exact = merged.get(entry.assetId);
      if (exact) {
        mergeMetadata(entry.assetId, exact, entry);
        continue;
      }
      const sameContent = [...merged.values()].filter(
        (candidate) => candidate.contentSig === entry.contentSig,
      );
      if (sameContent.length === 1) {
        const previous = sameContent[0]!;
        merged.delete(previous.assetId);
        mergeMetadata(entry.assetId, previous, entry);
        continue;
      }
      if (sameContent.length > 1) continue;
      merged.set(entry.assetId, entry);
    }
  }
  return [...merged.values()].sort((left, right) => right.createdAt - left.createdAt);
}
