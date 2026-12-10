/** @vitest-environment jsdom */
import { act, createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatAgentComposer } from '@pireel/studio-ui/chat-agent-composer';
import type { ComposerHandle } from '@pireel/studio-ui/chat-composer';
import type { ChatAgentBox, ChatAgentMessage, ChatSkillOption } from '@pireel/studio-ui/chat-agents';
import { addChatQuote, clearChatQuotes } from '@pireel/studio-ui/chat-quotes';
import { skillToken } from '@pireel/studio-ui/chat-skills';
import { SKILL_ICON_PATHS } from '@pireel/studio-ui/skill-icon';
import { setStudioLocale, t } from '@pireel/studio-ui/i18n';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: ReturnType<typeof createRoot>[] = [];
beforeEach(() => setStudioLocale('en'));
afterEach(() => {
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
  clearChatQuotes('p1');
});

const frames = { timelineFramePickActive: false, timelineFramePickBusy: false, timelineFramePickAvailable: false };
const OPTIONS: ChatSkillOption[] = [
  { name: 'scriptwriting', title: 'Write a script', line: 'Turns a talk into a script.' },
  { name: 'talking-head', title: 'Talking head', line: 'Narrates the script.' },
  { name: 'long-to-short', title: 'Long to short', line: 'Cuts a long video into shorts.' },
  { name: 'montage', title: 'Montage', line: 'Scores the cut.' },
];

function mount(extra: Record<string, unknown> = {}, box: Partial<ChatAgentBox> = {}, options: ChatSkillOption[] = OPTIONS) {
  const list = vi.fn(async () => options);
  const send = vi.fn();
  const full: ChatAgentBox = { busy: false, ready: true, placeholder: 'Message Codex', fresh: true, send, stop: vi.fn(), skills: { list }, ...box };
  const methods = createRef<ComposerHandle | null>() as { current: ComposerHandle | null };
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(ChatAgentComposer, { box: full, methodsRef: methods, elements: [{ id: 'c1', label: 'Intro', kind: 'video', isShot: false }], projectId: 'p1', ...frames, ...extra })));
  return { send, list, methods, host };
}

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const editor = (host: HTMLElement) => host.querySelector<HTMLElement>('[contenteditable="true"]')!;
const list = () => document.querySelector<HTMLElement>('[data-skill-list]');
const search = () => document.querySelector<HTMLInputElement>('[data-skill-search]');
const rows = () => [...document.querySelectorAll<HTMLElement>('[data-skill-option]')].map((row) => row.dataset.skillOption);
const active = () => document.querySelector<HTMLElement>('[data-skill-option][data-active]')?.dataset.skillOption;
const pills = (host: HTMLElement) => [...editor(host).querySelectorAll<HTMLElement>('[data-chat-skill]')].map((pill) => pill.dataset.chatSkill);
const skillsButton = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('[data-composer-skills]');
const sendButton = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.title === t('chatGen.sendEnter'))!;

function caretAt(node: Node, offset: number) {
  const range = document.createRange();
  range.setStart(node, offset);
  range.collapse(true);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
}

function caretAtEnd(box: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(box);
  range.collapse(false);
  window.getSelection()!.removeAllRanges();
  window.getSelection()!.addRange(range);
}

