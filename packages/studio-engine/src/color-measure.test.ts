import { describe, expect, it } from 'vitest';
import { contrastRatio, dominantColors, measureFrame, regionColor, relativeLuminance, renderScope } from './color-measure';

function frame(width: number, height: number, paint: (x: number, y: number) => [number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [r, g, b] = paint(x, y);
    const i = (y * width + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  }
  return data;
}

describe('measuring a frame', () => {
  it('reads means, percentiles, the clipped share and regions', () => {
    const pixels = frame(100, 50, (x) => (x < 50 ? [255, 255, 255] : [128, 128, 128]));
    const stats = measureFrame(pixels, 100, 50, [{ x: 0, y: 0, w: 0.5, h: 1, label: 'left' }, { x: 0.5, y: 0, w: 0.5, h: 1 }]);
    expect(stats.r.mean).toBeCloseTo(191.5, 1);
    expect(stats.luma.p5).toBe(128);
    expect(stats.luma.p95).toBe(255);
    expect(stats.lumaRange).toEqual([128, 255]);
    expect(stats.clipped.highlights).toBe(0.5);
    expect(stats.clipped.r).toBe(0.5);
    expect(stats.clipped.shadows).toBe(0);
    expect(stats.regions).toEqual([
      { label: 'left', box: { x: 0, y: 0, w: 0.5, h: 1 }, mean: [255, 255, 255], hex: '#ffffff', luma: 255, luminance: 1, palette: [{ hex: '#ffffff', share: 1 }] },
      { box: { x: 0.5, y: 0, w: 0.5, h: 1 }, mean: [128, 128, 128], hex: '#808080', luma: 128, luminance: 0.216, palette: [{ hex: '#808080', share: 1 }] },
    ]);
    expect(stats.palette).toEqual([{ hex: '#808080', share: 0.5 }, { hex: '#ffffff', share: 0.5 }]);
    expect(stats.luminance).toBeCloseTo(0.608, 3);
  });

  it('reports the cast of near-neutral midtones for white balance', () => {
    const warm = measureFrame(frame(20, 20, () => [140, 128, 110]), 20, 20);
    expect(warm.neutralCast).toEqual({ r: 12, b: -18, share: 1 });
    expect(warm.saturation).toBe(30);
    const saturated = measureFrame(frame(20, 20, () => [250, 20, 20]), 20, 20);
    expect(saturated.neutralCast).toBeNull();
  });

  it('averages a region clipped to the frame', () => {
    const pixels = frame(10, 10, (x, y) => [x * 10, y * 10, 0]);
    expect(regionColor(pixels, 10, 10, { x: 0.8, y: 0.8, w: 0.5, h: 0.5 }).mean).toEqual([85, 85, 0]);
  });
});

describe('dominant colours', () => {
  it('finds the two colours of a two-colour picture with their shares', () => {
    const pixels = frame(40, 20, (x) => (x < 28 ? [230, 40, 30] : [20, 30, 120]));
    expect(measureFrame(pixels, 40, 20).palette).toEqual([{ hex: '#e6281e', share: 0.7 }, { hex: '#141e78', share: 0.3 }]);
  });

  it('gives the same answer every time, at most four colours whose shares add up to about one', () => {
    const pixels = frame(160, 90, (x, y) => [(x * 7 + y * 3) % 256, (x * 2 + y * 5) % 256, (x * y) % 256]);
    const first = regionColor(pixels, 160, 90, { x: 0, y: 0, w: 1, h: 1 }).palette;
    expect(regionColor(pixels, 160, 90, { x: 0, y: 0, w: 1, h: 1 }).palette).toEqual(first);
    expect(first.length).toBeGreaterThan(1);
    expect(first.length).toBeLessThanOrEqual(4);
    expect(first.reduce((sum, color) => sum + color.share, 0)).toBeGreaterThan(0.95);
    expect(first.reduce((sum, color) => sum + color.share, 0)).toBeLessThan(1.05);
  });

  it('keeps near shades of one colour as one', () => {
    const points = Float64Array.from(Array.from({ length: 300 }, (_, i) => [200 + (i % 5), 100 + (i % 3), 50]).flat());
    expect(dominantColors(points)).toEqual([{ hex: '#ca6532', share: 1 }]);
  });
});

describe('contrast', () => {
  it('follows WCAG for known pairs', () => {
    expect(relativeLuminance([255, 255, 255])).toBe(1);
    expect(relativeLuminance([0, 0, 0])).toBe(0);
    expect(contrastRatio([255, 255, 255], [0, 0, 0])).toBeCloseTo(21, 5);
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrastRatio([0x76, 0x76, 0x76], [255, 255, 255])).toBeCloseTo(4.54, 2);
    expect(contrastRatio([0x77, 0x77, 0x77], [255, 255, 255])).toBeCloseTo(4.48, 2);
    expect(contrastRatio([255, 0, 0], [255, 255, 255])).toBeCloseTo(4, 2);
  });
});

describe('scopes', () => {
  it('draws a flat grey as one line on the waveform and a dot in the vectorscope centre', () => {
    const pixels = frame(64, 36, () => [128, 128, 128]);
    const wave = renderScope('waveform', pixels, 64, 36);
    expect([wave.width, wave.height]).toEqual([64, 256]);
    const at = (x: number, y: number) => wave.data[(y * wave.width + x) * 4 + 1]!;
    expect(at(10, 255 - 128)).toBeGreaterThan(200);
    expect(at(10, 255 - 100)).toBeLessThan(20);
    const vector = renderScope('vectorscope', pixels, 64, 36);
    expect(vector.data[(128 * 256 + 128) * 4 + 1]).toBeGreaterThan(200);
    const parade = renderScope('parade', frame(64, 36, () => [255, 0, 0]), 64, 36);
    expect(parade.width).toBe(64 * 3 + 8);
    expect(parade.data[(0 * parade.width + 5) * 4]).toBeGreaterThan(200);
    const histogram = renderScope('histogram', pixels, 64, 36);
    expect([histogram.width, histogram.height]).toEqual([256, 160]);
  });
});
