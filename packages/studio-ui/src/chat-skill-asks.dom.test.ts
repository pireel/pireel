/** @vitest-environment jsdom */
import { act, createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatAgentComposer } from '@pireel/studio-ui/chat-agent-composer';
import type { ComposerHandle } from '@pireel/studio-ui/chat-composer';
import { askChatSkill, takeChatSkillAsks } from '@pireel/studio-ui/chat-skill-asks';
import { setStudioLocale } from '@pireel/studio-ui/i18n';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: ReturnType<typeof createRoot>[] = [];
beforeEach(() => setStudioLocale('en'));
afterEach(() => {
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
  takeChatSkillAsks('p1');
});

function mount() {
  const box = { busy: false, ready: true, placeholder: 'Message Codex', fresh: true, send: vi.fn(), stop: vi.fn() };
  const methods = createRef<ComposerHandle | null>() as { current: ComposerHandle | null };
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(ChatAgentComposer, { box, methodsRef: methods, elements: [], projectId: 'p1', timelineFramePickActive: false, timelineFramePickBusy: false, timelineFramePickAvailable: false })));
  return { box, host };
}

const editor = (host: HTMLElement) => host.querySelector<HTMLElement>('[contenteditable="true"]')!;

it('puts a skill asked for elsewhere into the box as a picked skill, focuses it and sends nothing', () => {
  const { box, host } = mount();
  act(() => askChatSkill('p1', { name: 'scriptwriting', title: 'Write', line: 'Write the script', kind: 'method', pireel: true }));
  expect([...host.querySelectorAll('[data-chat-skill]')].map((node) => node.getAttribute('data-chat-skill'))).toEqual(['scriptwriting']);
  expect(document.activeElement).toBe(editor(host));
  act(() => askChatSkill('p1', { name: 'scriptwriting', title: 'Write', line: 'Write the script', kind: 'method', pireel: true }));
  expect(host.querySelectorAll('[data-chat-skill]')).toHaveLength(1);
  expect(box.send).not.toHaveBeenCalled();
  expect(takeChatSkillAsks('p1')).toEqual([]);
});

it('writes an ability skill as its editable request, and takes an ask made before the box was there', () => {
  askChatSkill('p1', { name: 'footage-sheet', title: 'Footage sheet', line: '', kind: 'ability', pireel: true, prompt: { text: 'Turn these clips into a footage sheet: group them by moment', blank: 'group them by moment' } });
  const { host } = mount();
  expect(editor(host).textContent).toContain('Turn these clips into a footage sheet: group them by moment');
  expect(window.getSelection()?.toString()).toBe('group them by moment');
});
