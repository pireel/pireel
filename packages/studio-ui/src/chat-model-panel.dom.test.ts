/** @vitest-environment jsdom */
import { act, createElement, StrictMode, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AgentGenerationModels, AgentGenerationModelsChange } from '@pireel/studio-engine/agent-generation-models';
import { setStudioProviders, studioProviders } from '@pireel/studio-engine/providers';
import { ChatAgentChoiceContext, provideChatAgents, type ChatAgentChoice, type ChatAgentOption, type ChatAgents } from '@pireel/studio-ui/chat-agents';
import { chatAgentStatusLabel, ChatModelPicker, openModelPanel } from '@pireel/studio-ui/chat-model-picker';
import { setStudioLocale, t } from '@pireel/studio-ui/i18n';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: ReturnType<typeof createRoot>[] = [];
const before = studioProviders();
beforeEach(() => {
  setStudioLocale('en');
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(() => {
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
  provideChatAgents(null);
  setStudioProviders(before);
  vi.unstubAllGlobals();
});

const SOL = { id: 'gpt-6.2-sol', name: '6.2 Sol', description: 'Fast, go-to model for coding and everyday work.' };
const AGENTS: ChatAgentOption[] = [
  { id: 'gemini', name: 'Gemini', status: 'unknown', icon: '/model-icons/google.svg' },
  { id: 'codex', name: 'Codex', status: 'connected', icon: '/model-icons/openai.svg', models: [SOL, { id: 'gpt-6.2', name: '6.2' }], model: 'gpt-6.2' },
  { id: 'claude', name: 'Claude Code', status: 'signed-out' },
  { id: 'workbuddy', name: 'WorkBuddy', status: 'working' },
  { id: 'cursor', name: 'Cursor', status: 'missing' },
];

function mount(choice: Partial<ChatAgentChoice> = {}, agents: ChatAgentOption[] = AGENTS, extra: Partial<ChatAgents> = {}, wrap = (node: ReactElement) => node) {
  provideChatAgents({ list: () => agents, subscribe: () => () => {}, loaded: () => true, Conversation: () => null, pireelModels: () => ['sonnet', 'opus'], ...extra });
  const pick = vi.fn();
  const value: ChatAgentChoice = { value: 'codex', pick, ...choice };
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(wrap(createElement(ChatAgentChoiceContext.Provider, { value }, createElement(ChatModelPicker, { disabled: false })))));
  return { pick, trigger: host.querySelector('button')! };
}

const open = async (trigger: HTMLButtonElement) => { await act(async () => { trigger.click(); }); };
const panel = () => document.querySelector<HTMLElement>('[data-model-panel]');
const headers = () => [...document.querySelectorAll<HTMLElement>('[data-model-agent]')];
const agentRows = () => [...document.querySelectorAll<HTMLElement>('button[role="option"][data-model-agent]')];
const agentRow = (id: string) => document.querySelector<HTMLElement>(`button[role="option"][data-model-agent="${id}"]`)!;
const showAgent = async (id: string) => { await act(async () => { agentRow(id).click(); }); };
const shownAgent = () => agentRows().find((row) => row.getAttribute('aria-selected') === 'true')?.dataset.modelAgent;
const modelList = () => document.querySelector<HTMLElement>('[data-model-list]')!;
const options = () => [...document.querySelectorAll<HTMLElement>('[data-model-option]')];
const optionIds = () => options().map((row) => row.dataset.modelOption);
const checked = () => options().filter((row) => row.querySelector('svg')).map((row) => row.dataset.modelOption);
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const type = async (input: HTMLInputElement, text: string) => {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

it('lists the agents on the left, Pireel first, then the connected ones, then the others greyed, and the models of the one in use on the right', async () => {
  const { trigger } = mount();
  await open(trigger);
  expect(panel()!.className).toContain('w-[22rem]');
  const agents = document.querySelector<HTMLElement>(`[role="listbox"][aria-label="${t('chatGen.modelPanel.agents')}"]`)!;
  expect(agents.querySelectorAll('[data-model-agent]')).toHaveLength(6);
  expect(agentRows().map((row) => row.dataset.modelAgent)).toEqual(['pireel', 'codex', 'workbuddy', 'gemini', 'claude', 'cursor']);
  expect(agentRows().map((row) => row.dataset.connected)).toEqual(['true', 'true', 'true', 'false', 'false', 'false']);
  expect(agentRows()[3]!.textContent).toBe('Gemini');
  expect(agentRows()[3]!.querySelector('.opacity-50')).not.toBeNull();
  expect(agentRows()[3]!.querySelector('.rounded-full')).not.toBeNull();
  expect(agentRows()[1]!.querySelector('img')?.getAttribute('src')).toBe('/model-icons/openai.svg');
  expect(agentRows()[0]!.querySelector('svg[aria-label="Pireel"]')).not.toBeNull();
  expect(shownAgent()).toBe('codex');
  expect(document.querySelectorAll('[data-model-agent-current]')).toHaveLength(1);
  expect(agentRow('codex').hasAttribute('data-model-agent-current')).toBe(true);
  expect(modelList().getAttribute('aria-label')).toBe('Codex');
  expect(optionIds()).toEqual(['codex:gpt-6.2-sol', 'codex:gpt-6.2']);
  const sol = options()[0]!;
  expect(sol.textContent).toContain('6.2 Sol');
  expect(sol.textContent).not.toContain(SOL.description);
  expect(sol.getAttribute('title')).toBe(SOL.description);
  await showAgent('pireel');
  expect(shownAgent()).toBe('pireel');
  expect(panel()).not.toBeNull();
  expect(optionIds()).toEqual(['pireel:sonnet', 'pireel:opus']);
  expect(options()[0]!.textContent).toContain('Sonnet');
  expect(options()[0]!.textContent).toContain('5.5');
  await showAgent('workbuddy');
  expect(optionIds()).toEqual(['workbuddy:']);
  expect(options()[0]!.textContent).toBe(t('chatGen.modelPanel.defaultModel'));
  await showAgent('gemini');
  expect(optionIds()).toEqual([]);
  expect(modelList().textContent).toContain('Not connected');
  expect(document.querySelector('[data-model-tab]')).toBeNull();
  expect(document.querySelector('[data-model-search]')).not.toBeNull();
});

it('checks the model the agent reports until the creator picks one, and shows it on the button', async () => {
  const reported = mount();
  expect(reported.trigger.textContent).toBe('6.2');
  await open(reported.trigger);
  expect(checked()).toEqual(['codex:gpt-6.2']);
  act(() => roots.pop()!.unmount());
  document.body.innerHTML = '';
  const picked = mount({ agentModel: 'gpt-6.2-sol' });
  expect(picked.trigger.textContent).toBe('6.2 Sol');
  expect(picked.trigger.title).toBe('Codex · 6.2 Sol');
  await open(picked.trigger);
  expect(checked()).toEqual(['codex:gpt-6.2-sol']);
  expect(options().find((row) => row.dataset.modelOption === 'codex:gpt-6.2-sol')!.getAttribute('aria-selected')).toBe('true');
});

it('checks Pireel\'s model when Pireel answers', async () => {
  const { trigger } = mount({ value: 'pireel', model: 'opus' });
  expect(trigger.textContent).toBe('Opus');
  expect(trigger.querySelector('svg[aria-label="Pireel"]')).not.toBeNull();
  await open(trigger);
  expect(checked()).toEqual(['pireel:opus']);
});

it('picks the agent and model and closes', async () => {
  const { trigger, pick } = mount();
  await open(trigger);
  await act(async () => { options()[0]!.click(); });
  expect(pick).toHaveBeenCalledWith('codex', 'gpt-6.2-sol');
  expect(panel()).toBeNull();
  await open(trigger);
  expect(shownAgent()).toBe('codex');
  await showAgent('pireel');
  expect(pick).toHaveBeenCalledTimes(1);
  await act(async () => { options()[0]!.click(); });
  expect(pick).toHaveBeenLastCalledWith('pireel', 'sonnet');
});

it('picks an agent without a list of models through its default row', async () => {
  const { trigger, pick } = mount({ value: 'workbuddy' });
  expect(trigger.textContent).toBe('WorkBuddy');
  await open(trigger);
  expect(checked()).toEqual(['workbuddy:']);
  await act(async () => { document.querySelector<HTMLElement>('[data-model-option="workbuddy:"]')!.click(); });
  expect(pick).toHaveBeenCalledWith('workbuddy');
});

it('connects an agent from its row, showing that it is busy, under StrictMode', async () => {
  let finish = () => {};
  const connect = vi.fn(() => new Promise<void>((resolve) => { finish = resolve; }));
  const { trigger } = mount({}, AGENTS, { connect }, (node) => createElement(StrictMode, null, node));
  await open(trigger);
  expect(document.querySelector('[data-model-connect]')).toBeNull();
  await showAgent('gemini');
  expect(modelList().textContent).toContain(chatAgentStatusLabel('unknown'));
  const button = document.querySelector<HTMLButtonElement>('[data-model-connect="gemini"]')!;
  expect(button.textContent).toBe(t('chatGen.modelPanel.connect'));
  expect(document.querySelectorAll('[data-model-connect]')).toHaveLength(1);
  await act(async () => { button.click(); });
  expect(connect).toHaveBeenCalledWith('gemini');
  expect(button.querySelector('[role="status"]')).not.toBeNull();
  await act(async () => { finish(); });
  expect(button.querySelector('[role="status"]')).toBeNull();
});

it('offers no connect button where agents cannot be connected from here, and sends a signed-out agent to sign in', async () => {
  const { trigger, pick } = mount();
  await open(trigger);
  await showAgent('gemini');
  expect(document.querySelector('[data-model-connect]')).toBeNull();
  await showAgent('claude');
  expect(modelList().textContent).toContain(chatAgentStatusLabel('signed-out'));
  await act(async () => { document.querySelector<HTMLElement>('[data-model-signin="claude"]')!.click(); });
  expect(pick).toHaveBeenCalledWith('claude');
  expect(panel()).toBeNull();
});

it('searches a long list by model name, id or agent name in one list of results and hides groups left empty', async () => {
  const many = Array.from({ length: 12 }, (_, index) => ({ id: `m-${index}`, name: `Model ${index}` }));
  const agents: ChatAgentOption[] = [{ ...AGENTS[1]!, models: [SOL, ...many] }, AGENTS[3]!, AGENTS[2]!];
  const { trigger } = mount({ agentModel: SOL.id }, agents);
  await open(trigger);
  const search = document.querySelector<HTMLInputElement>('[data-model-search]')!;
  expect(search.placeholder).toBe(t('chatGen.modelPanel.search'));
  expect(document.activeElement).toBe(search);
  expect(agentRows().map((row) => row.dataset.modelAgent)).toEqual(['pireel', 'codex', 'workbuddy', 'claude']);
  expect(optionIds()).toHaveLength(13);
  await type(search, 'o');
  expect(agentRows()).toEqual([]);
  expect(headers().map((header) => header.dataset.modelAgent)).toEqual(['pireel', 'codex', 'workbuddy', 'claude']);
  expect(optionIds().slice(0, 3)).toEqual(['pireel:sonnet', 'pireel:opus', 'codex:gpt-6.2-sol']);
  await type(search, 'SOL');
  expect(optionIds()).toEqual(['codex:gpt-6.2-sol']);
  expect(headers().map((header) => header.dataset.modelAgent)).toEqual(['codex']);
  await type(search, 'm-11');
  expect(optionIds()).toEqual(['codex:m-11']);
  await type(search, 'workbuddy');
  expect(optionIds()).toEqual(['workbuddy:']);
  await type(search, 'claude');
  expect(headers().map((header) => header.dataset.modelAgent)).toEqual(['claude']);
  expect(headers()[0]!.textContent).toContain(chatAgentStatusLabel('signed-out'));
  await type(search, '');
  expect(agentRows()).toHaveLength(4);
  expect(shownAgent()).toBe('codex');
});

it('sets the reasoning effort with three buttons', async () => {
  const pickEffort = vi.fn();
  const { trigger } = mount({ effort: 'medium', pickEffort });
  expect(trigger.textContent).toBe('6.2');
  expect(trigger.title).toBe('Codex · 6.2 · Medium');
  await open(trigger);
  const buttons = [...document.querySelectorAll<HTMLElement>('[data-model-effort]')];
  expect(buttons.map((button) => button.dataset.modelEffort)).toEqual(['low', 'medium', 'high']);
  expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
  await act(async () => { buttons[0]!.click(); });
  expect(pickEffort).toHaveBeenCalledWith('low');
  expect(panel()).not.toBeNull();
});

const CATALOG: Record<string, { id: string; name: string }[]> = {
  image: [{ id: 'gpt-image', name: 'GPT Image' }, { id: 'gpt-image-2-6', name: 'GPT Image 2.6' }],
  video: [{ id: 'seedance', name: 'Seedance' }, { id: 'kling', name: 'Kling' }],
};

function generationModels(start: AgentGenerationModels) {
  let picked = start;
  const saved: AgentGenerationModelsChange[] = [];
  setStudioProviders({
    ...before,
    request: async (input) => Response.json({ models: CATALOG[new URL(String(input), 'http://app.test').searchParams.get('kind') ?? ''] ?? [] }),
    agentModels: {
      get: async () => picked,
      set: async (next) => {
        saved.push(next);
        picked = Object.fromEntries(Object.entries({ ...picked, ...next }).filter(([, id]) => id)) as AgentGenerationModels;
        return picked;
      },
    },
  });
  return saved;
}

const genRows = () => [...document.querySelectorAll<HTMLElement>('[data-composer-model-option]')];
const genChecked = () => genRows().filter((row) => row.querySelector('svg')).map((row) => row.dataset.composerModelOption);
const showTab = async (tab: string) => {
  await act(async () => { document.querySelector<HTMLElement>(`[data-model-tab="${tab}"]`)!.click(); });
  await flush();
};

it('offers each connected agent\'s own image model first, then Pireel, then the agents that are not connected, and no agent for video', async () => {
  generationModels({});
  const signedOut: ChatAgentOption[] = AGENTS.map((agent) => agent.id === 'workbuddy' ? { ...agent, status: 'signed-out' } : agent.id === 'claude' ? { ...agent, status: 'connected' } : agent);
  const connect = vi.fn(async () => {});
  const { trigger } = mount({}, signedOut, { connect });
  await open(trigger);
  await showAgent('claude');
  await showTab('image');
  expect(agentRows().map((row) => row.dataset.modelAgent)).toEqual(['codex', 'pireel', 'gemini']);
  expect(agentRows().map((row) => row.dataset.connected)).toEqual(['true', 'true', 'false']);
  expect(agentRows()[0]!.querySelector('img')?.getAttribute('src')).toBe('/model-icons/openai.svg');
  expect(agentRows()[2]!.querySelector('.opacity-50')).not.toBeNull();
  expect(shownAgent()).toBe('pireel');
  expect(genRows().map((row) => row.dataset.composerModelOption)).toEqual(['auto', 'gpt-image', 'gpt-image-2-6']);
  await showAgent('codex');
  expect(genRows().map((row) => [row.dataset.composerModelOption, row.textContent])).toEqual([['agent:codex', 'GPT Image 2']]);
  await showAgent('gemini');
  expect(modelList().textContent).toContain(chatAgentStatusLabel('unknown'));
  await act(async () => { document.querySelector<HTMLElement>('[data-model-connect="gemini"]')!.click(); });
  expect(connect).toHaveBeenCalledWith('gemini');
  await showTab('video');
  expect(agentRows()).toEqual([]);
  expect(headers().map((header) => header.dataset.modelAgent)).toEqual(['pireel']);
  expect(genRows().map((row) => row.dataset.composerModelOption)).toEqual(['auto', 'seedance', 'kling']);
});

it('saves an agent\'s own image generation as agent:<id> and checks it instead of Auto, naming the model it uses, with no WorkBuddy and no own-generation wording anywhere', async () => {
  const saved = generationModels({});
  const { trigger } = mount({}, [...AGENTS.map((agent) => agent.id === 'gemini' ? { ...agent, status: 'connected' as const } : agent), { id: 'antigravity', name: 'Antigravity', status: 'connected' }]);
  await open(trigger);
  await showTab('image');
  expect(agentRows().map((row) => row.dataset.modelAgent)).toEqual(['gemini', 'codex', 'antigravity', 'pireel']);
  expect(shownAgent()).toBe('pireel');
  expect(genChecked()).toEqual(['auto']);
  await showAgent('gemini');
  expect(genRows().map((row) => row.textContent)).toEqual(['Nano Banana']);
  await showAgent('antigravity');
  expect(genRows().map((row) => row.textContent)).toEqual(['Nano Banana']);
  await showAgent('codex');
  await act(async () => { document.querySelector<HTMLElement>('[data-composer-model-option="agent:codex"]')!.click(); });
  expect(saved).toEqual([{ imageModelId: 'agent:codex' }]);
  expect(genChecked()).toEqual(['agent:codex']);
  expect(agentRow('codex').hasAttribute('data-model-agent-current')).toBe(true);
  expect(agentRow('pireel').hasAttribute('data-model-agent-current')).toBe(false);
  expect(panel()).not.toBeNull();
  expect(panel()!.textContent).not.toContain('WorkBuddy');
  await showTab('video');
  expect(panel()!.textContent).not.toContain('WorkBuddy');
  await showTab('image');
  await showAgent('pireel');
  await act(async () => { document.querySelector<HTMLElement>('[data-composer-model-option="auto"]')!.click(); });
  expect(saved).toEqual([{ imageModelId: 'agent:codex' }, { imageModelId: null }]);
  expect(genChecked()).toEqual(['auto']);
  expect(t('chatGen.modelPanel.own.image')).toBe('chatGen.modelPanel.own.image');
  expect(t('chatGen.modelPanel.own.video')).toBe('chatGen.modelPanel.own.video');
});

const press = (key: string) => act(async () => {
  (document.activeElement ?? panel()!).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
});
const focused = () => (document.activeElement as HTMLElement | null)?.dataset;

it('walks a column with up and down round the ends, moves between agents and models with left and right, and changes tab only at the edges', async () => {
  generationModels({ imageModelId: 'gpt-image-2-6' });
  const { trigger } = mount();
  await open(trigger);
  await flush();
  await press('ArrowDown');
  expect(focused()?.modelOption).toBe('codex:gpt-6.2-sol');
  await press('ArrowDown');
  expect(focused()?.modelOption).toBe('codex:gpt-6.2');
  await press('ArrowDown');
  expect(focused()?.modelOption).toBe('codex:gpt-6.2-sol');
  await press('ArrowUp');
  expect(focused()?.modelOption).toBe('codex:gpt-6.2');
  await press('ArrowLeft');
  expect(focused()?.modelAgent).toBe('codex');
  expect(document.querySelector('[data-model-tab="chat"]')!.getAttribute('aria-selected')).toBe('true');
  await press('ArrowUp');
  expect(focused()?.modelAgent).toBe('pireel');
  expect(shownAgent()).toBe('pireel');
  expect(optionIds()).toEqual(['pireel:sonnet', 'pireel:opus']);
  await press('ArrowUp');
  expect(focused()?.modelAgent).toBe('cursor');
  expect(shownAgent()).toBe('cursor');
  await press('ArrowRight');
  expect(focused()?.modelAgent).toBe('cursor');
  expect(document.querySelector('[data-model-tab="chat"]')!.getAttribute('aria-selected')).toBe('true');
  await press('ArrowDown');
  expect(focused()?.modelAgent).toBe('pireel');
  await press('ArrowRight');
  expect(focused()?.modelOption).toBe('pireel:sonnet');
  await press('ArrowLeft');
  await press('ArrowDown');
  expect(shownAgent()).toBe('codex');
  await press('ArrowRight');
  expect(focused()?.modelOption).toBe('codex:gpt-6.2');
  await press('ArrowRight');
  await flush();
  expect(document.querySelector('[data-model-tab="image"]')!.getAttribute('aria-selected')).toBe('true');
  expect(shownAgent()).toBe('pireel');
  expect(focused()?.composerModelOption).toBe('gpt-image-2-6');
  await press('ArrowLeft');
  expect(focused()?.modelAgent).toBe('pireel');
  await press('ArrowLeft');
  await flush();
  expect(document.querySelector('[data-model-tab="chat"]')!.getAttribute('aria-selected')).toBe('true');
  expect(shownAgent()).toBe('codex');
  expect(focused()?.modelOption).toBe('codex:gpt-6.2');
  await press('ArrowLeft');
  await press('ArrowLeft');
  await flush();
  expect(document.querySelector('[data-model-tab="music"]')!.getAttribute('aria-selected')).toBe('true');
  expect(focused()?.composerModelOption).toBe('music');
});

it('lists a tab with only Pireel\'s models as one list, walked as before', async () => {
  generationModels({ videoModelId: 'kling' });
  const { trigger } = mount({}, AGENTS.filter((agent) => agent.id !== 'workbuddy'));
  await open(trigger);
  await showTab('video');
  expect(agentRows()).toEqual([]);
  expect(headers().map((header) => header.dataset.modelAgent)).toEqual(['pireel']);
  expect(genRows().map((row) => row.dataset.composerModelOption)).toEqual(['auto', 'seedance', 'kling']);
  expect(genChecked()).toEqual(['kling']);
  await press('ArrowDown');
  expect(focused()?.composerModelOption).toBe('auto');
  await press('ArrowUp');
  expect(focused()?.composerModelOption).toBe('kling');
  await press('ArrowLeft');
  await flush();
  expect(document.querySelector('[data-model-tab="image"]')!.getAttribute('aria-selected')).toBe('true');
  expect(shownAgent()).toBe('pireel');
  expect(focused()?.composerModelOption).toBe('auto');
});

it('walks search results as one list', async () => {
  const many = Array.from({ length: 12 }, (_, index) => ({ id: `m-${index}`, name: `Model ${index}` }));
  const { trigger } = mount({ agentModel: SOL.id }, [{ ...AGENTS[1]!, models: [SOL, ...many] }, AGENTS[3]!]);
  await open(trigger);
  const search = document.querySelector<HTMLInputElement>('[data-model-search]')!;
  await press('ArrowDown');
  expect(focused()?.modelOption).toBe('codex:gpt-6.2-sol');
  await act(async () => { search.focus(); });
  await type(search, 'model 1');
  expect(optionIds()).toEqual(['codex:m-1', 'codex:m-10', 'codex:m-11']);
  await press('ArrowUp');
  expect(focused()?.modelOption).toBe('codex:m-11');
  await press('ArrowDown');
  expect(focused()?.modelOption).toBe('codex:m-1');
});

it('picks the models the agent generates images and video with, in their own tabs', async () => {
  const catalog: Record<string, { id: string; name: string }[]> = {
    image: [{ id: 'gpt-image', name: 'GPT Image' }, { id: 'gpt-image-2-6', name: 'GPT Image 2.6' }],
    video: [{ id: 'seedance', name: 'Seedance' }, { id: 'kling', name: 'Kling' }],
  };
  let picked: AgentGenerationModels = { imageModelId: 'retired', videoModelId: 'kling' };
  const saved: AgentGenerationModelsChange[] = [];
  setStudioProviders({
    ...before,
    request: async (input) => Response.json({ models: catalog[new URL(String(input), 'http://app.test').searchParams.get('kind') ?? ''] ?? [] }),
    agentModels: {
      get: async () => picked,
      set: async (next) => {
        saved.push(next);
        picked = Object.fromEntries(Object.entries({ ...picked, ...next }).filter(([, id]) => id)) as AgentGenerationModels;
        return picked;
      },
    },
  });
  const { trigger } = mount();
  await open(trigger);
  const tabs = [...document.querySelectorAll<HTMLElement>('[data-model-tab]')];
  expect(tabs.map((tab) => tab.dataset.modelTab)).toEqual(['chat', 'image', 'video', 'speech', 'music']);
  expect(tabs.map((tab) => tab.textContent)).toEqual(['Chat', 'Images', 'Video', 'Voiceover', 'Music']);
  expect(tabs[0]!.getAttribute('aria-selected')).toBe('true');
  await act(async () => { tabs[1]!.click(); });
  await flush();
  expect(document.querySelector('[data-model-list="image"]')).not.toBeNull();
  const rows = () => [...document.querySelectorAll<HTMLElement>('[data-composer-model-option]')];
  expect(agentRows().map((row) => row.dataset.modelAgent)).toEqual(['codex', 'pireel', 'gemini']);
  expect(rows().map((row) => row.dataset.composerModelOption)).toEqual(['auto', 'gpt-image', 'gpt-image-2-6']);
  expect(rows().filter((row) => row.querySelector('svg')).map((row) => row.dataset.composerModelOption)).toEqual(['auto']);
  await act(async () => { document.querySelector<HTMLElement>('[data-composer-model-option="gpt-image-2-6"]')!.click(); });
  expect(saved).toEqual([{ imageModelId: 'gpt-image-2-6' }]);
  expect(panel()).not.toBeNull();
  expect(rows().filter((row) => row.querySelector('svg')).map((row) => row.dataset.composerModelOption)).toEqual(['gpt-image-2-6']);
  await act(async () => { document.querySelector<HTMLElement>('[data-model-tab="video"]')!.click(); });
  await flush();
  expect(rows().filter((row) => row.querySelector('svg')).map((row) => row.dataset.composerModelOption)).toEqual(['kling']);
  await act(async () => { document.querySelector<HTMLElement>('[data-composer-model-option="auto"]')!.click(); });
  expect(saved).toEqual([{ imageModelId: 'gpt-image-2-6' }, { videoModelId: null }]);
});

it('opens on the tab a notice asks for, and on Chat for a tab it does not have', async () => {
  generationModels({});
  mount();
  expect(panel()).toBeNull();
  await act(async () => { openModelPanel('video'); });
  await flush();
  expect(panel()).not.toBeNull();
  expect(document.querySelector('[data-model-tab="video"]')!.getAttribute('aria-selected')).toBe('true');
  expect(document.querySelector('[data-model-list="video"]')).not.toBeNull();
  await act(async () => { openModelPanel('image'); });
  await flush();
  expect(document.querySelector('[data-model-list="image"]')).not.toBeNull();
  setStudioProviders(before);
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  mount();
  await act(async () => { window.dispatchEvent(new CustomEvent('pireel:model-panel', { detail: { tab: 'image' } })); });
  expect(panel()).not.toBeNull();
  expect(document.querySelector('[data-model-tab]')).toBeNull();
  expect(document.querySelector('[data-model-list="chat"]')).not.toBeNull();
});

it('installs an installable missing CLI from the model panel and lets it be cancelled while running', async () => {
  const install = vi.fn(() => new Promise<void>(() => {}));
  const cancel = vi.fn();
  const agents: ChatAgentOption[] = [
    ...AGENTS,
    { id: 'antigravity', name: 'Antigravity', status: 'missing', installable: true },
  ];
  const { trigger } = mount({}, agents, { install, cancel });
  await open(trigger);
  await showAgent('antigravity');
  const button = document.querySelector<HTMLButtonElement>('[data-model-install="antigravity"]')!;
  expect(button.textContent).toBe(t('chatGen.modelPanel.install'));
  await act(async () => { button.click(); });
  expect(install).toHaveBeenCalledWith('antigravity');
  expect(button.disabled).toBe(true);
  const cancelBtn = document.querySelector<HTMLButtonElement>('[data-model-cancel="antigravity"]')!;
  expect(cancelBtn.textContent).toBe(t('chatGen.modelPanel.cancel'));
  await act(async () => { cancelBtn.click(); });
  expect(cancel).toHaveBeenCalledWith('antigravity');
  expect(button.disabled).toBe(false);
});

it('keeps the search input mounted across tabs and short lists so the panel does not jump', async () => {
  generationModels({});
  const { trigger } = mount();
  await open(trigger);
  const search = document.querySelector<HTMLInputElement>('[data-model-search]')!;
  expect(search).not.toBeNull();
  for (const tab of ['image', 'video', 'speech', 'music', 'chat']) {
    await showTab(tab);
    expect(document.querySelector('[data-model-search]')).toBe(search);
  }
});
