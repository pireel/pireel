/** @vitest-environment jsdom */
import { act, createElement, StrictMode, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AgentGenerationModels, AgentGenerationModelsChange } from '@pireel/studio-engine/agent-generation-models';
import type { DreaminaClient, DreaminaKind, DreaminaModel, DreaminaState } from '@pireel/studio-engine/dreamina';
import { setStudioProviders, studioProviders } from '@pireel/studio-engine/providers';
import { ChatAgentChoiceContext, provideChatAgents, type ChatAgentChoice, type ChatAgentOption } from '@pireel/studio-ui/chat-agents';
import { ChatModelPicker } from '@pireel/studio-ui/chat-model-picker';
import { refreshAgentGenerationModels } from '@pireel/studio-ui/agent-generation-choice';
import { resetDreaminaStoreForTests } from '@pireel/studio-ui/dreamina-store';
import { setStudioLocale, t } from '@pireel/studio-ui/i18n';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: ReturnType<typeof createRoot>[] = [];
const before = studioProviders();
beforeEach(() => {
  setStudioLocale('en');
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(async () => {
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
  provideChatAgents(null);
  setStudioProviders(before);
  resetDreaminaStoreForTests();
  await refreshAgentGenerationModels();
  vi.unstubAllGlobals();
});

const AGENTS: ChatAgentOption[] = [
  { id: 'codex', name: 'Codex', status: 'connected', icon: '/model-icons/openai.svg' },
  { id: 'gemini', name: 'Gemini', status: 'unknown', icon: '/model-icons/google.svg' },
];
const CATALOG: Record<string, { id: string; name: string }[]> = {
  image: [{ id: 'gpt-image', name: 'GPT Image' }],
  video: [{ id: 'kling', name: 'Kling' }],
};
const model = (id: string, name: string, vip?: boolean, extra: Partial<DreaminaModel> = {}): DreaminaModel => ({ id, name, ...(vip ? { vip } : {}), modes: [], ratios: [], resolutions: [], ...extra });
const MODELS: Record<DreaminaKind, DreaminaModel[]> = {
  image: [model('seedream_5.5', 'Seedream 5.5'), model('seedream_4', 'Seedream 4', true)],
  video: [model('seedance_2', 'Seedance 2')],
  audio: [model('seed_tts_3', 'Seed TTS 3.0', false, { audio: 'speech', voices: true }), model('seedmusic', 'SeedMusic 1.0 Preview', false, { audio: 'music' }), model('seed_audio_1', 'Seed Audio 1.0', true, { audio: 'speech' })],
};
const CONNECTED: DreaminaState = { status: 'connected', region: 'cn', account: { name: 'Lin', credits: '120' } };

function fakeDreamina(start: DreaminaState) {
  let state = start;
  const listeners = new Set<(state: DreaminaState) => void>();
  const client = {
    icon: '/model-icons/dreamina.png',
    state: vi.fn(async () => state),
    connect: vi.fn(async () => state),
    cancel: vi.fn(async () => {}),
    disconnect: vi.fn(async (): Promise<DreaminaState> => ({ status: 'off' })),
    models: vi.fn(async (kind: DreaminaKind) => MODELS[kind]),
    voices: vi.fn(async (_model: string) => []),
    subscribe: vi.fn((listener: (state: DreaminaState) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; }),
  } satisfies DreaminaClient;
  const emit = (next: DreaminaState) => act(async () => { state = next; listeners.forEach((listener) => listener(next)); });
  return { client, emit };
}

function providers(start: AgentGenerationModels, dreamina?: DreaminaClient) {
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
    ...(dreamina ? { dreamina } : {}),
  });
  return saved;
}

