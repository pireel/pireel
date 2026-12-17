import { SFX_PACK, sfxPackUrl } from './sfx-library';

export const ASSET_SEARCH_INDEX_VERSION = 1;

export type AssetSearchScope = 'all' | 'mine' | 'official';
export type AssetSearchKind = 'all' | 'image' | 'video' | 'audio' | 'element';
export type AssetDocumentScope = Exclude<AssetSearchScope, 'all'>;
export type AssetDocumentKind = Exclude<AssetSearchKind, 'all'>;
export function assetSearchFilter(raw: unknown): AssetSearchKind {
  return raw === 'image' || raw === 'video' || raw === 'audio' || raw === 'element' ? raw : 'all';
}
export function matchesAssetFilter(document: Pick<AssetSearchDocument, 'kind'>, filter: AssetSearchKind): boolean {
  return filter === 'all' || document.kind === filter;
}

export interface AssetSearchDocument {
  assetId: string;
  scope: AssetDocumentScope;
  kind: AssetDocumentKind;
  label: string;
  origin: string;
  createdAt?: number;
  dimensions?: { w: number; h: number };
  durationSec?: number;
  availability?: 'ready' | 'device-only' | 'metadata-only';
  fields?: {
    category?: string;
    tags?: string[];
    prompt?: string;
    description?: string;
    artist?: string;
    moods?: string[];
    useCases?: string[];
    source?: string;
    license?: string;
  };
  locator?: {
    url?: string;
    thumbUrl?: string;
    assetId?: string;
    contentSig?: string;
    sig?: string;
    component?: string;
    templateId?: string;
    prompt?: string;
  };
}

export interface AssetSearchQuery {
  query: string;
  scope?: AssetSearchScope;
  kind?: AssetSearchKind;
  limit?: number;
}

export interface AssetSearchResult extends AssetSearchDocument {
  score: number;
  matchedFields: string[];
}

export interface AssetSearchResponse {
  indexVersion: number;
  query: string;
  scope: AssetSearchScope;
  kind: AssetSearchKind;
  results: AssetSearchResult[];
  coverage: {
    total: number;
    byScope: Record<AssetDocumentScope, number>;
    byKind: Record<AssetDocumentKind, number>;
  };
}

export function compactAssetSearchElementResults(results: readonly AssetSearchResult[]): AssetSearchResult[] {
  return results.map((result) => {
    if (result.kind !== 'element') return result;
    const { fields: _allFields, locator: _allLocator, ...base } = result;
    const { prompt: _fieldPrompt, ...fields } = result.fields ?? {};
    const { prompt: _locatorPrompt, ...locator } = result.locator ?? {};
    return {
      ...base,
      ...(Object.keys(fields).length ? { fields } : {}),
      ...(Object.keys(locator).length ? { locator } : {}),
    };
  });
}

const KIND_ALIASES: Record<AssetDocumentKind, string> = {
  image: 'image photo picture still graphic 图片 图像 照片 配图',
  video: 'video clip footage b roll b-roll 视频 片段 素材 空镜',
  audio: 'audio music bgm soundtrack song 音频 音乐 配乐 背景音乐',
  element: 'element component overlay template graphic card 组件 元素 模板 图形 卡片',
};

const SCOPE_ALIASES: Record<AssetDocumentScope, string> = {
  mine: 'mine my local device 我的 本地 设备',
  official: 'official preset curated 官方 预设 精选',
};

const CATALOG_VALUE_ALIASES: Record<string, string[]> = {
  tutorial: ['教程', '教学'],
  'product-demo': ['产品演示', '产品展示'],
  vlog: ['日常', '旅行记录'],
  corporate: ['企业', '商务'],
  presentation: ['演示', '发布会'],
  technology: ['科技', '数码'],
  advertising: ['广告', '品牌宣传'],
  podcast: ['播客', '访谈'],
  happy: ['快乐', '愉快'],
  bright: ['明亮', '轻快'],
  optimistic: ['积极', '正向'],
  calm: ['平静', '舒缓'],
  relaxed: ['放松', '松弛'],
  emotional: ['情绪', '感性'],
  cinematic: ['电影感', '叙事'],
  epic: ['史诗', '宏大'],
  tension: ['紧张', '悬念'],
  playful: ['活泼', '俏皮'],
};

export const SFX_PURPOSE_TAGS: Record<string, string[]> = {
  transition: ['转场', '嗖', 'transition', 'whoosh'], reveal: ['揭晓', '出现', 'reveal', 'pop'], emphasis: ['强调', '重点', 'emphasis', 'accent', 'hit'],
  money: ['价格', '金钱', 'money', 'price'], achievement: ['成就', '增长', 'achievement', 'success'], reaction: ['观众反应', '惊叹', 'reaction', 'crowd'],
  question: ['疑问', '悬念', 'question', 'suspense'], comedic: ['搞笑', '反转', 'comedic', 'funny'], cta: ['引导', '关注', 'call to action', 'ui'],
};
export function sfxPackSearchDocuments(): AssetSearchDocument[] {
  return SFX_PACK.filter(sound => sfxPackUrl(sound.id)).map(sound => ({
    assetId: `sfx:${sound.id}`, scope: 'official', kind: 'audio', origin: 'sfx', label: `${sound.label} · ${sound.en}`, durationSec: sound.durationSec,
    fields: { category: `音效 Sound effect · ${sound.purpose}`, tags: ['音效', 'sfx', 'sound effect', ...(SFX_PURPOSE_TAGS[sound.purpose] ?? [sound.purpose])], description: sound.use },
    availability: 'ready', locator: { url: sfxPackUrl(sound.id) },
  }));
}

