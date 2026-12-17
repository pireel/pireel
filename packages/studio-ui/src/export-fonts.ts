import { studioProviders } from '@pireel/studio-engine/providers';

import { cjkPartnerId, fontStylesheetUrlFor, userFontIdOf, webFontIdOf } from '@pireel/studio-engine/font-library';
import { fontFileFormat } from '@pireel/studio-engine/font-file';
import { googleFontRowOf, googleFontsUrl } from '@pireel/studio-engine/google-fonts';

export interface FontFace {
  family: string;
  style: string;
  weight: string;
  ranges: [number, number][] | null;
  url: string;
}

export interface InlineFontRule {
  family: string;
  style: string;
  weight: string;
  ranges: [number, number][] | null;
  css: string;
}

export interface FontRequest {
  families: string[];
  weight: number;
  style: string;
  text: string;
}

export const FONT_CSS_URL =
  'https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400;500;700;900&family=Noto+Serif+SC:wght@700;900&family=IBM+Plex+Mono:wght@500;600&display=swap';

function parseRange(spec: string): [number, number] | null {
  const s = spec.trim().toUpperCase();
  const m = /^U\+([0-9A-F?]+)(?:-([0-9A-F]+))?$/.exec(s);
  if (!m) return null;
  if (m[1].includes('?')) {
    const lo = parseInt(m[1].replace(/\?/g, '0'), 16);
    const hi = parseInt(m[1].replace(/\?/g, 'F'), 16);
    return [lo, hi];
  }
  const lo = parseInt(m[1], 16);
  return [lo, m[2] ? parseInt(m[2], 16) : lo];
}

export function parseFontFaces(css: string, baseUrl?: string): FontFace[] {
  const faces: FontFace[] = [];
  for (const block of css.match(/@font-face\s*\{[^}]*\}/g) ?? []) {
    const family = /font-family:\s*['"]([^'"]+)['"]/.exec(block)?.[1];
    const rawUrl = /url\(\s*['"]?([^'")]+)['"]?\s*\)/.exec(/src:\s*([^;]+);/.exec(block)?.[1] ?? '')?.[1];
    const url = rawUrl && baseUrl ? new URL(rawUrl, baseUrl).toString() : rawUrl;
    if (!family || !url) continue;
    const style = /font-style:\s*([^;]+);/.exec(block)?.[1]?.trim() ?? 'normal';
    const weight = /font-weight:\s*([^;]+);/.exec(block)?.[1]?.trim() ?? '400';
    const rangeDecl = /unicode-range:\s*([^;]+);/.exec(block)?.[1];
    const ranges = rangeDecl
      ? (rangeDecl.split(',').map(parseRange).filter(Boolean) as [number, number][])
      : null;
    faces.push({ family, style, weight, ranges, url });
  }
  return faces;
}

export function fontWarmups(rules: readonly InlineFontRule[], text: string): { rules: InlineFontRule[]; markup: string }[] {
  const faces = new Map<string, InlineFontRule[]>();
  for (const rule of rules) {
    const key = `${rule.family}|${rule.style}|${rule.weight}`;
    const face = faces.get(key);
    if (face) face.push(rule);
    else faces.set(key, [rule]);
  }
  if (!faces.size) return [];
  const glyphs = [...new Set([...text.replace(/\s+/gu, '')])].join('').slice(0, 2_000);
  const sample = (glyphs + glyphs.toUpperCase() + glyphs.toLowerCase())
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return [...faces.values()].map((face) => {
    const { family, style, weight } = face[0]!;
    const range = /^(\d+)\s+(\d+)$/.exec(weight);
    const w = range ? Math.round((Number(range[1]) + Number(range[2])) / 2) : weight;
    return {
      rules: face,
      markup: `<div xmlns="http://www.w3.org/1999/xhtml" style="position:absolute;left:0;top:0;width:100%;font-size:24px;line-height:1;white-space:pre-wrap;word-break:break-all;opacity:0.01;"><span style="font-family:'${family.replaceAll("'", '')}';font-style:${style};font-weight:${w};">${sample}</span></div>`,
    };
  });
}

