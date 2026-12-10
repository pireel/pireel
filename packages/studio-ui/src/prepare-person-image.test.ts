import { afterEach, expect, it, vi } from 'vitest';
import { alphaBounds, preparePersonImage } from './prepare-person-image';
it('trims transparent margins without including faint mask noise', () => {
  const data = new Uint8ClampedArray(10 * 10 * 4);
  data[3] = 12;
  for (let y = 2; y <= 8; y++) for (let x = 3; x <= 6; x++) data[(y * 10 + x) * 4 + 3] = 200;
  expect(alphaBounds(data, 10, 10)).toEqual({ x: 3, y: 2, width: 4, height: 7 });
  expect(() => alphaBounds(new Uint8ClampedArray(400), 10, 10)).toThrow('No usable person');
});

const cutout = vi.hoisted(() => vi.fn());
vi.mock('./person-cutout-frame', () => ({ personCutoutFrame: cutout }));
afterEach(() => { vi.unstubAllGlobals(); vi.clearAllMocks(); });
it('preserves original color resolution above 1024 instead of shrinking portraits before matting', async () => {
  const original = { width: 2400, height: 1600, close: vi.fn() };
  const alpha = { ...original, close: vi.fn() };
  const pixels = new Uint8ClampedArray(2400 * 1600 * 4);
  for (let y = 300; y < 1300; y++) for (let x = 600; x < 1800; x++) pixels[(y * 2400 + x) * 4 + 3] = 255;
  const bitmap = vi.fn().mockResolvedValue(original);
  vi.stubGlobal('createImageBitmap', bitmap);
  cutout.mockResolvedValue(alpha);
  const drawImage = vi.fn();
  vi.stubGlobal('OffscreenCanvas', class {
    getContext() { return { drawImage, getImageData: () => ({ data: pixels }) }; }
    async convertToBlob() { return new Blob(['png'], { type: 'image/png' }); }
  });
  const result = await preparePersonImage(new File(['photo'], 'portrait.jpg'));
  expect(bitmap).toHaveBeenCalledTimes(1);
  expect(cutout).toHaveBeenCalledWith(original);
  expect(result).toMatchObject({ width: 1200, height: 1000, bounds: { x: 600, y: 300 } });
  expect(alpha.close).toHaveBeenCalledOnce();
});

it('lifts any subject out with the host’s cutout, and says so when it finds none', async () => {
  const { setStudioProviders, unavailableProviders } = await import('@pireel/studio-engine/providers');
  const { prepareSubjectImage } = await import('./prepare-person-image');
  const original = { width: 400, height: 300, close: vi.fn() };
  vi.stubGlobal('createImageBitmap', vi.fn().mockResolvedValue(original));
  const pixels = new Uint8ClampedArray(400 * 300 * 4);
  for (let y = 50; y < 250; y++) for (let x = 100; x < 300; x++) pixels[(y * 400 + x) * 4 + 3] = 255;
  vi.stubGlobal('OffscreenCanvas', class {
    constructor(public width: number, public height: number) {}
    getContext() { return { drawImage: vi.fn(), getImageData: () => ({ data: pixels }), set globalCompositeOperation(_: string) {}, set imageSmoothingEnabled(_: boolean) {}, set imageSmoothingQuality(_: string) {} }; }
    transferToImageBitmap() { return { width: this.width, height: this.height, close: vi.fn() }; }
    async convertToBlob() { return new Blob(['png'], { type: 'image/png' }); }
  });
  const mask = { width: 400, height: 300, close: vi.fn() };
  const cut = vi.fn().mockResolvedValue(mask);
  setStudioProviders({ ...unavailableProviders(), subjectCutout: cut });
  const result = await prepareSubjectImage(new File(['photo'], 'product.jpg'));
  expect(cut).toHaveBeenCalledWith(original);
  expect(result).toMatchObject({ width: 200, height: 200, bounds: { x: 100, y: 50 } });
  expect(result.file.name).toBe('subject-cutout.png');
  expect(mask.close).toHaveBeenCalledOnce();

  setStudioProviders({ ...unavailableProviders(), subjectCutout: vi.fn().mockResolvedValue(null) });
  await expect(prepareSubjectImage(new File(['photo'], 'product.jpg'))).rejects.toThrow('No subject found in this photo');
});
