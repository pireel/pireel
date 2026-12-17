import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { displayTextFontCss, isDisplayTextFontId } from './display-text-presets';
import { captionCanvasFontFamilies, captionFontCss } from './caption-layout-metrics';
import { getCaptionPreset } from './caption-presets';
import { availableWebFonts, fontStylesheetUrlFor, registerUserFonts, resolveFontReference, searchFonts, setWebFontBase, userFontIdOf, webFontCssUrl, webFontIdOf, webFontStylesheetUrls, resolveWebFontReference } from './font-library';

beforeEach(() => setWebFontBase('https://static.example/fonts/'));
afterEach(() => setWebFontBase(null));

describe('web font library', () => {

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
    expect(webFontStylesheetUrls(['web:long-cang', 'sans', undefined, 'web:long-cang'])).toEqual(['https://static.example/fonts/long-cang/result.css']);
    expect(webFontStylesheetUrls(['local:Futura'])).toEqual(['https://static.example/fonts/smiley-sans/result.css']);
    expect(webFontCssUrl('ximaiti')).toBe('https://static.example/fonts/ximaiti/result.css');
  });
});

describe('a host without a font library of its own', () => {
  const GOOGLE = ['zcool-kuaile', 'zcool-xiaowei', 'zcool-qingke-huangyou', 'ma-shan-zheng', 'zhi-mang-xing', 'long-cang', 'liu-jian-mao-cao'];
  beforeEach(() => setWebFontBase(null));

  it('offers only the faces Google Fonts carries, and loads them from there', () => {
    expect(availableWebFonts().map((font) => font.id).sort()).toEqual([...GOOGLE].sort());
    expect(webFontCssUrl('zcool-kuaile')).toBe('https://fonts.googleapis.com/css2?family=ZCOOL+KuaiLe&display=swap');
    expect(webFontCssUrl('smiley-sans')).toBeNull();
    expect(resolveWebFontReference('得意黑')).toBeNull();
    expect(searchFonts('得意黑').some((hit) => hit.source === 'library')).toBe(false);
    expect(webFontStylesheetUrls(availableWebFonts().map((font) => `web:${font.id}`)).every((url) => url.startsWith('https://fonts.googleapis.com/'))).toBe(true);
  });

  it('keeps saved ids it cannot load readable, in a system face', () => {
    expect(displayTextFontCss('web:smiley-sans')).toBe('"Smiley Sans",sans-serif');
    expect(webFontStylesheetUrls(['web:smiley-sans'])).toEqual([]);
    expect(fontStylesheetUrlFor('user:abcdef0123456789abcdef01')).toBeNull();
  });

  it('pairs a Latin face with a Chinese one it can load', () => {
    expect(displayTextFontCss('local:Impact')).toBe('"Impact","ZCOOL QingKe HuangYou",sans-serif');
    expect(webFontStylesheetUrls(['local:Impact'])).toEqual(['https://fonts.googleapis.com/css2?family=ZCOOL+QingKe+HuangYou&display=swap']);
  });
});

describe('resolveWebFontReference', () => {
  it('resolves the id, the family, and either display name, with or without the web: prefix', () => {
    for (const value of ['web:lxgw-wenkai', 'lxgw-wenkai', 'LXGW WenKai', '霞鹜文楷', 'web:霞鹜文楷', 'lxgw wenkai']) {
      expect(resolveWebFontReference(value), value).toBe('web:lxgw-wenkai');
    }
    expect(resolveWebFontReference('Comic Sans')).toBeNull();
    expect(resolveWebFontReference('sans')).toBeNull();
  });
});

describe('the creator\'s own fonts', () => {
  afterEach(() => { registerUserFonts([]); });
  const mine = { id: 'abcdef0123456789abcdef01', label: '我的标题体', family: 'My Title', scripts: ['latin', 'zh-Hans'] as const, weights: [700], italic: false };

  it('is a font id everywhere text resolves one, rendered from its own stylesheet with the CJK partner after it', () => {
    expect(userFontIdOf('user:abcdef0123456789abcdef01')).toBe('abcdef0123456789abcdef01');
    expect(userFontIdOf('user:nope')).toBeNull();
    expect(isDisplayTextFontId('user:abcdef0123456789abcdef01')).toBe(true);
    expect(displayTextFontCss('user:abcdef0123456789abcdef01')).toBe('"pf-abcdef0123456789abcdef01","Smiley Sans",sans-serif');
    expect(captionCanvasFontFamilies(getCaptionPreset('ln-clean'), 'user:abcdef0123456789abcdef01')).toBe('"pf-abcdef0123456789abcdef01","Smiley Sans",sans-serif');
    expect(fontStylesheetUrlFor('user:abcdef0123456789abcdef01')).toBe('https://static.example/fonts/user/abcdef0123456789abcdef01/result.css');
    expect(webFontStylesheetUrls(['user:abcdef0123456789abcdef01'])).toEqual([
      'https://static.example/fonts/smiley-sans/result.css',
      'https://static.example/fonts/user/abcdef0123456789abcdef01/result.css',
    ]);
    setWebFontBase('pireel-app://site/fonts');
    expect(fontStylesheetUrlFor('user:abcdef0123456789abcdef01')).toBe('pireel-app://site/fonts/user/abcdef0123456789abcdef01/result.css');
  });

  it('is searched first, by label or family, with what it covers and how a page loads it', () => {
    registerUserFonts([{ ...mine, scripts: [...mine.scripts] }]);
    expect(searchFonts('我的')[0]).toMatchObject({ id: 'user:abcdef0123456789abcdef01', source: 'mine', scripts: ['latin', 'zh-Hans'], weights: [700], cssFamily: 'pf-abcdef0123456789abcdef01', stylesheet: 'https://static.example/fonts/user/abcdef0123456789abcdef01/result.css' });
    expect(searchFonts('', { script: 'ko' }).some((hit) => hit.source === 'mine')).toBe(false);
    expect(resolveFontReference('我的标题体')).toBe('user:abcdef0123456789abcdef01');
    expect(resolveFontReference('Inter')).toBe('google:Inter');
    expect(resolveFontReference('霞鹜文楷')).toBe('web:lxgw-wenkai');
    expect(searchFonts('', {}, { mine: [] }).some((hit) => hit.source === 'mine')).toBe(false);
  });

  it('lists computer fonts the caller passes, and leads Google with the featured faces', () => {
    const computer = [{ id: 'local:PingFang%20SC', family: 'PingFang SC', label: '苹方-简', source: 'computer' as const, scripts: ['latin', 'zh-Hans'] as ('latin' | 'zh-Hans')[], weights: [400, 600] }];
    expect(searchFonts('苹方', {}, { computer })[0]).toMatchObject({ id: 'local:PingFang%20SC', source: 'computer' });
    const latin = searchFonts('', { script: 'latin', limit: 40 }).filter((hit) => hit.source === 'google');
    expect(latin[0]?.family).toBe('Inter');
    expect(latin[0]?.stylesheet).toContain('family=Inter');
  });
});
