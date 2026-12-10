/** @vitest-environment jsdom */
import { toast } from '@pireel/ui/toast';
import { act, createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatAgentComposer } from '@pireel/studio-ui/chat-agent-composer';
import type { ComposerHandle } from '@pireel/studio-ui/chat-composer';
import { ChatAgentChoiceContext, provideChatAgents } from '@pireel/studio-ui/chat-agents';
import type { ChatGenerationRequest } from '@pireel/studio-ui/chat-generation-intent';
import { refreshAgentGenerationModels } from '@pireel/studio-ui/agent-generation-choice';
import { resetDreaminaStoreForTests } from '@pireel/studio-ui/dreamina-store';
import type { DreaminaClient, DreaminaKind, DreaminaModel, DreaminaVoice } from '@pireel/studio-engine/dreamina';
import { setStudioProviders, studioProviders } from '@pireel/studio-engine/providers';
import type { AgentGenerationModels } from '@pireel/studio-engine/agent-generation-models';
import type { StudioElementRef } from '@pireel/studio-ui/chat-local-asset-mention';
import type { ProjectFileAdded } from '@pireel/studio-ui/studio-chat';
import { setStudioLocale, t } from '@pireel/studio-ui/i18n';
import { dreaminaLengths } from '@pireel/studio-ui/chat-generation-params';
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const before = studioProviders();
const roots: ReturnType<typeof createRoot>[] = [];
let picked: AgentGenerationModels = {};
const AGENTS = [{ id: 'codex', name: 'Codex', status: 'connected' as const }];
const MEDIA: StudioElementRef[] = [
  { id: 'asset_a', label: 'Beach', kind: 'image', isShot: false, localAsset: { assetId: 'img-1', contentSig: 's1', kind: 'image' } },
  { id: 'asset_b', label: 'Sunset', kind: 'image', isShot: false, localAsset: { assetId: 'img-2', contentSig: 's2', kind: 'image' } },
  { id: 'asset_c', label: 'Waves clip', kind: 'video', isShot: false, localAsset: { assetId: 'vid-1', contentSig: 's3', kind: 'video' } },
  { id: 'asset_d', label: 'Gulls', kind: 'audio', isShot: false, localAsset: { assetId: 'aud-1', contentSig: 's4', kind: 'audio' } },
];

function answers(models: Record<string, { id: string; name: string }[]>, credits = 12, voices: { id: string; name: string }[] = []) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/api/billing/quote')) return Response.json({ credits });
    if (url.includes('/api/studio/voices')) return Response.json({ voices });
    const kind = /kind=(\w+)/.exec(url)?.[1] ?? '';
    return Response.json({ models: models[kind] ?? [] });
  });
}

beforeEach(() => {
  setStudioLocale('en');
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  setStudioProviders({ ...before, agentModels: { get: async () => picked, set: async () => picked } });
  provideChatAgents({ list: () => AGENTS, subscribe: () => () => {}, loaded: () => true, Conversation: () => null });
});
afterEach(async () => {
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
  picked = {};
  localStorage.removeItem('pireel:studio:gen-voices');
  localStorage.removeItem('pireel:studio:gen-params:speech');
  localStorage.removeItem('pireel:studio:gen-params:music');
  setStudioProviders(before);
  resetDreaminaStoreForTests();
  vi.unstubAllGlobals();
  await refreshAgentGenerationModels();
});

const flush = (ms = 0) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

async function mount(options: { elements?: StudioElementRef[]; onAddFilesToProject?: (files: File[]) => Promise<ProjectFileAdded[]> } = {}) {
  const box = { busy: false, ready: true, placeholder: 'Message Codex', fresh: true, send: vi.fn(), stop: vi.fn(), generate: vi.fn() };
  const methods = createRef<ComposerHandle | null>() as { current: ComposerHandle | null };
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  roots.push(root);
  const composer = createElement(ChatAgentComposer, { box, methodsRef: methods, elements: options.elements ?? MEDIA, projectId: 'p1', timelineFramePickActive: false, timelineFramePickBusy: false, timelineFramePickAvailable: false, ...(options.onAddFilesToProject ? { onAddFilesToProject: options.onAddFilesToProject } : {}) });
  act(() => root.render(createElement(ChatAgentChoiceContext.Provider, { value: { value: 'codex', pick: vi.fn() } }, composer)));
  await flush();
  return { box, methods, host };
}

async function generate(methods: { current: ComposerHandle | null }, kind: 'image' | 'video' | 'speech' | 'music', prompt: string) {
  act(() => methods.current!.beginGeneration(kind, prompt));
  await flush();
}

