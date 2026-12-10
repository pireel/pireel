import { useEffect, useState } from 'react';
import { studioProviders, type ComputerFont, type SavedFont } from '@pireel/studio-engine/providers';
import { registerUserFonts, subscribeUserFonts, userFontFontId, type UserFont } from '@pireel/studio-engine/font-library';
import { collectionFace, fontFileFormat, preferredFace, readFontFile, scriptsCovered } from '@pireel/studio-engine/font-file';
import type { FontScript, FontSearchHit } from '@pireel/studio-engine/google-fonts';
import { displayTextLocalFontFamily } from '@pireel/studio-engine/display-text-presets';

let saved: SavedFont[] = [];
let loading: Promise<SavedFont[]> | null = null;
let loaded = false;

const toUserFont = (font: SavedFont): UserFont => ({ id: font.id, label: font.label, family: font.family, scripts: font.scripts, weights: font.weights, italic: font.italic });

function keep(fonts: SavedFont[]): void {
  saved = fonts;
  registerUserFonts(fonts.map(toUserFont));
}

export function savedUserFonts(): SavedFont[] {
  return saved;
}

export function refreshUserFonts(force = false): Promise<SavedFont[]> {
  const library = studioProviders().fonts;
  if (!library || (loaded && !force)) return Promise.resolve(saved);
  loading ??= library.list().then((fonts) => { loaded = true; keep(fonts); return fonts; }).catch(() => saved).finally(() => { loading = null; });
  return loading;
}

export function useUserFonts(): SavedFont[] {
  const [fonts, setFonts] = useState(saved);
  useEffect(() => {
    const off = subscribeUserFonts(() => setFonts(saved));
    void refreshUserFonts();
    return off;
  }, []);
  return fonts;
}

export function fontUploadsAvailable(): boolean {
  return !!studioProviders().fonts;
}

export class FontUploadError extends Error {
  constructor(readonly code: 'not_a_font' | 'too_large' | 'unavailable' | 'failed') {
    super(code);
    this.name = 'FontUploadError';
  }
}

const MAX_BYTES = 50 * 1024 * 1024;
const PREVIEW_HEIGHT = 48;

async function faceFromCollection(bytes: Uint8Array, postscriptName?: string): Promise<Uint8Array> {
  if (fontFileFormat(bytes) !== 'ttc') return bytes;
  const info = await readFontFile(bytes);
  const named = postscriptName ? info.faces.findIndex((face) => face.postscriptName === postscriptName) : -1;
  return collectionFace(bytes, named >= 0 ? named : preferredFace(info.faces));
}

function probedScripts(family: string): FontScript[] {
  if (typeof document === 'undefined') return [];
  const canvas = document.createElement('canvas');
  canvas.width = 40;
  canvas.height = 40;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return [];
  const pixels = (char: string, stack: string) => {
    context.clearRect(0, 0, 40, 40);
    context.font = `32px ${stack}`;
    context.fillText(char, 2, 32);
    return context.getImageData(0, 0, 40, 40).data;
  };
  return scriptsCovered((codePoint) => {
    const char = String.fromCodePoint(codePoint);
    const own = pixels(char, `"${family}", sans-serif`);
    const fallback = pixels(char, 'sans-serif');
    for (let index = 3; index < own.length; index += 4) if (own[index] !== fallback[index]) return true;
    return false;
  });
}

function previewOf(family: string, label: string): string | undefined {
  if (typeof document === 'undefined') return undefined;
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) return undefined;
  const font = `${Math.round(PREVIEW_HEIGHT * 0.72)}px "${family}"`;
  context.font = font;
  const width = Math.min(480, Math.max(16, Math.ceil(context.measureText(label).width) + 4));
  canvas.width = width;
  canvas.height = PREVIEW_HEIGHT;
  context.font = font;
  context.fillStyle = '#fff';
  context.textBaseline = 'middle';
  context.fillText(label, 2, PREVIEW_HEIGHT / 2);
  const url = canvas.toDataURL('image/png');
  return url.length < 48 * 1024 ? url : undefined;
}

async function describeInPage(bytes: Uint8Array, fileName: string): Promise<{ label?: string; scripts?: FontScript[]; preview?: string }> {
  if (typeof FontFace === 'undefined' || typeof document === 'undefined') return {};
  const family = `pf-probe-${Math.random().toString(36).slice(2)}`;
  const face = new FontFace(family, bytes as BufferSource);
  try {
    await face.load();
  } catch {
    throw new FontUploadError('not_a_font');
  }
  document.fonts.add(face);
  try {
    let label: string | undefined;
    try {
      const info = await readFontFile(bytes);
      const first = info.faces[0]!;
      label = first.localizedFamily ?? first.family;
    } catch {
      label = fileName.replace(/\.[A-Za-z0-9]{2,5}$/, '');
    }
    return { label, scripts: probedScripts(family), preview: previewOf(family, label || fileName) };
  } finally {
    document.fonts.delete(face);
  }
}

