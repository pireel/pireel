/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { TranscriptSelectionBar } from '@pireel/studio-ui/script-panel';
import { TranscriptAddPopover } from '@pireel/studio-ui/transcript-add-popover';
import { quoteCaptionRange } from '@pireel/studio-ui/transcript-editor';
import { chatQuotes, clearChatQuotes } from '@pireel/studio-ui/chat-quotes';
import { setStudioLocale, t } from '@pireel/studio-ui/i18n';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: ReturnType<typeof createRoot>[] = [];
beforeEach(() => setStudioLocale('en'));
afterEach(() => {
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
  clearChatQuotes('p1');
});

function render(node: Parameters<ReturnType<typeof createRoot>['render']>[0]) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(node));
  return host;
}

const buttons = (host: HTMLElement) => [...host.querySelectorAll('button')].map((button) => button.textContent);

it('offers to ask the chat about selected words, and adds only from a library, never by generating', () => {
  const onAsk = vi.fn();
  const onAdd = vi.fn();
  const host = render(createElement(TranscriptSelectionBar, { text: 'three steps', canEdit: true, onAsk, onAdd, addKinds: ['text', 'media'] }));
  act(() => [...host.querySelectorAll('button')].find((button) => button.textContent === t('captions.askInChat'))!.click());
  expect(onAsk).toHaveBeenCalledTimes(1);
  act(() => [...host.querySelectorAll('button')].find((button) => button.textContent === t('captions.addToSelection'))!.click());
  expect(buttons(host)).toEqual(expect.arrayContaining([t('captions.addText'), t('captions.addMedia')]));
  expect(buttons(host)).not.toContain(t('captions.addSfx'));
  expect(buttons(host)).not.toContain(t('captions.addMG'));
  expect(host.textContent).not.toMatch(/sticker/i);
});

it('asks nothing about a pause, and shows no add button with nothing to add', () => {
  const host = render(createElement(TranscriptSelectionBar, { kind: 'pause', text: '', canEdit: false, onAsk: vi.fn(), onDelete: vi.fn() }));
  expect(buttons(host)).not.toContain(t('captions.askInChat'));
  expect(buttons(host)).not.toContain(t('captions.addToSelection'));
});

it('quotes the selected words into the chat with the time range they are spoken in', () => {
  expect(quoteCaptionRange('p1', 'three steps', 12.04, 75.5)).toBe(true);
  expect(chatQuotes('p1')).toEqual([expect.objectContaining({ source: t('captions.quoteSource', { from: '0:12.0', to: '1:15.5' }), text: 'three steps' })]);
  expect(quoteCaptionRange('p1', 'three steps', 12.04, 75.5)).toBe(false);
  expect(quoteCaptionRange('p1', '   ', 1, 2)).toBe(false);
});

it('shows a library over the range and closes on Escape', () => {
  const onClose = vi.fn();
  render(createElement(TranscriptAddPopover, {
    target: { kind: 'media', text: 'x', startSec: 1, endSec: 2.5, before: '', after: '', left: 0, top: 0 },
    library: createElement('div', { 'data-library': '' }),
    onClose,
  }));
  const popover = document.querySelector<HTMLElement>('[data-transcript-add-popover]')!;
  expect(popover.querySelector('[data-library]')).not.toBeNull();
  expect(popover.textContent).toContain(t('captions.addTabMine'));
  expect(popover.textContent).toContain('1.0–2.5s');
  act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
  expect(onClose).toHaveBeenCalled();
});
