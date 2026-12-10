import { afterEach, describe, expect, it, vi } from 'vitest';
import { setStudioProviders, unavailableProviders } from '@pireel/studio-engine/providers';
import { durableFileSig, fileSig } from '@pireel/studio-ui/media';
import { alignFileToSig, resolveAssetBytes, resolveAssetPreview, saveLocalStream } from './local-media';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setStudioProviders(unavailableProviders());
});

describe('media identity', () => {
  it('gives different content distinct durable identities even when file metadata is identical', async () => {
    const first = new File(['AAAA'], 'clip.mp4', { type: 'video/mp4', lastModified: 7 });
    const second = new File(['BBBB'], 'clip.mp4', { type: 'video/mp4', lastModified: 7 });
    expect(await durableFileSig(first)).not.toBe(await durableFileSig(second));
  });

  it('restores a content-sig file under its label without changing its identity', async () => {
    const original = new File(['hello'], 'talk.mp4', { type: 'video/mp4', lastModified: 5 });
    const sig = await durableFileSig(original);
    const fetched = new File([original], 'cloud-restore.mp4', { type: 'video/mp4', lastModified: 999 });
    const aligned = alignFileToSig(fetched, sig, 'talk.mp4');
    expect(aligned.name).toBe('talk.mp4');
    expect(fileSig(aligned)).toBe(sig);
    const other = new File(['hello!!'], 'x.mp4', { type: 'video/mp4' });
    expect(alignFileToSig(other, sig).name).toBe('x.mp4');
  });
});

describe('media the app keeps', () => {
  const keeping = () => {
    const kept = new Map<string, { bytes: Uint8Array[]; name: string; type: string }>();
    const opened: (number | null)[] = [];
    setStudioProviders({
      ...unavailableProviders(),
      localBytes: {
        remember: () => {},
        resolve: async (sig) => (kept.has(sig) ? { url: `app://kept/${encodeURIComponent(sig)}`, name: kept.get(sig)!.name } : null),
        keep: {
          link: async () => false,
          has: async (sig) => kept.has(sig),
          remove: async (sig) => void kept.delete(sig),
          open: async (meta) => {
            opened.push(meta.expectedSize);
            const bytes: Uint8Array[] = [];
            return { write: async (chunk) => void bytes.push(chunk), finish: async () => { kept.set(meta.sig, { bytes, name: meta.name, type: meta.type }); return true; }, abort: async () => {} };
          },
        },
      },
    });
    vi.stubGlobal('fetch', async (url: string) => {
      const entry = kept.get(decodeURIComponent(url.slice('app://kept/'.length)));
      return entry ? new Response(new Blob(entry.bytes as BlobPart[], { type: entry.type })) : new Response(null, { status: 404 });
    });
    return { kept, opened };
  };
  const stream = (text: string) => new File([text], 'x').stream() as ReadableStream<Uint8Array<ArrayBuffer>>;

  it('keeps a download whose size nobody announced', async () => {
    const { kept, opened } = keeping();
    const sig = '.remote-1234:0:0';
    const file = await saveLocalStream(stream('remote bytes'), sig, { name: 'clip.mp4', type: 'video/mp4', expectedSize: null });
    expect(await file.text()).toBe('remote bytes');
    expect(opened).toEqual([null]);
    expect(kept.has(sig)).toBe(true);
  });

  it('still refuses a download that is not the size announced', async () => {
    keeping();
    await expect(saveLocalStream(stream('remote bytes'), 'clip.mp4:5:0', { name: 'clip.mp4', expectedSize: 5 })).rejects.toThrow('size mismatch');
  });

  it('reads a kept file back with the name and type it was kept under', async () => {
    keeping();
    const source = new File(['picture bytes'], 'photo.png', { type: 'image/png' });
    const sig = await durableFileSig(source);
    const file = await saveLocalStream(source.stream() as ReadableStream<Uint8Array<ArrayBuffer>>, sig, { name: 'photo.png', type: 'image/png', expectedSize: source.size });
    expect(file.name).toBe('photo.png');
    expect(file.type).toBe('image/png');
    expect(fileSig(file)).toBe(sig);
  });
});