export async function uploadUserFont(file: { bytes: Uint8Array; fileName: string; postscriptName?: string; origin?: 'upload' | 'computer' }): Promise<SavedFont> {
  const library = studioProviders().fonts;
  if (!library) throw new FontUploadError('unavailable');
  if (!fontFileFormat(file.bytes)) throw new FontUploadError('not_a_font');
  const bytes = await faceFromCollection(file.bytes, file.postscriptName).catch(() => { throw new FontUploadError('not_a_font'); });
  if (bytes.byteLength > MAX_BYTES) throw new FontUploadError('too_large');
  const described = await describeInPage(bytes, file.fileName);
  try {
    const font = await library.upload({ bytes, fileName: file.fileName, ...described, ...(file.origin ? { origin: file.origin } : {}) });
    keep([font, ...saved.filter((known) => known.id !== font.id)]);
    return font;
  } catch (error) {
    if (error instanceof Error && /not_a_font|damaged_font|font_collection|unsupported_type/.test((error as { code?: string }).code ?? error.message)) throw new FontUploadError('not_a_font');
    if (error instanceof Error && /file_too_large/.test((error as { code?: string }).code ?? '')) throw new FontUploadError('too_large');
    throw new FontUploadError('failed');
  }
}

export async function removeUserFont(id: string): Promise<void> {
  const library = studioProviders().fonts;
  if (!library) return;
  await library.remove(id);
  keep(saved.filter((font) => font.id !== id));
}

let computer: ComputerFont[] | null = null;
let computerLoading: Promise<ComputerFont[]> | null = null;

export function loadComputerFonts(): Promise<ComputerFont[]> {
  const source = studioProviders().computerFonts;
  if (computer) return Promise.resolve(computer);
  computerLoading ??= source.list().then((fonts) => (computer = fonts)).catch(() => []).finally(() => { computerLoading = null; });
  return computerLoading;
}

export function useComputerFonts(): ComputerFont[] {
  const [fonts, setFonts] = useState<ComputerFont[]>(computer ?? []);
  useEffect(() => {
    let alive = true;
    void loadComputerFonts().then((list) => { if (alive) setFonts(list); });
    return () => { alive = false; };
  }, []);
  return fonts;
}

export async function computerFontHits(): Promise<FontSearchHit[]> {
  const fonts = await loadComputerFonts();
  const seen = new Set<string>();
  const hits: FontSearchHit[] = [];
  for (const font of fonts) {
    if (seen.has(font.family)) continue;
    seen.add(font.family);
    const weights = [...new Set(fonts.filter((other) => other.family === font.family).map((other) => other.weight))].sort((a, b) => a - b);
    hits.push({ id: `local:${encodeURIComponent(font.family)}`, family: font.family, label: font.localizedFamily ?? font.family, source: 'computer', scripts: font.scripts, weights });
  }
  return hits;
}

const adopted = new Map<string, Promise<string | null>>();

function computerFaceFor(family: string, fonts: readonly ComputerFont[]): ComputerFont | null {
  const faces = fonts.filter((font) => font.family === family || font.localizedFamily === family);
  if (!faces.length) return null;
  return [...faces].sort((a, b) => (a.italic ? 1000 : 0) + Math.abs(a.weight - 400) - ((b.italic ? 1000 : 0) + Math.abs(b.weight - 400)))[0]!;
}

export function adoptComputerFont(family: string): Promise<string | null> {
  const known = adopted.get(family);
  if (known) return known;
  const task = (async () => {
    if (!studioProviders().fonts) return null;
    const face = computerFaceFor(family, await loadComputerFonts());
    const file = face ? await studioProviders().computerFonts.read(face.token) : null;
    if (!file) return null;
    const font = await uploadUserFont({ ...file, origin: 'computer' });
    return userFontFontId(font.id);
  })().catch(() => null);
  adopted.set(family, task);
  void task.then((id) => { if (!id) adopted.delete(family); });
  return task;
}

export async function adoptComputerFontsIn<T>(input: T): Promise<T> {
  if (!studioProviders().fonts || !JSON.stringify(input ?? null).includes('"local:')) return input;
  const visit = async (value: unknown): Promise<unknown> => {
    if (typeof value === 'string') {
      const family = displayTextLocalFontFamily(value);
      return family ? (await adoptComputerFont(family)) ?? value : value;
    }
    if (Array.isArray(value)) return Promise.all(value.map(visit));
    if (value && typeof value === 'object') {
      const out: Record<string, unknown> = {};
      for (const [key, entry] of Object.entries(value)) out[key] = await visit(entry);
      return out;
    }
    return value;
  };
  return visit(input) as Promise<T>;
}
