/** @vitest-environment jsdom */
import { act, createElement, createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ChatAgentComposer } from '@pireel/studio-ui/chat-agent-composer';
import type { ComposerHandle } from '@pireel/studio-ui/chat-composer';
import { ChatAgentChoiceContext, provideChatAgents } from '@pireel/studio-ui/chat-agents';
import { refreshAgentGenerationModels } from '@pireel/studio-ui/agent-generation-choice';
import { setStudioProviders, studioProviders, type StudioProviders } from '@pireel/studio-engine/providers';
import type { AgentGenerationModels } from '@pireel/studio-engine/agent-generation-models';
import type { StudioElementRef } from '@pireel/studio-ui/chat-local-asset-mention';
import { setStudioLocale, t } from '@pireel/studio-ui/i18n';

const confirmMock = vi.hoisted(() => vi.fn(async (_options: { title: string }) => true));
vi.mock('@pireel/ui/confirm', async (original) => ({ ...(await original<typeof import('@pireel/ui/confirm')>()), confirm: confirmMock }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const before = studioProviders();
const roots: ReturnType<typeof createRoot>[] = [];
let picked: AgentGenerationModels = {};
const AGENTS = [{ id: 'codex', name: 'Codex', status: 'connected' as const }];
const MEDIA: StudioElementRef[] = [
  { id: 'asset_a', label: 'Beach', kind: 'image', isShot: false, localAsset: { assetId: 'img-1', contentSig: 's1', kind: 'image' } },
  { id: 'asset_c', label: 'Waves clip.mp4', kind: 'video', isShot: false, localAsset: { assetId: 'vid-1', contentSig: 's3', kind: 'video' } },
  { id: 'asset_d', label: 'Gulls', kind: 'audio', isShot: false, localAsset: { assetId: 'aud-1', contentSig: 's4', kind: 'audio' } },
];

type Voice = { id: string; label: string; source: 'system' | 'cloned' | 'designed'; status?: 'ready' | 'deploying' | 'failed'; family?: 'minimax' | 'elevenlabs' };
const OFFICIAL: Voice[] = [{ id: 'p-calm', label: 'Calm', source: 'system' }, { id: 'p-bright', label: 'Bright', source: 'system' }];
const ACCESS = { allowed: true, cloneCredits: 30, designCredits: 20 };

interface Calls { url: string; method: string; body: unknown }

function voicesHost(initial: Voice[], options: { access?: typeof ACCESS; failCreate?: boolean } = {}) {
  let voices = [...initial];
  const calls: Calls[] = [];
  const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) as Record<string, unknown> : init?.body;
    calls.push({ url, method, body });
    if (url.includes('/api/billing/quote')) return Response.json({ credits: 1 });
    if (url.startsWith('/api/studio/voices') && method === 'GET') return Response.json({ voices: voices.map((voice) => ({ status: 'ready', ...voice })), customVoiceAccess: options.access ?? ACCESS });
    if (url === '/api/studio/voices' && method === 'DELETE') {
      voices = voices.filter((voice) => voice.id !== (body as { voiceId: string }).voiceId);
      return Response.json({ ok: true });
    }
    if (url === '/api/studio/voices' && method === 'POST') {
      if (options.failCreate) return Response.json({ error: 'voice_service_unconfigured' }, { status: 501 });
      const asked = body as { action: string; name?: string; prompt?: string };
      const made: Voice = { id: 'voice_new', label: asked.name || String(asked.prompt), source: asked.action === 'clone' ? 'cloned' : 'designed' };
      voices = [made, ...voices];
      return Response.json({ ok: true, voice: { ...made, status: 'ready' } });
    }
    if (url === '/api/studio/media') {
      const action = (body as { action: string }).action;
      if (action === 'put-audio-asset') return Response.json({ key: 'uploads/u1/k.m4a', url: 'https://uploads.example/put', content_type: (body as { content_type: string }).content_type, cache_control: 'public' });
      if (action === 'register-audio-asset') return Response.json({ ok: true, id: 'up-1' });
    }
    return Response.json({ models: [] });
  });
  return { request, calls };
}

