import type { ColorTriple } from './composition-core';

export interface LutData {
  size: number;
  data: Float32Array;
  domainMin: ColorTriple;
  domainMax: ColorTriple;
  title?: string;
}

export const LUT_MIN_SIZE = 2;
export const LUT_MAX_SIZE = 65;
export const LUT_1D_MAX_SIZE = 65536;
const EXPANDED_1D_SIZE = 33;

export class LutParseError extends Error {
  constructor(readonly reason: 'empty' | 'size' | 'count' | 'value' | 'domain' | 'keyword', readonly line?: number) {
    super(`cube_${reason}${line ? `@${line}` : ''}`);
  }
}

function stripComment(raw: string): string {
  let inQuotes = false;
  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (ch === '#' && !inQuotes) return raw.slice(0, i).trim();
  }
  return raw.trim();
}

export function parseCube(text: string): LutData {
  let size3 = 0;
  let size1 = 0;
  let title: string | undefined;
  let domainMin: ColorTriple = [0, 0, 0];
  let domainMax: ColorTriple = [1, 1, 1];
  const values: number[] = [];
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  for (let index = 0; index < lines.length; index++) {
    const line = stripComment(lines[index]!);
    if (!line) continue;
    const head = line.split(/\s+/)[0]!;
    if (/^[+-]?(\d|\.\d)/.test(head)) {
      const parts = line.split(/\s+/).map(Number);
      if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) throw new LutParseError('value', index + 1);
      values.push(parts[0]!, parts[1]!, parts[2]!);
      continue;
    }
    const rest = line.slice(head.length).trim();
    switch (head.toUpperCase()) {
      case 'TITLE': title = rest.replace(/^"|"$/g, '') || undefined; break;
      case 'LUT_3D_SIZE':
        size3 = rest ? Number(rest) : Number.NaN;
        if (!Number.isInteger(size3) || size3 < LUT_MIN_SIZE || size3 > LUT_MAX_SIZE) throw new LutParseError('size', index + 1);
        break;
      case 'LUT_1D_SIZE':
        size1 = rest ? Number(rest) : Number.NaN;
        if (!Number.isInteger(size1) || size1 < LUT_MIN_SIZE || size1 > LUT_1D_MAX_SIZE) throw new LutParseError('size', index + 1);
        break;
      case 'DOMAIN_MIN': domainMin = triple(rest, index + 1); break;
      case 'DOMAIN_MAX': domainMax = triple(rest, index + 1); break;
      case 'LUT_3D_INPUT_RANGE':
      case 'LUT_1D_INPUT_RANGE': {
        const parts = rest.split(/\s+/).map(Number);
        if (parts.length !== 2 || !Number.isFinite(parts[0]) || !Number.isFinite(parts[1])) throw new LutParseError('domain', index + 1);
        domainMin = [parts[0]!, parts[0]!, parts[0]!];
        domainMax = [parts[1]!, parts[1]!, parts[1]!];
        break;
      }
      default: throw new LutParseError('keyword', index + 1);
    }
  }
  if (domainMax.some((hi, i) => !(hi > domainMin[i]!))) throw new LutParseError('domain');
  if (size3) {
    if (!Number.isInteger(size3) || size3 < LUT_MIN_SIZE || size3 > LUT_MAX_SIZE) throw new LutParseError('size');
    if (values.length !== size3 ** 3 * 3) throw new LutParseError('count');
    return { size: size3, data: Float32Array.from(values), domainMin, domainMax, ...(title ? { title } : {}) };
  }
  if (size1) {
    if (!Number.isInteger(size1) || size1 < LUT_MIN_SIZE || size1 > LUT_1D_MAX_SIZE) throw new LutParseError('size');
    if (values.length !== size1 * 3) throw new LutParseError('count');
    return expand1d(Float32Array.from(values), size1, domainMin, domainMax, title);
  }
  throw new LutParseError(values.length ? 'size' : 'empty');
}

function triple(text: string, line: number): ColorTriple {
  const parts = text.split(/\s+/).map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) throw new LutParseError('domain', line);
  return [parts[0]!, parts[1]!, parts[2]!];
}

function expand1d(curve: Float32Array, size: number, domainMin: ColorTriple, domainMax: ColorTriple, title?: string): LutData {
  const at = (channel: number, value: number) => {
    const u = Math.min(1, Math.max(0, (value - domainMin[channel]!) / (domainMax[channel]! - domainMin[channel]!))) * (size - 1);
    const i = Math.min(size - 2, Math.floor(u));
    const f = u - i;
    return curve[i * 3 + channel]! * (1 - f) + curve[(i + 1) * 3 + channel]! * f;
  };
  return lutFromFunction(EXPANDED_1D_SIZE, ([r, g, b]) => [at(0, r), at(1, g), at(2, b)], { domainMin, domainMax, ...(title ? { title } : {}) });
}

