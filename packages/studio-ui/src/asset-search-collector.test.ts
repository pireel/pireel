import { beforeEach, describe, expect, it, vi } from 'vitest';

const deps = vi.hoisted(() => ({ listSearchDocuments: vi.fn() }));

vi.mock('@pireel/studio-engine/providers', () => ({ studioProviders: () => ({ curatedAssets: { listSearchDocuments: deps.listSearchDocuments } }) }));

import { collectAssetSearchDocuments } from '@pireel/studio-ui/asset-search-collector';

const poster = { assetId: 'poster-asset', contentSig: 'poster:1:2', sig: 'poster:1:2', label: '活动海报.jpg', kind: 'image' as const, createdAt: 2 };
const music = { assetId: 'bgm:morning', scope: 'official' as const, kind: 'audio' as const, origin: 'bgm', label: 'Morning' };

describe('collectAssetSearchDocuments scope boundary', () => {
  beforeEach(() => {
    deps.listSearchDocuments.mockReset();
    deps.listSearchDocuments.mockResolvedValue([music]);
  });

  it('does not read the official catalog for a mine-only search', async () => {
    const documents = await collectAssetSearchDocuments([poster], 'mine');

    expect(documents).toHaveLength(1);
    expect(documents[0]).toMatchObject({
      assetId: 'poster-asset',
      scope: 'mine',
      label: '活动海报.jpg',
    });
    expect(documents[0]).not.toHaveProperty('locator');
    expect(deps.listSearchDocuments).not.toHaveBeenCalled();
  });

  it('searches the project library and the official catalog together for all', async () => {
    const documents = await collectAssetSearchDocuments([poster], 'all');
    expect(documents.map((document) => document.scope)).toEqual(['mine', 'official']);
  });
});