export function fontRulesCss(rules: readonly InlineFontRule[]): string {
  return rules.map((rule) => rule.css).join('\n');
}

const WEIGHT_NAMES: Record<string, number> = { normal: 400, bold: 700 };

function weightSpan(weight: string): [number, number] {
  const parts = weight.trim().split(/\s+/).map((part) => WEIGHT_NAMES[part] ?? Number(part));
  const low = Number.isFinite(parts[0]) ? parts[0]! : 400;
  const high = Number.isFinite(parts[1]) ? parts[1]! : low;
  return [Math.min(low, high), Math.max(low, high)];
}

export function matchedFontWeights(declared: readonly string[], wanted: number): string[] {
  const spans = [...new Set(declared)].map((weight) => ({ weight, span: weightSpan(weight) }));
  const covering = spans.filter(({ span }) => span[0] <= wanted && wanted <= span[1]);
  if (covering.length) return covering.map(({ weight }) => weight);
  const nearest = (side: 'lighter' | 'heavier', limit = Infinity) => {
    const pool = spans.filter(({ span }) => (side === 'lighter' ? span[1] < wanted : span[0] > wanted && span[0] <= limit));
    if (!pool.length) return [];
    const edge = side === 'lighter' ? Math.max(...pool.map(({ span }) => span[1])) : Math.min(...pool.map(({ span }) => span[0]));
    return pool.filter(({ span }) => (side === 'lighter' ? span[1] : span[0]) === edge).map(({ weight }) => weight);
  };
  const order = wanted < 400
    ? [nearest('lighter'), nearest('heavier')]
    : wanted > 500
      ? [nearest('heavier'), nearest('lighter')]
      : [nearest('heavier', 500), nearest('lighter'), nearest('heavier')];
  return order.find((found) => found.length) ?? [];
}

const SPACE = 0x20;
const STYLE_ORDER: Record<string, string[]> = {
  normal: ['normal', 'oblique', 'italic'],
  italic: ['italic', 'oblique', 'normal'],
  oblique: ['oblique', 'italic', 'normal'],
};
const styleKind = (style: string) => (/^italic/i.test(style.trim()) ? 'italic' : /^oblique/i.test(style.trim()) ? 'oblique' : 'normal');

interface PreparedFontFamily {
  byStyle: Map<string, InlineFontRule[]>;
  byStyleWeight: Map<string, InlineFontRule[]>;
}

interface PreparedFontIndex {
  families: Map<string, PreparedFontFamily>;
  order: Map<InlineFontRule, number>;
}

const fontRuleIndexes = new WeakMap<readonly InlineFontRule[], PreparedFontIndex>();
const familyNameCache = new Map<string, string[]>();
const MAX_FAMILY_NAME_CACHE = 256;

function preparedFontIndex(rules: readonly InlineFontRule[]): PreparedFontIndex {
  let index = fontRuleIndexes.get(rules);
  if (index) return index;
  const families = new Map<string, PreparedFontFamily>();
  const order = new Map<InlineFontRule, number>();
  for (let i = 0; i < rules.length; i += 1) {
    const rule = rules[i]!;
    order.set(rule, i);
    const key = rule.family.toLowerCase();
    let family = families.get(key);
    if (!family) {
      family = { byStyle: new Map(), byStyleWeight: new Map() };
      families.set(key, family);
    }
    const kind = styleKind(rule.style);
    const list = family.byStyle.get(kind);
    if (list) list.push(rule);
    else family.byStyle.set(kind, [rule]);
  }
  index = { families, order };
  fontRuleIndexes.set(rules, index);
  return index;
}