function mount(wrap = (node: ReactElement) => node) {
  provideChatAgents({ list: () => AGENTS, subscribe: () => () => {}, loaded: () => true, Conversation: () => null });
  const value: ChatAgentChoice = { value: 'codex', pick: vi.fn() };
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(wrap(createElement(ChatAgentChoiceContext.Provider, { value }, createElement(ChatModelPicker, { disabled: false })))));
  return host.querySelector('button')!;
}

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const open = async (trigger: HTMLButtonElement) => { await act(async () => { trigger.click(); }); await flush(); };
const showTab = async (tab: string) => {
  await act(async () => { document.querySelector<HTMLElement>(`[data-model-tab="${tab}"]`)!.click(); });
  await flush();
};
const agentRows = () => [...document.querySelectorAll<HTMLElement>('button[role="option"][data-model-agent]')];
const agentRow = (id: string) => document.querySelector<HTMLElement>(`button[role="option"][data-model-agent="${id}"]`);
const showDreamina = async () => { await act(async () => { agentRow('dreamina')!.click(); }); await flush(); };
const modelList = () => document.querySelector<HTMLElement>('[data-model-list]')!;
const genRows = () => [...document.querySelectorAll<HTMLElement>('[data-composer-model-option]')];
const genChecked = () => genRows().filter((row) => row.getAttribute('aria-selected') === 'true').map((row) => row.dataset.composerModelOption);
const connectButtons = () => [...document.querySelectorAll<HTMLButtonElement>('[data-dreamina-connect]')];
const click = (element: HTMLElement) => act(async () => { element.click(); });
const press = (key: string) => act(async () => {
  document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
});

it('shows no 即梦 group on a host without it, nor on the Chat tab', async () => {
  providers({});
  const trigger = mount();
  await open(trigger);
  await showTab('image');
  expect(agentRow('dreamina')).toBeNull();
  act(() => roots.pop()!.unmount());
  document.body.innerHTML = '';
  providers({}, fakeDreamina({ status: 'off' }).client);
  await open(mount());
  expect(agentRow('dreamina')).toBeNull();
  await showTab('video');
  expect(agentRow('dreamina')).not.toBeNull();
});

it('offers both regions to connect, right before Pireel, greyed until connected', async () => {
  const { client } = fakeDreamina({ status: 'off' });
  providers({}, client);
  await open(mount());
  await showTab('image');
  expect(agentRows().map((row) => row.dataset.modelAgent)).toEqual(['codex', 'dreamina', 'pireel', 'gemini']);
  const row = agentRow('dreamina')!;
  expect(row.textContent).toBe(t('chatGen.dreamina.title'));
  expect(row.querySelector('img')!.getAttribute('src')).toBe('/model-icons/dreamina.png');
  expect(row.querySelector('.rounded-full')).not.toBeNull();
  expect(row.dataset.connected).toBe('false');
  await showDreamina();
  expect(connectButtons().map((button) => [button.dataset.dreaminaConnect, button.textContent])).toEqual([
    ['cn', 'Connect Jimeng (China)'],
    ['global', 'Connect Dreamina (global)'],
  ]);
  expect(document.querySelector('[role="alert"]')).toBeNull();
  await click(connectButtons()[1]!);
  expect(client.connect).toHaveBeenCalledWith('global');
});

it('shows that it is getting ready or waiting for the sign-in, and cancels', async () => {
  const { client, emit } = fakeDreamina({ status: 'installing', region: 'cn' });
  providers({}, client);
  await open(mount());
  await showTab('image');
  await showDreamina();
  expect(modelList().textContent).toContain(t('chatGen.dreamina.installing'));
  expect(modelList().querySelector('[role="status"]')).not.toBeNull();
  expect(connectButtons()).toEqual([]);
  await click(document.querySelector<HTMLElement>('[data-dreamina-cancel]')!);
  expect(client.cancel).toHaveBeenCalledTimes(1);
  await emit({ status: 'signing-in', region: 'cn' });
  expect(modelList().textContent).toContain('Sign in in the window that opened');
  expect(agentRow('dreamina')!.textContent).toBe('Jimeng');
  expect(document.querySelector('[data-dreamina-cancel]')!.textContent).toBe(t('chatGen.dreamina.cancel'));
});

