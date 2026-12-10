export interface ChannelStats { mean: number; p5: number; p50: number; p95: number }

export interface MeasureRegion { x: number; y: number; w: number; h: number; label?: string }

export interface PaletteColor { hex: string; share: number }

export interface RegionColor {
  label?: string;
  box: { x: number; y: number; w: number; h: number };
  mean: [number, number, number];
  hex: string;
  luma: number;
  luminance: number;
  palette: PaletteColor[];
}

export interface FrameColorStats {
  r: ChannelStats;
  g: ChannelStats;
  b: ChannelStats;
  luma: ChannelStats;
  lumaRange: [number, number];
  clipped: { highlights: number; shadows: number; r: number; g: number; b: number };
  saturation: number;
  neutralCast: { r: number; b: number; share: number } | null;
  luminance: number;
  palette: PaletteColor[];
  regions?: RegionColor[];
}

export const LUMA_HIGH = 250;
export const LUMA_LOW = 5;

const lumaOf = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const round1 = (v: number) => Math.round(v * 10) / 10;
const share = (count: number, total: number) => (total ? Math.round((count / total) * 10000) / 10000 : 0);

function percentile(hist: Uint32Array, total: number, p: number): number {
  const target = p * (total - 1);
  let seen = 0;
  for (let v = 0; v < hist.length; v++) {
    seen += hist[v]!;
    if (seen > target) return v;
  }
  return hist.length - 1;
}

function stats(hist: Uint32Array, sum: number, total: number): ChannelStats {
  return { mean: round1(sum / Math.max(1, total)), p5: percentile(hist, total, 0.05), p50: percentile(hist, total, 0.5), p95: percentile(hist, total, 0.95) };
}

export const hex = (rgb: readonly number[]) => `#${rgb.map((v) => Math.round(Math.min(255, Math.max(0, v))).toString(16).padStart(2, '0')).join('')}`;

export function measureFrame(data: Uint8ClampedArray | Uint8Array, width: number, height: number, regions: readonly MeasureRegion[] = []): FrameColorStats {
  const hr = new Uint32Array(256), hg = new Uint32Array(256), hb = new Uint32Array(256), hy = new Uint32Array(256);
  let sr = 0, sg = 0, sb = 0, sy = 0, sat = 0;
  let high = 0, low = 0, cr = 0, cg = 0, cb = 0;
  let neutral = 0, castR = 0, castB = 0;
  const total = width * height;
  for (let i = 0; i < total * 4; i += 4) {
    const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
    const y = lumaOf(r, g, b);
    const yi = Math.round(y);
    hr[r]!++; hg[g]!++; hb[b]!++; hy[yi]!++;
    sr += r; sg += g; sb += b; sy += y;
    const chroma = Math.max(r, g, b) - Math.min(r, g, b);
    sat += chroma;
    if (yi >= LUMA_HIGH) high++;
    if (yi <= LUMA_LOW) low++;
    if (r >= 254) cr++;
    if (g >= 254) cg++;
    if (b >= 254) cb++;
    if (y >= 48 && y <= 208 && chroma <= 48) { neutral++; castR += r - g; castB += b - g; }
  }
  const out: FrameColorStats = {
    r: stats(hr, sr, total), g: stats(hg, sg, total), b: stats(hb, sb, total), luma: stats(hy, sy, total),
    lumaRange: [percentile(hy, total, 0.01), percentile(hy, total, 0.99)],
    clipped: { highlights: share(high, total), shadows: share(low, total), r: share(cr, total), g: share(cg, total), b: share(cb, total) },
    saturation: round1(sat / Math.max(1, total)),
    neutralCast: neutral >= total * 0.01 ? { r: round1(castR / neutral), b: round1(castB / neutral), share: share(neutral, total) } : null,
    ...colorsIn(data, width, { x0: 0, y0: 0, x1: width, y1: height }),
  };
  if (regions.length) out.regions = regions.map((region) => regionColor(data, width, height, region));
  return out;
}

