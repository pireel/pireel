/** @vitest-environment jsdom */
import { StrictMode, act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ClipMotionItem } from '@pireel/studio-engine/clip-motion';
import type { PlacementKey } from '@pireel/studio-engine/placement';
import { ClipMotionList, clipMotionLabel } from './clip-motion-list';
import { setStudioLocale, t } from './i18n';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: ReturnType<typeof createRoot>[] = [];
beforeAll(() => setStudioLocale('en'));
afterEach(() => {
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
});

const fps = 30;
const keys: PlacementKey[] = [
  { frame: 0, box: { x: 0, y: 0, w: 1, h: 1 } },
  { frame: 45, box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } },
];

function mount(items: ClipMotionItem[], withPlacement = true) {
  const onRemove = vi.fn();
  const onSetKeys = vi.fn();
  const onSeekFrame = vi.fn();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(StrictMode, null, createElement(ClipMotionList, {
    clipId: 'clip', items, onRemove,
    ...(withPlacement ? { placement: { keys, frame: 10, clipFrames: 90, fps, onSetKeys, onSeekFrame } } : {}),
  }))));
  return { host, onRemove, onSetKeys, onSeekFrame };
}

const removeButton = (host: HTMLElement, item: ClipMotionItem) =>
  host.querySelector<HTMLButtonElement>(`[aria-label="${t('panels.clipMotion.remove', { name: clipMotionLabel(item) })}"]`)!;

describe('the motion list of the selected clip', () => {
  it('shows nothing when nothing on the clip moves', () => {
    const { host } = mount([]);
    expect(host.innerHTML).toBe('');
  });

  it('keeps the placement keys as chips: go to one, delete one, clear them all', () => {
    const { host, onSetKeys, onSeekFrame } = mount([{ kind: 'placement', keys: 2 }]);
    const row = host.querySelector<HTMLElement>(`[role="group"][aria-label="${t('panels.motionKeys')}"]`)!;
    const time = '1.5s';
    act(() => row.querySelector<HTMLButtonElement>(`[aria-label="${t('panels.motionKeyAt', { time })}"]`)!.click());
    expect(onSeekFrame).toHaveBeenCalledWith('clip', 45);
    act(() => row.querySelector<HTMLButtonElement>(`[aria-label="${t('panels.deleteMotionKey', { time })}"]`)!.click());
    expect(onSetKeys).toHaveBeenLastCalledWith('clip', [keys[0]]);
    act(() => [...row.querySelectorAll('button')].find((button) => button.textContent === t('panels.clearMotion'))!.click());
    expect(onSetKeys).toHaveBeenLastCalledWith('clip', null);
  });

  it('names every other kind of motion and removes the one asked for', () => {
    const items: ClipMotionItem[] = [
      { kind: 'opacity', keys: 3 },
      { kind: 'follow', point: 'face' },
      { kind: 'enter', preset: 'fade' },
      { kind: 'exit', preset: 'rise' },
      { kind: 'text', preset: 'popIn' },
      { kind: 'component', templateId: 'kit:bar-chart' },
    ];
    const { host, onRemove } = mount(items, false);
    expect(host.textContent).toContain(t('panels.clipMotion.opacity', { count: 3 }));
    expect(host.textContent).toContain(t('panels.clipMotion.follow', { point: 'face' }));
    expect(host.textContent).toContain(t('panels.clipMotion.enter', { name: t('panels.fadeIn') }));
    expect(host.textContent).toContain(t('panels.clipMotion.exit', { name: t('panels.floatUp') }));
    expect(host.textContent).toContain(t('panels.clipMotion.text', { name: t('displayText.animation.popIn') }));
    expect(host.textContent).toContain(t('panels.clipMotion.component'));
    for (const item of items) {
      act(() => removeButton(host, item).click());
      expect(onRemove).toHaveBeenLastCalledWith(item.kind);
    }
    expect(onRemove).toHaveBeenCalledTimes(items.length);
  });

  it('lets placement keys be removed as a whole when no key chips can be shown', () => {
    const item: ClipMotionItem = { kind: 'placement', keys: 2 };
    const { host, onRemove } = mount([item], false);
    act(() => removeButton(host, item).click());
    expect(onRemove).toHaveBeenCalledWith('placement');
  });
});