it('says what failed, and asks a signed-out account to sign in again or connect the other region', async () => {
  const { client, emit } = fakeDreamina({ status: 'off', failed: 'install' });
  providers({}, client);
  await open(mount());
  await showTab('video');
  await showDreamina();
  expect(document.querySelector('[role="alert"]')!.textContent).toBe(t('chatGen.dreamina.failed.install'));
  expect(connectButtons()).toHaveLength(2);
  await emit({ status: 'signed-out', region: 'cn', failed: 'sign-in' });
  expect(document.querySelector('[role="alert"]')!.textContent).toBe('Sign-in failed. Try again.');
  expect(connectButtons().map((button) => [button.dataset.dreaminaConnect, button.textContent])).toEqual([
    ['cn', t('chatGen.dreamina.signIn')],
    ['global', 'Connect Dreamina (global)'],
  ]);
  await click(connectButtons()[0]!);
  expect(client.connect).toHaveBeenCalledWith('cn');
});

it('lists the models of the tab once connected, saves the pick as dreamina:<model>, and signs out', async () => {
  const { client } = fakeDreamina(CONNECTED);
  const saved = providers({}, client);
  await open(mount());
  await showTab('image');
  await showDreamina();
  expect(agentRow('dreamina')!.dataset.connected).toBe('true');
  expect(agentRow('dreamina')!.textContent).toBe('Jimeng');
  expect(genRows().map((row) => row.dataset.composerModelOption)).toEqual(['dreamina:seedream_5.5', 'dreamina:seedream_4']);
  expect(genRows()[1]!.textContent).toContain(t('chatGen.dreamina.vip'));
  expect(genChecked()).toEqual([]);
  const footer = document.querySelector<HTMLElement>('[data-dreamina-account]')!;
  expect(footer.textContent).toContain('Lin');
  expect(footer.textContent).toContain('120 credits');
  await click(genRows()[0]!);
  expect(saved).toEqual([{ imageModelId: 'dreamina:seedream_5.5' }]);
  expect(genChecked()).toEqual(['dreamina:seedream_5.5']);
  expect(agentRow('dreamina')!.hasAttribute('data-model-agent-current')).toBe(true);
  expect(agentRow('pireel')!.hasAttribute('data-model-agent-current')).toBe(false);
  await showTab('video');
  await showDreamina();
  expect(genRows().map((row) => row.dataset.composerModelOption)).toEqual(['dreamina:seedance_2']);
  expect(client.models.mock.calls.map(([kind]) => kind)).toEqual(['image', 'video']);
  await click(document.querySelector<HTMLElement>('[data-dreamina-signout]')!);
  expect(client.disconnect).toHaveBeenCalledTimes(1);
  expect(genRows()).toEqual([]);
  expect(connectButtons()).toHaveLength(2);
});

it('opens on 即梦 when its model is the pick, and walks its models with the arrow keys, skipping the account line', async () => {
  const { client } = fakeDreamina(CONNECTED);
  providers({ imageModelId: 'dreamina:seedream_4' }, client);
  await open(mount());
  await showTab('image');
  expect(agentRows().find((row) => row.getAttribute('aria-selected') === 'true')?.dataset.modelAgent).toBe('dreamina');
  expect(genChecked()).toEqual(['dreamina:seedream_4']);
  act(() => genRows()[0]!.focus());
  await press('ArrowDown');
  expect((document.activeElement as HTMLElement).dataset.composerModelOption).toBe('dreamina:seedream_4');
  await press('ArrowDown');
  expect((document.activeElement as HTMLElement).dataset.composerModelOption).toBe('dreamina:seedream_5.5');
  await press('ArrowUp');
  expect((document.activeElement as HTMLElement).dataset.composerModelOption).toBe('dreamina:seedream_4');
});

it('finds 即梦 models in search like any other', async () => {
  const many = Array.from({ length: 12 }, (_, index) => model(`m-${index}`, `Model ${index}`));
  const { client } = fakeDreamina(CONNECTED);
  client.models.mockImplementation(async (kind: DreaminaKind) => (kind === 'image' ? [...MODELS.image, ...many] : []));
  providers({}, client);
  await open(mount());
  await showTab('image');
  await showDreamina();
  const search = document.querySelector<HTMLInputElement>('[data-model-search]')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(search, 'seedream');
    search.dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(genRows().map((row) => row.dataset.composerModelOption)).toEqual(['dreamina:seedream_5.5', 'dreamina:seedream_4']);
});