export function regionColor(data: Uint8ClampedArray | Uint8Array, width: number, height: number, region: MeasureRegion): RegionColor {
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const x0 = Math.floor(clamp(region.x) * width), y0 = Math.floor(clamp(region.y) * height);
  const x1 = Math.max(x0 + 1, Math.ceil(clamp(region.x + region.w) * width)), y1 = Math.max(y0 + 1, Math.ceil(clamp(region.y + region.h) * height));
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = y0; y < Math.min(height, y1); y++) {
    for (let x = x0; x < Math.min(width, x1); x++) {
      const i = (y * width + x) * 4;
      r += data[i]!; g += data[i + 1]!; b += data[i + 2]!; n++;
    }
  }
  const mean: [number, number, number] = [round1(r / Math.max(1, n)), round1(g / Math.max(1, n)), round1(b / Math.max(1, n))];
  const colors = colorsIn(data, width, { x0, y0, x1: Math.min(width, x1), y1: Math.min(height, y1) });
  return { ...(region.label ? { label: region.label } : {}), box: { x: region.x, y: region.y, w: region.w, h: region.h }, mean, hex: hex(mean), luma: round1(lumaOf(...mean)), ...colors };
}

const linear = (v: number) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const LINEAR = Float64Array.from({ length: 256 }, (_, v) => linear(v));

export function relativeLuminance(rgb: readonly number[]): number {
  const at = (v: number) => LINEAR[Math.round(Math.min(255, Math.max(0, v)))]!;
  return 0.2126 * at(rgb[0]!) + 0.7152 * at(rgb[1]!) + 0.0722 * at(rgb[2]!);
}

export function contrastRatio(a: readonly number[], b: readonly number[]): number {
  const la = relativeLuminance(a), lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

const PALETTE_SAMPLES = 4096;
const PALETTE_SIZE = 4;
const PALETTE_MERGE = 24;
const PALETTE_MIN_SHARE = 0.01;

function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const dist2 = (p: Float64Array, i: number, c: readonly number[]) => {
  const dr = p[i * 3]! - c[0]!, dg = p[i * 3 + 1]! - c[1]!, db = p[i * 3 + 2]! - c[2]!;
  return dr * dr + dg * dg + db * db;
};

export function dominantColors(points: Float64Array, k = PALETTE_SIZE): PaletteColor[] {
  const n = points.length / 3;
  if (!n) return [];
  const random = seeded(0x5eed);
  const centres: number[][] = [];
  const first = Math.min(n - 1, Math.floor(random() * n));
  centres.push([points[first * 3]!, points[first * 3 + 1]!, points[first * 3 + 2]!]);
  const nearest = new Float64Array(n).fill(Infinity);
  while (centres.length < k) {
    const last = centres[centres.length - 1]!;
    let sum = 0;
    for (let i = 0; i < n; i++) { nearest[i] = Math.min(nearest[i]!, dist2(points, i, last)); sum += nearest[i]!; }
    if (sum <= 0) break;
    let pick = random() * sum;
    let chosen = n - 1;
    for (let i = 0; i < n; i++) { pick -= nearest[i]!; if (pick <= 0 && nearest[i]! > 0) { chosen = i; break; } }
    centres.push([points[chosen * 3]!, points[chosen * 3 + 1]!, points[chosen * 3 + 2]!]);
  }
  const owner = new Int32Array(n).fill(-1);
  let sums = centres.map(() => [0, 0, 0, 0]);
  for (let round = 0; round < 16; round++) {
    let moved = false;
    sums = centres.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < n; i++) {
      let best = 0, bestD = Infinity;
      centres.forEach((centre, c) => { const d = dist2(points, i, centre); if (d < bestD) { bestD = d; best = c; } });
      if (owner[i] !== best) { owner[i] = best; moved = true; }
      const s = sums[best]!;
      s[0]! += points[i * 3]!; s[1]! += points[i * 3 + 1]!; s[2]! += points[i * 3 + 2]!; s[3]! += 1;
    }
    sums.forEach((s, c) => { if (s[3]) centres[c] = [s[0]! / s[3]!, s[1]! / s[3]!, s[2]! / s[3]!]; });
    if (!moved) break;
  }
  const clusters = sums.filter((s) => s[3]! > 0).map((s) => ({ rgb: [s[0]! / s[3]!, s[1]! / s[3]!, s[2]! / s[3]!], count: s[3]! }));
  for (let merged = true; merged;) {
    merged = false;
    for (let a = 0; a < clusters.length && !merged; a++) for (let b = a + 1; b < clusters.length && !merged; b++) {
      const ca = clusters[a]!, cb = clusters[b]!;
      const d = Math.hypot(ca.rgb[0]! - cb.rgb[0]!, ca.rgb[1]! - cb.rgb[1]!, ca.rgb[2]! - cb.rgb[2]!);
      if (d >= PALETTE_MERGE) continue;
      const count = ca.count + cb.count;
      clusters[a] = { rgb: ca.rgb.map((v, ch) => (v * ca.count + cb.rgb[ch]! * cb.count) / count), count };
      clusters.splice(b, 1);
      merged = true;
    }
  }
  return clusters
    .map((cluster) => ({ hex: hex(cluster.rgb), share: Math.round((cluster.count / n) * 100) / 100, count: cluster.count }))
    .filter((cluster) => cluster.count / n >= PALETTE_MIN_SHARE)
    .sort((a, b) => b.count - a.count || (a.hex < b.hex ? -1 : 1))
    .map(({ hex: color, share: part }) => ({ hex: color, share: part }));
}

