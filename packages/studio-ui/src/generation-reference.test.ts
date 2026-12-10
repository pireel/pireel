import { describe, expect, it, vi } from 'vitest';
import type { EditorMediaAsset } from '@pireel/studio-engine/editor-document';
import { resolveGenerationEdgeFrame, resolveGenerationReferences, unresolvedReferenceRefusal } from '@pireel/studio-ui/generation-reference';

const entry = (assetId: string, cloudKey?: string) => ({
  assetId,
  contentSig: `sig-${assetId}`,
  sig: `sig-${assetId}`,
  label: assetId,
  kind: 'image' as const,
  createdAt: 1,
  ...(cloudKey ? { cloudKey } : {}),
});

describe('generation references', () => {
  it('turns project asset ids into fetchable URLs and reports what it cannot fetch', async () => {
    const presign = vi.fn(async (key: string) => `https://r2.example/${key}?sig`);
    const documentAssets: Record<string, EditorMediaAsset> = {
      asset_doc: { id: 'asset_doc', kind: 'image', locator: { localSig: 's', cloudKey: 'studio-src/u/doc' }, metadata: {} },
      asset_remote: { id: 'asset_remote', kind: 'image', locator: { remoteUrl: 'https://cdn.example/x.png' }, metadata: {} },
    };
    const result = await resolveGenerationReferences(
      ['local_pub', '@local_priv', 'asset_doc', 'asset_remote', 'https://direct.example/a.jpg', 'blob:http://x/abc', 'local_missing', 7],
      {
        localAssets: [entry('local_pub', 'uploads/u/gen.png'), entry('local_priv', 'studio-src/u/priv'), entry('local_missing')],
        documentAssets,
        presign,
      },
      9,
    );
    expect(result.urls).toEqual([
      expect.stringContaining('uploads/u/gen.png'),
      'https://r2.example/studio-src/u/priv?sig',
      'https://r2.example/studio-src/u/doc?sig',
      'https://cdn.example/x.png',
      'https://direct.example/a.jpg',
    ]);
    expect(result.unresolved).toEqual(['blob:http://x/abc', 'local_missing']);
    expect(presign).toHaveBeenCalledTimes(2);
  });
});

