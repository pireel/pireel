
import { googleFontCssUrl, googleFontFontId, googleFontRowOf, googleFontsUrl, searchGoogleFonts, type FontCategory, type FontScript, type FontSearchHit, type FontSearchOptions, type GoogleFontRow } from './google-fonts';

export interface WebFont {
  id: string;
  family: string;
  label: { zh: string; en: string };
  category: FontCategory;
  license: 'OFL' | 'free-commercial';
  source: string;
  scripts: FontScript[];
  weights: number[];
  notice?: string;
  google?: true;
}

export const WEB_FONTS: readonly WebFont[] = [
  { id: 'smiley-sans', family: 'Smiley Sans', label: { zh: '得意黑', en: 'Smiley Sans' }, category: 'sans', license: 'OFL', source: 'atelier-anchor/smiley-sans', scripts: ['latin', 'zh-Hans', 'ja'], weights: [400] },
  { id: 'ximaiti', family: 'Ximaiti', label: { zh: '喜脉体', en: 'Ximaiti' }, category: 'display', license: 'free-commercial', source: '字制区喜脉体 (公益字体)', scripts: ['latin', 'zh-Hans'], weights: [400] },
  { id: 'zcool-kuaile', family: 'ZCOOL KuaiLe', label: { zh: '站酷快乐体', en: 'ZCOOL KuaiLe' }, category: 'display', license: 'OFL', source: 'google/fonts ofl/zcoolkuaile', scripts: ['latin', 'zh-Hans'], weights: [400], google: true },
  { id: 'zcool-xiaowei', family: 'ZCOOL XiaoWei', label: { zh: '站酷小薇 LOGO 体', en: 'ZCOOL XiaoWei' }, category: 'serif', license: 'OFL', source: 'google/fonts ofl/zcoolxiaowei', scripts: ['latin', 'zh-Hans'], weights: [400], google: true },
  { id: 'zcool-qingke-huangyou', family: 'ZCOOL QingKe HuangYou', label: { zh: '站酷庆科黄油体', en: 'ZCOOL QingKe HuangYou' }, category: 'display', license: 'OFL', source: 'google/fonts ofl/zcoolqingkehuangyou', scripts: ['latin', 'zh-Hans'], weights: [400], google: true },
  { id: 'lxgw-wenkai', family: 'LXGW WenKai', label: { zh: '霞鹜文楷', en: 'LXGW WenKai' }, category: 'handwriting', license: 'OFL', source: 'lxgw/LxgwWenKai', scripts: ['latin', 'zh-Hans', 'zh-Hant', 'ja', 'ko'], weights: [400] },
  { id: 'ma-shan-zheng', family: 'Ma Shan Zheng', label: { zh: '马善政毛笔楷书', en: 'Ma Shan Zheng' }, category: 'handwriting', license: 'OFL', source: 'google/fonts ofl/mashanzheng', scripts: ['latin', 'zh-Hans'], weights: [400], google: true },
  { id: 'zhi-mang-xing', family: 'Zhi Mang Xing', label: { zh: '志莽行书', en: 'Zhi Mang Xing' }, category: 'handwriting', license: 'OFL', source: 'google/fonts ofl/zhimangxing', scripts: ['latin', 'zh-Hans'], weights: [400], google: true },
  { id: 'long-cang', family: 'Long Cang', label: { zh: '龙藏体', en: 'Long Cang' }, category: 'handwriting', license: 'OFL', source: 'google/fonts ofl/longcang', scripts: ['latin', 'zh-Hans'], weights: [400], google: true },
  { id: 'liu-jian-mao-cao', family: 'Liu Jian Mao Cao', label: { zh: '刘建毛草', en: 'Liu Jian Mao Cao' }, category: 'handwriting', license: 'OFL', source: 'google/fonts ofl/liujianmaocao', scripts: ['latin', 'zh-Hans'], weights: [400], google: true },
  { id: 'douyin-sans', family: 'Douyin Sans', label: { zh: '抖音美好体', en: 'Douyin Sans' }, category: 'sans', license: 'OFL', source: 'bytedance/fonts DouyinSans', scripts: ['latin', 'zh-Hans', 'ja'], weights: [700] },
  { id: 'qingsong-handwriting-1', family: 'Qingsong Handwriting 1', label: { zh: '清松手写体1', en: 'Qingsong Handwriting 1' }, category: 'handwriting', license: 'OFL', source: 'jasonhandwriting/JasonHandwriting', scripts: ['latin', 'zh-Hans', 'zh-Hant'], weights: [400] },
  { id: 'xiangcui-zero-hei', family: 'Xiangcui Zero Hei', label: { zh: '香萃零度黑', en: 'Xiangcui Zero Hei' }, category: 'sans', license: 'OFL', source: 'Miiiller/Xiangcui-ZeroHei', scripts: ['latin', 'zh-Hans', 'zh-Hant', 'ja'], weights: [400] },
  { id: 'xiangcui-jixue-song', family: 'Xiangcui Jixue Song', label: { zh: '香萃积雪宋', en: 'Xiangcui Jixue Song' }, category: 'serif', license: 'OFL', source: 'Miiiller/Xiangcui-Jixuesong', scripts: ['latin', 'zh-Hans', 'ja'], weights: [400] },
  { id: 'huxiaobo-nanshen', family: 'Huxiaobo Nanshen Ti', label: { zh: '胡晓波男神体', en: 'Huxiaobo Nanshen Ti' }, category: 'sans', license: 'free-commercial', source: '胡晓波 (作者声明永久免费商用)', scripts: ['latin', 'zh-Hans'], weights: [400] },
  { id: 'honglei-zhuoshu', family: 'Honglei Zhuoshu', label: { zh: '鸿雷拙书简体', en: 'Honglei Zhuoshu' }, category: 'handwriting', license: 'free-commercial', source: '鸿雷字迹 (作者声明免费商用)', scripts: ['latin', 'zh-Hans'], weights: [400] },
  { id: 'alimama-fangyuan', family: 'Alimama FangYuan Ti', label: { zh: '阿里妈妈方圆体', en: 'Alimama FangYuan Ti' }, category: 'sans', license: 'free-commercial', source: '阿里妈妈 © Alimama (永久免费商用, 需标注版权所有人)', scripts: ['latin', 'zh-Hans'], weights: [200, 700] },
  { id: 'harmonyos-sans-sc', family: 'HarmonyOS Sans SC', label: { zh: '鸿蒙黑体', en: 'HarmonyOS Sans SC' }, category: 'sans', license: 'free-commercial', source: 'developer.huawei.com HarmonyOS Sans (HarmonyOS Sans Fonts License Agreement, unmodified files)', scripts: ['latin', 'zh-Hans', 'zh-Hant', 'ja'], weights: [400, 700], notice: 'HarmonyOS Sans Fonts are used. Copyright 2021 Huawei Device Co., Ltd.' },
  { id: 'misans', family: 'MiSans', label: { zh: 'MiSans', en: 'MiSans' }, category: 'sans', license: 'free-commercial', source: 'hyperos.mi.com/font MiSans (free commercial use, embedded with notice, unmodified files)', scripts: ['latin', 'zh-Hans', 'zh-Hant', 'ja'], weights: [400, 700], notice: 'MiSans fonts are used. © Xiaomi Inc.' },
];

