import type { LocalAssetIndexEntry } from '@pireel/studio-engine/project-types';

export type FolderSource = NonNullable<LocalAssetIndexEntry['folder']>;

export const LOCAL_ASSET_LABEL_MAX_LENGTH = 80;

export function renameLocalAssetEntry(
  entries: LocalAssetIndexEntry[],
  assetId: string,
  label: string,
): LocalAssetIndexEntry[] {
  const normalized = label.trim().slice(0, LOCAL_ASSET_LABEL_MAX_LENGTH);
  if (!normalized) return entries;
  return entries.map((entry) =>
    entry.assetId === assetId ? { ...entry, label: normalized } : entry,
  );
}

export function reconcileLocalAssetRegistry(
  local: LocalAssetIndexEntry[],
  cloud: LocalAssetIndexEntry[] | undefined,
  syncReady: boolean,
): LocalAssetIndexEntry[] {
  if (syncReady && cloud !== undefined) {
    return [...new Map(cloud.map((entry) => [entry.assetId, entry])).values()].sort((a, b) => b.createdAt - a.createdAt);
  }
  const byId = new Map((cloud ?? []).map((entry) => [entry.assetId, entry]));
  for (const entry of local) byId.set(entry.assetId, entry);
  return [...byId.values()].sort((a, b) => b.createdAt - a.createdAt);
}

export function folderImportTriggerProps(onImport: () => void): { onClickCapture: () => void } {
  return { onClickCapture: onImport };
}

export function triggerFolderInput(input: Pick<HTMLInputElement, 'click'> | null | undefined): boolean {
  if (!input) return false;
  input.click();
  return true;
}

export function pendingLocalAssetEntries<T extends { assetId: string }>(entries: T[], linkedAssetIds: ReadonlySet<string>): T[] {
  return entries.filter((entry) => !linkedAssetIds.has(entry.assetId));
}
