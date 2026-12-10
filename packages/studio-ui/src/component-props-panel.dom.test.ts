/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import type { Block } from '@pireel/studio-engine/composition';
import { ComponentPropsPanel, type ComponentPropsPanelProps } from './component-props-panel';
import { t } from './i18n';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(() => { roots.splice(0).forEach(root => act(() => root.unmount())); document.body.innerHTML = ''; });

function block(motion?: Block['motion']): Block {
  return { id: 'b1', templateId: 'custom', startSec: 0, durationSec: 4, trackIndex: 1, slots: { innerHtml: '<div>Hi</div>', timelineBody: '' }, ...(motion ? { motion } : {}) } as Block;
}

function mount(motion?: Block['motion']) {
  const onBlockPatch = vi.fn();
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host); roots.push(root);
  const props: ComponentPropsPanelProps = {
    block: block(motion), canvas: { width: 1080, height: 1920 }, swatches: [],
    onBlockPatch, onValues: vi.fn(), onLive: vi.fn(), onText: vi.fn(), onReplaceImage: vi.fn(), onRemoveImage: vi.fn(),
  };
  act(() => root.render(createElement(ComponentPropsPanel, props)));
  const motionSwitch = host.querySelector<HTMLButtonElement>('[role="switch"]')!;
  const text = host.textContent ?? '';
  return { onBlockPatch, motionSwitch, hasSpeed: text.includes(t('workbench.propsMotionSpeed')), hasDelay: text.includes(t('workbench.propsMotionDelay')) };
}

it('turns a component motion off, keeping its speed and delay, and hides them', () => {
  const on = mount({ speed: 2, delaySec: 0.5 });
  expect(on.motionSwitch.getAttribute('aria-checked')).toBe('true');
  expect(on.hasSpeed && on.hasDelay).toBe(true);
  act(() => on.motionSwitch.click());
  expect(on.onBlockPatch).toHaveBeenLastCalledWith({ block: { motion: { speed: 2, delaySec: 0.5, off: true } } });

  const off = mount({ speed: 2, delaySec: 0.5, off: true });
  expect(off.motionSwitch.getAttribute('aria-checked')).toBe('false');
  expect(off.hasSpeed || off.hasDelay).toBe(false);
  act(() => off.motionSwitch.click());
  expect(off.onBlockPatch).toHaveBeenLastCalledWith({ block: { motion: { speed: 2, delaySec: 0.5 } } });
});

it('writes off on a component without motion settings and clears the field when turned back on', () => {
  const plain = mount();
  act(() => plain.motionSwitch.click());
  expect(plain.onBlockPatch).toHaveBeenLastCalledWith({ block: { motion: { off: true } } });

  const off = mount({ off: true });
  act(() => off.motionSwitch.click());
  expect(off.onBlockPatch).toHaveBeenLastCalledWith({ block: { motion: undefined } });
});