export const FEATURED_GOOGLE_FONTS: readonly string[] = [
  'Inter', 'Montserrat', 'Poppins', 'Oswald', 'Bebas Neue', 'Anton', 'Playfair Display', 'Dancing Script', 'Pacifico', 'Noto Sans JP', 'Noto Sans KR',
];

export function featuredGoogleFonts(): GoogleFontRow[] {
  return FEATURED_GOOGLE_FONTS.map((family) => googleFontRowOf(`google:${family}`)).filter((row): row is GoogleFontRow => row !== null);
}

const WEB_FONT_PREFIX = 'web:';
const USER_FONT_PREFIX = 'user:';
const USER_FONT_ID = /^[a-z0-9]{12,40}$/;
let webFontBase: string | null = null;

export function setWebFontBase(base: string | null): void {
  webFontBase = base ? base.replace(/\/+$/, '') : null;
}

export function availableWebFonts(): readonly WebFont[] {
  return WEB_FONTS.filter((font) => webFontBase !== null || font.google === true);
}

export function cjkPartnerId(): string {
  return webFontBase !== null ? 'smiley-sans' : 'zcool-qingke-huangyou';
}

export function webFontIdOf(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith(WEB_FONT_PREFIX)) return null;
  const id = value.slice(WEB_FONT_PREFIX.length);
  return WEB_FONTS.some((font) => font.id === id) ? id : null;
}

