import { studioProviders } from '@pireel/studio-engine/providers';
import type { LocalAssetIndexEntry } from '@pireel/studio-engine/project-dto';

interface OrganizeItem {
  assetId?: unknown;
  label?: unknown;
  collection?: unknown;
}

export interface OrganizedFile {
  assetId: string;
  path: string;
}

const stem = (name: string) => name.replace(/\.[^./]+$/, '');

export async function organizeProjectFiles(
  projectId: string,
  items: readonly OrganizeItem[],
  index: readonly LocalAssetIndexEntry[],
  sigOf: (assetId: string) => string | undefined,
  relabel: (entry: LocalAssetIndexEntry) => void,
): Promise<{ files: OrganizedFile[]; failed: { assetId: string; error: string }[] } | null> {
  const provider = studioProviders().projectFolder;
  const before = await provider.view(projectId).catch(() => null);
  if (!before) return null;
  const files: OrganizedFile[] = [];
  const failed: { assetId: string; error: string }[] = [];
  for (const item of items) {
    const assetId = typeof item.assetId === 'string' ? item.assetId : '';
    const sig = sigOf(assetId);
    const entry = index.find((candidate) => candidate.assetId === assetId) ?? (sig ? index.find((candidate) => candidate.contentSig === sig) : undefined);
    const file = before.files.find((candidate) => (entry && candidate.assetId === entry.assetId) || (!!sig && candidate.sig === sig));
    if (!file) continue;
    const label = typeof item.label === 'string' ? item.label.trim() : '';
    const collection = typeof item.collection === 'string' ? item.collection.trim() : null;
    try {
      let path = file.path;
      if (label && label !== file.name && label !== stem(file.name)) {
        const done = await provider.rename(projectId, file.path, label);
        path = done.path;
        if (entry) relabel({ ...entry, label: done.label });
      }
      if (collection !== null && file.source && file.source !== 'render') {
        const after = await provider.move(projectId, [path], collection ? `media/${collection.replace(/^media\//, '')}` : 'media');
        path = after.files.find((candidate) => candidate.assetId === file.assetId)?.path ?? path;
      }
      files.push({ assetId, path });
    } catch (error) {
      failed.push({ assetId, error: error instanceof Error ? error.message : String(error) });
    }
  }
  return { files, failed };
}
