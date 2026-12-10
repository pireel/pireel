import { GOOGLE_FONTS, type GoogleFontRow } from './google-fonts-catalog';

export type { GoogleFontRow } from './google-fonts-catalog';

export const GOOGLE_FONT_PREFIX = 'google:';

const BY_KEY = new Map(GOOGLE_FONTS.map((row) => [row.f.toLowerCase(), row]));

export function googleFontRowOf(value: unknown): GoogleFontRow | null {
  if (typeof value !== 'string' || !value.startsWith(GOOGLE_FONT_PREFIX)) return null;
  return BY_KEY.get(value.slice(GOOGLE_FONT_PREFIX.length).trim().toLowerCase()) ?? null;
}

export function googleFontFontId(row: GoogleFontRow): `google:${string}` {
  return `${GOOGLE_FONT_PREFIX}${row.f}`;
}

export function resolveGoogleFontReference(value: unknown): `google:${string}` | null {
  const row = googleFontRowOf(value);
  return row ? googleFontFontId(row) : null;
}

const GOOGLE_FONTS_ORIGIN = 'https://fonts.googleapis.com';
let googleFontsBase = GOOGLE_FONTS_ORIGIN;

export function setGoogleFontsBase(base: string): void {
  googleFontsBase = (base || GOOGLE_FONTS_ORIGIN).replace(/\/+$/, '');
}

export function googleFontsUrl(url: string): string {
  return googleFontsBase !== GOOGLE_FONTS_ORIGIN && url.startsWith(`${GOOGLE_FONTS_ORIGIN}/`) ? googleFontsBase + url.slice(GOOGLE_FONTS_ORIGIN.length) : url;
}

export function googleFontCssUrl(row: GoogleFontRow): string {
  const weights = row.v ? `${row.w[0]}..${row.w[row.w.length - 1]}` : row.w.join(';');
  return `${googleFontsBase}/css2?family=${encodeURIComponent(row.f).replace(/%20/g, '+')}:wght@${weights}&display=swap`;
}

export function googleFontFamilyCss(value: unknown): string | null {
  const row = googleFontRowOf(value);
  return row ? `"${row.f.replaceAll('"', '\\"')}"` : null;
}

export const SCRIPT_BIT = { latin: 1, 'zh-Hans': 2, 'zh-Hant': 4, ja: 8, ko: 16 } as const;
export type FontScript = keyof typeof SCRIPT_BIT;
export type FontCategory = GoogleFontRow['c'];

export interface FontSearchHit {
  id: string;
  family: string;
  label: string;
  source: 'library' | 'mine' | 'computer' | 'google';
  category?: FontCategory;
  scripts: FontScript[];
  weights?: number[];
  variable?: boolean;
  stylesheet?: string;
  cssFamily?: string;
}

export interface FontSearchOptions {
  script?: FontScript;
  category?: FontCategory;
  limit?: number;
}

function scriptsOf(bits: number): FontScript[] {
  return (Object.keys(SCRIPT_BIT) as FontScript[]).filter((key) => bits & SCRIPT_BIT[key]);
}

export function googleFontsForScripts(bits: number, query = '', limit = 24): GoogleFontRow[] {
  const needle = query.trim().toLowerCase();
  const out: GoogleFontRow[] = [];
  for (const row of GOOGLE_FONTS) {
    if (!(row.s & bits)) continue;
    if (needle && !row.f.toLowerCase().includes(needle)) continue;
    out.push(row);
    if (out.length >= limit) break;
  }
  return out;
}

export function searchGoogleFonts(query: string, options: FontSearchOptions = {}): FontSearchHit[] {
  const needle = query.trim().toLowerCase();
  const scriptBit = options.script ? SCRIPT_BIT[options.script] : 0;
  const limit = Math.min(Math.max(options.limit ?? 12, 1), 40);
  const hits: FontSearchHit[] = [];
  for (const row of GOOGLE_FONTS) {
    if (scriptBit && !(row.s & scriptBit)) continue;
    if (options.category && row.c !== options.category) continue;
    if (needle && !row.f.toLowerCase().includes(needle)) continue;
    hits.push({ id: googleFontFontId(row), family: row.f, label: row.f, source: 'google', category: row.c, scripts: scriptsOf(row.s), weights: row.w, ...(row.v ? { variable: true } : {}), stylesheet: googleFontCssUrl(row), cssFamily: row.f });
    if (hits.length >= limit) break;
  }
  return hits;
}