const maker = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('[data-generation-maker]');
const settingsChip = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('[data-generation-settings]');
const durationChip = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('[data-generation-duration]');
const section = (id: string) => document.querySelector<HTMLElement>(`[data-generation-section="${id}"]`);
const labels = (id: string) => [...(section(id)?.querySelectorAll('button') ?? [])].map((button) => button.textContent);
const openMenu = (trigger: HTMLElement) => act(async () => { trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
const choose = (selector: string) => act(async () => { document.querySelector<HTMLElement>(selector)!.click(); });
const sendButton = (host: HTMLElement) => [...host.querySelectorAll<HTMLButtonElement>('button')].find((button) => button.title === t('chatGen.generateSend'))!;
const send = async (host: HTMLElement) => { await act(async () => sendButton(host).click()); await flush(); };
const asked = (box: { send: ReturnType<typeof vi.fn>; generate: ReturnType<typeof vi.fn> }, n = 0) => {
  expect(box.send).not.toHaveBeenCalled();
  return box.generate.mock.calls[n]![0] as ChatGenerationRequest;
};
const tiles = (host: HTMLElement) => [...host.querySelectorAll<HTMLElement>('[data-reference-tile]')].map((tile) => tile.dataset.referenceTile);

async function pick(host: HTMLElement, slot: string, assetId: string) {
  await openMenu(host.querySelector<HTMLElement>(`[data-reference-add="${slot}"]`)!);
  await choose(`[data-reference-option="${assetId}"]`);
}

function dreaminaWith(kind: DreaminaKind, model: DreaminaModel, voices: DreaminaVoice[] = []) {
  return {
    icon: '/model-icons/dreamina.png',
    state: async () => ({ status: 'connected' as const, region: 'cn' as const }),
    connect: async () => ({ status: 'connected' as const, region: 'cn' as const }),
    cancel: async () => {},
    disconnect: async () => ({ status: 'off' as const }),
    models: vi.fn(async (asked: DreaminaKind) => (asked === kind ? [model] : [])),
    voices: vi.fn(async (_model: string) => voices),
    subscribe: () => () => {},
  } satisfies DreaminaClient;
}

it('names the maker on the model button in a generation mode and opens the model panel on that tab, with no maker row left in the settings', async () => {
  picked = { videoModelId: 'seedance' };
  setStudioProviders({ ...studioProviders(), request: answers({ video: [{ id: 'seedance', name: 'Seedance 2.0' }] }) });
  const { methods, host } = await mount();
  expect(maker(host)).toBeNull();
  await generate(methods, 'video', 'Waves');
  expect(maker(host)!.getAttribute('data-generation-maker')).toBe('seedance');
  expect(maker(host)!.getAttribute('aria-label')).toBe(t('chatGen.maker', { name: 'Seedance 2.0' }));
  expect(maker(host)!.querySelector('svg[aria-label="Pireel"]')).not.toBeNull();
  await act(async () => maker(host)!.click());
  await flush();
  expect(document.querySelector('[data-model-tab="video"]')!.getAttribute('aria-selected')).toBe('true');
  await act(async () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })));
  await act(async () => settingsChip(host)!.click());
  expect(document.querySelector('[data-floating-layer] [data-generation-maker]')).toBeNull();
  expect(document.querySelector('[data-floating-layer] [data-generation-cost]')).toBeNull();
});

it('sends the shape, the length and the frames by their ids and no model, with the price of a Pireel model beside send', async () => {
  picked = { videoModelId: 'seedance' };
  setStudioProviders({ ...studioProviders(), request: answers({ video: [{ id: 'seedance', name: 'Seedance 2.0' }] }) });
  const { box, methods, host } = await mount();
  await generate(methods, 'video', 'Waves');
  expect(settingsChip(host)!.textContent).toBe('9:16 · 720P');
  expect(durationChip(host)!.textContent).toBe('5s');
  expect(host.querySelector('[data-video-input]')!.getAttribute('data-video-input')).toBe('frames');
  await openMenu(host.querySelector<HTMLElement>('[data-reference-add="first"]')!);
  expect([...document.querySelectorAll('[data-reference-option]')].map((item) => item.getAttribute('data-reference-option'))).toEqual(['img-1', 'img-2']);
  await choose('[data-reference-option="img-1"]');
  await pick(host, 'last', 'img-2');
  expect(tiles(host)).toEqual(['img-1', 'img-2']);
  await act(async () => host.querySelector<HTMLButtonElement>('[data-reference-swap]')!.click());
  expect(tiles(host)).toEqual(['img-2', 'img-1']);
  await act(async () => durationChip(host)!.click());
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>('[data-floating-layer] button')].find((button) => button.textContent === '8s')!.click());
  expect(durationChip(host)!.textContent).toBe('8s');
  await flush(300);
  expect(host.querySelector('[data-generation-cost]')!.textContent).toBe('✦ 12');
  await send(host);
  const sent = asked(box);
  expect(sent).toEqual({ intent: 'video', tool: 'generate_video', shown: 'Waves', count: 1, args: { prompt: 'Waves', aspectRatio: '9:16', resolution: '720p', durationSec: 8, sound: false, firstFrame: { assetId: 'img-2' }, lastFrame: { assetId: 'img-1' } } });
  expect(box.generate.mock.calls[0]![1]).toEqual([{ kind: 'image', name: 'Sunset' }, { kind: 'image', name: 'Beach' }]);
  expect(tiles(host)).toEqual([]);
});

