
import { kvDeleteByPrefix } from '@pireel/studio-ui/idb-kv';
import { remoteDerivedClear, type DerivedCacheKind } from '@pireel/studio-ui/derived-cache-remote';

const LOCAL_PREFIX: Record<DerivedCacheKind, string> = {
  'visual-review': 'review:',
  tts: 'tts:',
};

async function clearDerivedCache(kind: DerivedCacheKind): Promise<{ local: number; server: number }> {
  const [local, server] = await Promise.all([
    kvDeleteByPrefix(LOCAL_PREFIX[kind]),
    remoteDerivedClear(kind),
  ]);
  const summary = { local, server };
  console.info(`[studio] cleared ${kind} cache`, summary);
  return summary;
}

export function registerStudioDevCacheTools(): void {
  try {
    (globalThis as Record<string, unknown>).pireelStudioDev = {
      clearReviewCache: () => clearDerivedCache('visual-review'),
      clearTtsCache: () => clearDerivedCache('tts'),
    };
  } catch {
  }
}
