import { afterEach, describe, expect, it } from 'vitest';
import { setStudioProviders, studioProviders, unavailableProviders, type KeptMedia } from '@pireel/studio-engine/providers';
import { __setKvBackendForTest, kvGet, kvSet } from './idb-kv';
import { bakeCleanedVoice, cleanedVoiceMixKey } from './denoise-bake';
import { deleteLocalVideo, hasLocalVideo, loadLocalVideo, saveLocalStream, saveLocalVideo } from './local-media';

function host(onDisk = new Set<File>()) {
  const kept = new Map<string, { bytes: Uint8Array; name: string; type: string }>();
  const linked = new Set<string>();
  const keep: KeptMedia = {
    link: async (file, sig) => { if (!onDisk.has(file)) return false; linked.add(sig); return true; },
    has: async (sig) => kept.has(sig) || linked.has(sig),
    remove: async (sig) => void kept.delete(sig),
    async open(meta) {
      const parts: Uint8Array[] = [];
      return {
        write: async (chunk) => void parts.push(chunk.slice()),
        abort: async () => undefined,
        async finish() {
          const bytes = new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer());
          if (meta.expectedSize != null && bytes.length !== meta.expectedSize) return false;
          kept.set(meta.sig, { bytes, name: meta.name, type: meta.type });
          return true;
        },
      };
    },
  };
  setStudioProviders({
    ...unavailableProviders(),
    localBytes: {
      keep,
      remember: () => {},
      resolve: async (sig) => { const k = kept.get(sig); return k ? new File([k.bytes as Uint8Array<ArrayBuffer>], k.name, { type: k.type }) : null; },
    },
  });
  return { kept, linked };
}

describe("the host's keeping of the studio's media", () => {
  afterEach(() => { setStudioProviders(unavailableProviders()); __setKvBackendForTest(null); });

  it('keeps what the studio made with the host, not in the browser', async () => {
    const { kept } = host();
    const voice = new File(['RIFFdata'], 'voice.wav', { type: 'audio/wav' });
    const progress: number[] = [];
    expect(await saveLocalVideo(voice, 'gen:voice-1', { onProgress: (f) => progress.push(f) })).toBe(true);
    expect(new TextDecoder().decode(kept.get('gen:voice-1')!.bytes)).toBe('RIFFdata');
    expect(progress.at(-1)).toBe(1);
    expect(await hasLocalVideo('gen:voice-1')).toBe(true);
    expect(await (await loadLocalVideo('gen:voice-1'))?.text()).toBe('RIFFdata');
    await deleteLocalVideo('gen:voice-1');
    expect(await hasLocalVideo('gen:voice-1')).toBe(false);
  });

  it('only notes where a file of the creator lies', async () => {
    const footage = new File([new Uint8Array(12)], 'talk.mp4');
    const { kept, linked } = host(new Set([footage]));
    const sig = `pireel2:${'b'.repeat(32)}:12`;
    expect(await saveLocalVideo(footage, sig)).toBe(true);
    expect([kept.size, [...linked]]).toEqual([0, [sig]]);
  });

  it('keeps a download as it arrives, and refuses one that is not the size it should be', async () => {
    const { kept } = host();
    const body = (text: string) => new Response(text).body as ReadableStream<Uint8Array<ArrayBuffer>>;
    const file = await saveLocalStream(body('downloaded'), 'cloud:k:10', { name: 'clip.mp4', type: 'video/mp4', expectedSize: 10 });
    expect([await file.text(), kept.get('cloud:k:10')?.name]).toEqual(['downloaded', 'clip.mp4']);
    await expect(saveLocalStream(body('short'), 'cloud:j:10', { name: 'x', expectedSize: 10 })).rejects.toThrow(/size mismatch/);
    expect(kept.has('cloud:j:10')).toBe(false);
  });

  it("puts what the studio works out in the host's cache", async () => {
    const values = new Map<string, unknown>();
    setStudioProviders({
      ...unavailableProviders(),
      cacheStore: { get: async (k) => values.get(k), set: async (k, v) => void values.set(k, v), delete: async (k) => void values.delete(k), keys: async () => [...values.keys()] },
    });
    __setKvBackendForTest(null);
    await kvSet('asr:1', { lang: 'en' });
    expect([values.get('asr:1'), await kvGet('asr:1')]).toEqual([{ lang: 'en' }, { lang: 'en' }]);
  });

  it("reads the cleaned voice the host made of a recording it has", async () => {
    const { kept } = host();
    const sig = `pireel2:${'c'.repeat(32)}:12`;
    const asked: string[] = [];
    setStudioProviders({
      ...unavailableProviders(),
      localBytes: { ...studioProviders().localBytes, resolve: async (s) => { const k = kept.get(s); return k ? new File([k.bytes as Uint8Array<ArrayBuffer>], k.name) : null; } },
      async cleanVoice(request, { onProgress }) {
        asked.push(`${request.strength} ${request.mixKey === cleanedVoiceMixKey(sig, 0.6)}`);
        onProgress?.(0.5);
        kept.set(request.mixKey, { bytes: new Uint8Array(44 + 8), name: 'denoised.wav', type: 'audio/wav' });
        return 'done';
      },
    });
    const progress: number[] = [];
    const file = await bakeCleanedVoice(new File([new Uint8Array(12)], 'talk.mp4'), sig, 0.6, { onProgress: (f) => progress.push(f) });
    expect([file?.size, asked, progress]).toEqual([52, ['0.6 true'], [0.5, 1]]);
  });
});

