export interface SearchedAsset {
  kind: 'video' | 'image' | 'audio';
  label: string;
  url: string;
  durationSec?: number;
  width?: number;
  height?: number;
}

const KEY = 'pireel-searched-assets';
const KEPT = 400;

export function searchedAssets(): Map<string, SearchedAsset> {
  try {
    const saved = JSON.parse(sessionStorage.getItem(KEY) ?? '[]') as unknown;
    if (!Array.isArray(saved)) return new Map();
    return new Map(saved.filter((row): row is [string, SearchedAsset] => Array.isArray(row) && typeof row[0] === 'string' && !!row[1] && typeof (row[1] as SearchedAsset).url === 'string'));
  } catch {
    return new Map();
  }
}

export function keepSearchedAssets(assets: ReadonlyMap<string, SearchedAsset>): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify([...assets].slice(-KEPT)));
  } catch {
    return;
  }
}