it('changes a project video for a model that does, sending the source and the task, with no direction to pick', async () => {
  picked = { videoModelId: 'happywan' };
  setStudioProviders({ ...studioProviders(), request: answers({ video: [{ id: 'happywan', name: 'HappyWan' }] }) });
  const { box, methods, host } = await mount();
  await generate(methods, 'video', 'Make it rain');
  const toggle = host.querySelector<HTMLElement>('[data-reference-slots] [data-video-input]')!;
  expect([...toggle.querySelectorAll('button')].map((button) => button.textContent)).toEqual([t('chatGen.videoInput.frames'), t('chatGen.videoInput.references'), t('chatGen.videoInput.source')]);
  await act(async () => toggle.querySelector<HTMLButtonElement>('[data-video-input-option="source"]')!.click());
  expect(host.querySelector('[data-reference-slots]')!.getAttribute('data-reference-slots')).toBe('source');
  await openMenu(host.querySelector<HTMLElement>('[data-reference-add="source"]')!);
  expect([...document.querySelectorAll('[data-reference-option]')].map((item) => item.getAttribute('data-reference-option'))).toEqual(['vid-1']);
  await choose('[data-reference-option="vid-1"]');
  expect(tiles(host)).toEqual(['vid-1']);
  expect(host.querySelector('[data-video-task]')!.getAttribute('data-video-task')).toBe('edit');
  expect(host.querySelector('[data-extend-direction]')).toBeNull();
  await send(host);
  expect(asked(box).args).toMatchObject({ prompt: 'Make it rain', video: { assetId: 'vid-1' }, task: 'edit' });
  expect(asked(box).args).not.toHaveProperty('extend');
});

it('shows no price beside send for a change of a video, whose price the card works out from the video\'s own length', async () => {
  picked = { videoModelId: 'happywan' };
  setStudioProviders({ ...studioProviders(), request: answers({ video: [{ id: 'happywan', name: 'HappyWan' }] }, 64) });
  const { methods, host } = await mount();
  await generate(methods, 'video', 'Make it rain');
  await flush(300);
  expect(host.querySelector('[data-generation-cost]')!.textContent).toBe('✦ 64');
  await act(async () => host.querySelector<HTMLButtonElement>('[data-video-input-option="source"]')!.click());
  await flush(300);
  expect(host.querySelector('[data-generation-cost]')).toBeNull();
  await pick(host, 'source', 'vid-1');
  await flush(300);
  expect(host.querySelector('[data-generation-cost]')).toBeNull();
});

it('asks for the video to work on before sending a change with none picked', async () => {
  picked = { videoModelId: 'happywan' };
  setStudioProviders({ ...studioProviders(), request: answers({ video: [{ id: 'happywan', name: 'HappyWan' }] }) });
  const error = vi.spyOn(toast, 'error').mockImplementation(() => undefined);
  const { box, methods, host } = await mount();
  await generate(methods, 'video', 'Make it rain');
  await act(async () => host.querySelector<HTMLButtonElement>('[data-video-input-option="source"]')!.click());
  await send(host);
  expect(box.generate).not.toHaveBeenCalled();
  expect(error).toHaveBeenCalledWith(t('chatGen.sourceVideoNeeded'));
  error.mockRestore();
});

it('offers no video to work on for a model that neither changes nor extends one', async () => {
  picked = { videoModelId: 'seedance' };
  setStudioProviders({ ...studioProviders(), request: answers({ video: [{ id: 'seedance', name: 'Seedance 2.0' }] }) });
  const { methods, host } = await mount();
  await generate(methods, 'video', 'Waves');
  expect(host.querySelector('[data-video-input-option="source"]')).toBeNull();
});