function colorsIn(data: Uint8ClampedArray | Uint8Array, width: number, area: { x0: number; y0: number; x1: number; y1: number }): { luminance: number; palette: PaletteColor[] } {
  const w = Math.max(0, area.x1 - area.x0), h = Math.max(0, area.y1 - area.y0);
  const step = Math.max(1, Math.ceil(Math.sqrt((w * h) / PALETTE_SAMPLES)));
  const points: number[] = [];
  let lum = 0;
  for (let y = area.y0 + Math.floor(step / 2); y < area.y1; y += step) {
    for (let x = area.x0 + Math.floor(step / 2); x < area.x1; x += step) {
      const i = (y * width + x) * 4;
      const r = data[i]!, g = data[i + 1]!, b = data[i + 2]!;
      points.push(r, g, b);
      lum += 0.2126 * LINEAR[r]! + 0.7152 * LINEAR[g]! + 0.0722 * LINEAR[b]!;
    }
  }
  const count = points.length / 3;
  return { luminance: count ? Math.round((lum / count) * 1000) / 1000 : 0, palette: dominantColors(Float64Array.from(points)) };
}

export type ScopeKind = 'waveform' | 'parade' | 'vectorscope' | 'histogram';
export const SCOPE_KINDS: readonly ScopeKind[] = ['waveform', 'parade', 'vectorscope', 'histogram'];

export interface ScopeImage { kind: ScopeKind; width: number; height: number; data: Uint8ClampedArray }

const SCOPE_H = 256;

function canvasOf(width: number, height: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < data.length; i += 4) { data[i] = 12; data[i + 1] = 12; data[i + 2] = 14; data[i + 3] = 255; }
  return data;
}

function line(data: Uint8ClampedArray, width: number, height: number, horizontal: boolean, at: number, shade = 60): void {
  const n = horizontal ? width : height;
  for (let k = 0; k < n; k++) {
    const x = horizontal ? k : at, y = horizontal ? at : k;
    if (x < 0 || y < 0 || x >= width || y >= height) continue;
    const i = (y * width + x) * 4;
    data[i] = Math.max(data[i]!, shade); data[i + 1] = Math.max(data[i + 1]!, shade); data[i + 2] = Math.max(data[i + 2]!, shade);
  }
}

function plotColumns(out: Uint8ClampedArray, outWidth: number, offset: number, columns: number, bins: Uint32Array, tint: [number, number, number], perColumn: number): void {
  const gain = 255 / Math.max(1, Math.log1p(perColumn * 0.08));
  for (let c = 0; c < columns; c++) {
    for (let v = 0; v < 256; v++) {
      const count = bins[c * 256 + v]!;
      if (!count) continue;
      const level = Math.min(255, Math.log1p(count) * gain);
      const y = SCOPE_H - 1 - v;
      const i = (y * outWidth + offset + c) * 4;
      out[i] = Math.min(255, out[i]! + (level * tint[0]) / 255);
      out[i + 1] = Math.min(255, out[i + 1]! + (level * tint[1]) / 255);
      out[i + 2] = Math.min(255, out[i + 2]! + (level * tint[2]) / 255);
    }
  }
}

function graticule(data: Uint8ClampedArray, width: number): void {
  for (const v of [0, 64, 128, 192, 255]) line(data, width, SCOPE_H, true, SCOPE_H - 1 - v, v === 0 || v === 255 ? 90 : 50);
}