export function bgmSearchTags(narrationFit: string, moods: readonly string[], useCases: readonly string[]): string[] {
  const tags = new Set<string>();
  for (const value of [...moods, ...useCases]) {
    for (const alias of CATALOG_VALUE_ALIASES[value.toLocaleLowerCase()] ?? []) tags.add(alias);
  }
  if (narrationFit === 'high') {
    for (const tag of ['口播', '解说', '旁白', '人声', 'voiceover', 'talking-head', 'spoken narration']) tags.add(tag);
  } else if (narrationFit === 'medium') {
    for (const tag of ['轻口播', '轻旁白', 'narration']) tags.add(tag);
  }
  return [...tags];
}

const round3 = (value: number): number => Math.round(value * 1000) / 1000;

function normalize(value: string): string {
  return value
    .normalize('NFKC')
    .toLocaleLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

function compact(value: string): string {
  return normalize(value).replace(/\s+/g, '');
}

function terms(value: string): Set<string> {
  const normalized = normalize(value);
  const out = new Set<string>();
  for (const word of normalized.split(' ')) {
    if (!word || /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(word)) continue;
    out.add(word);
    if (/^[a-z0-9]+$/.test(word)) {
      if (word.length > 5 && word.endsWith('ing')) out.add(word.slice(0, -3));
      else if (word.length > 4 && word.endsWith('ed')) out.add(word.slice(0, -2));
      else if (word.length > 4 && word.endsWith('s')) out.add(word.slice(0, -1));
    }
  }
  for (const run of normalized.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]+/gu) ?? []) {
    const chars = [...run];
    for (const char of chars) out.add(char);
    for (let size = 2; size <= Math.min(3, chars.length); size++) {
      for (let i = 0; i + size <= chars.length; i++) out.add(chars.slice(i, i + size).join(''));
    }
  }
  return out;
}

interface SearchField {
  name: string;
  value: string;
  weight: number;
}

function fieldsOf(doc: AssetSearchDocument): SearchField[] {
  const f = doc.fields;
  return [
    { name: 'label', value: doc.label, weight: 8 },
    { name: 'tags', value: f?.tags?.join(' ') ?? '', weight: 6 },
    { name: 'category', value: f?.category ?? '', weight: 5 },
    { name: 'prompt', value: f?.prompt ?? '', weight: 4 },
    { name: 'description', value: f?.description ?? '', weight: 4 },
    { name: 'artist', value: f?.artist ?? '', weight: 4 },
    { name: 'moods', value: f?.moods?.join(' ') ?? '', weight: 4 },
    { name: 'useCases', value: f?.useCases?.join(' ') ?? '', weight: 4 },
    { name: 'source', value: f?.source ?? '', weight: 1 },
    { name: 'license', value: f?.license ?? '', weight: 1 },
    { name: 'kind', value: KIND_ALIASES[doc.kind], weight: 3 },
    { name: 'scope', value: SCOPE_ALIASES[doc.scope], weight: 2 },
  ].filter((field) => field.value.trim());
}

function scoreField(field: SearchField, queryNorm: string, queryCompact: string, queryTerms: Set<string>): number {
  const valueNorm = normalize(field.value);
  const valueCompact = compact(field.value);
  if (!valueNorm) return 0;
  let score = 0;
  if (valueNorm === queryNorm || valueCompact === queryCompact) score += field.weight * 14;
  else if (valueNorm.startsWith(queryNorm) || valueCompact.startsWith(queryCompact)) score += field.weight * 9;
  else if (valueNorm.includes(queryNorm) || valueCompact.includes(queryCompact)) score += field.weight * 7;

  const valueTerms = terms(field.value);
  let hits = 0;
  for (const term of queryTerms) if (valueTerms.has(term)) hits++;
  if (hits) score += field.weight * 5 * (hits / Math.max(1, queryTerms.size));
  return score;
}

export function searchAssetLibrary(
  documents: readonly AssetSearchDocument[],
  input: AssetSearchQuery,
): AssetSearchResponse | { error: string } {
  const query = typeof input.query === 'string' ? input.query.trim().slice(0, 200) : '';
  if (!query) return { error: 'query required' };
  const scope: AssetSearchScope = input.scope === 'mine' || input.scope === 'official' ? input.scope : 'all';
  const kind = assetSearchFilter(input.kind);
  const limit = Math.min(Math.max(Math.round(Number(input.limit) || 12), 1), 30);
  const queryNorm = normalize(query);
  const queryCompact = compact(query);
  const queryTerms = terms(query);

  const filtered = documents.filter((doc) => (scope === 'all' || doc.scope === scope) && matchesAssetFilter(doc, kind));
  const results = filtered
    .map((doc): AssetSearchResult | null => {
      const matchedFields: string[] = [];
      let score = 0;
      for (const field of fieldsOf(doc)) {
        const fieldScore = scoreField(field, queryNorm, queryCompact, queryTerms);
        if (fieldScore > 0) {
          matchedFields.push(field.name);
          score += fieldScore;
        }
      }
      if (score <= 0) return null;
      return { ...doc, score: round3(score), matchedFields };
    })
    .filter((result): result is AssetSearchResult => result !== null)
    .sort((a, b) => b.score - a.score || (b.createdAt ?? 0) - (a.createdAt ?? 0) || a.assetId.localeCompare(b.assetId))
    .slice(0, limit);

  const byScope: Record<AssetDocumentScope, number> = { mine: 0, official: 0 };
  const byKind: Record<AssetDocumentKind, number> = { image: 0, video: 0, audio: 0, element: 0 };
  for (const doc of filtered) {
    byScope[doc.scope]++;
    byKind[doc.kind]++;
  }
  return {
    indexVersion: ASSET_SEARCH_INDEX_VERSION,
    query,
    scope,
    kind,
    results,
    coverage: { total: filtered.length, byScope, byKind },
  };
}
