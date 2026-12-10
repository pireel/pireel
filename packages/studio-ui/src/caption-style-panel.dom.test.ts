/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import type { CaptionStyle } from '@pireel/studio-engine/composition';
import type { CaptionTemplate } from '@pireel/studio-engine/caption-template';
import { CaptionStylePanel } from './caption-style-panel';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(() => { roots.splice(0).forEach(root => act(() => root.unmount())); document.body.innerHTML = ''; });

const TEMPLATE = { id: 'box', label: 'Box', source: 'function () { return { html: "" }; }' } as unknown as CaptionTemplate;

function mount(main: CaptionStyle) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host); roots.push(root);
  act(() => root.render(createElement(CaptionStylePanel, {
    styleCtl: { main, sub: { preset: main.preset, yPct: 20, scale: 1 }, bilingualOn: false, onMainPatch: vi.fn(), onSubPatch: vi.fn() },
    active: true, generating: false, onPickPreset: vi.fn(), section: 'animation',
  })));
  return host;
}

it('offers the animation tab only while no caption template draws the captions', () => {
  const plain = mount({ preset: 'clean', yPct: 20, scale: 1, animation: 'pop' } as CaptionStyle);
  expect(plain.querySelector('[data-caption-section="animation"]')).not.toBeNull();
  expect(plain.querySelector('[data-caption-animation]')).not.toBeNull();

  const templated = mount({ preset: 'clean', yPct: 20, scale: 1, animation: 'pop', template: TEMPLATE } as CaptionStyle);
  expect(templated.querySelector('[data-caption-section="animation"]')).toBeNull();
  expect(templated.querySelector('[data-caption-animation]')).toBeNull();
  expect(templated.querySelector('[data-caption-appearance]')).not.toBeNull();
});
