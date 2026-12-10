// @vitest-environment jsdom
import { beforeEach, expect, it } from 'vitest';
import { keepSearchedAssets, searchedAssets } from './searched-assets';

beforeEach(() => sessionStorage.clear());

it('still knows what a search found after the page loads again', () => {
  const found = searchedAssets();
  expect(found.size).toBe(0);
  found.set('bgm:01_happy-whistling-ukulele', { kind: 'audio', label: 'Happy Whistling Ukulele', url: 'https://cdn.example/a.mp3', durationSec: 123.2 });
  keepSearchedAssets(found);
  expect([...searchedAssets()]).toEqual([['bgm:01_happy-whistling-ukulele', { kind: 'audio', label: 'Happy Whistling Ukulele', url: 'https://cdn.example/a.mp3', durationSec: 123.2 }]]);
});

it('starts empty when what was kept cannot be read, and keeps only the latest', () => {
  sessionStorage.setItem('pireel-searched-assets', '{broken');
  expect(searchedAssets().size).toBe(0);
  sessionStorage.setItem('pireel-searched-assets', JSON.stringify([['a', { kind: 'audio', label: 'A' }], 'x', ['b', { kind: 'audio', label: 'B', url: 'u' }]]));
  expect([...searchedAssets().keys()]).toEqual(['b']);
  const many = new Map(Array.from({ length: 450 }, (_, n) => [`id${n}`, { kind: 'audio' as const, label: `${n}`, url: 'u' }]));
  keepSearchedAssets(many);
  expect(searchedAssets().size).toBe(400);
  expect(searchedAssets().has('id449')).toBe(true);
  expect(searchedAssets().has('id0')).toBe(false);
});