describe('byte resolution chain', () => {
  const host = (files: Map<string, File>) => ({
    resolve: async (sig: string) => files.get(sig) ?? null,
    remember: () => {},
    keep: {
      link: async () => false,
      has: async (sig: string) => files.has(sig),
      remove: async (sig: string) => void files.delete(sig),
      open: async (meta: { sig: string; name: string; type: string }) => {
        const parts: Uint8Array[] = [];
        return { write: async (chunk: Uint8Array) => void parts.push(chunk), finish: async () => { files.set(meta.sig, new File(parts as BlobPart[], meta.name, { type: meta.type })); return true; }, abort: async () => {} };
      },
    },
  });

  it('reads the file the app has before asking the account', async () => {
    const original = new File(['disk-bytes'], 'clip.mp4', { type: 'video/mp4', lastModified: 1 });
    const sig = await durableFileSig(original);
    const fetch = vi.fn(async () => null);
    setStudioProviders({ ...unavailableProviders(), accountMedia: { fetch, previewUrl: async () => null }, localBytes: host(new Map([[sig, original]])) });
    const resolved = await resolveAssetBytes({ assetId: 'a', contentSig: sig, cloudKey: 'uploads/u/gen/k', label: 'clip.mp4' });
    expect(await resolved?.text()).toBe('disk-bytes');
    expect(fetch).not.toHaveBeenCalled();
  });

  it('brings a generated or stock file from the account by its key once, and keeps it with the app', async () => {
    const original = new File(['library-bytes'], 'broll.mp4', { type: 'video/mp4', lastModified: 1 });
    const sig = await durableFileSig(original);
    const files = new Map<string, File>();
    const fetch = vi.fn(async (_sig: string, options: { cloudKey: string }) => (options.cloudKey === 'uploads/u/stock/abc' ? new File([original], 'media.mp4', { type: 'video/mp4' }) : null));
    setStudioProviders({ ...unavailableProviders(), accountMedia: { fetch, previewUrl: async () => null }, localBytes: host(files) });
    const entry = { assetId: 'stock_1', contentSig: sig, cloudKey: 'uploads/u/stock/abc', label: 'broll.mp4' };
    expect(await resolveAssetBytes(entry, { deviceOnly: true })).toBeNull();
    const resolved = await resolveAssetBytes(entry);
    expect(await resolved?.text()).toBe('library-bytes');
    expect(resolved?.name).toBe('broll.mp4');
    expect(files.has(sig)).toBe(true);
    expect(await (await resolveAssetBytes(entry))?.text()).toBe('library-bytes');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('opens a library card through a read link without bringing the file', async () => {
    const fetch = vi.fn(async () => new File(['huge media'], 'clip.mp4'));
    const previewUrl = vi.fn(async () => 'https://signed.example/clip');
    setStudioProviders({ ...unavailableProviders(), accountMedia: { fetch, previewUrl }, localBytes: host(new Map()) });
    const entry = { assetId: 'a', contentSig: 'clip:100:0', cloudKey: 'uploads/u/gen/key', label: 'clip.mp4' };
    expect(await resolveAssetPreview(entry)).toEqual({ file: null, url: 'https://signed.example/clip' });
    expect(fetch).not.toHaveBeenCalled();
    expect(previewUrl).toHaveBeenCalledWith(entry.contentSig, { cloudKey: entry.cloudKey });
  });

  it('has nothing for a file of the creator the app no longer has', async () => {
    setStudioProviders({ ...unavailableProviders(), localBytes: host(new Map()) });
    expect(await resolveAssetBytes({ assetId: 'a', contentSig: 'gone:1:1', label: 'gone.mov' })).toBeNull();
  });
});