async function typeInto(host: HTMLElement, text: string) {
  const box = editor(host);
  await act(async () => {
    box.textContent = text;
    caretAtEnd(box);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush();
}

async function typeMore(host: HTMLElement, text: string) {
  const box = editor(host);
  await act(async () => {
    box.appendChild(document.createTextNode(text));
    caretAtEnd(box);
    box.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush();
}

const press = (host: HTMLElement, key: string, init: KeyboardEventInit = {}) => act(async () => {
  editor(host).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
});

const pressIn = (target: HTMLElement, key: string) => act(async () => {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
});

async function searchFor(text: string) {
  const input = search()!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function openButton(host: HTMLElement) {
  await act(async () => skillsButton(host)!.click());
  await flush();
}

it('opens the list of skills on a slash where a word can start, and narrows it as the creator types', async () => {
  const { host } = mount();
  expect(list()).toBeNull();
  await typeInto(host, '/');
  expect(list()).not.toBeNull();
  expect(search()).toBeNull();
  expect(rows()).toEqual(['scriptwriting', 'talking-head', 'long-to-short', 'montage']);
  expect(document.querySelector('[data-skill-group]')).toBeNull();
  const first = document.querySelector<HTMLElement>('[data-skill-option="scriptwriting"]')!;
  expect(first.textContent).toBe('Write a scriptTurns a talk into a script.');
  await typeInto(host, '/scr');
  expect(rows()).toEqual(['scriptwriting', 'talking-head']);
  await typeInto(host, '/SHORTS');
  expect(rows()).toEqual(['long-to-short']);
  await typeInto(host, '/zzz');
  expect(rows()).toEqual([]);
  expect(list()!.textContent).toBe(t('chatGen.noMatchingSkill'));
  await typeInto(host, 'cut it with /scr');
  expect(rows()).toEqual(['scriptwriting', 'talking-head']);
  await typeInto(host, 'cut/scr');
  expect(list()).toBeNull();
  await typeInto(host, 'see https://example.com/');
  expect(list()).toBeNull();
  await typeInto(host, '/scr');
  await typeInto(host, '');
  expect(list()).toBeNull();
});

it('picks with the arrows and Enter or Tab, putting a pill where the slash was, with no space added', async () => {
  const { host, methods } = mount();
  await typeInto(host, '/');
  expect(active()).toBe('scriptwriting');
  await press(host, 'ArrowDown');
  await press(host, 'ArrowDown');
  expect(active()).toBe('long-to-short');
  await press(host, 'ArrowUp');
  expect(active()).toBe('talking-head');
  await press(host, 'Enter');
  expect(pills(host)).toEqual(['talking-head']);
  expect(list()).toBeNull();
  const pill = editor(host).querySelector<HTMLElement>('[data-chat-skill="talking-head"]')!;
  expect(pill.textContent).toBe('Talking head');
  expect(pill.contentEditable).toBe('false');
  expect([...pill.querySelector('svg')!.querySelectorAll('path')].map((path) => path.getAttribute('d'))).toEqual(SKILL_ICON_PATHS);
  expect(pill.nextSibling?.textContent ?? '').toBe('');
  act(() => methods.current!.insertMention({ id: 'c1', label: 'Intro', kind: 'video', isShot: false }));
  expect(pill.className).toBe(editor(host).querySelector<HTMLElement>('[data-ref-id="c1"]')!.className);
  await typeMore(host, 'then /mon');
  await press(host, 'Tab');
  expect(pills(host)).toEqual(['talking-head', 'montage']);
  expect(editor(host).textContent).toBe('Talking head@Intro then Montage');
});

it('writes an ability\'s request where the slash was, with a space either side and the part to change selected, and sends it as written', async () => {
  const captions: ChatSkillOption = { name: 'caption-templates', title: 'Caption styles', line: 'Styles the captions.', kind: 'ability', prompt: { text: 'Style the captions: white on black', blank: 'white on black' } };
  const { host, send } = mount({}, {}, [...OPTIONS, captions]);
  await typeInto(host, '/mon');
  await press(host, 'Enter');
  await typeMore(host, 'first /capt');
  await press(host, 'Enter');
  expect(pills(host)).toEqual(['montage']);
  expect(list()).toBeNull();
  expect(editor(host).textContent).toBe('Montagefirst Style the captions: white on black ');
  expect(window.getSelection()!.toString()).toBe('white on black');
  await typeMore(host, 'please');
  await act(async () => sendButton(host).click());
  expect(send).toHaveBeenCalledWith(expect.objectContaining({ text: 'Montage first Style the captions: white on black please', skills: ['montage'] }));
});

it('puts the pill in the middle of a sentence without adding a space, the caret right after it', async () => {
  const { host } = mount();
  await typeInto(host, 'Write /scr for openings');
  const words = editor(host).firstChild!;
  await act(async () => {
    caretAt(words, 'Write /scr'.length);
    editor(host).dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush();
  expect(rows()).toEqual(['scriptwriting', 'talking-head']);
  await press(host, 'Enter');
  expect(pills(host)).toEqual(['scriptwriting']);
  expect(editor(host).textContent).toBe('Write Write a script for openings');
  const selection = window.getSelection()!.getRangeAt(0);
  expect(selection.startContainer).toBe(editor(host));
  expect(selection.startContainer.childNodes[selection.startOffset - 1]).toBe(editor(host).querySelector('[data-chat-skill="scriptwriting"]'));
});

it('offers a skill once per message with no count cap, and gives one back when its pill is removed', async () => {
  const { host } = mount();
  await typeInto(host, '/');
  await press(host, 'Enter');
  await typeMore(host, '/');
  expect(rows()).toEqual(['talking-head', 'long-to-short', 'montage']);
  await press(host, 'Enter');
  await typeMore(host, '/');
  await press(host, 'Enter');
  expect(pills(host)).toEqual(['scriptwriting', 'talking-head', 'long-to-short']);
  expect(skillsButton(host)!.disabled).toBe(false);
  await typeMore(host, '/');
  expect(rows()).toEqual(['montage']);
  await press(host, 'Enter');
  expect(pills(host)).toEqual(['scriptwriting', 'talking-head', 'long-to-short', 'montage']);
  const talking = editor(host).querySelector<HTMLElement>('[data-chat-skill="talking-head"]')!;
  await act(async () => {
    talking.remove();
    editor(host).dispatchEvent(new Event('input', { bubbles: true }));
  });
  await flush();
  expect(pills(host)).toEqual(['scriptwriting', 'long-to-short', 'montage']);
  await typeMore(host, '/');
  expect(rows()).toEqual(['talking-head']);
  const remove = editor(host).querySelector<HTMLElement>('[data-chat-skill="scriptwriting"] button')!;
  expect(remove.getAttribute('aria-label')).toBe(t('chatGen.removeSkill'));
  await act(async () => remove.click());
  expect(pills(host)).toEqual(['long-to-short', 'montage']);
});

it('closes on Escape leaving what was typed, and does nothing while a word is being composed', async () => {
  const { host } = mount();
  await typeInto(host, '/scr');
  await press(host, 'Escape');
  expect(list()).toBeNull();
  expect(editor(host).textContent).toBe('/scr');
  await typeInto(host, '/scri');
  expect(list()).toBeNull();
  await typeInto(host, 'hello');
  await typeInto(host, '/');
  expect(list()).not.toBeNull();
  await act(async () => { editor(host).dispatchEvent(new Event('compositionstart', { bubbles: true })); });
  await typeInto(host, 'hello');
  expect(list()).not.toBeNull();
  await press(host, 'Enter', { isComposing: true });
  await press(host, 'Escape', { isComposing: true });
  expect(pills(host)).toEqual([]);
  expect(list()).not.toBeNull();
  await act(async () => { editor(host).dispatchEvent(new Event('compositionend', { bubbles: true })); });
  expect(list()).toBeNull();
});

it('has a Skills button after the add button, and no skills under the add button', async () => {
  const { host } = mount();
  const button = skillsButton(host)!;
  expect(button.getAttribute('aria-label')).toBe(t('chatGen.skills'));
  expect(button.title).toBe(t('chatGen.skills'));
  expect([...button.querySelectorAll('svg path')].map((path) => path.getAttribute('d'))).toEqual(SKILL_ICON_PATHS);
  expect(button.previousElementSibling?.hasAttribute('data-composer-add')).toBe(true);
  await act(async () => { host.querySelector<HTMLButtonElement>('[data-composer-add]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  expect(document.querySelector('[data-composer-add-item="skill"]')).toBeNull();
  expect(document.querySelector('[data-composer-add-item="upload"]')).not.toBeNull();
});

it('opens a searchable list from the button and puts the pick where the caret was', async () => {
  const { host, list: listed } = mount();
  await typeInto(host, 'Give me three openings');
  const words = editor(host).firstChild!;
  await act(async () => {
    caretAt(words, 'Give me'.length);
    editor(host).dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowLeft', bubbles: true }));
  });
  await openButton(host);
  expect(listed).toHaveBeenCalledTimes(2);
  expect(list()).not.toBeNull();
  expect(skillsButton(host)!.getAttribute('aria-expanded')).toBe('true');
  expect(document.activeElement).toBe(search());
  expect(search()!.placeholder).toBe(t('chatGen.findSkill'));
  expect(list()!.textContent).toContain(t('chatGen.skillPickHint'));
  expect(rows()).toEqual(['scriptwriting', 'talking-head', 'long-to-short', 'montage']);
  await searchFor('scr');
  expect(rows()).toEqual(['scriptwriting', 'talking-head']);
  await pressIn(search()!, 'ArrowDown');
  expect(active()).toBe('talking-head');
  await searchFor('zzz');
  expect(list()!.textContent).toContain(t('chatGen.noMatchingSkill'));
  await searchFor('SCRIPT');
  await act(async () => document.querySelector<HTMLElement>('[data-skill-option="scriptwriting"]')!.click());
  expect(list()).toBeNull();
  expect(pills(host)).toEqual(['scriptwriting']);
  expect(editor(host).textContent).toBe('Give meWrite a script three openings');
  expect(editor(host).contains(window.getSelection()!.getRangeAt(0).startContainer)).toBe(true);
  expect(document.activeElement).toBe(editor(host));
});

it('puts a pick from the button at the end when the box never had a caret, and picks with Enter in the search', async () => {
  const { host } = mount();
  await openButton(host);
  await searchFor('montage');
  await pressIn(search()!, 'Enter');
  expect(list()).toBeNull();
  expect(pills(host)).toEqual(['montage']);
  expect(editor(host).lastChild).toBe(editor(host).querySelector('[data-chat-skill="montage"]'));
});

it('closes the searchable list on Escape or a click outside, leaving the message as it was', async () => {
  const { host } = mount();
  await typeInto(host, 'Hello');
  await openButton(host);
  await searchFor('tal');
  await pressIn(search()!, 'Escape');
  expect(list()).toBeNull();
  expect(editor(host).textContent).toBe('Hello');
  expect(document.activeElement).toBe(editor(host));
  await openButton(host);
  expect(list()).not.toBeNull();
  await act(async () => { document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
  expect(list()).toBeNull();
  await openButton(host);
  await act(async () => skillsButton(host)!.click());
  expect(list()).toBeNull();
  expect(pills(host)).toEqual([]);
});

const GROUPED: ChatSkillOption[] = [
  { name: 'my-cut', title: 'My cut', line: 'How I cut a script.' },
  { name: 'creative-style-glass', title: 'Glass', line: 'Frosted cards beside the speaker.', pireel: true, kind: 'theme', image: '/creative-styles/glass.webp' },
  { name: 'music', title: 'Music', line: 'Scores the cut.', pireel: true, kind: 'ability', image: '/skill-art/music.webp' },
  { name: 'montage', title: 'Montage', line: 'Many shots.', pireel: true, kind: 'method', image: '/skill-art/montage.webp' },
  { name: 'voice', title: 'Voice', line: 'Narration for the script.', pireel: true, kind: 'ability', image: '/skill-art/voice.webp' },
];

it('steps between the groups with left and right, round the ends, leaving the words and the list as they were', async () => {
  const { host } = mount({}, {}, GROUPED);
  await typeInto(host, '/');
  expect(active()).toBe('montage');
  await press(host, 'ArrowRight');
  expect(active()).toBe('music');
  expect(currentTab()).toEqual(['ability']);
  await press(host, 'ArrowRight');
  expect(active()).toBe('creative-style-glass');
  await press(host, 'ArrowLeft');
  await press(host, 'ArrowLeft');
  expect(active()).toBe('montage');
  await press(host, 'ArrowLeft');
  expect(active()).toBe('my-cut');
  expect(editor(host).textContent).toBe('/');
  expect(list()).not.toBeNull();
  await openButton(host);
  await pressIn(search()!, 'ArrowRight');
  expect(active()).toBe('music');
});

it('heads the methods, the abilities, the themes and the creator\'s own in that order, and walks them with the arrows in the order they are shown', async () => {
  const { host } = mount({}, {}, GROUPED);
  await openButton(host);
  const groups = [...document.querySelectorAll<HTMLElement>('[data-skill-group]')];
  expect(groups.map((group) => group.dataset.skillGroup)).toEqual(['method', 'ability', 'theme', 'mine']);
  expect(groups.map((group) => group.firstElementChild!.textContent)).toEqual([t('chatGen.methodSkills'), t('chatGen.abilitySkills'), t('chatGen.themeSkills'), t('chatGen.mySkills')]);
  expect(rows()).toEqual(['montage', 'music', 'voice', 'creative-style-glass', 'my-cut']);
  expect(active()).toBe('montage');
  const walked: (string | undefined)[] = [];
  for (let n = 0; n < 5; n++) {
    await pressIn(search()!, 'ArrowDown');
    walked.push(active());
  }
  expect(walked).toEqual(['music', 'voice', 'creative-style-glass', 'my-cut', 'montage']);
  await searchFor('scri');
  expect([...document.querySelectorAll<HTMLElement>('[data-skill-group]')].map((group) => group.dataset.skillGroup)).toEqual(['ability', 'mine']);
  expect(rows()).toEqual(['voice', 'my-cut']);
  await pressIn(search()!, 'ArrowDown');
  expect(active()).toBe('my-cut');
  await searchFor('narrat');
  expect(document.querySelector('[data-skill-group]')).toBeNull();
  expect(rows()).toEqual(['voice']);
});

it('shows each skill\'s picture beside its name and line, and a skill mark where there is none', async () => {
  const { host } = mount({}, {}, [
    { name: 'music', title: 'Music', line: 'Scores the cut.', pireel: true, kind: 'ability', image: '/skill-art/music.webp' },
    { name: 'my-cut', title: 'My cut', line: 'How I cut.' },
  ]);
  await openButton(host);
  const art = (name: string) => document.querySelector<HTMLElement>(`[data-skill-option="${name}"] [data-skill-art]`)!;
  expect(art('music').tagName).toBe('IMG');
  expect(art('music').getAttribute('src')).toBe('/skill-art/music.webp');
  expect(art('music').getAttribute('alt')).toBe('');
  expect(art('my-cut').tagName).toBe('SPAN');
  expect(art('my-cut').querySelector('img')).toBeNull();
  expect([...art('my-cut').querySelectorAll('svg path')].map((path) => path.getAttribute('d'))).toEqual(SKILL_ICON_PATHS);
  expect(document.querySelector('[data-skill-option="music"]')!.textContent).toBe('MusicScores the cut.');
});

const scroller = () => document.querySelector<HTMLElement>('[data-skill-scroll]')!;

function scrollable(list: HTMLElement, sizes: { height: number; content: number }) {
  let top = 0;
  Object.defineProperty(list, 'scrollTop', { configurable: true, get: () => top, set: (value: number) => { top = value; } });
  Object.defineProperty(list, 'clientHeight', { configurable: true, get: () => sizes.height });
  Object.defineProperty(list, 'scrollHeight', { configurable: true, get: () => sizes.content });
  list.getBoundingClientRect = () => ({ top: 0, bottom: sizes.height }) as DOMRect;
  [...list.querySelectorAll<HTMLElement>('[data-skill-option]')].forEach((row, index) => {
    row.getBoundingClientRect = () => ({ top: index * 50 - top, bottom: (index + 1) * 50 - top }) as DOMRect;
  });
}

const hover = (row: HTMLElement) => act(async () => { row.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })); });

it('scrolls only the list, and only to the row the arrows reach, never to the row under the pointer', async () => {
  const intoView = vi.fn();
  const before = HTMLElement.prototype.scrollIntoView;
  HTMLElement.prototype.scrollIntoView = intoView;
  try {
    const { host } = mount();
    await openButton(host);
    scrollable(scroller(), { height: 100, content: 200 });
    await hover(document.querySelector<HTMLElement>('[data-skill-option="long-to-short"]')!);
    expect(active()).toBe('long-to-short');
    expect(scroller().scrollTop).toBe(0);
    await pressIn(search()!, 'ArrowDown');
    expect(active()).toBe('montage');
    expect(scroller().scrollTop).toBe(100);
    await hover(document.querySelector<HTMLElement>('[data-skill-option="scriptwriting"]')!);
    expect(active()).toBe('scriptwriting');
    expect(scroller().scrollTop).toBe(100);
    await pressIn(search()!, 'ArrowUp');
    await pressIn(search()!, 'ArrowDown');
    expect(active()).toBe('scriptwriting');
    expect(scroller().scrollTop).toBe(0);
    expect(intoView).not.toHaveBeenCalled();
  } finally {
    HTMLElement.prototype.scrollIntoView = before;
  }
});

const tabs = () => [...document.querySelectorAll<HTMLElement>('[data-skill-tab]')];
const currentTab = () => tabs().filter((tab) => tab.getAttribute('aria-current') === 'true').map((tab) => tab.dataset.skillTab);

function groupsAt(offsets: Record<string, number>) {
  for (const [key, offset] of Object.entries(offsets)) {
    const group = document.querySelector<HTMLElement>(`[data-skill-group="${key}"]`)!;
    Object.defineProperty(group, 'offsetTop', { configurable: true, get: () => offset });
  }
}

it('puts a tab for each group above the list that jumps to the group, keeps focus where it is, and marks the group at the top', async () => {
  const { host } = mount({}, {}, GROUPED);
  await openButton(host);
  const bar = document.querySelector<HTMLElement>('[data-skill-tabs]')!;
  expect(bar.contains(scroller())).toBe(false);
  expect(bar.compareDocumentPosition(scroller()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(search()!.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  expect(tabs().map((tab) => tab.dataset.skillTab)).toEqual(['method', 'ability', 'theme', 'mine']);
  expect(tabs().map((tab) => tab.textContent)).toEqual([t('chatGen.methodSkills'), t('chatGen.abilitySkills'), t('chatGen.themeSkills'), t('chatGen.mySkills')]);
  expect(tabs().every((tab) => tab instanceof HTMLButtonElement && tab.type === 'button')).toBe(true);
  expect(currentTab()).toEqual(['method']);
  expect(scroller().querySelectorAll('[data-skill-heading]')).toHaveLength(4);
  scrollable(scroller(), { height: 100, content: 1000 });
  groupsAt({ method: 4, ability: 80, theme: 230, mine: 330 });
  const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
  await act(async () => { tabs()[2]!.dispatchEvent(down); });
  expect(down.defaultPrevented).toBe(true);
  await act(async () => tabs()[2]!.click());
  expect(list()).not.toBeNull();
  expect(document.activeElement).toBe(search());
  expect(scroller().scrollTop).toBe(230);
  expect(active()).toBe('creative-style-glass');
  expect(currentTab()).toEqual(['theme']);
  await act(async () => { scroller().scrollTop = 100; scroller().dispatchEvent(new Event('scroll')); });
  expect(currentTab()).toEqual(['ability']);
  expect(active()).toBe('creative-style-glass');
  await act(async () => tabs()[0]!.click());
  expect(scroller().scrollTop).toBe(0);
  expect(active()).toBe('montage');
  expect(currentTab()).toEqual(['method']);
  await searchFor('scri');
  expect(tabs().map((tab) => tab.dataset.skillTab)).toEqual(['ability', 'mine']);
  await searchFor('narrat');
  expect(document.querySelector('[data-skill-tabs]')).toBeNull();
});

it('has no tabs for a list of one group, and tabs over the list a slash opens', async () => {
  const one = mount();
  await openButton(one.host);
  expect(document.querySelector('[data-skill-tabs]')).toBeNull();
  await pressIn(search()!, 'Escape');
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  const { host } = mount({}, {}, GROUPED);
  await typeInto(host, '/');
  expect(tabs().map((tab) => tab.dataset.skillTab)).toEqual(['method', 'ability', 'theme', 'mine']);
  await act(async () => tabs()[3]!.click());
  expect(active()).toBe('my-cut');
  expect(document.activeElement).not.toBe(tabs()[3]);
});

it('pops the list up from the Skills button when the button opens it, and over the box when a slash does', async () => {
  const { host } = mount();
  await openButton(host);
  expect(list()!.dataset.skillAnchor).toBe('button');
  expect(host.contains(list())).toBe(false);
  expect(list()!.closest('[data-radix-popper-content-wrapper]')).not.toBeNull();
  await pressIn(search()!, 'Escape');
  await typeInto(host, '/');
  expect(list()!.dataset.skillAnchor).toBe('editor');
  expect(host.contains(list())).toBe(true);
  expect(list()!.closest('[data-radix-popper-content-wrapper]')).toBeNull();
});

const PREVIEWED: ChatSkillOption[] = [
  { name: 'creative-style-glass', title: 'Glass', line: 'Frosted cards beside the speaker.', pireel: true, kind: 'theme', image: '/creative-skills/glass.webp', preview: { video: '/creative-skills/glass.mp4', poster: '/creative-skills/glass.webp' } },
  { name: 'creative-style-retro', title: 'Retro', line: 'Old film.', pireel: true, kind: 'theme', image: '/creative-skills/retro.webp' },
  { name: 'music', title: 'Music', line: 'Scores the cut.', pireel: true, kind: 'ability', image: '/skill-art/music.webp' },
];

const previewButton = (name: string) => document.querySelector<HTMLButtonElement>(`[data-skill-preview="${name}"]`);
const viewerVideo = () => document.querySelector<HTMLVideoElement>('[role="dialog"] video');

it('offers a preview over the picture of a theme with an example video, and none for another skill or a theme without one', async () => {
  const { host } = mount({}, {}, PREVIEWED);
  await openButton(host);
  const glass = previewButton('creative-style-glass')!;
  expect(glass).not.toBeNull();
  expect(glass.getAttribute('aria-label')).toBe(t('chatGen.previewTheme'));
  expect(glass.closest('[data-skill-option]')).toBeNull();
  expect(glass.closest('[data-skill-row]')!.querySelector('[data-skill-option]')!.getAttribute('data-skill-option')).toBe('creative-style-glass');
  expect(previewButton('creative-style-retro')).toBeNull();
  expect(previewButton('music')).toBeNull();
});

it('plays a theme\'s example full screen without picking it or closing the list, and comes back to the search where it was', async () => {
  const { host } = mount({}, {}, PREVIEWED);
  await openButton(host);
  await searchFor('gl');
  expect(document.activeElement).toBe(search());
  await act(async () => {
    previewButton('creative-style-glass')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
    previewButton('creative-style-glass')!.click();
  });
  expect(viewerVideo()!.getAttribute('src')).toBe('/creative-skills/glass.mp4');
  expect(viewerVideo()!.getAttribute('poster')).toBe('/creative-skills/glass.webp');
  expect(document.querySelector('[role="dialog"]')!.textContent).toContain('Glass');
  expect(list()).not.toBeNull();
  expect(pills(host)).toEqual([]);
  await act(async () => { document.querySelector('[role="dialog"]')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); });
  expect(list()).not.toBeNull();
  await act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })); });
  await flush();
  expect(viewerVideo()).toBeNull();
  expect(list()).not.toBeNull();
  expect(search()!.value).toBe('gl');
  expect(document.activeElement).toBe(search());
  expect(pills(host)).toEqual([]);
});

it('previews from the list a slash opens and comes back to the words with the list still open', async () => {
  const { host } = mount({}, {}, PREVIEWED);
  await typeInto(host, 'Make it /gl');
  expect(rows()).toEqual(['creative-style-glass']);
  await act(async () => previewButton('creative-style-glass')!.click());
  expect(viewerVideo()!.getAttribute('src')).toBe('/creative-skills/glass.mp4');
  const close = [...document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')].find((button) => !button.hasAttribute('data-skill-preview'))!;
  await act(async () => close.click());
  await flush();
  expect(viewerVideo()).toBeNull();
  expect(rows()).toEqual(['creative-style-glass']);
  expect(document.activeElement).toBe(editor(host));
  expect(editor(host).textContent).toBe('Make it /gl');
  await press(host, 'Enter');
  expect(pills(host)).toEqual(['creative-style-glass']);
});

it('sends a picked theme like a skill, by its package name', async () => {
  const { host, send } = mount({}, {}, GROUPED);
  await typeInto(host, '/glass');
  expect(rows()).toEqual(['creative-style-glass']);
  await press(host, 'Enter');
  expect(pills(host)).toEqual(['creative-style-glass']);
  await typeMore(host, 'make it');
  await act(async () => sendButton(host).click());
  await flush();
  expect(send.mock.calls[0]![0]).toMatchObject({ skills: ['creative-style-glass'], text: 'Glass make it' });
});

it('sends the picked skills in the order they sit, each named in its place in the words, and clears them', async () => {
  const { host, send } = mount();
  act(() => void addChatQuote('p1', { source: 'docs/Hook.md', text: 'Only this' }));
  await typeInto(host, 'Use /');
  await press(host, 'Enter');
  await typeMore(host, 'then /tal');
  await press(host, 'Enter');
  await typeMore(host, 'for the hook.');
  await act(async () => sendButton(host).click());
  await flush();
  const sent = send.mock.calls[0]![0] as ChatAgentMessage;
  expect(sent.skills).toEqual(['scriptwriting', 'talking-head']);
  expect(sent.text).toBe('docs/Hook.md:\n> Only this\n\nUse Write a script then Talking head for the hook.');
  expect(sent.shown).toBe(`docs/Hook.md:\n> Only this\n\nUse ${skillToken('scriptwriting', 'Write a script')} then ${skillToken('talking-head', 'Talking head')} for the hook.`);
  expect(pills(host)).toEqual([]);
  expect(skillsButton(host)!.disabled).toBe(false);
});

it('can send a skill alone', async () => {
  const { host, send } = mount();
  expect(sendButton(host).disabled).toBe(true);
  await typeInto(host, '/');
  await press(host, 'Enter');
  expect(sendButton(host).disabled).toBe(false);
  await act(async () => sendButton(host).click());
  await flush();
  expect(send.mock.calls[0]![0]).toMatchObject({ text: 'Write a script', shown: skillToken('scriptwriting', 'Write a script'), skills: ['scriptwriting'] });
});

it('looks as before for a box given no skills', async () => {
  const { host } = mount({}, { skills: undefined });
  await typeInto(host, '/');
  expect(list()).toBeNull();
  expect(skillsButton(host)).toBeNull();
  expect(host.querySelector('[data-composer-add]')).not.toBeNull();
});
