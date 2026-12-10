import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { KeptMedia, StudioCacheStore } from '@pireel/studio-engine/providers';

const materialize = vi.fn();
vi.mock('./remote-media', () => ({ materializeRemoteMedia: (...args: unknown[]) => materialize(...args) }));

async function fresh(kept: Set<string>, cache: Map<string, unknown>) {
  vi.resetModules();
  const keep = { has: async (sig: string) => kept.has(sig) } as unknown as KeptMedia;
  const cacheStore: StudioCacheStore = {
    get: async (key) => cache.get(key), set: async (key, value) => { cache.set(key, value); },
    delete: async (key) => { cache.delete(key); }, keys: async () => [...cache.keys()],
  };
  const { setStudioProviders, unavailableProviders } = await import('@pireel/studio-engine/providers');
  setStudioProviders({ ...unavailableProviders(), localBytes: { resolve: async () => null, remember: () => {}, keep }, cacheStore });
  return import('./library-downloads');
}

describe('library downloads', () => {
  beforeEach(() => { materialize.mockReset(); vi.restoreAllMocks(); });

  it('places nothing before the download, and the kept copy after it, across a restart', async () => {
    const kept = new Set<string>();
    const cache = new Map<string, unknown>();
    materialize.mockImplementation(async (_url: string, options?: { onSig?: (sig: string) => void }) => {
      options?.onSig?.('song:100:0');
      kept.add('song:100:0');
      return { sig: 'song:100:0', file: new File([], 'song') };
    });
    let downloads = await fresh(kept, cache);
    expect(downloads.libraryNeedsDownload('https://cdn/song.mp3')).toBe(true);
    expect(await downloads.downloadLibraryMedia('https://cdn/song.mp3', { name: 'song', type: 'audio/mpeg' })).toBe('song:100:0');
    expect(downloads.libraryNeedsDownload('https://cdn/song.mp3')).toBe(false);
    expect(downloads.keptLibrarySig('https://cdn/song.mp3')).toBe('song:100:0');
    expect(await downloads.downloadLibraryMedia('https://cdn/song.mp3', { name: 'song', type: 'audio/mpeg' })).toBe('song:100:0');
    expect(materialize).toHaveBeenCalledTimes(1);

    downloads = await fresh(kept, cache);
    expect(cache.get('library-download:https://cdn/song.mp3')).toBe('song:100:0');
    kept.clear();
    downloads = await fresh(kept, cache);
    expect(downloads.libraryNeedsDownload('https://cdn/song.mp3')).toBe(true);
  });

  it('is downloadable again after a failed download', async () => {
    materialize.mockImplementation(async () => { throw new Error('offline'); });
    const downloads = await fresh(new Set(), new Map());
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await downloads.downloadLibraryMedia('https://cdn/a.mp4', { name: 'a', type: 'video/mp4' })).toBeNull();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    expect(downloads.libraryNeedsDownload('https://cdn/a.mp4')).toBe(true);
  });
});
