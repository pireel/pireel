
import type { Composition } from './composition-core';
import {
  emptyEditorDocumentV2,
  projectV2ToLegacyComposition,
  firstNarrativeAssetId,
  normalizePeerNarrativeSources,
  syncCaptionTranscripts,
  type EditorDocumentV2,
  type LegacyProjectionOptions,
} from './editor-document';
import { migrateLegacyProjectToV2 } from './editor-document/migration';
import type { LocalAssetIndexEntry, TranscriptSegment } from '@pireel/studio-engine/project-types';
import { normalizeEditorDocumentArtifacts } from './director-plan-artifact';

export interface CompositionDocumentInput {
  projectId: string;
  composition: Composition;
  videoSig?: string | null;
  videoDurationSec?: number | null;
  fps?: number;
}

export interface CompositionDocumentResult {
  document: EditorDocumentV2;
  issues: ReturnType<typeof migrateLegacyProjectToV2>['issues'];
}

function durableRemoteUrl(url: string | undefined): string | undefined {
  if (!url || /^(?:blob|data):/i.test(url)) return undefined;
  return url;
}

export function prepareEditorDocumentForPersistence(document: EditorDocumentV2): EditorDocumentV2 {
  const canonical = normalizeEditorDocumentArtifacts(document).document;
  const assets = Object.fromEntries(Object.entries(canonical.assets).map(([id, asset]) => {
    const remoteUrl = durableRemoteUrl(asset.locator.remoteUrl);
    if (remoteUrl === asset.locator.remoteUrl) return [id, asset];
    const { remoteUrl: _runtime, ...durableLocator } = asset.locator;
    return [id, { ...asset, locator: durableLocator }];
  }));
  return {
    version: canonical.version,
    canvas: canonical.canvas,
    appearance: canonical.appearance,
    assets,
    timeline: canonical.timeline,
    semantics: canonical.semantics,
    ...(canonical.luts && Object.keys(canonical.luts).length ? { luts: canonical.luts } : {}),
    ...(canonical.processing ? { processing: canonical.processing } : {}),
  };
}

export function compositionToEditorDocument(input: CompositionDocumentInput): CompositionDocumentResult {
  const converted = migrateLegacyProjectToV2({
    projectId: input.projectId,
    composition: input.composition,
    videoSig: input.videoSig ?? undefined,
    videoDurationSec: input.videoDurationSec ?? undefined,
    fps: input.fps,
  });
  return {
    document: prepareEditorDocumentForPersistence(converted.document),
    issues: converted.issues,
  };
}

function stableHash(value: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index++) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(36);
}

export interface EditorDocumentPersistenceMetadataInput {
  projectId: string;
  document: EditorDocumentV2;
  mainTranscript?: readonly TranscriptSegment[] | null;
  clipTranscripts?: Readonly<Record<string, readonly TranscriptSegment[]>>;
  plan?: unknown;
  localAssets?: readonly LocalAssetIndexEntry[];
  videoSig?: string | null;
  videoDurationSec?: number | null;
}

export function applyEditorDocumentPersistenceMetadata(
  input: EditorDocumentPersistenceMetadataInput,
): EditorDocumentV2 {
  const assets = { ...input.document.assets };
  const mainId = firstNarrativeAssetId(input.document);
  if (mainId && assets[mainId]) {
    const main = assets[mainId]!;
    assets[mainId] = {
      ...main,
      locator: {
        ...main.locator,
        ...(input.videoSig ? { localSig: input.videoSig } : {}),
      },
      metadata: {
        ...main.metadata,
        ...(input.videoDurationSec && input.videoDurationSec > 0 ? { durationSec: input.videoDurationSec } : {}),
      },
    };
  }
  const localAssetCountsByContent = new Map<string, number>();
  for (const entry of input.localAssets ?? []) {
    localAssetCountsByContent.set(entry.contentSig, (localAssetCountsByContent.get(entry.contentSig) ?? 0) + 1);
  }
  for (const entry of input.localAssets ?? []) {
    const existing = assets[entry.assetId]
      ?? (localAssetCountsByContent.get(entry.contentSig) === 1
        ? Object.values(assets).find((asset) => asset.locator.localSig === entry.contentSig)
        : undefined);
    if (existing) {
      assets[existing.id] = {
        ...existing,
        label: entry.label,
        metadata: {
          ...existing.metadata,
          ...(entry.w && entry.w > 0 ? { width: entry.w } : {}),
          ...(entry.h && entry.h > 0 ? { height: entry.h } : {}),
          ...(entry.durationSec && entry.durationSec > 0 ? { durationSec: entry.durationSec } : {}),
        },
        library: {
          createdAt: entry.createdAt,
          ...(entry.folder ? { folder: entry.folder } : {}),
        },
      };
      continue;
    }
    const kind = entry.kind ?? 'video';
    const stem = entry.assetId || `asset_${kind}_${stableHash(`${input.projectId}\u0000${entry.contentSig}`)}`;
    let id = stem;
    let suffix = 2;
    while (assets[id]) id = `${stem}_${suffix++}`;
    assets[id] = {
      id,
      kind,
      label: entry.label,
      locator: { localSig: entry.contentSig },
      metadata: {
        ...(entry.w && entry.w > 0 ? { width: entry.w } : {}),
        ...(entry.h && entry.h > 0 ? { height: entry.h } : {}),
        ...(entry.durationSec && entry.durationSec > 0 ? { durationSec: entry.durationSec } : {}),
      },
      library: {
        createdAt: entry.createdAt,
        ...(entry.folder ? { folder: entry.folder } : {}),
      },
    };
  }
  let document: EditorDocumentV2 = { ...input.document, assets };
  document = syncCaptionTranscripts(document, input.mainTranscript ?? null, input.clipTranscripts ?? {});
  if (input.plan !== undefined && document.semantics.plan !== input.plan) {
    document = { ...document, semantics: { ...document.semantics, plan: input.plan } };
  }
  return normalizePeerNarrativeSources(prepareEditorDocumentForPersistence(document));
}

export function projectDocumentToComposition(
  document: EditorDocumentV2,
  options: LegacyProjectionOptions = {},
): Composition {
  return projectV2ToLegacyComposition(document, options);
}

export function emptyProjectDocument(): EditorDocumentV2 {
  return emptyEditorDocumentV2();
}

export function projectDocumentStats(document: EditorDocumentV2): { blocks: number; shots: number } {
  let blocks = 0;
  let shots = 0;
  for (const track of document.timeline.tracks) {
    for (const clip of track.clips) {
      if (clip.kind === 'narrative' || clip.kind === 'media') shots += 1;
      else if (clip.kind === 'graphic' || clip.kind === 'caption') blocks += 1;
    }
  }
  return { blocks, shots };
}

export function projectDocumentHasTimelineContent(document: EditorDocumentV2): boolean {
  return document.timeline.tracks.some((track) => track.clips.length > 0);
}
