/** @vitest-environment jsdom */
import { act, createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatAgentComposer } from '@pireel/studio-ui/chat-agent-composer';
import type { ComposerHandle } from '@pireel/studio-ui/chat-composer';
import { documentMentionRef } from '@pireel/studio-ui/chat-local-asset-mention';
import { askChatMention, takeChatMentionAsks } from '@pireel/studio-ui/chat-mention-asks';
import { addChatQuote, chatQuotes, clearChatQuotes } from '@pireel/studio-ui/chat-quotes';
import { setStudioLocale, t } from '@pireel/studio-ui/i18n';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: ReturnType<typeof createRoot>[] = [];
beforeEach(() => setStudioLocale('en'));
afterEach(() => {
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
  clearChatQuotes('p1');
  takeChatMentionAsks('p1');
});

const frames = { timelineFramePickActive: false, timelineFramePickBusy: false, timelineFramePickAvailable: false };

function mount(extra: Record<string, unknown> = {}) {
  const box = { busy: false, ready: true, placeholder: 'Message Codex', fresh: true, send: vi.fn(), stop: vi.fn() };
  const methods = createRef<ComposerHandle | null>() as { current: ComposerHandle | null };
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(ChatAgentComposer, { box, methodsRef: methods, elements: [], projectId: 'p1', ...frames, ...extra })));
  return { box, methods, host };
}

const chips = (host: HTMLElement) => [...host.querySelectorAll('[data-chat-quote]')];
const sendButton = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.title === t('chatGen.sendEnter'))!;
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

it('shows each quote waiting to be sent above the message, with a way to remove it, and focuses the box', () => {
  const { host } = mount();
  expect(chips(host)).toEqual([]);
  act(() => void addChatQuote('p1', { source: 'docs/Launch script.md', text: 'The quick red fox jumps over the lazy dog, and then some more words.' }));
  const [chip] = chips(host);
  expect(chip!.getAttribute('data-chat-quote')).toBe('docs/Launch script.md');
  expect(chip!.textContent).toContain('Launch script');
  expect(chip!.textContent).toContain('The quick red fox jumps over the lazy do');
  expect(chip!.textContent).not.toContain('more words');
  expect(document.activeElement?.getAttribute('contenteditable')).toBe('true');
  act(() => void addChatQuote('p1', { source: 'docs/Hook.md', text: 'Second' }));
  expect(chips(host)).toHaveLength(2);
  const remove = chip!.querySelector<HTMLButtonElement>('[data-chat-quote-remove]')!;
  expect(remove.getAttribute('aria-label')).toBe(t('chatGen.removeQuote'));
  act(() => remove.click());
  expect(chips(host).map((node) => node.getAttribute('data-chat-quote'))).toEqual(['docs/Hook.md']);
});

it('sends the quotes as part of the message the creator sees, then clears them', async () => {
  const { box, methods, host } = mount();
  act(() => void addChatQuote('p1', { source: 'docs/Launch script.md', text: 'first selected line\n\nsecond paragraph' }));
  act(() => methods.current!.setText('Make this shorter.'));
  await act(async () => sendButton(host).click());
  await flush();
  expect(box.send).toHaveBeenCalledTimes(1);
  const sent = box.send.mock.calls[0]![0] as { text: string; shown: string };
  const expected = 'docs/Launch script.md:\n> first selected line\n>\n> second paragraph\n\nMake this shorter.';
  expect(sent.text).toBe(expected);
  expect(sent.shown).toBe(expected);
  expect(chatQuotes('p1')).toEqual([]);
  expect(chips(host)).toEqual([]);
});

it('can send quotes alone', async () => {
  const { box, host } = mount();
  expect(sendButton(host).disabled).toBe(true);
  act(() => void addChatQuote('p1', { source: 'docs/Hook.md', text: 'Only this' }));
  expect(sendButton(host).disabled).toBe(false);
  await act(async () => sendButton(host).click());
  await flush();
  expect((box.send.mock.calls[0]![0] as { text: string }).text).toBe('docs/Hook.md:\n> Only this');
});

it('renders a table icon and clean title on quote chips sourced from .table files', () => {
  const { host } = mount();
  act(() => void addChatQuote('p1', { source: 'docs/Shots.table', text: 'Hook · 10' }));
  const [chip] = chips(host);
  expect(chip!.getAttribute('data-chat-quote')).toBe('docs/Shots.table');
  expect(chip!.textContent).toContain('Shots');
  expect(chip!.textContent).toContain('Hook · 10');
  expect(chip!.querySelector('.lucide-sheet')).not.toBeNull();
});

it('inserts an inline @ mention pill for asked table mentions, deduplicates, and sends document metadata', async () => {
  const { box, host } = mount();
  const ref = documentMentionRef({ path: 'docs/Shots.table', title: 'Shots' });
  act(() => {
    askChatMention('p1', ref);
    askChatMention('p1', ref);
  });
  const pills = [...host.querySelectorAll(`[data-ref-id="${ref.id}"]`)];
  expect(pills).toHaveLength(1);
  expect(pills[0]!.textContent).toContain('@Shots');
  expect(chips(host)).toEqual([]);

  await act(async () => sendButton(host).click());
  await flush();
  expect(box.send).toHaveBeenCalledTimes(1);
  const sent = box.send.mock.calls[0]![0] as { text: string; shown: string; turn?: string[] };
  expect(sent.text).toBe('@docs/Shots.table');
  expect(sent.shown).toBe('@Shots');
  expect(sent.turn?.[0]).toContain('docs/Shots.table');
});