describe('source-frame identity reference', () => {
  it('uses source seconds and a clean decoded image, without a model call', async () => {
    const { resolveGenerationSourceFrame } = await import('@pireel/studio-ui/generation-reference');
    const file = new File(['video'], 'speaker.mp4');
    const blob = new Blob(['clean frame'], { type: 'image/jpeg' });
    const load = vi.fn(async () => ({ file }));
    const capture = vi.fn(async () => blob);
    const upload = vi.fn(async () => 'https://private.example/frame?signature');
    const assets = { speaker: { id: 'speaker', kind: 'video' as const, label: 'Speaker', locator: { localSig: 'sig' }, metadata: { durationSec: 20, width: 1080 } } };
    await expect(resolveGenerationSourceFrame({ assetId: 'speaker', sourceSec: 3.5 }, { assets, load, capture, upload })).resolves.toEqual({ assetId: 'speaker', sourceSec: 3.5, url: 'https://private.example/frame?signature' });
    expect(capture).toHaveBeenCalledWith(file, 3.5, 1080);
    expect(upload).toHaveBeenCalledWith(blob);
    for (const frame of [{ assetId: 'missing', sourceSec: 1 }, { assetId: 'speaker', sourceSec: 20 }, { assetId: 'speaker', sourceSec: -1 }, { assetId: 'speaker', sourceSec: '3' }]) await expect(resolveGenerationSourceFrame(frame, { assets, load, capture, upload })).rejects.toThrow();
    expect(load).toHaveBeenCalledTimes(1);
  });
  it('blocks before generation when source bytes, frame upload or cancellation fails', async () => {
    const { resolveGenerationSourceFrame } = await import('@pireel/studio-ui/generation-reference');
    const assets = { speaker: { id: 'speaker', kind: 'video' as const, label: 'Speaker', locator: {}, metadata: { durationSec: 10 } } };
    const capture = vi.fn(async () => new Blob(['frame']));
    const upload = vi.fn(async () => null);
    const load = vi.fn(async () => ({ file: null, reason: 'Restore the source' }));
    const frame = { assetId: 'speaker', sourceSec: 1 };
    await expect(resolveGenerationSourceFrame(frame, { assets, load, capture, upload })).rejects.toThrow('Restore the source');
    expect(capture).not.toHaveBeenCalled();
    expect(upload).not.toHaveBeenCalled();
    const source = async () => ({ file: new File(['video'], 'source.mp4') });
    await expect(resolveGenerationSourceFrame(frame, { assets, load: source, capture, upload })).rejects.toThrow('fetchable source frame');
    const controller = new AbortController(); controller.abort();
    await expect(resolveGenerationSourceFrame(frame, { assets, load, capture, upload, signal: controller.signal })).rejects.toThrow();
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('a reference the editor cannot send', () => {
  it('refuses the generation before it starts, naming each reference', () => {
    expect(unresolvedReferenceRefusal([])).toBeNull();
    const refusal = unresolvedReferenceRefusal(['speaker', 'logo_2']);
    expect(refusal).toMatchObject({ ok: false, error: 'unresolved_generation_reference', data: { unresolvedReferences: ['speaker', 'logo_2'] } });
    expect(refusal!.data.fix).toContain('Nothing was started or charged');
    expect(refusal!.data.fix).toContain('"speaker", "logo_2"');
  });
});

describe('the frames a generated take opens and closes on', () => {
  const deps = () => ({
    timelineFrames: 300,
    composed: vi.fn(async (frame: number) => new Blob([`frame ${frame}`], { type: 'image/jpeg' })),
    source: vi.fn(async (value: { assetId: string; sourceSec: number }) => `https://files/${value.assetId}@${value.sourceSec}.jpg`),
    reference: vi.fn(async (ref: string) => (ref === 'missing' ? null : `https://files/${ref}`)),
    upload: vi.fn(async () => 'https://files/composed.jpg'),
  });

  it('takes the composed picture of a timeline frame, a clean source frame, or an image', async () => {
    const given = deps();
    expect(await resolveGenerationEdgeFrame('firstFrame', { frame: 120 }, given)).toBe('https://files/composed.jpg');
    expect(given.composed).toHaveBeenCalledWith(120);
    expect(await resolveGenerationEdgeFrame('lastFrame', { assetId: 'talk', sourceSec: 4.5 }, given)).toBe('https://files/talk@4.5.jpg');
    expect(await resolveGenerationEdgeFrame('firstFrame', { assetId: 'still' }, given)).toBe('https://files/still');
    expect(await resolveGenerationEdgeFrame('firstFrame', { image: 'https://cdn.example/a.png' }, given)).toBe('https://files/https://cdn.example/a.png');
    expect(await resolveGenerationEdgeFrame('lastFrame', undefined, given)).toBeUndefined();
  });

  it('says what is wrong, in the words of the argument, before anything is rendered or sent', async () => {
    const given = deps();
    await expect(resolveGenerationEdgeFrame('firstFrame', { frame: 3, image: 'x' }, given)).rejects.toThrow('firstFrame takes exactly one of frame, assetId (+sourceSec) or image.');
    await expect(resolveGenerationEdgeFrame('firstFrame', {}, given)).rejects.toThrow(/exactly one/);
    await expect(resolveGenerationEdgeFrame('lastFrame', { frame: 300 }, given)).rejects.toThrow('lastFrame.frame 300 is past the end of the timeline (300 frames; the last one is 299).');
    await expect(resolveGenerationEdgeFrame('lastFrame', { frame: 1.5 }, given)).rejects.toThrow(/timeline frame number/);
    await expect(resolveGenerationEdgeFrame('firstFrame', { image: 'missing' }, given)).rejects.toThrow(/not an image of this project/);
    expect(given.composed).not.toHaveBeenCalled();
    expect(given.upload).not.toHaveBeenCalled();
  });

  it('does not start from a picture that could not be sent', async () => {
    const given = deps();
    given.upload.mockResolvedValueOnce(null as never);
    await expect(resolveGenerationEdgeFrame('firstFrame', { frame: 0 }, given)).rejects.toThrow(/could not be prepared/);
  });
});
