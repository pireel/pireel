import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { displayTextFontCss, isDisplayTextFontId } from './display-text-presets';
import { captionCanvasFontFamilies, captionFontCss } from './caption-layout-metrics';
import { getCaptionPreset } from './caption-presets';
import { availableWebFonts, searchFonts, setWebFontBase, webFontCatalog, webFontCatalogHint, webFontCssUrl, webFontIdOf, webFontStylesheetUrls, resolveWebFontReference } from './font-library';

const HOST = 'https://static.example/f/';
afterEach(() => setWebFontBase(null));

describe('web font library', () => {
  beforeEach(() => setWebFontBase(HOST));

  it('recognizes library ids and rejects unknown ones', () => {
    expect(webFontIdOf('web:smiley-sans')).toBe('smiley-sans');
    expect(webFontIdOf('web:nope')).toBeNull();
    expect(isDisplayTextFontId('web:lxgw-wenkai')).toBe(true);
    expect(isDisplayTextFontId('web:nope')).toBe(false);
  });

  it('maps a web font to its family stack and pairs a local Latin font with the CJK partner', () => {
    expect(displayTextFontCss('web:zcool-kuaile')).toBe('"ZCOOL KuaiLe",sans-serif');
    expect(displayTextFontCss('local:Impact')).toBe('"Impact","Smiley Sans",sans-serif');
    const preset = getCaptionPreset('ln-clean');
    expect(captionFontCss(preset, 'web:ma-shan-zheng')).toBe('"Ma Shan Zheng",sans-serif');
    expect(captionCanvasFontFamilies(preset, 'web:ma-shan-zheng')).toBe('"Ma Shan Zheng",sans-serif');
    expect(captionCanvasFontFamilies(preset, 'local:Impact')).toBe('"Impact","Smiley Sans",sans-serif');
  });

  it('lists the stylesheets a document needs, adding the partner for local fonts, on the configured base', () => {
    expect(webFontStylesheetUrls(['web:long-cang', 'sans', undefined, 'web:long-cang'])).toEqual(['https://static.example/f/long-cang/result.css']);
    expect(webFontStylesheetUrls(['local:Futura'])).toEqual(['https://static.example/f/smiley-sans/result.css']);
    expect(webFontCssUrl('ximaiti')).toBe('https://static.example/f/ximaiti/result.css');
  });
});

describe('a host without a font library of its own', () => {
  const GOOGLE = ['zcool-kuaile', 'zcool-xiaowei', 'zcool-qingke-huangyou', 'ma-shan-zheng', 'zhi-mang-xing', 'long-cang', 'liu-jian-mao-cao'];

  it('offers only the faces Google Fonts carries, and loads them from there', () => {
    expect(availableWebFonts().map((font) => font.id).sort()).toEqual([...GOOGLE].sort());
    expect(webFontCatalog()).toHaveLength(GOOGLE.length);
    expect(webFontCatalogHint()).not.toContain('smiley-sans');
    expect(webFontCssUrl('zcool-kuaile')).toBe('https://fonts.googleapis.com/css2?family=ZCOOL+KuaiLe&display=swap');
    expect(webFontCssUrl('smiley-sans')).toBeNull();
    expect(resolveWebFontReference('得意黑')).toBeNull();
    expect(resolveWebFontReference('马善政毛笔楷书')).toBe('web:ma-shan-zheng');
    expect(searchFonts('得意黑').some((hit) => hit.source === 'library')).toBe(false);
  });

  it('keeps a saved id it cannot load readable, in a system face', () => {
    expect(webFontIdOf('web:smiley-sans')).toBe('smiley-sans');
    expect(displayTextFontCss('web:smiley-sans')).toBe('"Smiley Sans",sans-serif');
    expect(webFontStylesheetUrls(['web:smiley-sans'])).toEqual([]);
  });

  it('pairs a Latin face with a Chinese one it can load', () => {
    expect(displayTextFontCss('local:Impact')).toBe('"Impact","ZCOOL QingKe HuangYou",sans-serif');
    expect(webFontStylesheetUrls(['local:Impact'])).toEqual(['https://fonts.googleapis.com/css2?family=ZCOOL+QingKe+HuangYou&display=swap']);
  });

  it('never asks Pireel for anything', () => {
    expect(webFontStylesheetUrls(availableWebFonts().map((font) => `web:${font.id}`)).every((url) => url.startsWith('https://fonts.googleapis.com/'))).toBe(true);
  });
});

describe('resolveWebFontReference', () => {
  beforeEach(() => setWebFontBase(HOST));

  it('resolves the id, the family, and either display name, with or without the web: prefix', () => {
    for (const value of ['web:lxgw-wenkai', 'lxgw-wenkai', 'LXGW WenKai', '霞鹜文楷', 'web:霞鹜文楷', 'lxgw wenkai']) {
      expect(resolveWebFontReference(value), value).toBe('web:lxgw-wenkai');
    }
    expect(resolveWebFontReference('Comic Sans')).toBeNull();
    expect(resolveWebFontReference('sans')).toBeNull();
  });
});
