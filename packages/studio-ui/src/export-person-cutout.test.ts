import { afterEach, expect, it, vi } from 'vitest';
import { prepareVisualPersonMattes, releaseExportVisualScratch, type SampledVisualVideo } from './export-visual-media';
import type { SupplementalVisualMediaClip } from '@pireel/studio-engine/composition';

const cutout = vi.hoisted(() => vi.fn());
const releaseCutout = vi.hoisted(() => vi.fn());
vi.mock('./person-cutout-frame', () => ({ personCutoutFrame: cutout, releaseCutoutScratch: releaseCutout }));
afterEach(() => {
  releaseExportVisualScratch();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

const clip = (clipId: string, personMatte = true): SupplementalVisualMediaClip => ({ clipId, trackId: 'presenter', kind: 'video', stackOrder: 4, startSec: 2, endSec: 5, sourceInSec: 2, sourceOutSec: 5, source: 'speaker', muted: true, personMatte });

it('replaces only active cutout samples, reuses pooled canvases, and releases alpha bitmaps after compositing', async () => {
  const input = { close: vi.fn() };
  const result = { close: vi.fn() };
  const ctx = { clearRect: vi.fn(), drawImage: vi.fn() };
  const created: Array<{ width: number; height: number }> = [];
  vi.stubGlobal('OffscreenCanvas', class {
    width = 640;
    height = 360;
    constructor(w: number, h: number) { this.width = w; this.height = h; created.push(this); }
    getContext() { return ctx; }
    transferToImageBitmap() { return input; }
  });
  cutout.mockResolvedValue(result);
  const draw = vi.fn();
  const samples = new Map<string, SampledVisualVideo>(['a', 'b'].map(id => [id, { sourceWidth: 640, sourceHeight: 360, sample: { draw } }]));
  const release = await prepareVisualPersonMattes([clip('a'), clip('b', false)], samples, 3);
  expect(cutout).toHaveBeenCalledExactlyOnceWith(input, { id: 'export:a', t: 3 });
  samples.get('a')!.sample.draw(ctx as never, 10, 20, 100, 200);
  expect(ctx.drawImage).toHaveBeenCalledWith(result, 10, 20, 100, 200);
  expect(samples.get('b')!.sample.draw).toBe(draw);
  expect(result.close).not.toHaveBeenCalled();
  release();
  expect(result.close).toHaveBeenCalledOnce();
  await prepareVisualPersonMattes([clip('a')], new Map([['a', { sourceWidth: 640, sourceHeight: 360, sample: { draw } }]]), 3.5);
  expect(created).toHaveLength(1);
  releaseExportVisualScratch();
  expect(created[0]).toMatchObject({ width: 0, height: 0 });
  expect(releaseCutout).toHaveBeenCalledOnce();
  await prepareVisualPersonMattes([clip('missing')], new Map(), 5);
  expect(cutout).toHaveBeenCalledTimes(2);
});

it('releases earlier alpha frames if a later presenter sample is missing', async () => {
  const result = { close: vi.fn() };
  vi.stubGlobal('OffscreenCanvas', class {
    width = 640;
    height = 360;
    getContext() { return { clearRect: vi.fn() }; }
    transferToImageBitmap() { return { close: vi.fn() }; }
  });
  cutout.mockResolvedValue(result);
  await expect(prepareVisualPersonMattes([clip('a'), clip('missing')], new Map([['a', { sourceWidth: 640, sourceHeight: 360, sample: { draw: vi.fn() } }]]), 3)).rejects.toThrow('无法读取');
  expect(result.close).toHaveBeenCalledOnce();
});
