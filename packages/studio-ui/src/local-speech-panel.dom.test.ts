/** @vitest-environment jsdom */
import { act, createElement, createRef, StrictMode, type ReactElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { AgentGenerationModels, AgentGenerationModelsChange } from '@pireel/studio-engine/agent-generation-models';
import type { LocalCloneRequest, LocalCloneResult, LocalSpeechClient, LocalSpeechState, LocalSpeechVoice } from '@pireel/studio-engine/local-speech';
import { setStudioProviders, studioProviders } from '@pireel/studio-engine/providers';
import { ChatAgentChoiceContext, provideChatAgents, type ChatAgentChoice, type ChatAgentOption } from '@pireel/studio-ui/chat-agents';
import { ChatAgentComposer } from '@pireel/studio-ui/chat-agent-composer';
import type { ComposerHandle } from '@pireel/studio-ui/chat-composer';
import type { StudioElementRef } from '@pireel/studio-ui/chat-local-asset-mention';
import { ChatModelPicker } from '@pireel/studio-ui/chat-model-picker';
import { refreshAgentGenerationModels } from '@pireel/studio-ui/agent-generation-choice';
import { resetLocalSpeechStoreForTests } from '@pireel/studio-ui/local-speech-store';
import { setStudioLocale, t } from '@pireel/studio-ui/i18n';

const confirmMock = vi.hoisted(() => vi.fn(async (_options: { title: string }) => true));
vi.mock('@pireel/ui/confirm', async (original) => ({ ...(await original<typeof import('@pireel/ui/confirm')>()), confirm: confirmMock }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const roots: ReturnType<typeof createRoot>[] = [];
const before = studioProviders();
beforeEach(() => {
  setStudioLocale('en');
  confirmMock.mockClear();
  confirmMock.mockImplementation(async () => true);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
});
afterEach(async () => {
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
  provideChatAgents(null);
  setStudioProviders(before);
  resetLocalSpeechStoreForTests();
  localStorage.removeItem('pireel:studio:gen-voices');
  localStorage.removeItem('pireel:studio:gen-params:speech');
  await refreshAgentGenerationModels();
  vi.unstubAllGlobals();
});

const BYTES = 1_500_501_486;
const BUILT_IN: LocalSpeechVoice[] = [{ id: 'qwen-serena', name: '苏瑶 Serena', language: 'zh' }, { id: 'qwen-ryan', name: '甜茶 Ryan', language: 'en' }, { id: 'qwen-dylan', name: '晓东 Dylan', language: 'zh', dialect: 'beijing' }];
const AGENTS: ChatAgentOption[] = [{ id: 'codex', name: 'Codex', status: 'connected', icon: '/model-icons/openai.svg' }];

function fakeLocalSpeech(start: LocalSpeechState, o: { voices?: LocalSpeechVoice[]; clone?: (request: LocalCloneRequest) => LocalCloneResult } = {}) {
  let state = start;
  let voices = [...(o.voices ?? BUILT_IN)];
  const listeners = new Set<(state: LocalSpeechState) => void>();
  const emit = (next: LocalSpeechState) => act(async () => { state = next; listeners.forEach((listener) => listener(next)); });
  const client = {
    state: vi.fn(async () => state),
    download: vi.fn(async (): Promise<LocalSpeechState> => { state = { status: 'downloading', bytes: BYTES, received: 0 }; return state; }),
    cancel: vi.fn(async (): Promise<LocalSpeechState> => { state = { status: 'missing', bytes: BYTES }; return state; }),
    remove: vi.fn(async (): Promise<LocalSpeechState> => { state = { status: 'missing', bytes: BYTES }; return state; }),
    voices: vi.fn(async () => voices),
    cloneVoice: vi.fn(async (request: LocalCloneRequest): Promise<LocalCloneResult> => {
      const made = o.clone?.(request) ?? { voice: { id: 'mine-aaaaaaaaaaaa', name: request.name, mine: true } };
      if ('voice' in made) voices = [made.voice, ...voices];
      return made;
    }),
    deleteVoice: vi.fn(async (id: string) => { voices = voices.filter((voice) => voice.id !== id); return true; }),
    subscribe: vi.fn((listener: (state: LocalSpeechState) => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; }),
  } satisfies LocalSpeechClient;
  return { client, emit };
}

function providers(start: AgentGenerationModels, localSpeech?: LocalSpeechClient) {
  let picked = start;
  const saved: AgentGenerationModelsChange[] = [];
  setStudioProviders({
    ...before,
    request: async (input) => (String(input).includes('/api/billing/quote') ? Response.json({ credits: 3 }) : Response.json({ models: [], voices: [] })),
    agentModels: {
      get: async () => picked,
      set: async (next) => {
        saved.push(next);
        picked = Object.fromEntries(Object.entries({ ...picked, ...next }).filter(([, id]) => id)) as AgentGenerationModels;
        return picked;
      },
    },
    ...(localSpeech ? { localSpeech } : {}),
  });
  return saved;
}

function mountPanel(wrap = (node: ReactElement) => node) {
  provideChatAgents({ list: () => AGENTS, subscribe: () => () => {}, loaded: () => true, Conversation: () => null });
  const value: ChatAgentChoice = { value: 'codex', pick: vi.fn() };
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(wrap(createElement(ChatAgentChoiceContext.Provider, { value }, createElement(ChatModelPicker, { disabled: false })))));
  return host.querySelector('button')!;
}

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
const openPanel = async (trigger: HTMLButtonElement) => { await act(async () => { trigger.click(); }); await flush(); };
const showTab = async (tab: string) => { await act(async () => { document.querySelector<HTMLElement>(`[data-model-tab="${tab}"]`)!.click(); }); await flush(); };
const agentRows = () => [...document.querySelectorAll<HTMLElement>('button[role="option"][data-model-agent]')];
const agentRow = (id: string) => document.querySelector<HTMLElement>(`button[role="option"][data-model-agent="${id}"]`);
const genRows = () => [...document.querySelectorAll<HTMLElement>('[data-composer-model-option]')];
const genChecked = () => genRows().filter((row) => row.getAttribute('aria-selected') === 'true').map((row) => row.dataset.composerModelOption);
const q = <T extends HTMLElement = HTMLButtonElement>(selector: string) => document.querySelector<T>(selector);
const click = (element: HTMLElement) => act(async () => { element.click(); });

it('adds 本机 after Pireel on the speech tab only where the app runs it, and prompts to download Qwen3-TTS before picking it', async () => {
  const { client, emit } = fakeLocalSpeech({ status: 'missing', bytes: BYTES });
  const saved = providers({}, client);
  await openPanel(mountPanel());
  await showTab('speech');
  expect(agentRows().map((row) => row.dataset.modelAgent)).toEqual(['pireel', 'local']);
  expect(agentRow('local')!.textContent).toBe(t('chatGen.local.title'));
  await showTab('music');
  expect(agentRow('local')).toBeNull();
  await showTab('speech');
  await click(agentRow('local')!);
  await flush();
  expect(genRows().map((row) => [row.dataset.composerModelOption, row.textContent])).toEqual([['local:qwen3-tts', `Qwen3-TTS${t('chatGen.local.detail')}`]]);
  expect(q('[data-local-speech]')).toBeNull();
  await click(genRows()[0]!);
  await flush();
  expect(saved).toEqual([]);
  const prompt = q<HTMLElement>('[data-local-speech="prompt"]')!;
  expect(prompt.textContent).toContain(t('chatGen.local.about'));
  expect(prompt.textContent).toContain(t('chatGen.local.tradeoff'));
  expect(prompt.textContent).toContain(t('chatGen.local.size', { size: '1.5 GB' }));
  await click(q('[data-local-speech-download]')!);
  await flush();
  expect(client.download).toHaveBeenCalledTimes(1);
  await emit({ status: 'downloading', bytes: BYTES, received: 600_000_000 });
  expect(q<HTMLElement>('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('39');
  expect(q<HTMLElement>('[data-local-speech-progress]')!.textContent).toBe(t('chatGen.local.downloading', { amount: '0.6 / 1.5 GB', percent: 39 }));
  await click(q('[data-local-speech-cancel]')!);
  await flush();
  expect(client.cancel).toHaveBeenCalledTimes(1);
  expect(q('[data-local-speech="prompt"]')).not.toBeNull();
  await click(q('[data-local-speech-download]')!);
  await emit({ status: 'downloading', bytes: BYTES, received: BYTES });
  expect(q<HTMLElement>('[data-local-speech-progress]')!.textContent).toBe(t('chatGen.local.preparing'));
  expect(q('[data-local-speech-cancel]')).toBeNull();
  await emit({ status: 'installed', bytes: BYTES });
  await flush();
  expect(saved).toEqual([{ speechModelId: 'local:qwen3-tts' }]);
  expect(genChecked()).toEqual(['local:qwen3-tts']);
  expect(q('[data-local-speech="installed"]')).not.toBeNull();
  expect(q('[data-local-speech="installed"] [data-local-speech-tradeoff]')?.textContent).toBe(t('chatGen.local.tradeoff'));
});

it('still becomes the pick when the page that asked for the download is gone by the time it is ready', async () => {
  const first = fakeLocalSpeech({ status: 'missing', bytes: BYTES });
  providers({}, first.client);
  await openPanel(mountPanel());
  await showTab('speech');
  await click(agentRow('local')!);
  await click(genRows()[0]!);
  await click(q('[data-local-speech-download]')!);
  await flush();
  act(() => roots.pop()!.unmount());
  document.body.innerHTML = '';
  const again = fakeLocalSpeech({ status: 'installed', bytes: BYTES });
  const saved = providers({}, again.client);
  await openPanel(mountPanel());
  await showTab('speech');
  await flush();
  expect(saved).toEqual([{ speechModelId: 'local:qwen3-tts' }]);
});

it('says what failed and downloads again, and removes the download, handing speech back to Pireel', async () => {
  const { client, emit } = fakeLocalSpeech({ status: 'failed', bytes: BYTES, failure: 'disk' });
  const saved = providers({ speechModelId: 'local:qwen3-tts' }, client);
  await openPanel(mountPanel());
  await showTab('speech');
  expect(q<HTMLElement>('[data-local-speech="failed"]')!.textContent).toContain(t('chatGen.local.failed.disk'));
  await click(q('[data-local-speech-download]')!);
  expect(client.download).toHaveBeenCalledTimes(1);
  await emit({ status: 'installed', bytes: BYTES });
  await click(q('[data-local-speech-remove]')!);
  await flush();
  expect(confirmMock).toHaveBeenCalledWith(expect.objectContaining({ title: t('chatGen.local.removeConfirm') }));
  expect(client.remove).toHaveBeenCalledTimes(1);
  expect(saved.at(-1)).toEqual({ speechModelId: null });
});

it('asks for its state and listens once under StrictMode', async () => {
  const { client } = fakeLocalSpeech({ status: 'installed', bytes: BYTES });
  providers({}, client);
  await openPanel(mountPanel((node) => createElement(StrictMode, null, node)));
  await showTab('speech');
  expect(client.subscribe).toHaveBeenCalledTimes(1);
  expect(client.state).toHaveBeenCalledTimes(1);
  expect(agentRow('local')).not.toBeNull();
});

it('shows no 本机 group without the app\'s own speech maker or on a computer it does not run on', async () => {
  providers({});
  await openPanel(mountPanel());
  await showTab('speech');
  expect(agentRow('local')).toBeNull();
  act(() => roots.pop()!.unmount());
  document.body.innerHTML = '';
  resetLocalSpeechStoreForTests();
  providers({}, fakeLocalSpeech({ status: 'unsupported', bytes: 0 }).client);
  await openPanel(mountPanel());
  await showTab('speech');
  expect(agentRow('local')).toBeNull();
});

const MEDIA: StudioElementRef[] = [
  { id: 'asset_a', label: 'Beach', kind: 'image', isShot: false, localAsset: { assetId: 'img-1', contentSig: 's1', kind: 'image' } },
  { id: 'asset_c', label: 'Waves clip.mp4', kind: 'video', isShot: false, localAsset: { assetId: 'vid-1', contentSig: 's3', kind: 'video' } },
  { id: 'asset_d', label: 'Gulls', kind: 'audio', isShot: false, localAsset: { assetId: 'aud-1', contentSig: 's4', kind: 'audio' } },
];

async function mountComposer() {
  provideChatAgents({ list: () => AGENTS, subscribe: () => () => {}, loaded: () => true, Conversation: () => null });
  const box = { busy: false, ready: true, placeholder: 'Message Codex', fresh: true, send: vi.fn(), stop: vi.fn() };
  const methods = createRef<ComposerHandle | null>() as { current: ComposerHandle | null };
  const element = document.body.appendChild(document.createElement('div'));
  const root = createRoot(element);
  roots.push(root);
  act(() => root.render(createElement(ChatAgentChoiceContext.Provider, { value: { value: 'codex', pick: vi.fn() } }, createElement(ChatAgentComposer, { box, methodsRef: methods, elements: MEDIA, projectId: 'p1', timelineFramePickActive: false, timelineFramePickBusy: false, timelineFramePickAvailable: false }))));
  await flush();
  act(() => methods.current!.beginGeneration('speech', 'Welcome back'));
  await flush();
  await flush();
  return element;
}

it('lists the built-in and the creator\'s own voices in the voice chip, clones one from project media for free, and deletes it', async () => {
  const { client } = fakeLocalSpeech({ status: 'installed', bytes: BYTES }, { voices: [...BUILT_IN, { id: 'mine-0123456789ab', name: 'Old voice', mine: true }] });
  providers({ speechModelId: 'local:qwen3-tts' }, client);
  const host = await mountComposer();
  expect(host.querySelector('[data-generation-maker]')!.textContent).toBe('Qwen3-TTS');
  expect(host.querySelector('[data-generation-cost]')).toBeNull();
  const chip = host.querySelector<HTMLButtonElement>('[data-generation-voice]')!;
  expect(chip.dataset.generationVoice).toBe('qwen-serena');
  await act(async () => chip.click());
  await flush();
  const section = (name: string) => [...document.querySelectorAll<HTMLElement>(`[data-voice-section="${name}"] [data-voice-option]`)].map((row) => row.textContent);
  expect(section('mine')).toEqual(['Old voice']);
  expect(section('built-in')).toEqual([`苏瑶 Serena${t('chatGen.local.voiceLang.zh')}`, `甜茶 Ryan${t('chatGen.local.voiceLang.en')}`, `晓东 Dylan${t('chatGen.local.voiceLang.beijing')}`]);
  expect(q('[data-voice-design]')).toBeNull();
  expect(q<HTMLElement>('[data-voice-clone]')!.textContent).toBe(t('chatGen.voice.clone'));
  await click(q('[data-voice-clone]')!);
  expect(q('[data-voice-form="local-clone"]')).not.toBeNull();
  expect([...document.querySelectorAll<HTMLElement>('[data-voice-sample]')].map((row) => row.dataset.voiceSample)).toEqual(['vid-1', 'aud-1']);
  expect(q('[data-voice-upload]')).toBeNull();
  expect(q('[data-voice-form] [title]')?.getAttribute('title') ?? '').not.toContain('credits');
  await click(q('[data-voice-sample="vid-1"]')!);
  expect(q<HTMLInputElement>('[data-voice-name]')!.value).toBe('Waves clip');
  expect(q<HTMLButtonElement>('[data-voice-create]')!.disabled).toBe(true);
  await click(q('[data-voice-consent]')!);
  expect(q<HTMLButtonElement>('[data-voice-create]')!.disabled).toBe(false);
  await click(q('[data-voice-create]')!);
  await flush();
  expect(client.cloneVoice).toHaveBeenCalledWith({ contentSig: 's3', name: 'Waves clip', consent: true });
  expect(host.querySelector<HTMLElement>('[data-generation-voice]')!.dataset.generationVoice).toBe('mine-aaaaaaaaaaaa');
  expect(section('mine')).toEqual(['Waves clip', 'Old voice']);
  await click(q('[data-voice-delete="mine-0123456789ab"]')!);
  await flush();
  expect(confirmMock).toHaveBeenCalledWith(expect.objectContaining({ title: t('chatGen.voice.deleteConfirm', { name: 'Old voice' }) }));
  expect(client.deleteVoice).toHaveBeenCalledWith('mine-0123456789ab');
});

it('says why a local clone failed', async () => {
  const { client } = fakeLocalSpeech({ status: 'installed', bytes: BYTES }, { clone: () => ({ error: 'too-short' }) });
  providers({ speechModelId: 'local:qwen3-tts' }, client);
  const host = await mountComposer();
  await act(async () => host.querySelector<HTMLButtonElement>('[data-generation-voice]')!.click());
  await flush();
  await click(q('[data-voice-clone]')!);
  await click(q('[data-voice-sample="aud-1"]')!);
  await click(q('[data-voice-consent]')!);
  await click(q('[data-voice-create]')!);
  await flush();
  expect(q<HTMLElement>('[data-voice-error]')!.textContent).toBe(t('chatGen.local.clone.tooShort'));
});
