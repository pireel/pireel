import type { AsrSegment } from '@pireel/studio-engine/build-blocks';
import type { Composition, EditorDocumentV2 } from '@pireel/studio-engine/composition';
import { firstNarrativeAssetId } from '@pireel/studio-engine/editor-document';
import { canonicalEqual } from '@pireel/studio-engine/stable-json';

export interface RuntimeTranscripts {
  main: AsrSegment[] | null;
  clips: Record<string, AsrSegment[]>;
}

export function runtimeTranscriptsFollowingDocument(
  document: EditorDocumentV2,
  composition: Composition,
  current: RuntimeTranscripts,
): RuntimeTranscripts | null {
  const nextClips = { ...current.clips };
  let clipsChanged = false;
  const primary = document.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId);
  const sourceByClipId = new Map((composition.shots ?? []).map((shot) => [shot.id, shot.src] as const));
  const aliasesByAsset = new Map<string, Set<string>>();
  const seeded = new Set<string>();
  for (const clip of primary?.clips ?? []) {
    if (clip.kind !== 'narrative') continue;
    const aliases = aliasesByAsset.get(clip.assetId) ?? new Set<string>();
    aliases.add(clip.assetId);
    aliases.add(`blob:pireel-offline/${clip.assetId}`);
    const remoteUrl = document.assets[clip.assetId]?.locator.remoteUrl;
    if (remoteUrl) aliases.add(remoteUrl);
    const source = sourceByClipId.get(clip.id);
    if (source) aliases.add(source);
    aliasesByAsset.set(clip.assetId, aliases);
    if (document.semantics.transcripts[clip.assetId]?.length) seeded.add(source ?? clip.assetId);
  }
  for (const [assetId, aliases] of aliasesByAsset) {
    const segments = document.semantics.transcripts[assetId] as AsrSegment[] | undefined;
    if (!segments?.length) continue;
    for (const alias of aliases) {
      if (!(alias in nextClips) && !seeded.has(alias)) continue;
      if (nextClips[alias] === segments || canonicalEqual(nextClips[alias] ?? null, segments)) continue;
      nextClips[alias] = segments;
      clipsChanged = true;
    }
  }
  const mainId = firstNarrativeAssetId(document);
  const main = mainId ? (document.semantics.transcripts[mainId] as AsrSegment[] | undefined) : undefined;
  const mainChanged = !!main?.length && current.main !== main && !canonicalEqual(current.main ?? null, main);
  if (!clipsChanged && !mainChanged) return null;
  return { main: mainChanged ? main! : current.main, clips: clipsChanged ? nextClips : current.clips };
}
