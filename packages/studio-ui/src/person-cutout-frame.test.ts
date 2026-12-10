import { afterEach, expect, it, vi } from 'vitest';
import { cutoutFrame, personCutoutFrame, releaseCutoutScratch } from './person-cutout-frame';

const segment = vi.hoisted(() => vi.fn());
const objectMask = vi.hoisted(() => vi.fn());
vi.mock('./geometry', () => ({ segmentPersonMask: segment }));
vi.mock('./object-matte-frame', () => ({
  objectMatteMask: objectMask,
  releaseObjectMatteScratch: vi.fn(),
}));

afterEach(() => {
  releaseCutoutScratch();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('stages source onto a pooled OffscreenCanvas without cloning ImageBitmap and releases ownership', async () => {
  const frame1 = { width: 640, height: 360, close: vi.fn() } as unknown as ImageBitmap;
  const frame2 = { width: 640, height: 360, close: vi.fn() } as unknown as ImageBitmap;
  const mask1 = { close: vi.fn() };
  const mask2 = { close: vi.fn() };
  const output = {};
  const ctx = { clearRect: vi.fn(), drawImage: vi.fn(), globalCompositeOperation: 'source-over', imageSmoothingEnabled: false, imageSmoothingQuality: 'low' };
  const created: Array<{ width: number; height: number }> = [];
  const createBitmap = vi.fn();
  vi.stubGlobal('createImageBitmap', createBitmap);
  vi.stubGlobal('OffscreenCanvas', class {
    width: number;
    height: number;
    constructor(w: number, h: number) {
      this.width = w;
      this.height = h;
      created.push(this);
    }
    getContext() { return ctx; }
    transferToImageBitmap() { return output; }
  });
  segment.mockResolvedValueOnce(mask1).mockResolvedValueOnce(mask2);

  expect(await personCutoutFrame(frame1)).toBe(output);
  expect(createBitmap).not.toHaveBeenCalled();
  expect(segment).toHaveBeenCalledWith(frame1, undefined);
  expect(ctx.globalCompositeOperation).toBe('destination-in');
  expect(ctx.drawImage.mock.calls).toEqual([[frame1, 0, 0], [mask1, 0, 0, 640, 360]]);
  expect(frame1.close).toHaveBeenCalledOnce();
  expect(mask1.close).toHaveBeenCalledOnce();

  expect(await personCutoutFrame(frame2)).toBe(output);
  expect(created).toHaveLength(1);
  releaseCutoutScratch();
  expect(created[0]).toMatchObject({ width: 0, height: 0 });
});

it('fails explicitly when segmentation cannot run instead of exporting a rectangular presenter', async () => {
  const frame = { close: vi.fn() } as unknown as ImageBitmap;
  segment.mockResolvedValue(null);
  await expect(personCutoutFrame(frame)).rejects.toThrow('人像抠图暂不可用');
  expect(frame.close).toHaveBeenCalledOnce();
});

it('closes resolved masks when a sibling mask fails in combined cutoutFrame', async () => {
  const frame = { width: 320, height: 180, close: vi.fn() } as unknown as ImageBitmap;
  const people = { close: vi.fn() };
  const ctx = { clearRect: vi.fn(), drawImage: vi.fn(), globalCompositeOperation: 'source-over', imageSmoothingEnabled: false, imageSmoothingQuality: 'low' };
  vi.stubGlobal('OffscreenCanvas', class {
    width: number;
    height: number;
    constructor(w: number, h: number) { this.width = w; this.height = h; }
    getContext() { return ctx; }
    transferToImageBitmap() { return {}; }
  });
  segment.mockResolvedValueOnce(people);
  objectMask.mockResolvedValueOnce(null);
  const matte = { key: 'k', sig: 's', points: [] } as unknown as import('@pireel/studio-engine/object-matte').ObjectMatte;
  await expect(cutoutFrame(frame, { people: true, objects: matte }, 1.0)).rejects.toThrow();
  expect(people.close).toHaveBeenCalledOnce();
  expect(frame.close).toHaveBeenCalledOnce();
});
