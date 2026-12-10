/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VISUAL_EFFECT_ITEMS, effectMedia, filterVisualEffects } from './effects-catalog';
import { EffectsWallDialog } from './effects-wall-dialog';
import { setStudioLocale } from './i18n';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: ReturnType<typeof createRoot>[] = [];
let writeText: ReturnType<typeof vi.fn>;

beforeEach(() => {
  setStudioLocale('zh');
  writeText = vi.fn(async () => undefined);
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText },
  });
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

describe('effects-catalog', () => {
  it('resolves localized and shared showcase media paths', () => {
    expect(effectMedia({ id: 'agent-orbit', localizedMedia: true }, 'en')).toEqual({
      video: '/studio/editing-skills/agent-orbit-en.mp4',
      thumbVideo: '/studio/editing-skills/agent-orbit-en-thumb.mp4',
      poster: '/studio/editing-skills/agent-orbit-en.jpg',
    });
    expect(effectMedia({ id: 'ots-graphic' }, 'en')).toEqual({
      video: '/studio/editing-skills/ots-graphic.mp4',
      thumbVideo: '/studio/editing-skills/ots-graphic-thumb.mp4',
      poster: '/studio/editing-skills/ots-graphic.jpg',
    });
  });

  it('filters by category and search query across bilingual names and terms', () => {
    expect(filterVisualEffects('all', '')).toHaveLength(VISUAL_EFFECT_ITEMS.length);
    const vhs = filterVisualEffects('look', 'VHS');
    expect(vhs.map((item) => item.id)).toEqual(['vhs-glitch']);
    const ots = filterVisualEffects('titles', '过肩');
    expect(ots.map((item) => item.id)).toEqual(['ots-graphic']);
  });
});

describe('EffectsWallDialog', () => {
  it('copies prompts and inserts selected prompt into chat without leaving the app', async () => {
    const onOpenChange = vi.fn();
    const onUsePrompt = vi.fn();
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    roots.push(root);

    act(() => {
      root.render(
        createElement(EffectsWallDialog, {
          open: true,
          onOpenChange,
          onUsePrompt,
        }),
      );
    });

    const dialog = document.querySelector('[data-effects-wall-dialog]');
    expect(dialog).not.toBeNull();

    // Select a specific effect card
    const otsCard = dialog!.querySelector<HTMLButtonElement>(
      '[data-effects-wall-card="ots-graphic"] button',
    );
    expect(otsCard).not.toBeNull();
    act(() => {
      otsCard!.click();
    });

    // Inspector should now reflect ots-graphic
    const inspector = dialog!.querySelector('[data-effects-wall-inspector]');
    expect(inspector?.textContent).toContain('Over-the-Shoulder OTS');

    // Click Copy button in inspector
    const copyBtn = dialog!.querySelector<HTMLButtonElement>('[data-effects-wall-copy-active]');
    await act(async () => {
      copyBtn!.click();
    });
    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText.mock.calls[0]![0]).toContain('OTS');

    // Click Use in Chat button
    const useBtn = dialog!.querySelector<HTMLButtonElement>('[data-effects-wall-use]');
    act(() => {
      useBtn!.click();
    });
    expect(onUsePrompt).toHaveBeenCalledTimes(1);
    expect(onUsePrompt.mock.calls[0]![1].id).toBe('ots-graphic');
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
