
import type { AsrSegment } from '@pireel/studio-engine/build-blocks';
import { kvDelete, kvGet, kvSet, kvSetConfirmed } from './idb-kv';

const PREFIX = 'asr:';
const LEGACY_LOCALSTORAGE_PREFIX = 'pinshot:studio:asr:';

let sweepPromise: Promise<void> | null = null;
function sweepLegacyLocalStorage(): Promise<void> {
  if (sweepPromise) return sweepPromise;
  sweepPromise = (async () => {
    if (typeof localStorage === 'undefined') return;
    try {
      const doomed: string[] = [];
      for (let index = 0; index < localStorage.length; index += 1) {
        const key = localStorage.key(index);
        if (!key?.startsWith(LEGACY_LOCALSTORAGE_PREFIX)) continue;
        try {
          const value = JSON.parse(localStorage.getItem(key) ?? 'null');
          if (Array.isArray(value) && await kvSetConfirmed(PREFIX + key.slice(LEGACY_LOCALSTORAGE_PREFIX.length), value)) doomed.push(key);
        } catch {
        }
      }
      doomed.forEach((key) => localStorage.removeItem(key));
    } catch {
    }
  })();
  return sweepPromise;
}

export async function getCachedAsr(url: string): Promise<AsrSegment[] | null> {
  if (!url) return null;
  await sweepLegacyLocalStorage();
  const value = await kvGet(PREFIX + url);
  if (Array.isArray(value)) return value as AsrSegment[];
  try {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_LOCALSTORAGE_PREFIX + url) ?? 'null');
    return Array.isArray(legacy) ? legacy as AsrSegment[] : null;
  } catch { return null; }
}

export function setCachedAsr(url: string, segs: AsrSegment[]): void {
  if (!url) return;
  void sweepLegacyLocalStorage();
  void kvSet(PREFIX + url, segs);
}

export function deleteCachedAsr(url: string): Promise<void> {
  if (!url) return Promise.resolve();
  return kvDelete(PREFIX + url).catch(() => {});
}
