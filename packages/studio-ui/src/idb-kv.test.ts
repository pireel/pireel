import { afterEach, expect, it } from 'vitest';
import { setStudioProviders, unavailableProviders } from '@pireel/studio-engine/providers';
import { kvDeleteByPrefix, kvGet, kvSet, kvSetConfirmed } from './idb-kv';

function hostCache(fail = false) {
  const values = new Map<string, unknown>();
  return {
    get: async (key: string) => values.get(key),
    set: async (key: string, value: unknown) => { if (fail) throw new Error('disk full'); values.set(key, value); },
    delete: async (key: string) => void values.delete(key),
    keys: async () => [...values.keys()],
  };
}
afterEach(() => setStudioProviders(unavailableProviders()));

it('keeps values in the app\'s cache', async () => {
  setStudioProviders({ ...unavailableProviders(), cacheStore: hostCache() });
  expect(await kvSetConfirmed('saved', { data: 1 })).toBe(true);
  expect(await kvGet('saved')).toEqual({ data: 1 });
  await kvSet('asr:a', 1); await kvSet('asr:b', 2);
  expect(await kvDeleteByPrefix('asr:')).toBe(2);
  expect(await kvGet('asr:a')).toBeUndefined();
});

it('does not acknowledge a write the app could not keep', async () => {
  setStudioProviders({ ...unavailableProviders(), cacheStore: hostCache(true) });
  expect(await kvSetConfirmed('pending', 'data')).toBe(false);
  expect(await kvGet('pending')).toBeUndefined();
});