it('swaps to reference media through the mode chip, clearing the frames, and clears every slot on leaving the mode', async () => {
  picked = { videoModelId: 'seedance' };
  setStudioProviders({ ...studioProviders(), request: answers({ video: [{ id: 'seedance', name: 'Seedance 2.0' }] }) });
  const { box, methods, host } = await mount();
  await generate(methods, 'video', 'Waves');
  await pick(host, 'first', 'img-1');
  const toggle = host.querySelector<HTMLElement>('[data-reference-slots] [data-video-input]')!;
  expect([...toggle.querySelectorAll('button')].map((button) => button.textContent)).toEqual([t('chatGen.videoInput.frames'), t('chatGen.videoInput.references')]);
  expect(host.querySelector('[data-composer-bar] [data-video-input]')).toBeNull();
  await act(async () => toggle.querySelector<HTMLButtonElement>('[data-video-input-option="references"]')!.click());
  expect(host.querySelector('[data-video-input]')!.getAttribute('data-video-input')).toBe('references');
  expect(host.querySelector('[data-video-input-option="references"]')!.getAttribute('aria-pressed')).toBe('true');
  expect(host.querySelector('[data-reference-slots]')!.getAttribute('data-reference-slots')).toBe('references');
  expect(tiles(host)).toEqual([]);
  await openMenu(host.querySelector<HTMLElement>('[data-reference-add="references"]')!);
  expect([...document.querySelectorAll('[data-reference-option]')].map((item) => item.getAttribute('data-reference-option'))).toEqual(['img-1', 'img-2', 'vid-1', 'aud-1']);
  await choose('[data-reference-option="vid-1"]');
  await pick(host, 'references', 'aud-1');
  await pick(host, 'references', 'img-2');
  expect(tiles(host)).toEqual(['img-2', 'vid-1', 'aud-1']);
  await act(async () => host.querySelector<HTMLButtonElement>('[data-reference-remove="aud-1"]')!.click());
  expect(tiles(host)).toEqual(['img-2', 'vid-1']);
  await send(host);
  expect(asked(box).args).toMatchObject({ prompt: 'Waves', referenceImages: ['img-2'], referenceVideos: ['vid-1'] });
  expect(asked(box).args).not.toHaveProperty('referenceAudios');
  await generate(methods, 'video', 'Again');
  await pick(host, 'references', 'img-1');
  expect(tiles(host)).toEqual(['img-1']);
  await generate(methods, 'image', 'A fox');
  expect(tiles(host)).toEqual([]);
  expect(host.querySelector('[data-reference-slots]')!.getAttribute('data-reference-slots')).toBe('images');
});

it('offers the mode chip only when the maker takes both frames and references', async () => {
  picked = { videoModelId: 'dreamina:seedance_fast' };
  setStudioProviders({ ...studioProviders(), request: answers({}), dreamina: dreaminaWith('video', { id: 'seedance_fast', name: 'Seedance 1.0 Fast', modes: ['t2v', 'first_last_frame'], ratios: ['16:9'], resolutions: ['720p'] }) });
  const { methods, host } = await mount();
  await generate(methods, 'video', 'Waves');
  expect(host.querySelector('[data-video-input]')).toBeNull();
  expect(host.querySelector('[data-reference-slots]')!.getAttribute('data-reference-slots')).toBe('frames');
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  resetDreaminaStoreForTests();
  picked = { videoModelId: 'dreamina:omni' };
  setStudioProviders({ ...studioProviders(), dreamina: dreaminaWith('video', { id: 'omni', name: 'Omni', modes: ['t2v', 'm2v'], ratios: ['16:9'], resolutions: ['720p'] }) });
  const second = await mount();
  await generate(second.methods, 'video', 'Waves');
  expect(second.host.querySelector('[data-video-input]')).toBeNull();
  expect(second.host.querySelector('[data-reference-slots]')!.getAttribute('data-reference-slots')).toBe('references');
});

it('offers a 即梦 video model\'s own shapes, resolutions and lengths, and sends what is shown without touching the saved choice or showing a price', async () => {
  localStorage.setItem('pireel:studio:gen-params:video', JSON.stringify({ ratio: '1:1' }));
  picked = { videoModelId: 'dreamina:seedance_2' };
  const quote = answers({});
  setStudioProviders({ ...studioProviders(), request: quote, dreamina: dreaminaWith('video', { id: 'seedance_2', name: 'Seedance 2.0', modes: [], ratios: ['16:9', '9:16'], resolutions: ['720p', '1080p'], durations: { min: 4, max: 15 } }) });
  const { box, methods, host } = await mount();
  await generate(methods, 'video', 'Waves');
  expect(maker(host)!.getAttribute('aria-label')).toBe(t('chatGen.maker', { name: 'Jimeng · Seedance 2.0' }));
  expect(maker(host)!.querySelector('img')!.getAttribute('src')).toBe('/model-icons/dreamina.png');
  expect(settingsChip(host)!.textContent).toBe('16:9 · 720P');
  expect(durationChip(host)!.textContent).toBe('5s');
  expect(host.querySelector('[data-video-input]')).not.toBeNull();
  await act(async () => settingsChip(host)!.click());
  expect(labels('ratio')).toEqual(['16:9', '9:16']);
  expect(section('ratio')!.querySelector('[aria-pressed="true"]')!.textContent).toBe('16:9');
  expect(labels('resolution')).toEqual(['720P', '1080P']);
  expect(section('count')).toBeNull();
  expect(section('quality')).toBeNull();
  await act(async () => durationChip(host)!.click());
  const lengths = [...document.querySelectorAll<HTMLButtonElement>(`[data-floating-layer] > [role=group][aria-label="${t('chatGen.paramDuration')}"] button`)];
  expect(lengths.map((button) => button.textContent)).toEqual(['4s', '5s', '6s', '7s', '8s', '9s', '10s', '11s', '12s', '13s', '14s', '15s']);
  await act(async () => lengths.find((button) => button.textContent === '8s')!.click());
  await flush(300);
  expect(host.querySelector('[data-generation-cost]')).toBeNull();
  await send(host);
  const sent = asked(box);
  expect(sent.args).toMatchObject({ prompt: 'Waves', aspectRatio: '16:9', resolution: '720p', durationSec: 8 });
  expect(sent.args).not.toHaveProperty('modelId');
  expect(JSON.parse(localStorage.getItem('pireel:studio:gen-params:video')!).ratio).toBe('1:1');
  expect(quote.mock.calls.map(([input]) => String(input)).filter((url) => url.includes('quote'))).toEqual([]);
  localStorage.removeItem('pireel:studio:gen-params:video');
});