function matchedFamilyRules(family: PreparedFontFamily, style: string, weight: number): InlineFontRule[] {
  const kindKey = styleKind(style);
  const memoKey = `${kindKey}|${weight}`;
  const cached = family.byStyleWeight.get(memoKey);
  if (cached) return cached;
  const kinds = STYLE_ORDER[kindKey]!;
  const chosenKind = kinds.find((candidate) => family.byStyle.has(candidate));
  const styled = chosenKind ? family.byStyle.get(chosenKind)! : [];
  const weights = new Set(matchedFontWeights(styled.map((rule) => rule.weight), weight));
  const matched = styled.filter((rule) => weights.has(rule.weight));
  family.byStyleWeight.set(memoKey, matched);
  return matched;
}

export function fontRulesFor(rules: readonly InlineFontRule[], requests: readonly FontRequest[]): InlineFontRule[] {
  if (!rules.length || !requests.length) return [];
  const { families, order } = preparedFontIndex(rules);
  const needed = new Set<InlineFontRule>();
  for (let r = 0; r < requests.length; r += 1) {
    const request = requests[r]!;
    const glyphs = request.text.replace(/\s+/gu, '');
    if (!glyphs) continue;
    const points = new Set<number>([SPACE]);
    for (const char of glyphs + glyphs.toUpperCase() + glyphs.toLowerCase()) points.add(char.codePointAt(0)!);
    for (let f = 0; f < request.families.length; f += 1) {
      const family = families.get(request.families[f]!.toLowerCase());
      if (!family) continue;
      const candidates = matchedFamilyRules(family, request.style, request.weight);
      for (let c = 0; c < candidates.length; c += 1) {
        const rule = candidates[c]!;
        if (needed.has(rule)) continue;
        if (!rule.ranges) { needed.add(rule); continue; }
        for (const point of points) {
          let hit = false;
          for (let ri = 0; ri < rule.ranges.length; ri += 1) {
            const [low, high] = rule.ranges[ri]!;
            if (point >= low && point <= high) { hit = true; break; }
          }
          if (hit) { needed.add(rule); break; }
        }
      }
    }
  }
  if (!needed.size) return [];
  return [...needed].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
}

export function fontFamilyNames(value: string): string[] {
  const cached = familyNameCache.get(value);
  if (cached) return cached;
  const names: string[] = [];
  for (const match of value.matchAll(/\s*(?:"([^"]*)"|'([^']*)'|([^,]+))\s*(?:,|$)/g)) {
    const name = (match[1] ?? match[2] ?? match[3] ?? '').trim();
    if (name) names.push(name);
  }
  if (familyNameCache.size >= MAX_FAMILY_NAME_CACHE) familyNameCache.delete(familyNameCache.keys().next().value!);
  familyNameCache.set(value, names);
  return names;
}

export interface FontStyleRead {
  fontFamily: string;
  fontWeight: string;
  fontStyle: string;
  content?: string;
}

const SILENT_TAGS = /^(script|style|template|noscript)$/i;
const PRINTABLE_ASCII = Array.from({ length: 95 }, (_, index) => String.fromCharCode(32 + index)).join('');

