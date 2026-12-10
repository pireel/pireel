import { studioProviders } from '@pireel/studio-engine/providers';
import type { LocalAssetIndexEntry } from '@pireel/studio-engine/project-types';
import { durableFileSig, probeVideoFile } from '@pireel/studio-ui/media';
import { saveLocalVideo } from './local-media';
import { mediaKindOfName, needsStill } from './media-formats';

export type LocalAssetKind = 'video' | 'image' | 'audio';
export type LocalFolderSource = NonNullable<LocalAssetIndexEntry['folder']>;

export function localAssetKindOf(
  file: Pick<File, 'name' | 'type'>,
): LocalAssetKind | null {
  for (const kind of ['video', 'image', 'audio'] as const) {
    if (file.type.startsWith(`${kind}/`)) return kind;
  }
  return mediaKindOfName(file.name);
}

export interface BrowserLocalImportSource {
  type: 'browser';
  file: File;
  folder?: LocalFolderSource;
  assetId?: string;
}

export type LocalImportSource = BrowserLocalImportSource;

export interface ImportedLocalAsset {
  assetId: string;
  contentSig: string;
  file: File;
  sig: string;
  label: string;
  kind: LocalAssetKind;
  folder?: LocalFolderSource;
  source: LocalImportSource['type'];
  durationSec?: number | null;
  width?: number | null;
  height?: number | null;
  cacheMiss: boolean;
}

export function newLocalAssetId(): string {
  const bytes = globalThis.crypto?.getRandomValues?.(new Uint8Array(6));
  if (bytes) {
    let value = 0;
    for (const byte of bytes) value = value * 256 + byte;
    return `local_${value.toString(36).padStart(10, '0')}`;
  }
  return `local_${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`;
}

async function materialize(source: LocalImportSource): Promise<{ file: File; sig: string }> {
  if (needsStill(source.file)) {
    const still = await studioProviders().hostStill(source.file);
    if (!still) throw new Error(`could not read the photo: ${source.file.name}`);
    return { file: still, sig: await durableFileSig(still) };
  }
  await studioProviders().localBytes.remember(source.file);
  return { file: source.file, sig: await durableFileSig(source.file) };
}
async function probeFacts(file: File, kind: LocalAssetKind): Promise<Pick<ImportedLocalAsset, 'durationSec' | 'width' | 'height'>> {
  if (kind === 'image' || file.size < 4096) return {};
  try {
    const probe = await probeVideoFile(file);
    return {
      durationSec: probe.durationSec > 0 ? probe.durationSec : null,
      ...(probe.width > 0 && probe.height > 0 ? { width: probe.width, height: probe.height } : {}),
    };
  } catch {
    return {};
  }
}

export async function importLocalSource(
  source: LocalImportSource,
): Promise<ImportedLocalAsset> {
  const { file, sig } = await materialize(source);
  const assetId = source.assetId || newLocalAssetId();
  const kind = localAssetKindOf(file);
  if (!kind) throw new Error(`unsupported local media: ${file.name}`);
  const folder = source.folder;
  const cached = await saveLocalVideo(file, sig);
  const facts = await probeFacts(file, kind);
  return {
    assetId,
    contentSig: sig,
    file,
    sig,
    label: file.name,
    kind,
    ...(folder ? { folder } : {}),
    source: source.type,
    ...facts,
    cacheMiss: !cached,
  };
}

export interface LocalImportSessionResult {
  imported: ImportedLocalAsset[];
  rejected: { source: LocalImportSource; error: string }[];
}

export async function runLocalImportSession(
  sources: LocalImportSource[],
  _projectId?: string,
): Promise<LocalImportSessionResult> {
  const imported: ImportedLocalAsset[] = [];
  const rejected: LocalImportSessionResult['rejected'] = [];
  for (const source of sources) {
    try {
      imported.push(await importLocalSource(source));
    } catch (error) {
      rejected.push({
        source,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }
  return { imported, rejected };
}

export function localAssetIndexEntry(
  asset: ImportedLocalAsset,
  facts?: { width?: number | null; height?: number | null; createdAt?: number; cloudKey?: string },
): LocalAssetIndexEntry {
  const w = facts?.width ?? asset.width ?? null;
  const h = facts?.height ?? asset.height ?? null;
  return {
    assetId: asset.assetId,
    contentSig: asset.contentSig,
    sig: asset.sig,
    ...(facts?.cloudKey ? { cloudKey: facts.cloudKey } : {}),
    label: asset.label,
    kind: asset.kind,
    w,
    h,
    ...(asset.durationSec ? { durationSec: asset.durationSec } : {}),
    size: asset.file.size,
    ...(asset.file.type ? { mime: asset.file.type } : {}),
    ...(asset.folder ? { folder: asset.folder } : {}),
    createdAt: facts?.createdAt ?? Date.now(),
  };
}
