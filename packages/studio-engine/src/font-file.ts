import type { FontScript } from './google-fonts';

export type FontFileFormat = 'ttf' | 'otf' | 'ttc' | 'woff' | 'woff2';

export interface FontFaceInfo {
  family: string;
  localizedFamily: string | null;
  subfamily: string;
  fullName: string;
  postscriptName: string;
  weight: number;
  weights: [number, number] | null;
  italic: boolean;
  scripts: FontScript[];
}

export interface FontFileInfo {
  format: FontFileFormat;
  faces: FontFaceInfo[];
}

export class FontFileError extends Error {
  constructor(readonly code: 'not_a_font' | 'damaged_font' | 'compressed_font') {
    super(code);
    this.name = 'FontFileError';
  }
}

const TAG = (bytes: Uint8Array, at: number) => String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!);

export function fontFileFormat(bytes: Uint8Array): FontFileFormat | null {
  if (bytes.length < 12) return null;
  const tag = TAG(bytes, 0);
  if (tag === 'ttcf') return 'ttc';
  if (tag === 'wOFF') return 'woff';
  if (tag === 'wOF2') return 'woff2';
  if (tag === 'OTTO') return 'otf';
  if (tag === 'true' || (bytes[0] === 0 && bytes[1] === 1 && bytes[2] === 0 && bytes[3] === 0)) return 'ttf';
  return null;
}

interface TableRef { tag: string; offset: number; length: number; compLength: number }

class Reader {
  readonly view: DataView;
  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  u16(at: number): number { this.check(at, 2); return this.view.getUint16(at); }
  i16(at: number): number { this.check(at, 2); return this.view.getInt16(at); }
  u32(at: number): number { this.check(at, 4); return this.view.getUint32(at); }
  i32(at: number): number { this.check(at, 4); return this.view.getInt32(at); }
  private check(at: number, size: number) {
    if (at < 0 || at + size > this.bytes.length) throw new FontFileError('damaged_font');
  }
}

function sfntTables(r: Reader, at: number): TableRef[] {
  const count = r.u16(at + 4);
  if (count === 0 || count > 512) throw new FontFileError('damaged_font');
  const tables: TableRef[] = [];
  for (let i = 0; i < count; i += 1) {
    const rec = at + 12 + i * 16;
    const length = r.u32(rec + 12);
    tables.push({ tag: TAG(r.bytes, rec), offset: r.u32(rec + 8), length, compLength: length });
  }
  return tables;
}

function woffTables(r: Reader): TableRef[] {
  const count = r.u16(12);
  if (count === 0 || count > 512) throw new FontFileError('damaged_font');
  const tables: TableRef[] = [];
  for (let i = 0; i < count; i += 1) {
    const rec = 44 + i * 20;
    tables.push({ tag: TAG(r.bytes, rec), offset: r.u32(rec + 4), compLength: r.u32(rec + 8), length: r.u32(rec + 12) });
  }
  return tables;
}

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

type TableSource = (tag: string) => Promise<Reader | null>;

function tableSource(r: Reader, tables: TableRef[], woff: boolean): TableSource {
  const cache = new Map<string, Promise<Reader | null>>();
  return (tag) => {
    const known = cache.get(tag);
    if (known) return known;
    const ref = tables.find((table) => table.tag === tag);
    const load = (async () => {
      if (!ref) return null;
      const size = woff ? ref.compLength : ref.length;
      if (ref.offset + size > r.bytes.length) throw new FontFileError('damaged_font');
      const raw = r.bytes.subarray(ref.offset, ref.offset + size);
      if (!woff || ref.compLength >= ref.length) return new Reader(raw);
      try {
        return new Reader(await inflate(raw));
      } catch {
        throw new FontFileError('damaged_font');
      }
    })();
    cache.set(tag, load);
    return load;
  };
}

const ZH_LANGS = new Set([0x0804, 0x1004, 0x0404, 0x0c04, 0x1404]);

function utf16(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i + 1 < bytes.length; i += 2) out += String.fromCharCode((bytes[i]! << 8) | bytes[i + 1]!);
  return out;
}

function macRoman(bytes: Uint8Array): string {
  let out = '';
  for (const byte of bytes) out += byte < 0x80 ? String.fromCharCode(byte) : '';
  return out;
}

const clean = (value: string) => [...value].filter((char) => char.charCodeAt(0) > 31 && char.charCodeAt(0) !== 127).join('').trim();