export function lutFromFunction(size: number, fn: (rgb: ColorTriple) => ColorTriple, options: { domainMin?: ColorTriple; domainMax?: ColorTriple; title?: string } = {}): LutData {
  const domainMin = options.domainMin ?? [0, 0, 0];
  const domainMax = options.domainMax ?? [1, 1, 1];
  const data = new Float32Array(size ** 3 * 3);
  let o = 0;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        const at = (i: number, k: number) => domainMin[k]! + (i / (size - 1)) * (domainMax[k]! - domainMin[k]!);
        const out = fn([at(r, 0), at(g, 1), at(b, 2)]);
        data[o++] = out[0]; data[o++] = out[1]; data[o++] = out[2];
      }
    }
  }
  return { size, data, domainMin, domainMax, ...(options.title ? { title: options.title } : {}) };
}

export function sampleLut(lut: LutData, rgb: ColorTriple): ColorTriple {
  const n = lut.size;
  const max = n - 1;
  const data = lut.data;
  const dMin = lut.domainMin;
  const dMax = lut.domainMax;
  const pr = Math.min(1, Math.max(0, (rgb[0] - dMin[0]) / (dMax[0] - dMin[0]))) * max;
  const pg = Math.min(1, Math.max(0, (rgb[1] - dMin[1]) / (dMax[1] - dMin[1]))) * max;
  const pb = Math.min(1, Math.max(0, (rgb[2] - dMin[2]) / (dMax[2] - dMin[2]))) * max;
  const r0 = Math.min(n - 2, Math.floor(pr));
  const g0 = Math.min(n - 2, Math.floor(pg));
  const b0 = Math.min(n - 2, Math.floor(pb));
  const fr = pr - r0, fg = pg - g0, fb = pb - b0;
  const mr = 1 - fr, mg = 1 - fg, mb = 1 - fb;
  const sG = n * 3;
  const sB = n * sG;
  const i000 = b0 * sB + g0 * sG + r0 * 3;
  const i100 = i000 + 3;
  const i010 = i000 + sG;
  const i110 = i010 + 3;
  const i001 = i000 + sB;
  const i101 = i001 + 3;
  const i011 = i001 + sG;
  const i111 = i011 + 3;
  const w000 = mr * mg * mb, w100 = fr * mg * mb, w010 = mr * fg * mb, w110 = fr * fg * mb;
  const w001 = mr * mg * fb, w101 = fr * mg * fb, w011 = mr * fg * fb, w111 = fr * fg * fb;
  return [
    data[i000]! * w000 + data[i100]! * w100 + data[i010]! * w010 + data[i110]! * w110 + data[i001]! * w001 + data[i101]! * w101 + data[i011]! * w011 + data[i111]! * w111,
    data[i000 + 1]! * w000 + data[i100 + 1]! * w100 + data[i010 + 1]! * w010 + data[i110 + 1]! * w110 + data[i001 + 1]! * w001 + data[i101 + 1]! * w101 + data[i011 + 1]! * w011 + data[i111 + 1]! * w111,
    data[i000 + 2]! * w000 + data[i100 + 2]! * w100 + data[i010 + 2]! * w010 + data[i110 + 2]! * w110 + data[i001 + 2]! * w001 + data[i101 + 2]! * w101 + data[i011 + 2]! * w011 + data[i111 + 2]! * w111,
  ];
}

export function cubeText(lut: LutData): string {
  const lines: string[] = [];
  if (lut.title) {
    const safeTitle = lut.title.replace(/[\r\n]+/g, ' ').replace(/"/g, "'").trim();
    if (safeTitle) lines.push(`TITLE "${safeTitle}"`);
  }
  lines.push(`LUT_3D_SIZE ${lut.size}`);
  if (lut.domainMin.some((v) => v !== 0) || lut.domainMax.some((v) => v !== 1)) {
    lines.push(`DOMAIN_MIN ${lut.domainMin.join(' ')}`, `DOMAIN_MAX ${lut.domainMax.join(' ')}`);
  }
  for (let i = 0; i < lut.data.length; i += 3) lines.push(`${fixed(lut.data[i]!)} ${fixed(lut.data[i + 1]!)} ${fixed(lut.data[i + 2]!)}`);
  return `${lines.join('\n')}\n`;
}

const fixed = (value: number) => value.toFixed(6);