it('fetches the model list once under StrictMode', async () => {
  const { client } = fakeDreamina(CONNECTED);
  providers({}, client);
  await open(mount((node) => createElement(StrictMode, null, node)));
  await showTab('image');
  await showDreamina();
  expect(genRows()).toHaveLength(2);
  expect(client.models).toHaveBeenCalledTimes(1);
  expect(client.subscribe).toHaveBeenCalledTimes(1);
});

it('offers speech and music makers on tabs of their own, 即梦 before Pireel and no agents, each saving its own pick with Pireel\'s first model checked until then', async () => {
  const { client } = fakeDreamina(CONNECTED);
  const saved = providers({}, client);
  await open(mount());
  const tabs = [...document.querySelectorAll<HTMLElement>('[data-model-tab]')];
  expect(tabs.map((tab) => tab.dataset.modelTab)).toEqual(['chat', 'image', 'video', 'speech', 'music']);
  expect(tabs.slice(3).map((tab) => tab.textContent)).toEqual([t('chatGen.modelPanel.tab.speech'), t('chatGen.modelPanel.tab.music')]);
  await showTab('speech');
  expect(agentRows().map((row) => row.dataset.modelAgent)).toEqual(['dreamina', 'pireel']);
  expect(document.querySelector('[data-model-list="speech"]')).not.toBeNull();
  expect(genRows().map((row) => row.dataset.composerModelOption)).toEqual(['speech-2.8-hd', 'speech-2.8-turbo', 'speech-2.6-hd', 'speech-2.6-turbo', 'speech-02-hd', 'speech-02-turbo', 'elevenlabs-v4', 'elevenlabs-v4-turbo']);
  expect(genChecked()).toEqual(['speech-2.8-hd']);
  await showDreamina();
  expect(genRows().map((row) => [row.dataset.composerModelOption, row.textContent])).toEqual([
    ['dreamina:seed_tts_3', 'Seed TTS 3.0'],
    ['dreamina:seed_audio_1', `Seed Audio 1.0${t('chatGen.dreamina.vip')}`],
  ]);
  await click(genRows()[0]!);
  expect(saved).toEqual([{ speechModelId: 'dreamina:seed_tts_3' }]);
  expect(genChecked()).toEqual(['dreamina:seed_tts_3']);
  await showTab('music');
  expect(agentRows().map((row) => row.dataset.modelAgent)).toEqual(['dreamina', 'pireel']);
  expect(genChecked()).toEqual(['music']);
  expect(genRows().map((row) => [row.dataset.composerModelOption, row.textContent])).toEqual([['music', 'Lyria 3']]);
  await showDreamina();
  expect(genRows().map((row) => [row.dataset.composerModelOption, row.textContent])).toEqual([['dreamina:seedmusic', 'SeedMusic 1.0 Preview']]);
  await click(genRows()[0]!);
  expect(saved.at(-1)).toEqual({ musicModelId: 'dreamina:seedmusic' });
  expect(genChecked()).toEqual(['dreamina:seedmusic']);
  expect(client.models.mock.calls.map(([kind]) => kind)).toEqual(['audio']);
  await showTab('speech');
  await click(agentRow('pireel')!);
  await flush();
  expect(genChecked()).toEqual([]);
  await click(genRows()[3]!);
  expect(saved.at(-1)).toEqual({ speechModelId: 'speech-2.6-turbo' });
  expect(genChecked()).toEqual(['speech-2.6-turbo']);
});

it('shows only Pireel\'s sound makers on a host without 即梦, and asks to connect 即梦 where it is not', async () => {
  providers({});
  await open(mount());
  await showTab('music');
  expect(agentRows()).toEqual([]);
  expect(genRows().map((row) => row.dataset.composerModelOption)).toEqual(['music']);
  act(() => roots.pop()!.unmount());
  document.body.innerHTML = '';
  providers({}, fakeDreamina({ status: 'off' }).client);
  await open(mount());
  await showTab('speech');
  expect(agentRows().map((row) => [row.dataset.modelAgent, row.dataset.connected])).toEqual([['dreamina', 'false'], ['pireel', 'true']]);
  await showDreamina();
  expect(connectButtons()).toHaveLength(2);
});