function readNames(name: Reader): { get(id: number): string; localized(id: number): string | null } {
  const count = name.u16(2);
  const base = name.u16(4);
  const english = new Map<number, string>();
  const anyLang = new Map<number, string>();
  const chinese = new Map<number, string>();
  for (let i = 0; i < count; i += 1) {
    const rec = 6 + i * 12;
    const platform = name.u16(rec);
    const encoding = name.u16(rec + 2);
    const language = name.u16(rec + 4);
    const id = name.u16(rec + 6);
    const length = name.u16(rec + 8);
    const offset = name.u16(rec + 10);
    const start = base + offset;
    if (start + length > name.bytes.length) continue;
    const raw = name.bytes.subarray(start, start + length);
    const windows = platform === 3 && (encoding === 1 || encoding === 10 || encoding === 0);
    const unicode = platform === 0;
    const text = clean(windows || unicode ? utf16(raw) : platform === 1 && encoding === 0 ? macRoman(raw) : '');
    if (!text) continue;
    if ((windows && language === 0x0409) || (platform === 1 && language === 0)) {
      if (!english.has(id)) english.set(id, text);
    } else if (windows && ZH_LANGS.has(language)) {
      if (!chinese.has(id) || language === 0x0804) chinese.set(id, text);
    }
    if (!anyLang.has(id)) anyLang.set(id, text);
  }
  return {
    get: (id) => english.get(id) ?? anyLang.get(id) ?? '',
    localized: (id) => chinese.get(id) ?? null,
  };
}

type Cmap = (codePoint: number) => boolean;

function cmapLookup(cmap: Reader): Cmap {
  const count = cmap.u16(2);
  const subtables: { platform: number; encoding: number; offset: number; format: number }[] = [];
  for (let i = 0; i < count; i += 1) {
    const rec = 4 + i * 8;
    const offset = cmap.u32(rec + 4);
    subtables.push({ platform: cmap.u16(rec), encoding: cmap.u16(rec + 2), offset, format: cmap.u16(offset) });
  }
  const pick = subtables.find((s) => s.format === 12 && (s.platform === 3 || s.platform === 0))
    ?? subtables.find((s) => s.format === 4 && ((s.platform === 3 && (s.encoding === 1 || s.encoding === 0)) || s.platform === 0));
  if (!pick) return () => false;
  const at = pick.offset;
  if (pick.format === 12) {
    const groups = cmap.u32(at + 12);
    const list: [number, number][] = [];
    for (let i = 0; i < Math.min(groups, 200_000); i += 1) list.push([cmap.u32(at + 16 + i * 12), cmap.u32(at + 20 + i * 12)]);
    return (cp) => {
      let lo = 0;
      let hi = list.length - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1;
        const [start, end] = list[mid]!;
        if (cp < start) hi = mid - 1;
        else if (cp > end) lo = mid + 1;
        else return true;
      }
      return false;
    };
  }
  const segX2 = cmap.u16(at + 6);
  const segs = segX2 / 2;
  const ends = at + 14;
  const starts = ends + segX2 + 2;
  const deltas = starts + segX2;
  const rangeOffsets = deltas + segX2;
  return (cp) => {
    if (cp > 0xffff) return false;
    for (let i = 0; i < segs; i += 1) {
      const end = cmap.u16(ends + i * 2);
      if (cp > end) continue;
      const start = cmap.u16(starts + i * 2);
      if (cp < start) return false;
      const rangeOffset = cmap.u16(rangeOffsets + i * 2);
      if (rangeOffset === 0) return ((cp + cmap.i16(deltas + i * 2)) & 0xffff) !== 0;
      const glyphAt = rangeOffsets + i * 2 + rangeOffset + (cp - start) * 2;
      if (glyphAt + 2 > cmap.bytes.length) return false;
      return cmap.u16(glyphAt) !== 0;
    }
    return false;
  };
}

const SCRIPT_PROBES: Record<FontScript, string> = {
  latin: 'AaBbEeRrSsZz',
  'zh-Hans': '的一是国们这个说时会为来过发对',
  'zh-Hant': '這們說時會為來過發對國個',
  ja: 'あいうえおアイウエオ',
  ko: '한국어가나다라마',
};

export function scriptsCovered(covers: (codePoint: number) => boolean): FontScript[] {
  return (Object.keys(SCRIPT_PROBES) as FontScript[]).filter((script) => {
    const probe = [...SCRIPT_PROBES[script]];
    return probe.filter((char) => covers(char.codePointAt(0)!)).length >= Math.ceil(probe.length * 0.9);
  });
}