it('offers a 即梦 image model\'s shapes and resolutions, sends the resolution as a pixel size, and leaves out the count and the quality', async () => {
  picked = { imageModelId: 'dreamina:seedream_5.5' };
  setStudioProviders({ ...studioProviders(), request: answers({}), dreamina: dreaminaWith('image', { id: 'seedream_5.5', name: 'Seedream 5.5', modes: [], ratios: ['1:1', '3:4', '16:9'], resolutions: ['2k', '4k'] }) });
  const { box, methods, host } = await mount();
  await generate(methods, 'image', 'A red fox');
  expect(settingsChip(host)!.textContent).toBe('1:1 · 2K');
  await act(async () => settingsChip(host)!.click());
  expect(labels('ratio')).toEqual(['1:1', '3:4', '16:9']);
  expect(labels('resolution')).toEqual(['2K', '4K']);
  expect(section('count')).toBeNull();
  await act(async () => [...section('ratio')!.querySelectorAll('button')].find((button) => button.textContent === '16:9')!.click());
  await act(async () => [...section('resolution')!.querySelectorAll('button')].find((button) => button.textContent === '4K')!.click());
  expect(settingsChip(host)!.textContent).toBe('16:9 · 4K');
  await send(host);
  expect(asked(box).args).toEqual({ prompt: 'A red fox', size: '4096x2304' });
});

it('keeps an agent\'s own generator free of a price and the model out of the line, names it by its image model, and hides the controls that do not serve a generation', async () => {
  picked = { imageModelId: 'agent:codex' };
  setStudioProviders({ ...studioProviders(), request: answers({ image: [{ id: 'gpt-image', name: 'GPT Image' }] }) });
  const { box, methods, host } = await mount();
  expect(host.querySelector('[data-composer-add]')).not.toBeNull();
  expect(settingsChip(host)).toBeNull();
  await generate(methods, 'image', 'A red fox');
  expect(maker(host)!.getAttribute('aria-label')).toBe(t('chatGen.maker', { name: 'Codex · GPT Image 2' }));
  expect(host.querySelector('[data-composer-add]')).toBeNull();
  expect(host.querySelector('[data-composer-skills]')).toBeNull();
  await flush(300);
  expect(host.querySelector('[data-generation-cost]')).toBeNull();
  await pick(host, 'images', 'img-1');
  await send(host);
  const sent = asked(box);
  expect(sent.args).toMatchObject({ prompt: 'A red fox', referenceImages: ['img-1'] });
  expect(sent.args).not.toHaveProperty('modelId');
  expect(sent.shown).toBe('A red fox');
});

it('keeps the bar on one line however narrow, the model name giving way first', async () => {
  picked = { videoModelId: 'seedance' };
  setStudioProviders({ ...studioProviders(), request: answers({ video: [{ id: 'seedance', name: 'Seedance 2.0' }] }) });
  const { methods, host } = await mount();
  await generate(methods, 'video', 'Waves');
  expect(maker(host)!.getAttribute('aria-label')).toBe(t('chatGen.maker', { name: 'Seedance 2.0' }));
  const mode = host.querySelector<HTMLElement>('[data-chat-mode]')!;
  expect(mode.textContent).toBe(t('chatGen.intentVideo'));
  expect(mode.closest('[data-composer-top]')).not.toBeNull();
  expect(mode.getAttribute('aria-label')).toBe(t('chatGen.modeCurrent', { title: t('chatGen.intentVideo') }));
  const classes = (element: Element) => element.getAttribute('class')!.split(/\s+/);
  expect(classes(host.querySelector('[data-composer-bar]')!)).toContain('flex-nowrap');
  expect(classes(host.querySelector('[data-composer-bar-left]')!)).toEqual(expect.arrayContaining(['@container', 'min-w-0', 'flex-1', 'flex-nowrap', 'overflow-hidden']));
  expect(classes(maker(host)!)).toEqual(expect.arrayContaining(['min-w-[3.75rem]', 'shrink', 'whitespace-nowrap']));
  expect(maker(host)!.querySelector('img, svg')).not.toBeNull();
  expect(maker(host)!.querySelector('.truncate')!.textContent).toBe('Seedance 2.0');
  expect(classes(maker(host)!.querySelector('[data-maker-caret]')!)).toEqual(expect.arrayContaining(['hidden', '@[16rem]:block']));
  for (const chip of [settingsChip(host)!, durationChip(host)!]) {
    expect(classes(chip)).toEqual(expect.arrayContaining(['shrink-0', 'whitespace-nowrap']));
    expect(chip.querySelector('.truncate')).toBeNull();
  }
  expect(durationChip(host)!.textContent).toBe('5s');
  expect(classes(host.querySelector('[data-composer-bar] > div:last-child')!)).toContain('shrink-0');
  expect([...host.querySelectorAll('[data-reference-add]')].map((tile) => tile.textContent)).toEqual([t('chatGen.frameFirst'), t('chatGen.frameLast')]);
  expect(host.querySelector('[data-reference-swap]')).not.toBeNull();
});