export function renderScope(kind: ScopeKind, pixels: Uint8ClampedArray | Uint8Array, width: number, height: number): ScopeImage {
  const step = Math.max(1, Math.floor(Math.sqrt((width * height) / 250_000)));
  if (kind === 'histogram') {
    const w = 256, h = 160;
    const data = canvasOf(w, h);
    const hists = [new Uint32Array(256), new Uint32Array(256), new Uint32Array(256), new Uint32Array(256)];
    for (let y = 0; y < height; y += step) for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      const r = pixels[i]!, g = pixels[i + 1]!, b = pixels[i + 2]!;
      hists[0]![r]!++; hists[1]![g]!++; hists[2]![b]!++; hists[3]![Math.round(lumaOf(r, g, b))]!++;
    }
    const peak = Math.max(...hists.slice(0, 3).map((hist) => Math.max(...hist)));
    const tints: [number, number, number][] = [[255, 60, 60], [60, 230, 60], [70, 110, 255], [200, 200, 200]];
    hists.forEach((hist, k) => {
      for (let v = 0; v < 256; v++) {
        const top = Math.round((Math.sqrt(hist[v]! / Math.max(1, peak))) * (h - 1));
        for (let y = h - 1; y >= h - top; y--) {
          const i = (y * w + v) * 4;
          if (k === 3) { if (y === h - top) { data[i] = 230; data[i + 1] = 230; data[i + 2] = 230; } continue; }
          data[i] = Math.min(255, data[i]! + tints[k]![0] * 0.45);
          data[i + 1] = Math.min(255, data[i + 1]! + tints[k]![1] * 0.45);
          data[i + 2] = Math.min(255, data[i + 2]! + tints[k]![2] * 0.45);
        }
      }
    });
    for (const v of [64, 128, 192]) line(data, w, h, false, v, 50);
    return { kind, width: w, height: h, data };
  }
  if (kind === 'vectorscope') {
    const size = 256;
    const data = canvasOf(size, size);
    const bins = new Uint32Array(size * size);
    let samples = 0;
    for (let y = 0; y < height; y += step) for (let x = 0; x < width; x += step) {
      const i = (y * width + x) * 4;
      const r = pixels[i]! / 255, g = pixels[i + 1]! / 255, b = pixels[i + 2]! / 255;
      const yy = lumaOf(r, g, b);
      const cb = (b - yy) / 1.8556, cr = (r - yy) / 1.5748;
      const px = Math.round(size / 2 + cb * (size - 8)), py = Math.round(size / 2 - cr * (size - 8));
      if (px < 0 || py < 0 || px >= size || py >= size) continue;
      bins[py * size + px]!++;
      samples++;
    }
    const gain = 255 / Math.max(1, Math.log1p(samples * 0.002));
    for (let k = 0; k < bins.length; k++) {
      if (!bins[k]) continue;
      const level = Math.min(255, 40 + Math.log1p(bins[k]!) * gain);
      data[k * 4] = level * 0.75; data[k * 4 + 1] = level; data[k * 4 + 2] = level * 0.75;
    }
    line(data, size, size, true, size / 2, 45);
    line(data, size, size, false, size / 2, 45);
    const skin = (123 * Math.PI) / 180;
    for (let t = 0; t < size / 2 - 4; t++) {
      const x = Math.round(size / 2 + Math.cos(skin) * t), y = Math.round(size / 2 - Math.sin(skin) * t);
      const i = (y * size + x) * 4;
      data[i] = Math.max(data[i]!, 140); data[i + 1] = Math.max(data[i + 1]!, 110); data[i + 2] = Math.max(data[i + 2]!, 80);
    }
    return { kind, width: size, height: size, data };
  }
  const columns = Math.min(256, width);
  const channels: Array<(r: number, g: number, b: number) => number> = kind === 'waveform'
    ? [(r, g, b) => lumaOf(r, g, b)]
    : [(r) => r, (_r, g) => g, (_r, _g, b) => b];
  const outWidth = columns * channels.length + (channels.length - 1) * 4;
  const data = canvasOf(outWidth, SCOPE_H);
  const tints: [number, number, number][] = kind === 'waveform' ? [[150, 255, 150]] : [[255, 80, 80], [80, 255, 80], [90, 130, 255]];
  channels.forEach((channel, k) => {
    const bins = new Uint32Array(columns * 256);
    for (let y = 0; y < height; y += step) for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const c = Math.min(columns - 1, Math.floor((x * columns) / width));
      bins[c * 256 + Math.round(channel(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!))]!++;
    }
    plotColumns(data, outWidth, k * (columns + 4), columns, bins, tints[k]!, Math.ceil(height / step) * (width / columns));
  });
  graticule(data, outWidth);
  return { kind, width: outWidth, height: SCOPE_H, data };
}
