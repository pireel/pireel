/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  TimelineClipContextMenu,
  clampMenuPosition,
  type TimelineClipContextMenuProps,
  type TimelineClipContextTarget,
} from './timeline-clip-menu';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: ReturnType<typeof createRoot>[] = [];
afterEach(() => {
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
});

const SAMPLE_TARGET: TimelineClipContextTarget = {
  kind: 'shot',
  id: 'clip_1',
  trackId: 'track_main',
  startSec: 1.0,
  endSec: 3.5,
  atSec: 2.0,
  clientX: 120,
  clientY: 220,
};

function renderMenu(overrides: Partial<TimelineClipContextMenuProps> = {}) {
  const handlers = {
    onClose: vi.fn(),
    onDuplicate: vi.fn(),
    onSplit: vi.fn(),
    onEffects: vi.fn(),
    onSettings: vi.fn(),
    onToggleEnabled: vi.fn(),
    onToggleMute: vi.fn(),
    onExport: vi.fn(),
    onDelete: vi.fn(),
  };
  const props: TimelineClipContextMenuProps = {
    target: SAMPLE_TARGET,
    enabled: true,
    muted: false,
    canDuplicate: true,
    canSplit: true,
    canToggleEnabled: true,
    canToggleMute: true,
    canEffects: true,
    canSettings: true,
    canExport: true,
    ...handlers,
    ...overrides,
  };
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(TimelineClipContextMenu, props)));
  return { host, ...handlers };
}

describe('clampMenuPosition', () => {
  it('keeps the menu inside viewport bounds with padding', () => {
    expect(clampMenuPosition(100, 120, 180, 240, 1280, 800)).toEqual({ left: 100, top: 120 });
    expect(clampMenuPosition(1250, 760, 180, 240, 1280, 800)).toEqual({ left: 1092, top: 552 });
    expect(clampMenuPosition(-10, -20, 180, 240, 1280, 800)).toEqual({ left: 8, top: 8 });
  });
});

describe('TimelineClipContextMenu', () => {
  it('renders nothing when target is null', () => {
    const { host } = renderMenu({ target: null });
    expect(host.querySelector('[data-clip-context-menu]')).toBeNull();
  });

  it('shows enabled actions, fires callbacks, and closes after clicking an action', () => {
    const { host, onClose, onDuplicate, onSplit, onEffects, onSettings, onToggleEnabled, onToggleMute, onExport, onDelete } = renderMenu();
    const items = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    expect(items).toHaveLength(8);

    act(() => { items[0]!.click(); });
    expect(onDuplicate).toHaveBeenCalledTimes(1);
    expect(onClose).toHaveBeenCalledTimes(1);

    act(() => { items[1]!.click(); });
    expect(onSplit).toHaveBeenCalledTimes(1);

    act(() => { items[2]!.click(); });
    expect(onEffects).toHaveBeenCalledTimes(1);

    act(() => { items[3]!.click(); });
    expect(onSettings).toHaveBeenCalledTimes(1);

    act(() => { items[4]!.click(); });
    expect(onToggleEnabled).toHaveBeenCalledTimes(1);

    act(() => { items[5]!.click(); });
    expect(onToggleMute).toHaveBeenCalledTimes(1);

    act(() => { items[6]!.click(); });
    expect(onExport).toHaveBeenCalledTimes(1);

    act(() => { items[7]!.click(); });
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('omits unavailable actions for graphic/transition targets', () => {
    const { host } = renderMenu({
      target: { ...SAMPLE_TARGET, kind: 'transition' },
      canDuplicate: false,
      canSplit: false,
      canToggleEnabled: false,
      canToggleMute: false,
      canEffects: false,
      canSettings: false,
      canExport: true,
    });
    const items = [...host.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')];
    expect(items).toHaveLength(2);
  });

  it('closes on Escape key and outside pointerdown', () => {
    const { onClose } = renderMenu();
    act(() => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(1);

    act(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(onClose).toHaveBeenCalledTimes(2);
  });
});
