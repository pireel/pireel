import { useEffect, useSyncExternalStore } from 'react';
import { studioProviders } from '@pireel/studio-engine/providers';
import { localSpeechModelOf, localSpeechValue } from '@pireel/studio-engine/agent-generation-models';
import type { LocalCloneError, LocalSpeechClient, LocalSpeechState, LocalSpeechVoice } from '@pireel/studio-engine/local-speech';
import { pickAgentGenerationModels, refreshAgentGenerationModels } from './agent-generation-choice';

interface Snapshot {
  state: LocalSpeechState | null;
  voices: LocalSpeechVoice[] | undefined;
  asked: boolean;
  cloning: string | null;
  cloneError: LocalCloneError | null;
}

export interface LocalSpeechView {
  available: boolean;
  state: LocalSpeechState | null;
  asked: boolean;
}

const EMPTY: Snapshot = { state: null, voices: undefined, asked: false, cloning: null, cloneError: null };
let snapshot: Snapshot = EMPTY;
let bound: LocalSpeechClient | null = null;
let unbind: (() => void) | null = null;
const PICK_KEY = 'pireel:local-speech:pick-when-ready';

function pickWhenReady(): boolean {
  try { return localStorage.getItem(PICK_KEY) === '1'; } catch { return false; }
}

function setPickWhenReady(on: boolean): void {
  try {
    if (on) localStorage.setItem(PICK_KEY, '1');
    else localStorage.removeItem(PICK_KEY);
  } catch {}
}
let voicesAsked: Promise<void> | null = null;
let voicesEpoch = 0;
const listeners = new Set<() => void>();

const publish = (patch: Partial<Snapshot>) => {
  snapshot = { ...snapshot, ...patch };
  for (const listener of [...listeners]) listener();
};

function setState(client: LocalSpeechClient, state: LocalSpeechState) {
  if (client !== bound) return;
  const was = snapshot.state?.status;
  const turned = (state.status === 'installed') !== (was === 'installed');
  if (turned) {
    voicesAsked = null;
    voicesEpoch += 1;
  }
  publish({ state, ...(turned ? { voices: undefined } : {}) });
  if (state.status === 'installed' && was !== 'installed') {
    if (pickWhenReady()) {
      setPickWhenReady(false);
      publish({ asked: false });
      void pickAgentGenerationModels({ speechModelId: localSpeechValue() }).catch(() => undefined);
    }
  }
  if (state.status === 'missing' && was === 'downloading') setPickWhenReady(false);
}

function bind(): LocalSpeechClient | null {
  const client = studioProviders().localSpeech ?? null;
  if (client === bound) return client;
  unbind?.();
  unbind = null;
  bound = client;
  snapshot = EMPTY;
  voicesAsked = null;
  if (!client) return null;
  let heard = false;
  unbind = client.subscribe((state) => {
    heard = true;
    setState(client, state);
  });
  void client.state().then((state) => { if (!heard) setState(client, state); }, () => undefined);
  return client;
}

function loadVoices(client: LocalSpeechClient): Promise<void> {
  if (voicesAsked) return voicesAsked;
  const at = voicesEpoch;
  const fresh = () => client === bound && at === voicesEpoch;
  const asked = client.voices().then((voices) => { if (fresh()) publish({ voices }); }, () => { if (!fresh()) return; publish({ voices: [] }); voicesAsked = null; });
  voicesAsked = asked;
  return asked;
}

const settle = (client: LocalSpeechClient, ask: Promise<LocalSpeechState>) => {
  void ask.then((state) => setState(client, state), () => client.state().then((state) => setState(client, state), () => undefined));
};

export function askLocalSpeech(): void {
  if (bind()) publish({ asked: true });
}

export function downloadLocalSpeech(): void {
  const client = bind();
  if (!client) return;
  setPickWhenReady(true);
  publish({ asked: true });
  settle(client, client.download());
}

export function cancelLocalSpeech(): void {
  const client = bind();
  if (!client) return;
  setPickWhenReady(false);
  settle(client, client.cancel());
}

export async function removeLocalSpeech(): Promise<void> {
  const client = bind();
  if (!client) return;
  setPickWhenReady(false);
  publish({ asked: false });
  const picked = await refreshAgentGenerationModels().catch(() => null);
  if (localSpeechModelOf(picked?.speechModelId)) await pickAgentGenerationModels({ speechModelId: null }).catch(() => undefined);
  settle(client, client.remove());
}

export async function cloneLocalVoice(request: { contentSig: string; name: string; startSec?: number; endSec?: number }): Promise<LocalSpeechVoice | null> {
  const client = bind();
  if (!client || snapshot.cloning) return null;
  publish({ cloning: request.name, cloneError: null });
  const made = await client.cloneVoice({ ...request, consent: true }).catch(() => ({ error: 'failed' as const }));
  if ('error' in made) {
    publish({ cloning: null, cloneError: made.error });
    return null;
  }
  voicesAsked = null;
  await loadVoices(client);
  publish({ cloning: null });
  return made.voice;
}

export async function deleteLocalVoice(id: string): Promise<boolean> {
  const client = bind();
  if (!client) return false;
  const gone = await client.deleteVoice(id).catch(() => false);
  voicesAsked = null;
  await loadVoices(client);
  return gone;
}

export function clearLocalCloneError(): void {
  if (snapshot.cloneError) publish({ cloneError: null });
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  bind();
  return () => { listeners.delete(listener); };
};

export function useLocalSpeech(): LocalSpeechView {
  const client = studioProviders().localSpeech;
  const current = useSyncExternalStore(subscribe, () => snapshot, () => EMPTY);
  const state = client ? current.state : null;
  return { available: !!client && !!state && state.status !== 'unsupported', state, asked: current.asked };
}

export function useLocalVoices(wanted: boolean): { voices: LocalSpeechVoice[] | undefined; cloning: string | null; cloneError: LocalCloneError | null } {
  const current = useSyncExternalStore(subscribe, () => snapshot, () => EMPTY);
  const known = !!current.state;
  const voices = current.voices;
  useEffect(() => {
    const client = bind();
    if (wanted && known && !voices && client) void loadVoices(client);
  }, [wanted, known, voices]);
  return { voices: wanted ? voices : undefined, cloning: current.cloning, cloneError: current.cloneError };
}

export function resetLocalSpeechStoreForTests(): void {
  unbind?.();
  unbind = null;
  bound = null;
  snapshot = EMPTY;
  voicesAsked = null;
  setPickWhenReady(false);
}