it('adds files from this computer to the project and uses them as references', async () => {
  picked = { imageModelId: 'agent:codex' };
  const added = vi.fn(async (files: File[]): Promise<ProjectFileAdded[]> => files.map((file, index) => ({ assetId: `new-${index}`, kind: 'image' as const, label: file.name })));
  const { box, methods, host } = await mount({ onAddFilesToProject: added });
  await generate(methods, 'image', 'A red fox');
  await openMenu(host.querySelector<HTMLElement>('[data-reference-add="images"]')!);
  const input = host.querySelector<HTMLInputElement>('[data-reference-slots] input[type=file]')!;
  const clicked = vi.spyOn(input, 'click').mockImplementation(() => {});
  await choose('[data-reference-upload="images"]');
  expect(clicked).toHaveBeenCalled();
  expect(input.accept).toBe('image/*');
  const file = new File(['x'], 'cat.png', { type: 'image/png' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })));
  await flush();
  expect(added).toHaveBeenCalledWith([file]);
  expect(tiles(host)).toEqual(['new-0']);
  await send(host);
  expect(asked(box).args.referenceImages).toEqual(['new-0']);
});

const voiceChip = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('[data-generation-voice]');
const voiceOptions = () => [...document.querySelectorAll<HTMLButtonElement>('[data-voice-option]')];
const lengthLabels = () => [...document.querySelectorAll<HTMLButtonElement>(`[data-floating-layer] [role=group][aria-label="${t('chatGen.paramDuration')}"] button`)].map((button) => button.textContent);
const escape = () => act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
const typeInto = (input: HTMLInputElement, text: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
const sound = (id: string, name: string, extra: Partial<DreaminaModel>): DreaminaModel => ({ id, name, modes: [], ratios: [], resolutions: [], ...extra });
const VOICES: DreaminaVoice[] = [{ id: 'v-sponge', name: '动漫海绵' }, { id: 'v-tianjin', name: '天津小哥' }, { id: 'v-daiyu', name: '黛玉' }];

it('makes speech with a 即梦 model: its voices fetched once, searched and picked, the voice id in the line, and no price', async () => {
  localStorage.setItem('pireel:studio:gen-voices', JSON.stringify({ 'dreamina:seed_tts_3': 'gone' }));
  picked = { speechModelId: 'dreamina:seed_tts_3' };
  const request = answers({});
  const client = dreaminaWith('audio', sound('seed_tts_3', 'Seed TTS 3.0', { audio: 'speech', voices: true, textMax: 300 }), VOICES);
  setStudioProviders({ ...studioProviders(), request, dreamina: client });
  const { box, methods, host } = await mount();
  await generate(methods, 'speech', 'Hello there');
  expect(maker(host)!.getAttribute('aria-label')).toBe(t('chatGen.maker', { name: 'Jimeng · Seed TTS 3.0' }));
  expect(maker(host)!.querySelector('img')!.getAttribute('src')).toBe('/model-icons/dreamina.png');
  expect(voiceChip(host)!.textContent).toBe('动漫海绵');
  expect(durationChip(host)).toBeNull();
  expect(settingsChip(host)).toBeNull();
  expect(host.querySelector('[data-composer-add]')).toBeNull();
  await act(async () => voiceChip(host)!.click());
  expect(voiceOptions().map((option) => option.textContent)).toEqual(['动漫海绵', '天津小哥', '黛玉']);
  expect(document.querySelector('[data-voice-text-max]')!.textContent).toBe(t('chatGen.voice.textMax', { max: 300 }));
  expect(document.querySelector('[data-voice-clone], [data-voice-design], [data-voice-section]')).toBeNull();
  await typeInto(document.querySelector<HTMLInputElement>('[data-voice-search]')!, '天津');
  expect(voiceOptions().map((option) => option.textContent)).toEqual(['天津小哥']);
  await act(async () => voiceOptions()[0]!.click());
  expect(voiceChip(host)!.textContent).toBe('天津小哥');
  expect(document.querySelector('[data-voice-search]')).toBeNull();
  await act(async () => voiceChip(host)!.click());
  expect(voiceOptions().filter((option) => option.getAttribute('aria-pressed') === 'true').map((option) => option.dataset.voiceOption)).toEqual(['v-tianjin']);
  await escape();
  expect(client.voices).toHaveBeenCalledTimes(1);
  expect(client.voices).toHaveBeenCalledWith('seed_tts_3');
  await flush(300);
  expect(host.querySelector('[data-generation-cost]')).toBeNull();
  await send(host);
  expect(asked(box)).toMatchObject({ tool: 'generate_speech', args: { voiceId: 'v-tianjin' } });
  expect(JSON.parse(localStorage.getItem('pireel:studio:gen-voices')!)).toEqual({ 'dreamina:seed_tts_3': 'v-tianjin' });
  expect(request.mock.calls.map(([input]) => String(input)).filter((url) => url.includes('quote') || url.includes('voices'))).toEqual([]);
});

it('keeps the remembered voice, and will not send more text than the 即梦 model takes', async () => {
  localStorage.setItem('pireel:studio:gen-voices', JSON.stringify({ 'dreamina:seed_tts': 'v-daiyu' }));
  picked = { speechModelId: 'dreamina:seed_tts' };
  setStudioProviders({ ...studioProviders(), request: answers({}), dreamina: dreaminaWith('audio', sound('seed_tts', 'Seed TTS', { audio: 'speech', voices: true, textMax: 10 }), VOICES) });
  const { box, methods, host } = await mount();
  await generate(methods, 'speech', 'Hello there, friend');
  expect(voiceChip(host)!.textContent).toBe('黛玉');
  expect(sendButton(host).disabled).toBe(true);
  expect(host.querySelector('[data-generation-limit]')!.textContent).toBe(t('chatGen.voice.tooLong', { max: 10 }));
  await generate(methods, 'speech', 'Hello');
  expect(sendButton(host).disabled).toBe(false);
  expect(host.querySelector('[data-generation-limit]')).toBeNull();
  await send(host);
  expect(asked(box).args.voiceId).toBe('v-daiyu');
});

it('offers a 即梦 music model\'s lengths on the duration chip, with no voice and no price', async () => {
  picked = { musicModelId: 'dreamina:seedmusic' };
  const client = dreaminaWith('audio', sound('seedmusic', 'SeedMusic 1.0 Preview', { audio: 'music', durations: { min: 30, max: 360 } }));
  setStudioProviders({ ...studioProviders(), request: answers({}), dreamina: client });
  const { box, methods, host } = await mount();
  await generate(methods, 'music', 'A calm piano loop');
  expect(maker(host)!.getAttribute('aria-label')).toBe(t('chatGen.maker', { name: 'Jimeng · SeedMusic 1.0 Preview' }));
  expect(voiceChip(host)).toBeNull();
  expect(durationChip(host)!.textContent).toBe('77s');
  await act(async () => durationChip(host)!.click());
  expect(lengthLabels()).toEqual(['30s', '77s', '124s', '171s', '219s', '266s', '313s', '360s']);
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>('[data-floating-layer] button')].find((button) => button.textContent === '124s')!.click());
  expect(durationChip(host)!.textContent).toBe('124s');
  await flush(300);
  expect(host.querySelector('[data-generation-cost]')).toBeNull();
  await send(host);
  expect(asked(box)).toMatchObject({ tool: 'generate_audio', args: { prompt: 'A calm piano loop', kind: 'music', durationSec: 124 } });
  expect(client.voices).not.toHaveBeenCalled();
});