beforeEach(() => {
  setStudioLocale('en');
  confirmMock.mockClear();
  confirmMock.mockImplementation(async () => true);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 200 })));
  setStudioProviders({ ...before, agentModels: { get: async () => picked, set: async () => picked } });
  provideChatAgents({ list: () => AGENTS, subscribe: () => () => {}, loaded: () => true, Conversation: () => null });
  picked = { speechModelId: 'speech-2.8-hd' };
});
afterEach(async () => {
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
  picked = {};
  localStorage.removeItem('pireel:studio:gen-voices');
  localStorage.removeItem('pireel:studio:gen-params:speech');
  setStudioProviders(before);
  vi.unstubAllGlobals();
  await refreshAgentGenerationModels();
});

const flush = (ms = 0) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

function useHost(host: ReturnType<typeof voicesHost>, extra: Partial<StudioProviders> = {}) {
  setStudioProviders({ ...studioProviders(), request: host.request, ...extra });
}

async function mount() {
  const box = { busy: false, ready: true, placeholder: 'Message Codex', fresh: true, send: vi.fn(), stop: vi.fn() };
  const methods = createRef<ComposerHandle | null>() as { current: ComposerHandle | null };
  const element = document.body.appendChild(document.createElement('div'));
  const root = createRoot(element);
  roots.push(root);
  const composer = createElement(ChatAgentComposer, { box, methodsRef: methods, elements: MEDIA, projectId: 'p1', timelineFramePickActive: false, timelineFramePickBusy: false, timelineFramePickAvailable: false });
  act(() => root.render(createElement(ChatAgentChoiceContext.Provider, { value: { value: 'codex', pick: vi.fn() } }, composer)));
  await flush();
  act(() => methods.current!.beginGeneration('speech', 'Welcome back'));
  await flush();
  return element;
}

