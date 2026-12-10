import { describe, expect, it } from 'vitest';
import { assetSearchCardItems } from '@pireel/studio-ui/chat-asset-search-results';

describe('assetSearchCardItems', () => {
  it('keeps only the display-safe subset of search results', () => {
    const items = assetSearchCardItems({
      ok: true,
      data: {
        results: [
          {
            assetId: 'bgm:ocean',
            label: 'Ocean',
            kind: 'audio',
            scope: 'official',
            origin: 'bgm',
            locator: {
              url: 'https://cdn.example/ocean.mp3',
              thumbUrl: 'https://cdn.example/ocean-cover.png',
              component: 'ignored-component',
              templateId: 'el-big-number',
              elementId: 'saved-1',
              prompt: 'ignored',
            },
            fields: { description: '<script>ignored</script>' },
          },
          { assetId: 'bad', label: 'Bad', kind: 'document', scope: 'official' },
        ],
      },
    });

    expect(items).toEqual([
      {
        assetId: 'bgm:ocean',
        label: 'Ocean',
        kind: 'audio',
        scope: 'official',
        origin: 'bgm',
        locator: {
          url: 'https://cdn.example/ocean.mp3',
          thumbUrl: 'https://cdn.example/ocean-cover.png',
          component: 'ignored-component',
          templateId: 'el-big-number',
        },
      },
    ]);
  });

  it('shows stock footage found online, by its title and still', () => {
    expect(assetSearchCardItems({ ok: true, data: { provider: 'pexels', results: [
      { assetId: 'px_1', kind: 'video', title: 'person cleaning a glass', thumbUrl: 'https://images.pexels.com/1.jpeg', provider: 'pexels' },
    ] } })).toEqual([{ assetId: 'px_1', label: 'person cleaning a glass', kind: 'video', scope: 'stock', locator: { thumbUrl: 'https://images.pexels.com/1.jpeg' } }]);
  });

  it('returns an empty list for malformed receipts', () => {
    expect(assetSearchCardItems(null)).toEqual([]);
    expect(assetSearchCardItems({ data: { results: 'not-an-array' } })).toEqual([]);
  });
});