it('makes Pireel music with its lengths and the price beside send', async () => {
  picked = { musicModelId: 'music' };
  setStudioProviders({ ...studioProviders(), request: answers({}, 7) });
  const { box, methods, host } = await mount();
  await generate(methods, 'music', 'A calm piano loop');
  expect(maker(host)!.getAttribute('aria-label')).toBe(t('chatGen.maker', { name: 'Lyria 3' }));
  expect(maker(host)!.querySelector('svg[aria-label="Pireel"]')).not.toBeNull();
  expect(voiceChip(host)).toBeNull();
  expect(durationChip(host)!.textContent).toBe('60s');
  await act(async () => durationChip(host)!.click());
  expect(lengthLabels()).toEqual(['30s', '60s', '120s', '180s']);
  await act(async () => [...document.querySelectorAll<HTMLButtonElement>('[data-floating-layer] button')].find((button) => button.textContent === '120s')!.click());
  await flush(300);
  expect(host.querySelector('[data-generation-cost]')!.textContent).toBe('✦ 7');
  await send(host);
  expect(asked(box)).toEqual({ intent: 'music', tool: 'generate_audio', shown: 'A calm piano loop', count: 1, args: { prompt: 'A calm piano loop', kind: 'music', durationSec: 120 } });
});

it('makes Pireel speech when nothing usable is saved, with a voice from Pireel\'s list, no price, and the panel opening on the voiceover tab', async () => {
  picked = { speechModelId: 'sfx', musicModelId: 'speech-2.8-hd' };
  setStudioProviders({ ...studioProviders(), request: answers({}, 12, [{ id: 'p-calm', name: 'Calm' }, { id: 'p-bright', name: 'Bright' }]) });
  const { box, methods, host } = await mount();
  await generate(methods, 'speech', 'Welcome back');
  expect(maker(host)!.getAttribute('aria-label')).toBe(t('chatGen.maker', { name: 'MiniMax Speech 2.8 HD' }));
  expect(voiceChip(host)!.textContent).toBe('Calm');
  expect(durationChip(host)).toBeNull();
  await act(async () => voiceChip(host)!.click());
  expect(document.querySelector('[data-voice-text-max]')).toBeNull();
  await act(async () => voiceOptions().find((option) => option.textContent === 'Bright')!.click());
  await flush(300);
  expect(host.querySelector('[data-generation-cost]')).toBeNull();
  await send(host);
  expect(asked(box)).toEqual({ intent: 'speech', tool: 'generate_speech', shown: 'Welcome back', count: 1, args: { text: 'Welcome back', voiceId: 'p-bright' } });
  expect(JSON.parse(localStorage.getItem('pireel:studio:gen-voices')!)).toEqual({ pireel: 'p-bright' });
  await act(async () => maker(host)!.click());
  await flush();
  expect(document.querySelector('[data-model-tab="speech"]')!.getAttribute('aria-selected')).toBe('true');
  expect([...document.querySelectorAll<HTMLElement>('[data-composer-model-option]')].filter((row) => row.getAttribute('aria-selected') === 'true').map((row) => row.dataset.composerModelOption)).toEqual(['speech-2.8-hd']);
  expect([...document.querySelectorAll<HTMLElement>('[data-composer-model-option]')].map((row) => row.textContent)).toEqual(['MiniMax Speech 2.8 HD', 'MiniMax Speech 2.8 Turbo', 'MiniMax Speech 2.6 HD', 'MiniMax Speech 2.6 Turbo', 'MiniMax Speech 02 HD', 'MiniMax Speech 02 Turbo', 'ElevenLabs v4', 'ElevenLabs v4 Turbo']);
});