const chip = (host: HTMLElement) => host.querySelector<HTMLButtonElement>('[data-generation-voice]')!;
const open = async (host: HTMLElement) => { await act(async () => chip(host).click()); await flush(); };
const q = <T extends HTMLElement = HTMLButtonElement>(selector: string) => document.querySelector<T>(selector);
const click = (selector: string) => act(async () => { q(selector)!.click(); });
const sectionRows = (id: string) => [...document.querySelectorAll<HTMLElement>(`[data-voice-section="${id}"] [data-voice-option]`)].map((row) => row.dataset.voiceOption);
const typeInto = (input: HTMLInputElement | HTMLTextAreaElement, text: string) => act(async () => {
  const proto = input instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(input, text);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
const posted = (calls: Calls[], url: string, method = 'POST') => calls.filter((call) => call.url === url && call.method === method).map((call) => call.body);

it('lists my voices first, then the official ones, with prices on clone and design', async () => {
  const host = voicesHost([{ id: 'voice_me', label: 'My narrator', source: 'cloned' }, { id: 'voice_wip', label: 'Still coming', source: 'designed', status: 'deploying' }, ...OFFICIAL]);
  useHost(host);
  const element = await mount();
  expect(chip(element).textContent).toBe('My narrator');
  await open(element);
  const sections = [...document.querySelectorAll<HTMLElement>('[data-voice-section]')].map((section) => section.dataset.voiceSection);
  expect(sections).toEqual(['mine', 'official']);
  expect(sectionRows('mine')).toEqual(['voice_me', 'voice_wip']);
  expect(sectionRows('official')).toEqual(['p-calm', 'p-bright']);
  expect(q('[data-voice-option="voice_wip"]')!.disabled).toBe(true);
  expect(q('[data-voice-option="voice_wip"]')!.textContent).toContain(t('chatGen.voice.preparing'));
  expect(q('[data-voice-delete="voice_me"]')).not.toBeNull();
  expect(q('[data-voice-delete="p-calm"]')).toBeNull();
  expect(q('[data-voice-clone]')!.textContent).toBe(`${t('chatGen.voice.clone')}✦ 30`);
  expect(q('[data-voice-design]')!.textContent).toBe(`${t('chatGen.voice.design')}✦ 20`);
  await click('[data-voice-option="p-bright"]');
  expect(chip(element).textContent).toBe('Bright');
});

const ELEVENLABS: Voice[] = [{ id: 'elevenlabs:gOupLcAkjEnguROwi4oS', label: 'Darian - Warm Grounded Storyteller', source: 'system', family: 'elevenlabs' }, { id: 'elevenlabs:OZ0L6eISlOejga3XjDFt', label: 'Talia - Warm Soft Guide', source: 'system', family: 'elevenlabs' }];

it('shows only ElevenLabs voices for an ElevenLabs model, with its text limit and no voices of my own to make', async () => {
  picked = { speechModelId: 'elevenlabs-v4-turbo' };
  useHost(voicesHost([{ id: 'voice_me', label: 'My narrator', source: 'cloned' }, ...OFFICIAL, ...ELEVENLABS]));
  const element = await mount();
  expect(chip(element).textContent).toBe('Darian - Warm Grounded Storyteller');
  await open(element);
  expect([...document.querySelectorAll<HTMLElement>('[data-voice-section]')].map((section) => section.dataset.voiceSection)).toEqual(['official']);
  expect(sectionRows('official')).toEqual(['elevenlabs:gOupLcAkjEnguROwi4oS', 'elevenlabs:OZ0L6eISlOejga3XjDFt']);
  expect(q('[data-voice-clone]')).toBeNull();
  expect(q('[data-voice-text-max]')!.textContent).toBe(t('chatGen.voice.textMax', { max: 2500 }));
  await click('[data-voice-option="elevenlabs:OZ0L6eISlOejga3XjDFt"]');
  expect(chip(element).textContent).toBe('Talia - Warm Soft Guide');
});

it('falls back to the first voice of the model\'s own family when the voice picked before is of the other one', async () => {
  localStorage.setItem('pireel:studio:gen-voices', JSON.stringify({ pireel: 'elevenlabs:OZ0L6eISlOejga3XjDFt', 'pireel:elevenlabs': 'p-bright' }));
  useHost(voicesHost([...OFFICIAL, ...ELEVENLABS]));
  const element = await mount();
  expect(chip(element).textContent).toBe('Calm');
  await open(element);
  expect(sectionRows('official')).toEqual(['p-calm', 'p-bright']);
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
  picked = { speechModelId: 'elevenlabs-v4' };
  await refreshAgentGenerationModels();
  const again = await mount();
  expect(chip(again).textContent).toBe('Darian - Warm Grounded Storyteller');
});

it('keeps cloning and designing for members', async () => {
  useHost(voicesHost(OFFICIAL, { access: { allowed: false, cloneCredits: 30, designCredits: 20 } }));
  const element = await mount();
  await open(element);
  expect(q('[data-voice-section="mine"]')).toBeNull();
  expect(q('[data-voice-clone]')!.disabled).toBe(true);
  expect(q('[data-voice-design]')!.disabled).toBe(true);
  expect(q('[data-voice-members]')!.getAttribute('aria-label')).toBe(t('chatGen.voice.membersOnly'));
});

it('clones a voice from a project video once the owner agrees, then picks it', async () => {
  const host = voicesHost(OFFICIAL);
  const speech = vi.fn(async () => ({ bytes: new Uint8Array([1, 2, 3]), offset: 0, mime: 'audio/mp4' }));
  useHost(host, { measure: { ...before.measure, speech }, hostProbe: async () => ({ durationSec: 42, width: 0, height: 0, hasVideo: true, hasAudio: true }) });
  const element = await mount();
  await open(element);
  await click('[data-voice-clone]');
  expect(q('[data-voice-form="clone"]')).not.toBeNull();
  expect([...document.querySelectorAll<HTMLElement>('[data-voice-sample]')].map((row) => row.dataset.voiceSample)).toEqual(['vid-1', 'aud-1']);
  await click('[data-voice-sample="vid-1"]');
  expect(q<HTMLInputElement>('[data-voice-name]')!.value).toBe('Waves clip');
  await typeInto(q<HTMLInputElement>('[data-voice-name]')!, 'My voice');
  expect(q('[data-voice-create]')!.disabled).toBe(true);
  await click('[data-voice-consent]');
  expect(q('[data-voice-create]')!.disabled).toBe(false);
  await click('[data-voice-create]');
  await flush();
  await flush();
  expect(speech).toHaveBeenCalledWith('s3', { start: 0, end: 300 });
  expect(posted(host.calls, '/api/studio/media')).toEqual([
    { action: 'put-audio-asset', size: 3, content_type: 'audio/mp4' },
    { action: 'register-audio-asset', key: 'uploads/u1/k.m4a', label: 'Waves clip.mp4', role: 'voice' },
  ]);
  expect(vi.mocked(fetch).mock.calls.map(([url, init]) => [String(url), init?.method])).toEqual([['https://uploads.example/put', 'PUT']]);
  expect(posted(host.calls, '/api/studio/voices')).toEqual([{ action: 'clone', audioAssetId: 'up-1', name: 'My voice', language: 'en', consentConfirmed: true, preprocess: false }]);
  expect(chip(element).textContent).toBe('My voice');
  expect(sectionRows('mine')).toEqual(['voice_new']);
  expect(JSON.parse(localStorage.getItem('pireel:studio:gen-voices')!)).toEqual({ pireel: 'voice_new' });
});

it('says the clone failed and keeps the voice chosen before', async () => {
  const host = voicesHost(OFFICIAL, { failCreate: true });
  useHost(host, { localBytes: { ...before.localBytes, resolve: async () => new File(['abc'], 'gulls.mp3', { type: 'audio/mpeg' }) }, hostProbe: async () => ({ durationSec: 30, width: 0, height: 0, hasVideo: false, hasAudio: true }) });
  const element = await mount();
  await open(element);
  await click('[data-voice-clone]');
  await click('[data-voice-sample="aud-1"]');
  await click('[data-voice-consent]');
  await click('[data-voice-create]');
  await flush();
  await flush();
  expect(posted(host.calls, '/api/studio/media')[0]).toEqual({ action: 'put-audio-asset', size: 3, content_type: 'audio/mpeg' });
  expect(posted(host.calls, '/api/studio/voices')).toEqual([{ action: 'clone', audioAssetId: 'up-1', name: 'Gulls', language: 'en', consentConfirmed: true, preprocess: false }]);
  expect(q('[data-voice-error]')!.textContent).toBe(t('chatGen.voice.cloneFailed'));
  expect(q('[data-voice-creating]')).toBeNull();
  expect(chip(element).textContent).toBe('Calm');
});

it('will not clone a project sample shorter than ten seconds', async () => {
  const host = voicesHost(OFFICIAL);
  useHost(host, { hostProbe: async () => ({ durationSec: 4, width: 0, height: 0, hasVideo: false, hasAudio: true }) });
  const element = await mount();
  await open(element);
  await click('[data-voice-clone]');
  await click('[data-voice-sample="aud-1"]');
  await click('[data-voice-consent]');
  await click('[data-voice-create]');
  await flush();
  expect(q('[data-voice-error]')!.textContent).toBe(t('chatGen.voice.sampleTooShort'));
  expect(posted(host.calls, '/api/studio/voices')).toEqual([]);
});

it('designs a voice from a description and picks it', async () => {
  const host = voicesHost(OFFICIAL);
  useHost(host);
  const element = await mount();
  await open(element);
  await click('[data-voice-design]');
  expect(q('[data-voice-create]')!.disabled).toBe(true);
  await typeInto(q<HTMLTextAreaElement>('[data-voice-prompt]')!, 'A warm, slow storyteller');
  await typeInto(q<HTMLInputElement>('[data-voice-name]')!, 'Storyteller');
  await click('[data-voice-create]');
  await flush();
  await flush();
  expect(posted(host.calls, '/api/studio/voices')).toEqual([{ action: 'design', prompt: 'A warm, slow storyteller', name: 'Storyteller', language: 'en' }]);
  expect(chip(element).textContent).toBe('Storyteller');
});

it('deletes one of my voices only after confirming', async () => {
  const host = voicesHost([{ id: 'voice_me', label: 'My narrator', source: 'cloned' }, ...OFFICIAL]);
  useHost(host);
  const element = await mount();
  await open(element);
  confirmMock.mockImplementationOnce(async () => false);
  await click('[data-voice-delete="voice_me"]');
  await flush();
  expect(posted(host.calls, '/api/studio/voices', 'DELETE')).toEqual([]);
  await open(element);
  await click('[data-voice-delete="voice_me"]');
  await flush();
  await flush();
  expect(confirmMock).toHaveBeenLastCalledWith(expect.objectContaining({ title: t('chatGen.voice.deleteConfirm', { name: 'My narrator' }), tone: 'danger' }));
  expect(posted(host.calls, '/api/studio/voices', 'DELETE')).toEqual([{ voiceId: 'voice_me' }]);
  expect(chip(element).textContent).toBe('Calm');
  await open(element);
  expect(q('[data-voice-section="mine"]')).toBeNull();
});