async function faceInfo(tables: TableSource): Promise<FontFaceInfo> {
  const nameTable = await tables('name');
  if (!nameTable) throw new FontFileError('damaged_font');
  const names = readNames(nameTable);
  const family = names.get(16) || names.get(1);
  if (!family) throw new FontFileError('damaged_font');
  const subfamily = names.get(17) || names.get(2) || 'Regular';
  const localizedFamily = names.localized(16) ?? names.localized(1);
  const os2 = await tables('OS/2');
  const head = await tables('head');
  const weight = os2 ? Math.min(1000, Math.max(1, os2.u16(4))) : /bold/i.test(subfamily) ? 700 : 400;
  const italic = os2 ? (os2.u16(62) & 1) === 1 : head ? (head.u16(44) & 2) === 2 : /italic|oblique/i.test(subfamily);
  let weights: [number, number] | null = null;
  const fvar = await tables('fvar');
  if (fvar) {
    const axesAt = fvar.u16(4);
    const axisCount = fvar.u16(8);
    const axisSize = fvar.u16(10);
    for (let i = 0; i < axisCount; i += 1) {
      const axis = axesAt + i * axisSize;
      if (TAG(fvar.bytes, axis) !== 'wght') continue;
      weights = [Math.round(fvar.i32(axis + 4) / 65536), Math.round(fvar.i32(axis + 12) / 65536)];
    }
  }
  const cmap = await tables('cmap');
  const scripts = cmap ? scriptsCovered(cmapLookup(cmap)) : [];
  return {
    family,
    localizedFamily: localizedFamily && localizedFamily !== family ? localizedFamily : null,
    subfamily,
    fullName: names.get(4) || `${family} ${subfamily}`,
    postscriptName: names.get(6),
    weight,
    weights,
    italic,
    scripts,
  };
}

export async function readFontFile(bytes: Uint8Array): Promise<FontFileInfo> {
  const format = fontFileFormat(bytes);
  if (!format) throw new FontFileError('not_a_font');
  if (format === 'woff2') throw new FontFileError('compressed_font');
  const r = new Reader(bytes);
  if (format === 'woff') return { format, faces: [await faceInfo(tableSource(r, woffTables(r), true))] };
  if (format === 'ttc') {
    const count = r.u32(8);
    if (count === 0 || count > 256) throw new FontFileError('damaged_font');
    const faces: FontFaceInfo[] = [];
    for (let i = 0; i < count; i += 1) faces.push(await faceInfo(tableSource(r, sfntTables(r, r.u32(12 + i * 4)), false)));
    return { format, faces };
  }
  return { format, faces: [await faceInfo(tableSource(r, sfntTables(r, 0), false))] };
}

export function collectionFace(bytes: Uint8Array, index: number): Uint8Array {
  if (fontFileFormat(bytes) !== 'ttc') throw new FontFileError('not_a_font');
  const r = new Reader(bytes);
  const count = r.u32(8);
  if (index < 0 || index >= count) throw new FontFileError('damaged_font');
  const at = r.u32(12 + index * 4);
  const tables = sfntTables(r, at);
  const headerSize = 12 + tables.length * 16;
  let size = headerSize;
  for (const table of tables) size += (table.length + 3) & ~3;
  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  out.set(bytes.subarray(at, at + 12), 0);
  let cursor = headerSize;
  tables.forEach((table, i) => {
    if (table.offset + table.length > bytes.length) throw new FontFileError('damaged_font');
    const rec = 12 + i * 16;
    out.set(bytes.subarray(at + 12 + i * 16, at + 12 + i * 16 + 8), rec);
    view.setUint32(rec + 8, cursor);
    view.setUint32(rec + 12, table.length);
    out.set(bytes.subarray(table.offset, table.offset + table.length), cursor);
    cursor += (table.length + 3) & ~3;
  });
  return out;
}

export function preferredFace(faces: readonly FontFaceInfo[]): number {
  let best = 0;
  let bestScore = Infinity;
  faces.forEach((face, index) => {
    const score = (face.italic ? 1000 : 0) + Math.abs(face.weight - 400) + (face.localizedFamily ? 0 : 1);
    if (score < bestScore) {
      bestScore = score;
      best = index;
    }
  });
  return best;
}
