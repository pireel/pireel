/** @vitest-environment jsdom */
import { act, createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { STUDIO_AUTO_SKILL_ID } from '@pireel/studio-engine/scenario-skills';
import { ChatAgentComposer } from '@pireel/studio-ui/chat-agent-composer';
import { Composer, type ComposerHandle } from '@pireel/studio-ui/chat-composer';
import { setStudioLocale, t } from '@pireel/studio-ui/i18n';
import { setStudioProviders, studioProviders } from '@pireel/studio-engine/providers';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: ReturnType<typeof createRoot>[] = [];
afterEach(() => { roots.splice(0).forEach(root => act(() => root.unmount())); document.body.innerHTML = ''; });

function mount(element: ReturnType<typeof createElement>): HTMLElement {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host); roots.push(root);
  act(() => root.render(element));
  return host;
}

const frames = { timelineFramePickActive: false, timelineFramePickBusy: false, timelineFramePickAvailable: false };
const handle = () => createRef<ComposerHandle | null>() as { current: ComposerHandle | null };
const pickers = (host: HTMLElement) => [...host.querySelectorAll('button')].filter((button) => button.getAttribute('aria-label')?.startsWith(t('chatGen.skillCurrent', { title: '' })));

it('gives the box of an agent the desktop app runs no skill or theme to pick', () => {
  setStudioLocale('en');
  const box = { busy: false, ready: true, placeholder: 'Message Codex', fresh: true, send: vi.fn(), stop: vi.fn() };
  const host = mount(createElement(ChatAgentComposer, { box, methodsRef: handle(), elements: [], ...frames }));
  expect(host.textContent).not.toMatch(/theme|Skill/i);
  expect(pickers(host)).toEqual([]);
});

it('still lets the hosted box pick a Skill when it is given some', () => {
  setStudioLocale('en');
  const skills = [{ id: 'mine', title: 'My cut', summary: 'How I cut.', custom: true }];
  const host = mount(createElement(Composer, { placeholder: 'Say it', status: 'ready', elements: [], skillId: STUDIO_AUTO_SKILL_ID, scenarioSkills: skills, onPickSkill: () => {}, onSubmit: async () => true, onStop: () => {}, methodsRef: handle(), ...frames }));
  expect(pickers(host)).toHaveLength(1);
});

const composer = (extra: Record<string, unknown>) => mount(createElement(Composer, { placeholder: 'Say it', status: 'ready', elements: [], onSubmit: async () => true, onStop: () => {}, methodsRef: handle(), ...frames, ...extra }));
const attachments = { items: [], onAdd: () => {}, onRemove: () => {} };

