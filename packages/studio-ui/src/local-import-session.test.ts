import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setStudioProviders, unavailableProviders } from '@pireel/studio-engine/providers';
import {
  localAssetIndexEntry,
  localAssetKindOf,
  newLocalAssetId,
  runLocalImportSession,
} from './local-import-session';
import { loadLocalVideo } from './local-media';

function host() {
  const kept = new Map<string, File>();
  const remembered: File[] = [];
  setStudioProviders({
    ...unavailableProviders(),
    localBytes: {
      resolve: async (sig) => kept.get(sig) ?? null,
      remember: (file) => void remembered.push(file),
      keep: {
        link: async () => false,
        has: async (sig) => kept.has(sig),
        remove: async (sig) => void kept.delete(sig),
        open: async (meta) => {
          const parts: Uint8Array[] = [];
          return { write: async (chunk) => void parts.push(chunk.slice()), abort: async () => {}, finish: async () => { kept.set(meta.sig, new File(parts as BlobPart[], meta.name, { type: meta.type })); return true; } };
        },
      },
    },
  });
  return { kept, remembered };
}

beforeEach(() => host());
afterEach(() => {
  vi.unstubAllGlobals();
  setStudioProviders(unavailableProviders());
});

describe('unified local import session', () => {
  it('classifies picked files by MIME and extension', () => {
    expect(localAssetKindOf({ name: 'camera.MOV', type: '' })).toBe('video');
    expect(localAssetKindOf({ name: 'cover.bin', type: 'image/png' })).toBe('image');
    expect(localAssetKindOf({ name: 'notes.txt', type: 'text/plain' })).toBeNull();
  });

  it('mints short fixed-width asset ids that stay unique within a project', () => {
    const ids = Array.from({ length: 2_000 }, () => newLocalAssetId());
    expect(ids.every((id) => /^local_[0-9a-z]{10}$/.test(id))).toBe(true);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('keeps a picked file with the app, tells the app where it lies, and indexes it', async () => {
    const { remembered } = host();
    const image = new File(['image-pixels'], 'traffic.png', { type: 'image/png', lastModified: 17 });
    const session = await runLocalImportSession([{
      type: 'browser',
      file: image,
      folder: { id: 'folder-data', name: '数据图', path: 'traffic.png' },
    }]);

    expect(session.rejected).toEqual([]);
    const asset = session.imported[0]!;
    expect(asset.cacheMiss).toBe(false);
    expect(asset.sig).toMatch(/^pireel2:/);
    expect(remembered).toEqual([image]);
    expect(await (await loadLocalVideo(asset.sig))?.text()).toBe('image-pixels');
    expect(localAssetIndexEntry(asset, { width: 640, height: 480, createdAt: 3 })).toMatchObject({
      size: image.size, mime: 'image/png', kind: 'image', w: 640, h: 480, createdAt: 3,
      folder: { id: 'folder-data', name: '数据图', path: 'traffic.png' },
    });
  });

  it('says a file was not kept when the app could not keep it', async () => {
    setStudioProviders({ ...unavailableProviders(), localBytes: { ...unavailableProviders().localBytes, resolve: async () => null } });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const image = new File(['no-cache'], 'logo.png', { type: 'image/png' });
    const session = await runLocalImportSession([{ type: 'browser', file: image }]);
    expect(session.rejected).toEqual([]);
    expect(session.imported[0]?.cacheMiss).toBe(true);
  });

  it('refuses a file that is not media without stopping the rest of the batch', async () => {
    const good = new File(['ok'], 'ok.wav', { type: 'audio/wav', lastModified: 2 });
    const session = await runLocalImportSession([
      { type: 'browser', file: new File(['x'], 'notes.txt', { type: 'text/plain' }) },
      { type: 'browser', file: good },
    ]);
    expect(session.rejected[0]?.error).toContain('unsupported local media');
    expect(session.imported.map((asset) => asset.label)).toEqual(['ok.wav']);
  });
});