it('names a picked Pireel speech model other than the default in the line, keeping the voice picked under another model', async () => {
  localStorage.setItem('pireel:studio:gen-voices', JSON.stringify({ pireel: 'p-bright' }));
  picked = { speechModelId: 'speech-2.6-turbo' };
  setStudioProviders({ ...studioProviders(), request: answers({}, 12, [{ id: 'p-calm', name: 'Calm' }, { id: 'p-bright', name: 'Bright' }]) });
  const { box, methods, host } = await mount();
  await generate(methods, 'speech', 'Welcome back');
  expect(maker(host)!.getAttribute('aria-label')).toBe(t('chatGen.maker', { name: 'MiniMax Speech 2.6 Turbo' }));
  expect(voiceChip(host)!.textContent).toBe('Bright');
  await send(host);
  expect(asked(box).args).toEqual({ text: 'Welcome back', modelId: 'speech-2.6-turbo', voiceId: 'p-bright' });
});

it('makes Pireel speech when the 即梦 model saved for speech makes music', async () => {
  picked = { speechModelId: 'dreamina:seedmusic' };
  setStudioProviders({ ...studioProviders(), request: answers({}, 12, [{ id: 'p-calm', name: 'Calm' }]), dreamina: dreaminaWith('audio', sound('seedmusic', 'SeedMusic 1.0 Preview', { audio: 'music', durations: { min: 30, max: 360 } })) });
  const { box, methods, host } = await mount();
  await generate(methods, 'speech', 'Welcome back');
  await flush();
  expect(maker(host)!.getAttribute('aria-label')).toBe(t('chatGen.maker', { name: 'MiniMax Speech 2.8 HD' }));
  expect(durationChip(host)).toBeNull();
  expect(voiceChip(host)!.textContent).toBe('Calm');
  await send(host);
  expect(asked(box).args).toEqual({ text: 'Welcome back', voiceId: 'p-calm' });
});

it('offers every length a 即梦 model allows up to twelve, and eight evenly spread whole seconds beyond that', () => {
  expect(dreaminaLengths({ min: 5, max: 10, step: 5 })).toEqual([5, 10]);
  expect(dreaminaLengths({ min: 1, max: 60 })).toEqual([1, 9, 18, 26, 35, 43, 52, 60]);
  expect(dreaminaLengths(undefined)).toEqual([]);
});
