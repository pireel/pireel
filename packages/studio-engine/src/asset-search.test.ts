import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setSfxPackBase, sfxPackUrl } from './sfx-library';
import {
  bgmSearchTags,
  compactAssetSearchElementResults,
  sfxPackSearchDocuments,
  searchAssetLibrary,
  type AssetSearchDocument,
} from './asset-search';

const docs: AssetSearchDocument[] = [
  {
    assetId: 'local_1', scope: 'mine', kind: 'video', origin: 'local', label: '产品演示.mov', createdAt: 30,
    locator: { sig: 'sig_1' }, availability: 'device-only',
  },
  {
    assetId: 'img_1', scope: 'mine', kind: 'image', origin: 'local-file', label: 'Dashboard hero', createdAt: 20,
    fields: { description: 'Blue analytics product screen' }, locator: { url: 'https://cdn.example/dashboard.png' },
  },
  {
    assetId: 'bgm_1', scope: 'official', kind: 'audio', origin: 'bgm', label: 'Morning Steps', createdAt: 0,
    fields: { category: '轻快正向 Upbeat', tags: bgmSearchTags('high', ['happy', 'bright'], ['tutorial']), moods: ['happy', 'bright'], useCases: ['tutorial'], artist: 'Studio' },
    locator: { url: 'https://cdn.example/music.mp3' },
  },
  {
    assetId: 'tpl_1', scope: 'official', kind: 'element', origin: 'template', label: '三步流程', createdAt: 0,
    fields: { prompt: '生成一个三步流程组件', tags: ['process', '步骤'] },
    locator: { templateId: 'three-steps', prompt: '生成一个三步流程组件' },
  },
];

describe('searchAssetLibrary', () => {
  it('ranks exact labels ahead of descriptive-field matches and keeps action locators', () => {
    const result = searchAssetLibrary(docs, { query: 'dashboard', scope: 'mine' });
    expect('error' in result).toBe(false);
    if ('error' in result) return;
    expect(result.results[0]).toMatchObject({ assetId: 'img_1', matchedFields: expect.arrayContaining(['label']), locator: { url: 'https://cdn.example/dashboard.png' } });
    expect(result.coverage).toMatchObject({ total: 2, byScope: { mine: 2, official: 0 } });
  });

  it('matches Chinese aliases and rich official music metadata without a model call', () => {
    const music = searchAssetLibrary(docs, { query: '口播配乐', kind: 'audio' });
    expect('error' in music).toBe(false);
    if ('error' in music) return;
    expect(music.results[0]).toMatchObject({ assetId: 'bgm_1', scope: 'official', kind: 'audio' });
    expect(music.results[0]?.matchedFields).toEqual(expect.arrayContaining(['tags', 'kind']));
  });

  it('filters scope and kind before ranking, clamps limit, and rejects blank queries', () => {
    const result = searchAssetLibrary(docs, { query: '流程', scope: 'official', kind: 'element', limit: 99 });
    expect('error' in result).toBe(false);
    if ('error' in result) return;
    expect(result.results.map((item) => item.assetId)).toEqual(['tpl_1']);
    expect(searchAssetLibrary(docs, { query: '  ' })).toEqual({ error: 'query required' });
  });

  it('uses element prompts for ranking without repeating them in Agent receipts', () => {
    const result = searchAssetLibrary(docs, { query: '三步流程', kind: 'element' });
    expect('error' in result).toBe(false);
    if ('error' in result) return;
    expect(result.results[0]).toMatchObject({
      fields: { prompt: '生成一个三步流程组件' },
      locator: { templateId: 'three-steps' },
    });

    expect(compactAssetSearchElementResults(result.results)[0]).toMatchObject({
      assetId: 'tpl_1',
      fields: { tags: ['process', '步骤'] },
      locator: { templateId: 'three-steps' },
    });
    expect(compactAssetSearchElementResults(result.results)[0]?.fields?.prompt).toBeUndefined();
    expect(compactAssetSearchElementResults(result.results)[0]?.locator?.prompt).toBeUndefined();
  });
});

describe('sound effects pack', () => {
  beforeEach(() => setSfxPackBase('https://static.example/sfx/'));
  afterEach(() => setSfxPackBase(null));

  it('is not offered by a host that serves no pack', () => {
    setSfxPackBase(null);
    expect(sfxPackSearchDocuments()).toEqual([]);
    expect(sfxPackUrl('whoosh-fast')).toBeUndefined();
  });

  it('is searchable by the beat it scores and carries when to use it', () => {
    const documents = sfxPackSearchDocuments();
    expect(documents.every(document => document.kind === 'audio' && document.scope === 'official' && document.locator?.url?.endsWith('.wav') && document.fields?.description)).toBe(true);
    for (const [query, id] of [['price', 'sfx:cash-register'], ['价格', 'sfx:cash-register'], ['whoosh', 'sfx:whoosh-fast'], ['疑问', 'sfx:question-boing']] as const) {
      const response = searchAssetLibrary(documents, { query, scope: 'official', kind: 'audio', limit: 30 });
      expect('results' in response && response.results.map(result => result.assetId)).toContain(id);
    }
  });
});
