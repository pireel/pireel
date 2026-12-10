import { searchFonts, type FontSearchSources } from './font-library';
import type { FontCategory, FontScript, FontSearchHit } from './google-fonts';

const SCRIPTS = new Set<string>(['latin', 'zh-Hans', 'zh-Hant', 'ja', 'ko']);
const CATEGORIES = new Set<string>(['sans', 'serif', 'display', 'handwriting', 'mono']);

export interface FontSearchToolResult {
  ok: true;
  summary: string;
  data: { query: string; fonts: FontSearchHit[]; usageHint: string };
  [key: string]: unknown;
}

export function searchFontsTool(input: Record<string, unknown>, sources: FontSearchSources = {}): FontSearchToolResult {
  const query = typeof input.query === 'string' ? input.query.trim().slice(0, 120) : '';
  const script = typeof input.script === 'string' && SCRIPTS.has(input.script) ? (input.script as FontScript) : undefined;
  const category = typeof input.category === 'string' && CATEGORIES.has(input.category) ? (input.category as FontCategory) : undefined;
  const limit = typeof input.limit === 'number' && Number.isFinite(input.limit) ? Math.round(input.limit) : undefined;
  const fonts = searchFonts(query, { ...(script ? { script } : {}), ...(category ? { category } : {}), ...(limit ? { limit } : {}) }, sources);
  return {
    ok: true,
    summary: fonts.length ? `${fonts.length} fonts` : 'no font matched',
    data: {
      query,
      fonts,
      usageHint: 'Use the id verbatim as a font value (set_captions font, set_texts fontFamily, compose_component fontFamily, look and caption template fonts). source: mine = the creator\'s own uploaded fonts, library = built-in, computer = installed on this computer (it joins the creator\'s fonts when used, so the render matches everywhere), google = Google Fonts. scripts says which writing systems a face covers; a face without zh-Hans renders Chinese through the built-in partner face.',
    },
  };
}