export function fontRequestsIn(
  elements: readonly Element[],
  styleOf: (element: Element, pseudo?: string) => FontStyleRead,
  generated = false,
): FontRequest[] {
  const requests = new Map<string, FontRequest>();
  const ask = (style: FontStyleRead, text: string) => {
    if (!text.trim()) return;
    const weight = WEIGHT_NAMES[style.fontWeight] ?? (Number(style.fontWeight) || 400);
    const key = `${style.fontFamily}|${weight}|${style.fontStyle}`;
    const request = requests.get(key);
    if (request) request.text += text;
    else requests.set(key, { families: fontFamilyNames(style.fontFamily), weight, style: style.fontStyle, text });
  };
  const visit = (element: Element) => {
    if (SILENT_TAGS.test(element.tagName)) return;
    let own = '';
    const children = element.childNodes;
    for (let i = 0; i < children.length; i += 1) {
      const child = children[i]!;
      if (child.nodeType === 3) own += child.nodeValue ?? '';
      else if (child.nodeType === 1) visit(child as Element);
    }
    if (own.trim()) ask(styleOf(element), own);
    if (!generated) return;
    for (const pseudo of ['::before', '::after']) {
      const style = styleOf(element, pseudo);
      const content = style.content ?? '';
      if (!content || content === 'none' || content === 'normal') continue;
      const quoted = [...content.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'/g)].map((match) => match[1] ?? match[2] ?? '').join('');
      ask(style, /\b(?:counters?|attr)\(/.test(content) ? quoted + PRINTABLE_ASCII : quoted);
    }
  };
  for (const element of elements) visit(element);
  return [...requests.values()];
}

export function documentGeneratesText(document: Document): boolean {
  const inRules = (rules: CSSRuleList): boolean => {
    for (const rule of Array.from(rules)) {
      const style = (rule as CSSStyleRule).style as CSSStyleDeclaration | undefined;
      const selector = (rule as CSSStyleRule).selectorText as string | undefined;
      if (style && selector && /:(?:before|after)\b/.test(selector)) {
        const content = style.getPropertyValue('content').trim();
        if (/["'][^"']|\b(?:counters?|attr)\(/.test(content)) return true;
      }
      const nested = (rule as CSSGroupingRule).cssRules as CSSRuleList | undefined;
      if (nested?.length && inRules(nested)) return true;
    }
    return false;
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      if (inRules(sheet.cssRules)) return true;
    } catch {
    }
  }
  return false;
}

function toBase64(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return btoa(bin);
}

async function buildInlineLocalFonts(
  families: string[],
  log: (m: string) => void,
): Promise<InlineFontRule[]> {
  for (const family of new Set(families.map((family) => family.trim()).filter(Boolean))) log(`local font unavailable for export: ${family}`);
  return [];
}

async function fetchFontOnce(url: string): Promise<Response | null> {
  if (/^https?:/.test(url)) {
    try {
      const r = await fetch(studioProviders().mediaProxyUrl?.(url) ?? url);
      if (r.ok) return r;
    } catch {
    }
  }
  try {
    const r = await fetch(url);
    if (r.ok) return r;
  } catch {
  }
  return null;
}

async function fetchFont(url: string, attempts = 3): Promise<Response | null> {
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    const res = await fetchFontOnce(url);
    if (res) return res;
    if (attempt < attempts) await new Promise((resolve) => setTimeout(resolve, 300 * attempt));
  }
  return null;
}

const rangeDecl = (f: FontFace) => (f.ranges
  ? `unicode-range:${f.ranges.map(([a, b]) => (a === b ? `U+${a.toString(16)}` : `U+${a.toString(16)}-${b.toString(16)}`)).join(',')};`
  : '');

const inlineRule = (f: FontFace, css: string): InlineFontRule => ({ family: f.family, style: f.style, weight: f.weight, ranges: f.ranges, css });

const FONT_SOURCE: Record<string, [string, string]> = {
  woff2: ['font/woff2', 'woff2'],
  woff: ['font/woff', 'woff'],
  ttf: ['font/ttf', 'truetype'],
  otf: ['font/otf', 'opentype'],
};

export function embeddedFontSource(bytes: ArrayBuffer): string {
  const [mime, format] = FONT_SOURCE[fontFileFormat(new Uint8Array(bytes, 0, Math.min(bytes.byteLength, 16))) ?? 'woff2'] ?? FONT_SOURCE.woff2!;
  return `url(data:${mime};base64,${toBase64(bytes)}) format('${format}')`;
}

const MAX_FONT_CSS_CACHE = 32;
const MAX_FONT_SOURCE_CACHE = 128;
const MAX_FONT_SOURCE_CHARS = 32 * 1024 * 1024;
let cachedFetchRef: typeof globalThis.fetch | undefined;
const fontCssCache = new Map<string, string>();
const fontCssInflight = new Map<string, Promise<string | null>>();
const fontSourceCache = new Map<string, string>();
const fontSourceInflight = new Map<string, Promise<string | null>>();
let fontSourceChars = 0;

export function clearInlineFontCache(): void {
  fontCssCache.clear();
  fontCssInflight.clear();
  fontSourceCache.clear();
  fontSourceInflight.clear();
  fontSourceChars = 0;
}

function syncFontCacheFetch(): void {
  if (globalThis.fetch !== cachedFetchRef) {
    clearInlineFontCache();
    cachedFetchRef = globalThis.fetch;
  }
}

function loadFontCss(url: string): Promise<string | null> {
  syncFontCacheFetch();
  const hit = fontCssCache.get(url);
  if (hit !== undefined) {
    fontCssCache.delete(url);
    fontCssCache.set(url, hit);
    return Promise.resolve(hit);
  }
  const pending = fontCssInflight.get(url);
  if (pending) return pending;
  const fetchRef = cachedFetchRef;
  const work = fetchFont(url)
    .then((response) => (response ? response.text() : null))
    .catch(() => null)
    .then((text) => {
      fontCssInflight.delete(url);
      if (text !== null && cachedFetchRef === fetchRef) {
        fontCssCache.set(url, text);
        while (fontCssCache.size > MAX_FONT_CSS_CACHE) fontCssCache.delete(fontCssCache.keys().next().value!);
      }
      return text;
    });
  fontCssInflight.set(url, work);
  return work;
}

function loadEmbeddedFontSource(url: string, detectFormat: boolean): Promise<string | null> {
  syncFontCacheFetch();
  const cacheKey = `${detectFormat ? 'd' : 'w'}:${url}`;
  const hit = fontSourceCache.get(cacheKey);
  if (hit !== undefined) {
    fontSourceCache.delete(cacheKey);
    fontSourceCache.set(cacheKey, hit);
    return Promise.resolve(hit);
  }
  const pending = fontSourceInflight.get(cacheKey);
  if (pending) return pending;
  const fetchRef = cachedFetchRef;
  const work = fetchFont(url)
    .then((response) => response?.arrayBuffer() ?? null)
    .catch(() => null)
    .then((buf) => {
      fontSourceInflight.delete(cacheKey);
      if (!buf) return null;
      const src = detectFormat
        ? embeddedFontSource(buf)
        : `url(data:font/woff2;base64,${toBase64(buf)}) format('woff2')`;
      if (cachedFetchRef === fetchRef && src.length <= MAX_FONT_SOURCE_CHARS) {
        fontSourceCache.set(cacheKey, src);
        fontSourceChars += src.length;
        while (fontSourceCache.size > MAX_FONT_SOURCE_CACHE || fontSourceChars > MAX_FONT_SOURCE_CHARS) {
          const oldest = fontSourceCache.keys().next().value!;
          fontSourceChars -= fontSourceCache.get(oldest)?.length ?? 0;
          fontSourceCache.delete(oldest);
        }
      }
      return src;
    });
  fontSourceInflight.set(cacheKey, work);
  return work;
}

async function buildInlineWebFonts(
  webFontIds: string[],
  used: Set<number>,
  log: (m: string) => void,
): Promise<InlineFontRule[]> {
  const ids = [...new Set(webFontIds.filter((id) => webFontIdOf(id) !== null || googleFontRowOf(id) !== null || userFontIdOf(id) !== null))];
  if (!ids.length) return [];
  const parts = await Promise.all(ids.map(async (id) => {
    const cssUrl = fontStylesheetUrlFor(id);
    const cssText = cssUrl ? await loadFontCss(cssUrl) : null;
    if (cssUrl === null || cssText === null) {
      log(`web font css unavailable for export: ${id}`);
      return [];
    }
    const faces = parseFontFaces(cssText, cssUrl);
    const kept = faces.filter((f) => !f.ranges || f.ranges.some(([lo, hi]) => { for (const cp of used) if (cp >= lo && cp <= hi) return true; return false; }));
    const rules = await Promise.all(kept.map(async (f) => {
      const src = await loadEmbeddedFontSource(f.url, true);
      if (!src) {
        log(`web font chunk FAILED (glyphs in it fall back): ${id} ${f.url.split('/').pop()}`);
        return null;
      }
      return inlineRule(f, `@font-face{font-family:"${f.family}";font-style:${f.style};font-weight:${f.weight};src:${src};${rangeDecl(f)}}`);
    }));
    const embedded = rules.filter((rule): rule is InlineFontRule => rule !== null);
    log(`web font embedded: ${id} · ${embedded.length} of ${faces.length} chunks`);
    return embedded;
  }));
  return parts.flat();
}

export async function buildInlineFonts(
  usedText: string,
  log: (m: string) => void = () => {},
  localFamilies: string[] = [],
  webFontIds: string[] = [],
  options: {
    exactSubset?: boolean;
  } = {},
): Promise<InlineFontRule[]> {
  const t0 = performance.now();
  const glyphText = usedText.replace(/\s+/gu, '');
  if (!glyphText) {
    log('font inlining skipped: no visible glyphs');
    return [];
  }
  const usedCodePoints = new Set<number>();
  for (const ch of glyphText) usedCodePoints.add(ch.codePointAt(0)!);
  const partnerNeeded = localFamilies.length > 0 || webFontIds.some((id) => googleFontRowOf(id) !== null || userFontIdOf(id) !== null);
  const webIds = partnerNeeded ? [...webFontIds, `web:${cjkPartnerId()}`] : webFontIds;
  const [localRules, webRules] = await Promise.all([
    buildInlineLocalFonts(localFamilies, log),
    buildInlineWebFonts(webIds, usedCodePoints, log),
  ]);
  const uniq = [...new Set([...(glyphText + glyphText.toUpperCase() + glyphText.toLowerCase())])].join('');
  let cssText: string | null = null;
  if (options.exactSubset !== false && uniq.length > 0 && uniq.length <= 600) {
    cssText = await loadFontCss(googleFontsUrl(`${FONT_CSS_URL}&text=${encodeURIComponent(uniq)}`));
    if (cssText !== null) log(`font exact subset: ${uniq.length} chars`);
  }
  if (cssText === null) cssText = await loadFontCss(googleFontsUrl(FONT_CSS_URL));
  if (cssText === null) {
    log('font CSS fetch failed — falling back to system fonts (no inlining)');
    return [...webRules, ...localRules];
  }
  const faces = parseFontFaces(cssText);

  const hit = (f: FontFace) =>
    !f.ranges || f.ranges.some(([lo, hi]) => { for (const cp of usedCodePoints) if (cp >= lo && cp <= hi) return true; return false; });

  const kept = faces.filter(hit);
  log(`font subset: ${kept.length} of ${faces.length} @font-face rules kept`);

  const parts = await Promise.all(
    kept.map(async (f) => {
      const src = await loadEmbeddedFontSource(f.url, false);
      if (!src) return null;
      return inlineRule(f, `@font-face{font-family:'${f.family}';font-style:${f.style};font-weight:${f.weight};src:${src};${rangeDecl(f)}}`);
    }),
  );
  const rules = [...parts.filter((rule): rule is InlineFontRule => rule !== null), ...webRules, ...localRules];
  const size = rules.reduce((sum, rule) => sum + rule.css.length, 0);
  log(`font inlining done: ${(size / 1024 / 1024).toFixed(2)}MB css · ${((performance.now() - t0) / 1000).toFixed(2)}s`);
  return rules;
}
