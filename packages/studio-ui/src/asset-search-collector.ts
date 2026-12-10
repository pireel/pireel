'use client';

import { type AssetSearchDocument, type AssetSearchScope } from '@pireel/studio-engine/asset-search';
import type { LocalAssetIndexEntry } from '@pireel/studio-engine/project-dto';
import { studioProviders } from '@pireel/studio-engine/providers';

const validDims = (w: number | null | undefined, h: number | null | undefined) =>
  w && h && w > 0 && h > 0 ? { w, h } : undefined;

export async function collectAssetSearchDocuments(
  localAssets: readonly LocalAssetIndexEntry[],
  scope: AssetSearchScope = 'all',
): Promise<AssetSearchDocument[]> {
  const includeMine = scope === 'all' || scope === 'mine';
  const includeOfficial = scope === 'all' || scope === 'official';
  const curated = includeOfficial
    ? await (studioProviders().curatedAssets?.listSearchDocuments().catch(() => []) ?? Promise.resolve([]))
    : [];

  const docs: AssetSearchDocument[] = (includeMine ? localAssets : []).map((entry) => ({
    assetId: entry.assetId,
    scope: 'mine',
    kind: entry.kind ?? 'video',
    origin: entry.folder ? 'local-folder' : 'local-file',
    label: entry.label,
    createdAt: entry.createdAt,
    ...(validDims(entry.w, entry.h) ? { dimensions: validDims(entry.w, entry.h) } : {}),
    availability: 'metadata-only',
    ...(entry.folder ? { fields: { description: `${entry.folder.name} ${entry.folder.path}` } } : {}),
  }));

  docs.push(...curated);
  return docs;
}