export function webFontById(id: string): WebFont | null {
  return WEB_FONTS.find((font) => font.id === id) ?? null;
}

export function webFontFontId(font: WebFont): `web:${string}` {
  return `${WEB_FONT_PREFIX}${font.id}`;
}

export function webFontCatalog(): Array<{ id: `web:${string}`; zh: string; en: string }> {
  return availableWebFonts().map((font) => ({ id: webFontFontId(font), zh: font.label.zh, en: font.label.en }));
}

export function webFontCssUrl(id: string): string | null {
  if (webFontBase !== null) return `${webFontBase}/${id}/result.css`;
  const font = webFontById(id);
  return font?.google ? googleFontsUrl(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(font.family).replace(/%20/g, '+')}&display=swap`) : null;
}

export interface UserFont {
  id: string;
  label: string;
  family: string;
  scripts: FontScript[];
  weights: number[];
  italic: boolean;
}

const userFontRegistry = new Map<string, UserFont>();
const userFontListeners = new Set<() => void>();

export function registerUserFonts(fonts: readonly UserFont[]): void {
  userFontRegistry.clear();
  for (const font of fonts) userFontRegistry.set(font.id, font);
  for (const listener of userFontListeners) listener();
}

export function subscribeUserFonts(listener: () => void): () => void {
  userFontListeners.add(listener);
  return () => userFontListeners.delete(listener);
}

export function userFonts(): UserFont[] {
  return [...userFontRegistry.values()];
}

export function isUserFontKey(id: string): boolean {
  return USER_FONT_ID.test(id);
}

export function userFontIdOf(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith(USER_FONT_PREFIX)) return null;
  const id = value.slice(USER_FONT_PREFIX.length);
  return USER_FONT_ID.test(id) ? id : null;
}

export function userFontById(id: string): UserFont | null {
  return userFontRegistry.get(id) ?? null;
}

export function userFontFontId(id: string): `user:${string}` {
  return `${USER_FONT_PREFIX}${id}`;
}

export function userFontCssFamily(id: string): string {
  return `pf-${id}`;
}

export function userFontCssUrl(id: string): string | null {
  return webFontBase === null ? null : `${webFontBase}/user/${id}/result.css`;
}

export function userFontLabel(value: unknown): string | null {
  const id = userFontIdOf(value);
  return id ? userFontById(id)?.label ?? null : null;
}

const quoteFamily = (family: string) => `"${family.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;

export function webFontFamilyCss(value: unknown): string | null {
  const id = webFontIdOf(value);
  const font = id ? webFontById(id) : null;
  return font ? `${quoteFamily(font.family)},sans-serif` : null;
}

export function userFontFamilyCss(value: unknown): string | null {
  const id = userFontIdOf(value);
  return id ? `${quoteFamily(userFontCssFamily(id))},${cjkPartnerFamilyCss()},sans-serif` : null;
}

export function cjkPartnerFamilyCss(): string {
  const partner = webFontById(cjkPartnerId())!;
  return quoteFamily(partner.family);
}

export function webFontStylesheetUrls(fontIds: ReadonlyArray<unknown>): string[] {
  const ids = new Set<string>();
  const google = new Map<string, string>();
  const user = new Set<string>();
  for (const value of fontIds) {
    const id = webFontIdOf(value);
    const row = id ? null : googleFontRowOf(value);
    const own = id || row ? null : userFontIdOf(value);
    if (id) ids.add(id);
    else if (row) {
      google.set(row.f, googleFontCssUrl(row));
      ids.add(cjkPartnerId());
    } else if (own) {
      const href = userFontCssUrl(own);
      if (href) user.add(href);
      ids.add(cjkPartnerId());
    } else if (typeof value === 'string' && value.startsWith('local:')) ids.add(cjkPartnerId());
  }
  return [...[...ids].map(webFontCssUrl).filter((url): url is string => url !== null), ...user, ...google.values()];
}

export function fontStylesheetUrlFor(value: unknown): string | null {
  const id = webFontIdOf(value);
  if (id) return webFontCssUrl(id);
  const own = userFontIdOf(value);
  if (own) return userFontCssUrl(own);
  const row = googleFontRowOf(value);
  return row ? googleFontCssUrl(row) : null;
}

const CATEGORY_WORDS: readonly [RegExp, FontCategory][] = [
  [/^(黑体?|无衬线|sans(?:[- ]serif)?)$/i, 'sans'],
  [/^(宋体?|明体|衬线|serif)$/i, 'serif'],
  [/^(楷体?|手写体?|书法|毛笔|行书|草书|handwriting|script)$/i, 'handwriting'],
  [/^(等宽|mono(?:space)?)$/i, 'mono'],
  [/^(美术体?|标题体?|花字|display)$/i, 'display'],
];

export interface FontSearchSources {
  mine?: readonly UserFont[];
  computer?: readonly FontSearchHit[];
}

export function searchFonts(query: string, options: FontSearchOptions = {}, sources: FontSearchSources = {}): FontSearchHit[] {
  let needle = query.trim().toLowerCase();
  let category = options.category;
  if (!category) {
    const byClass = CATEGORY_WORDS.find(([pattern]) => pattern.test(needle));
    if (byClass) {
      category = byClass[1];
      needle = '';
    }
  }
  const limit = Math.min(Math.max(options.limit ?? 12, 1), 40);
  const fits = (scripts: readonly FontScript[]) => !options.script || scripts.includes(options.script);
  const hits: FontSearchHit[] = [];
  for (const font of sources.mine ?? userFonts()) {
    if (category || !fits(font.scripts)) continue;
    if (needle && ![font.id, font.label, font.family].join(' ').toLowerCase().includes(needle)) continue;
    hits.push({ id: userFontFontId(font.id), family: font.family, label: font.label, source: 'mine', scripts: font.scripts, weights: font.weights, stylesheet: userFontCssUrl(font.id) ?? undefined, cssFamily: userFontCssFamily(font.id) });
  }
  for (const font of availableWebFonts()) {
    if (category && font.category !== category) continue;
    if (!fits(font.scripts)) continue;
    const hay = [font.id, font.family, font.label.zh, font.label.en].join(' ').toLowerCase();
    if (needle && !hay.includes(needle)) continue;
    hits.push({ id: webFontFontId(font), family: font.family, label: font.label.zh, source: 'library', category: font.category, scripts: font.scripts, weights: font.weights, stylesheet: webFontCssUrl(font.id) ?? undefined, cssFamily: font.family });
  }
  for (const hit of sources.computer ?? []) {
    if (category && hit.category !== category) continue;
    if (!fits(hit.scripts)) continue;
    if (needle && ![hit.family, hit.label].join(' ').toLowerCase().includes(needle)) continue;
    hits.push(hit);
  }
  const featured = new Set(FEATURED_GOOGLE_FONTS);
  const google = searchGoogleFonts(needle, { ...options, ...(category ? { category } : {}), limit: 40 });
  const ordered = needle ? google : [...google.filter((hit) => featured.has(hit.family)), ...google.filter((hit) => !featured.has(hit.family))];
  return [...hits, ...ordered].slice(0, limit);
}

export function resolveWebFontReference(value: unknown): `web:${string}` | null {
  if (typeof value !== 'string') return null;
  const needle = (value.startsWith('web:') ? value.slice(4) : value).trim().toLowerCase();
  if (!needle) return null;
  const hit = availableWebFonts().find((font) => (
    font.id.toLowerCase() === needle
    || font.family.toLowerCase() === needle
    || font.label.zh.toLowerCase() === needle
    || font.label.en.toLowerCase() === needle
  ));
  return hit ? webFontFontId(hit) : null;
}

export function resolveFontReference(value: unknown): string | null {
  const web = resolveWebFontReference(value);
  if (web) return web;
  if (typeof value !== 'string') return null;
  const needle = value.trim().toLowerCase();
  const own = userFonts().find((font) => font.label.toLowerCase() === needle || font.family.toLowerCase() === needle);
  if (own) return userFontFontId(own.id);
  const row = googleFontRowOf(`google:${value.trim()}`);
  return row ? googleFontFontId(row) : null;
}

export function webFontCatalogHint(): string {
  return availableWebFonts().map((font) => `web:${font.id} (${font.label.zh} / ${font.label.en})`).join(', ');
}