it('keeps the mode first and puts files and brand behind one add button before send', () => {
  setStudioLocale('en');
  const host = composer({ attachments });
  const bar = host.querySelector('[data-chat-mode]')!.parentElement!;
  expect(bar.firstElementChild?.hasAttribute('data-chat-mode')).toBe(true);
  const add = host.querySelector<HTMLButtonElement>('[data-composer-add]')!;
  expect(add.getAttribute('aria-label')).toBe(t('chatGen.addMenu'));
  expect(add.nextElementSibling?.getAttribute('title')).toBe(t('chatGen.sendEnter'));
  expect(host.querySelector('[data-composer-add-brand]')).toBeNull();
  act(() => { add.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  expect(document.querySelector('[data-composer-add-item="upload"]')?.textContent).toBe(t('chatGen.attachFiles'));
  expect(document.querySelector('[data-composer-add-item="brand"]')).toBeNull();
});

it('shows a chosen brand on the add button and offers no add button without files or brand', () => {
  setStudioLocale('en');
  expect(composer({}).querySelector('[data-composer-add]')).toBeNull();
  const brand = { id: 'b1', name: 'Acme', version: 1, blocks: {} };
  const host = composer({ projectBrand: brand });
  const add = host.querySelector<HTMLButtonElement>('[data-composer-add]')!;
  expect(add.title).toContain('Acme');
  expect(host.querySelector('[data-composer-add-brand]')).not.toBeNull();
  act(() => { add.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  expect(document.querySelector('[data-composer-add-item="brand"]')?.textContent).toContain('Acme');
  expect(document.querySelector('[data-composer-add-item="upload"]')).toBeNull();
});

it('keeps the models the agent generates with out of the add menu', () => {
  setStudioLocale('en');
  const before = studioProviders();
  setStudioProviders({ ...before, agentModels: { get: async () => ({}), set: async () => ({}) } });
  try {
    expect(composer({}).querySelector('[data-composer-add]')).toBeNull();
    const host = composer({ attachments });
    act(() => { host.querySelector<HTMLButtonElement>('[data-composer-add]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(document.querySelector('[data-composer-add-item="upload"]')).not.toBeNull();
    expect(document.querySelector('[data-composer-model-option]')).toBeNull();
    expect(document.querySelectorAll('[role="menuitem"]')).toHaveLength(1);
  } finally {
    setStudioProviders(before);
  }
});

it('shows one bounded grouped list in the @ mention popover and jumps to sections on tab click or left/right keys', async () => {
  setStudioLocale('en');
  const elements = [
    {
      id: 'doc_1',
      label: 'Opening Script',
      kind: 'document',
      isShot: false,
      document: { path: 'docs/Opening Script.md', title: 'Opening Script', kind: 'document' as const },
    },
    {
      id: 'doc_2',
      label: 'Shot List',
      kind: 'table',
      isShot: false,
      document: { path: 'docs/Shot List.table', title: 'Shot List', kind: 'table' as const },
    },
    {
      id: 'asset_1',
      label: 'hero.mp4',
      kind: 'video',
      isShot: false,
      localAsset: { assetId: 'la_1', contentSig: 'hero.mp4:1:1', kind: 'video' as const },
    },
    {
      id: 'shot_1',
      label: 'Intro Clip',
      kind: 'video',
      isShot: true,
    },
  ];
  const host = composer({ elements });
  const origGetClientRects = Range.prototype.getClientRects;
  const rect = new DOMRect(40, 200, 10, 18);
  Range.prototype.getClientRects = () => [rect] as unknown as DOMRectList;
  try {
    const editable = host.querySelector<HTMLElement>('[contenteditable="true"]')!;
    await act(async () => {
      editable.focus();
      editable.dispatchEvent(new KeyboardEvent('keydown', { key: '@', bubbles: true }));
      await new Promise((resolve) => setTimeout(resolve, 10));
    });

    const tabs = document.querySelector('[data-trigger-tabs]');
    expect(tabs).not.toBeNull();
    const tabKeys = [...tabs!.querySelectorAll('[data-trigger-tab]')].map((el) => el.getAttribute('data-trigger-tab'));
    expect(tabKeys).toEqual(['document', 'media', 'timeline']);

    const list = document.querySelector<HTMLElement>('[data-trigger-list]')!;
    expect(list.className).toContain('max-h-[min(20rem,45vh)]');
    const groupKeys = [...list.querySelectorAll('[data-trigger-group]')].map((el) => el.getAttribute('data-trigger-group'));
    expect(groupKeys).toEqual(['document', 'media', 'timeline']);

    const allText = () => list.textContent ?? '';
    const activeId = () => list.querySelector('[data-active="true"]')?.getAttribute('data-mention-item');
    const selectedTab = () => tabs!.querySelector('[aria-selected="true"]')?.getAttribute('data-trigger-tab');

    expect(allText()).toContain('Opening Script');
    expect(allText()).toContain('Shot List');
    expect(allText()).toContain('hero.mp4');
    expect(allText()).toContain('Intro Clip');
    expect(selectedTab()).toBe('document');
    expect(activeId()).toBe('doc_1');

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    });
    expect(selectedTab()).toBe('media');
    expect(activeId()).toBe('asset_1');
    expect(allText()).toContain('Opening Script');
    expect(allText()).toContain('Intro Clip');

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true, cancelable: true }));
    });
    expect(selectedTab()).toBe('timeline');
    expect(activeId()).toBe('shot_1');

    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    });
    expect(selectedTab()).toBe('media');
    expect(activeId()).toBe('asset_1');

    await act(async () => {
      (document.querySelector('[data-trigger-tab="document"]') as HTMLButtonElement).click();
    });
    expect(selectedTab()).toBe('document');
    expect(activeId()).toBe('doc_1');
  } finally {
    Range.prototype.getClientRects = origGetClientRects;
  }
});
