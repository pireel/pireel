import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { titleBlock } from '@pireel/studio-engine/composition';
import { DisplayTextPanel, FontChoiceList, fontChoiceLabel } from './display-text-panel';
import { setStudioLocale } from './i18n';

describe('DisplayTextPanel', () => {
  it('renders the selected native text content, preset and animation controls', () => {
    setStudioLocale('zh');
    const block = titleBlock({
      text: '普通人的奥德赛',
      startSec: 2,
      durationSec: 3,
      preset: 'outline',
      animation: 'typewriter',
      fontFamily: 'sans',
      align: 'right',
    });
    const html = renderToStaticMarkup(createElement(DisplayTextPanel, {
      block,
      onPatch: () => {},
      onPreset: () => {},
    }));
    expect(html).toContain('普通人的奥德赛');
    expect(html).not.toContain('副标题（可选）');
    expect(html).toContain('data-block-selection-keep="true"');
    expect(html).toContain('aria-pressed="true"');
    expect(html).toContain('aria-label="文字色 #FFFFFF" aria-pressed="true"');
    expect(html).toContain('role="option" aria-selected="true"');
    expect(html).toContain('现代黑体');
    expect(html).not.toContain('加载更多字体');
    expect(html).toContain('role="combobox"');
    expect(html).toContain('aria-label="入场动画"');
    expect(html).not.toContain('aria-label="强调色 #FFFFFF"');
    expect(html).toContain('aria-label="右对齐" aria-pressed="true"');
    expect(html).not.toContain('border-line');
    for (const label of ['清爽白字', '杂志衬线', '强力标题', '描边大字', '荧光标记', '编辑标签']) {
      expect(html).toContain(label);
    }
  });

  it('shows accent colors only when the selected style or animation uses them', () => {
    setStudioLocale('zh');
    const marker = titleBlock({
      text: '高亮文字', startSec: 0, durationSec: 2,
      preset: 'marker', animation: 'highlightPop',
    });
    const html = renderToStaticMarkup(createElement(DisplayTextPanel, {
      block: marker,
      onPatch: () => {},
      onPreset: () => {},
    }));
    expect(html).toContain('aria-label="文字色 #FFFFFF"');
    expect(html).toContain('aria-label="强调色 #FFFFFF"');
  });
});

describe('FontChoiceList ordering', () => {
  const list = () => ({
    html: renderToStaticMarkup(createElement(FontChoiceList, { value: 'preset', onChoose: () => {} })),
    fontChoiceLabel,
  });

  it('follows the UI language, not the text: a Chinese UI leads with the display library, a Latin UI with Google faces', () => {
    setStudioLocale('zh');
    const zh = list().html;
    expect(zh.indexOf('花字')).toBeGreaterThan(-1);
    expect(zh.indexOf('花字')).toBeLessThan(zh.indexOf('Google 字体'));
    setStudioLocale('en');
    const en = list().html;
    expect(en.indexOf('Google Fonts')).toBeGreaterThan(-1);
    expect(en.indexOf('Google Fonts')).toBeLessThan(en.indexOf('Display fonts'));
    expect(en).toContain('Roboto');
    expect(list().fontChoiceLabel('google:Inter')).toBe('Inter');
  });
});
