import { deflateSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { collectionFace, fontFileFormat, FontFileError, preferredFace, readFontFile, scriptsCovered } from './font-file';

function u16(n: number) { return [(n >> 8) & 255, n & 255]; }
function u32(n: number) { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; }
const utf16 = (text: string) => [...text].flatMap((char) => u16(char.charCodeAt(0)));

function nameTable(names: Array<[number, number, string]>): number[] {
  const strings: number[] = [];
  const records: number[] = [];
  for (const [language, id, text] of names) {
    const bytes = utf16(text);
    records.push(...u16(3), ...u16(1), ...u16(language), ...u16(id), ...u16(bytes.length), ...u16(strings.length));
    strings.push(...bytes);
  }
  return [...u16(0), ...u16(names.length), ...u16(6 + records.length), ...records, ...strings];
}

function cmapTable(codePoints: number[]): number[] {
  const sorted = [...new Set(codePoints)].filter((cp) => cp <= 0xffff).sort((a, b) => a - b);
  const segs = [...sorted.map((cp) => [cp, cp]), [0xffff, 0xffff]];
  const n = segs.length;
  const sub = [
    ...u16(4), ...u16(16 + n * 8), ...u16(0), ...u16(n * 2), ...u16(0), ...u16(0), ...u16(0),
    ...segs.flatMap(([, end]) => u16(end!)), ...u16(0),
    ...segs.flatMap(([start]) => u16(start!)),
    ...segs.flatMap(([start], index) => u16(index === n - 1 ? 1 : (index + 1 - start! + 0x10000) & 0xffff)),
    ...segs.flatMap(() => u16(0)),
  ];
  return [...u16(0), ...u16(1), ...u16(3), ...u16(1), ...u32(12), ...sub];
}

function os2Table(weight: number, italic: boolean): number[] {
  const out = new Array(78).fill(0);
  out.splice(4, 2, ...u16(weight));
  out.splice(62, 2, ...u16(italic ? 1 : 0));
  return out;
}

function fvarTable(min: number, max: number): number[] {
  return [...u16(1), ...u16(0), ...u16(16), ...u16(2), ...u16(1), ...u16(20), ...u16(0), ...u16(0),
    ...[...'wght'].map((c) => c.charCodeAt(0)), ...u32(min * 65536), ...u32(400 * 65536), ...u32(max * 65536), ...u16(0), ...u16(256)];
}

function sfnt(tables: Record<string, number[]>, version = 0x00010000): Uint8Array {
  const tags = Object.keys(tables).sort();
  const header = [...u32(version), ...u16(tags.length), ...u16(0), ...u16(0), ...u16(0)];
  let offset = 12 + tags.length * 16;
  const records: number[] = [];
  const data: number[] = [];
  for (const tag of tags) {
    const body = tables[tag]!;
    records.push(...[...tag].map((c) => c.charCodeAt(0)), ...u32(0), ...u32(offset), ...u32(body.length));
    const padded = [...body, ...new Array((4 - (body.length % 4)) % 4).fill(0)];
    data.push(...padded);
    offset += padded.length;
  }
  return new Uint8Array([...header, ...records, ...data]);
}

function font(options: { family: string; zh?: string; sub?: string; weight?: number; italic?: boolean; text: string; vary?: [number, number] }): Uint8Array {
  const names: Array<[number, number, string]> = [[0x409, 1, options.family], [0x409, 2, options.sub ?? 'Regular'], [0x409, 4, `${options.family} ${options.sub ?? 'Regular'}`], [0x409, 6, options.family.replace(/\s/g, '')]];
  if (options.zh) names.push([0x804, 1, options.zh]);
  return sfnt({
    name: nameTable(names),
    'OS/2': os2Table(options.weight ?? 400, options.italic ?? false),
    cmap: cmapTable([...options.text].map((char) => char.codePointAt(0)!)),
    head: new Array(54).fill(0),
    ...(options.vary ? { fvar: fvarTable(...options.vary) } : {}),
  });
}

function collection(faces: Uint8Array[]): Uint8Array {
  const headerSize = 12 + faces.length * 4;
  const offsets: number[] = [];
  let cursor = headerSize;
  const shifted = faces.map((face) => {
    const copy = new Uint8Array(face);
    const view = new DataView(copy.buffer);
    const count = view.getUint16(4);
    for (let i = 0; i < count; i += 1) view.setUint32(12 + i * 16 + 8, view.getUint32(12 + i * 16 + 8) + cursor);
    offsets.push(cursor);
    cursor += copy.length;
    return copy;
  });
  const head = new Uint8Array([...[...'ttcf'].map((c) => c.charCodeAt(0)), ...u16(1), ...u16(0), ...u32(faces.length), ...offsets.flatMap(u32)]);
  const out = new Uint8Array(cursor);
  out.set(head, 0);
  shifted.forEach((face, index) => out.set(face, offsets[index]!));
  return out;
}

function woff(face: Uint8Array): Uint8Array {
  const view = new DataView(face.buffer, face.byteOffset);
  const count = view.getUint16(4);
  const entries: { tag: number[]; data: Uint8Array; length: number }[] = [];
  for (let i = 0; i < count; i += 1) {
    const rec = 12 + i * 16;
    const offset = view.getUint32(rec + 8);
    const length = view.getUint32(rec + 12);
    const raw = face.subarray(offset, offset + length);
    const packed = new Uint8Array(deflateSync(raw));
    entries.push({ tag: [...face.subarray(rec, rec + 4)], data: packed.length < raw.length ? packed : raw, length });
  }
  let offset = 44 + count * 20;
  const dir: number[] = [];
  const blobs: number[] = [];
  for (const entry of entries) {
    dir.push(...entry.tag, ...u32(offset), ...u32(entry.data.length), ...u32(entry.length), ...u32(0));
    const padded = [...entry.data, ...new Array((4 - (entry.data.length % 4)) % 4).fill(0)];
    blobs.push(...padded);
    offset += padded.length;
  }
  const header = [...[...'wOFF'].map((c) => c.charCodeAt(0)), ...u32(0x00010000), ...u32(offset), ...u16(count), ...u16(0), ...u32(face.length), ...new Array(24).fill(0)];
  return new Uint8Array([...header, ...dir, ...blobs]);
}

const LATIN = 'AaBbEeRrSsZz';
const HANS = '的一是国们这个说时会为来过发对';

describe('reading a font file', () => {
  it('reads names, weight, style and the writing systems a face covers', async () => {
    const info = await readFontFile(font({ family: 'Test Sans', zh: '测试黑体', sub: 'Bold', weight: 700, text: LATIN + HANS }));
    expect(info.format).toBe('ttf');
    expect(info.faces).toEqual([expect.objectContaining({ family: 'Test Sans', localizedFamily: '测试黑体', subfamily: 'Bold', weight: 700, italic: false, weights: null, scripts: ['latin', 'zh-Hans'] })]);
  });

  it('reads the weight range of a variable font and an italic flag', async () => {
    const [face] = (await readFontFile(font({ family: 'Vary', text: LATIN, vary: [100, 900], italic: true }))).faces;
    expect(face).toMatchObject({ weights: [100, 900], italic: true, scripts: ['latin'] });
  });

  it('reads WOFF, and every face of a collection, and cuts one face out as a standalone font', async () => {
    const regular = font({ family: 'Pair', text: LATIN, weight: 400 });
    const bold = font({ family: 'Pair', sub: 'Bold', text: LATIN + HANS, weight: 700 });
    expect((await readFontFile(woff(bold))).faces[0]).toMatchObject({ family: 'Pair', weight: 700, scripts: ['latin', 'zh-Hans'] });
    const ttc = collection([bold, regular]);
    expect(fontFileFormat(ttc)).toBe('ttc');
    const info = await readFontFile(ttc);
    expect(info.faces.map((face) => face.weight)).toEqual([700, 400]);
    expect(preferredFace(info.faces)).toBe(1);
    const alone = collectionFace(ttc, 0);
    expect(fontFileFormat(alone)).toBe('ttf');
    expect((await readFontFile(alone)).faces[0]).toMatchObject({ subfamily: 'Bold', scripts: ['latin', 'zh-Hans'] });
  });

  it('refuses what is not a font, a damaged one, and says WOFF2 needs the browser', async () => {
    await expect(readFontFile(new TextEncoder().encode('<html>not a font</html>'))).rejects.toMatchObject({ code: 'not_a_font' });
    const cut = font({ family: 'Cut', text: LATIN }).subarray(0, 40);
    await expect(readFontFile(cut)).rejects.toBeInstanceOf(FontFileError);
    await expect(readFontFile(new Uint8Array([...[...'wOF2'].map((c) => c.charCodeAt(0)), ...new Array(40).fill(0)]))).rejects.toMatchObject({ code: 'compressed_font' });
  });

  it('counts a script as covered only when nearly all its probe characters are there', () => {
    expect(scriptsCovered((cp) => cp < 0x80)).toEqual(['latin']);
    const some = new Set([...HANS.slice(0, 5)].map((char) => char.codePointAt(0)!));
    expect(scriptsCovered((cp) => some.has(cp))).toEqual([]);
  });
});
