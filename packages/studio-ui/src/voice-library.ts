import { useEffect, useSyncExternalStore } from 'react';
import { studioProviders } from '@pireel/studio-engine/providers';
import { sceneLanguage } from '@pireel/studio-engine/scene-languages';
import type { SpeechFamily } from '@pireel/studio-engine/agent-generation-models';
import { toast } from '@pireel/ui/toast';
import { editorRequest } from '@pireel/studio-ui/host-request';
import { localized, studioLocale, t } from '@pireel/studio-ui/i18n';

export interface VoiceAsset {
  id: string;
  label: string;
  source: 'system' | 'cloned' | 'designed';
  family: SpeechFamily;
  status: 'ready' | 'deploying' | 'failed';
}

export interface CustomVoiceAccess {
  allowed: boolean;
  cloneCredits: number | null;
  designCredits: number | null;
}

export type VoiceCreation = { kind: 'clone' | 'design'; name: string };

export interface VoiceLibrary {
  voices: VoiceAsset[] | undefined;
  access: CustomVoiceAccess;
  creating: VoiceCreation | null;
  error: string | null;
}

export const VOICE_LANGUAGES = ['zh', 'yue', 'en', 'pt', 'ko', 'es', 'ja', 'id', 'ru', 'fr', 'it', 'de', 'nl', 'ar', 'tr', 'uk', 'vi'] as const;

export const voiceLanguageOptions = () => VOICE_LANGUAGES.map((code) => {
  const named = sceneLanguage(code);
  return { value: code, label: named ? localized(named) : code };
});

export const defaultVoiceLanguage = (): string => ((VOICE_LANGUAGES as readonly string[]).includes(studioLocale()) ? studioLocale() : 'en');

const CLONE_TYPES = new Set(['audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav']);
export const MAX_SAMPLE_BYTES = 20 * 1024 * 1024;
const MIN_SAMPLE_SEC = 10;
const MAX_SAMPLE_SEC = 300;
const NO_ACCESS: CustomVoiceAccess = { allowed: false, cloneCredits: null, designCredits: null };
const EMPTY: VoiceLibrary = { voices: undefined, access: NO_ACCESS, creating: null, error: null };

interface Shelf { state: VoiceLibrary; asked: Promise<void> | null; listeners: Set<() => void>; subscribe(listener: () => void): () => void }

const NO_REQUEST = {};
const shelves = new WeakMap<object, Shelf>();

function shelf(): Shelf {
  const key = studioProviders().request ?? NO_REQUEST;
  let found = shelves.get(key);
  if (!found) {
    const listeners = new Set<() => void>();
    found = { state: EMPTY, asked: null, listeners, subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; } };
    shelves.set(key, found);
  }
  return found;
}

function publish(target: Shelf, patch: Partial<VoiceLibrary>) {
  target.state = { ...target.state, ...patch };
  for (const listener of [...target.listeners]) listener();
}

function voiceOf(raw: Record<string, unknown>): VoiceAsset {
  const source = raw.source === 'cloned' || raw.source === 'designed' ? raw.source : 'system';
  const status = raw.status === 'deploying' || raw.status === 'failed' ? raw.status : 'ready';
  return { id: String(raw.id), label: String(raw.label ?? raw.name ?? raw.id), source, family: raw.family === 'elevenlabs' ? 'elevenlabs' : 'minimax', status };
}

function accessOf(raw: unknown): CustomVoiceAccess | null {
  if (!raw || typeof raw !== 'object') return null;
  const value = raw as Record<string, unknown>;
  const credits = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : null);
  return { allowed: value.allowed === true, cloneCredits: credits(value.cloneCredits), designCredits: credits(value.designCredits) };
}

export function loadVoiceLibrary(refresh = false): Promise<void> {
  const target = shelf();
  if (target.asked && !refresh) return target.asked;
  const asked = editorRequest(`/api/studio/voices?limit=500${refresh ? '&refresh=true' : ''}`)
    .then((response) => (response.ok ? response.json() : null))
    .then((body: { voices?: Array<Record<string, unknown>>; customVoiceAccess?: unknown } | null) => {
      if (!Array.isArray(body?.voices)) throw new Error('voice list unavailable');
      const voices = body.voices.filter((voice) => typeof voice?.id === 'string').map(voiceOf);
      publish(target, { voices, access: accessOf(body.customVoiceAccess) ?? target.state.access });
    })
    .catch((error: unknown) => {
      console.warn('[voices] the voice list could not be read', error);
      if (target.asked === asked) target.asked = null;
      if (!target.state.voices) publish(target, { voices: [] });
    });
  target.asked = asked;
  return asked;
}

export function useVoiceLibrary(wanted: boolean): VoiceLibrary {
  const target = shelf();
  const state = useSyncExternalStore(target.subscribe, () => target.state, () => EMPTY);
  useEffect(() => {
    if (wanted) void loadVoiceLibrary();
  }, [wanted, target]);
  return wanted ? state : EMPTY;
}

export function clearVoiceError(): void {
  const target = shelf();
  if (target.state.error) publish(target, { error: null });
}

async function readJson(response: Response): Promise<Record<string, unknown>> {
  return (await response.json().catch(() => ({}))) as Record<string, unknown>;
}

class SampleError extends Error {}

async function uploadSample(sample: Blob, contentType: string, label: string): Promise<string> {
  const ticketRes = await editorRequest('/api/studio/media', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'put-audio-asset', size: sample.size, content_type: contentType }),
  });
  const ticket = await readJson(ticketRes);
  if (!ticketRes.ok || typeof ticket.url !== 'string') throw new Error(`sample ticket refused: ${String(ticket.error ?? ticketRes.status)}`);
  const put = await editorRequest(ticket.url, {
    method: 'PUT',
    headers: { 'Content-Type': String(ticket.content_type ?? contentType), 'Cache-Control': String(ticket.cache_control ?? '') },
    body: sample,
  });
  if (!put.ok) throw new Error(`sample upload refused: ${put.status}`);
  const registerRes = await editorRequest('/api/studio/media', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action: 'register-audio-asset', key: ticket.key, label, role: 'voice' }),
  });
  const registered = await readJson(registerRes);
  if (!registerRes.ok || typeof registered.id !== 'string') throw new Error(`sample register refused: ${String(registered.error ?? registerRes.status)}`);
  return registered.id;
}

function sampleType(file: File): string {
  if (file.type === 'audio/mp3') return 'audio/mpeg';
  if (file.type === 'audio/x-m4a') return 'audio/mp4';
  if (file.type) return file.type;
  const ext = file.name.split('.').pop()?.toLowerCase();
  return ext === 'mp3' ? 'audio/mpeg' : ext === 'm4a' ? 'audio/mp4' : ext === 'wav' ? 'audio/wav' : '';
}

export function acceptsSampleFile(file: File): boolean {
  return CLONE_TYPES.has(sampleType(file)) && file.size <= MAX_SAMPLE_BYTES;
}

export type VoiceSample =
  | { from: 'project'; contentSig: string; kind: 'audio' | 'video'; label: string }
  | { from: 'computer'; file: File; label: string };

async function projectSample(sample: Extract<VoiceSample, { from: 'project' }>): Promise<{ blob: Blob; type: string }> {
  const providers = studioProviders();
  const probed = await providers.hostProbe?.(sample.contentSig).catch(() => null);
  if (probed && !probed.hasAudio) throw new SampleError(t('chatGen.voice.sampleNoSound'));
  if (probed && probed.durationSec < MIN_SAMPLE_SEC) throw new SampleError(t('chatGen.voice.sampleTooShort'));
  if (sample.kind === 'audio' && probed && probed.durationSec <= MAX_SAMPLE_SEC) {
    const original = await providers.localBytes.resolve(sample.contentSig).catch(() => null);
    if (original instanceof File && acceptsSampleFile(original)) return { blob: original, type: sampleType(original) };
  }
  const speech = await providers.measure.speech(sample.contentSig, { start: 0, end: MAX_SAMPLE_SEC });
  if (!speech) throw new SampleError(t('chatGen.voice.sampleNoSound'));
  return { blob: new Blob([speech.bytes as BlobPart], { type: speech.mime }), type: speech.mime };
}

async function sampleAsset(sample: VoiceSample): Promise<string> {
  if (sample.from === 'computer') {
    if (!acceptsSampleFile(sample.file)) throw new SampleError(t('chatGen.voice.sampleType'));
    return uploadSample(sample.file, sampleType(sample.file), sample.label);
  }
  const { blob, type } = await projectSample(sample);
  if (!CLONE_TYPES.has(type)) throw new SampleError(t('chatGen.voice.sampleType'));
  return uploadSample(blob, type, sample.label);
}

async function create(target: Shelf, body: Record<string, unknown>): Promise<VoiceAsset> {
  const res = await editorRequest('/api/studio/voices', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const created = await readJson(res);
  const raw = created.voice as Record<string, unknown> | undefined;
  if (!res.ok || !raw || typeof raw.id !== 'string') throw new Error(`voice not created: ${String(created.detail ?? created.error ?? res.status)}`);
  const voice = voiceOf(raw);
  await loadVoiceLibrary(true);
  const listed = target.state.voices ?? [];
  if (!listed.some((item) => item.id === voice.id)) publish(target, { voices: [voice, ...listed] });
  return voice;
}

async function creating(kind: VoiceCreation['kind'], name: string, work: (target: Shelf) => Promise<VoiceAsset>): Promise<VoiceAsset | null> {
  const target = shelf();
  if (target.state.creating) return null;
  publish(target, { creating: { kind, name }, error: null });
  try {
    const voice = await work(target);
    publish(target, { creating: null });
    return voice;
  } catch (error) {
    console.warn(`[voices] the voice could not be made (${kind})`, error);
    const failed = t(kind === 'clone' ? 'chatGen.voice.cloneFailed' : 'chatGen.voice.designFailed');
    publish(target, { creating: null, error: error instanceof SampleError ? error.message : failed });
    return null;
  }
}

export function cloneVoice(input: { sample: VoiceSample; name: string; language: string; preprocess: boolean; consent: boolean }): Promise<VoiceAsset | null> {
  return creating('clone', input.name, async (target) => {
    if (!input.consent) throw new Error('voice clone needs the owner\'s consent');
    const audioAssetId = await sampleAsset(input.sample);
    return create(target, { action: 'clone', audioAssetId, name: input.name, language: input.language, consentConfirmed: true, preprocess: input.preprocess });
  });
}

export function designVoice(input: { prompt: string; name: string; language: string }): Promise<VoiceAsset | null> {
  return creating('design', input.name || input.prompt, (target) => create(target, { action: 'design', prompt: input.prompt, ...(input.name ? { name: input.name } : {}), language: input.language }));
}

export async function deleteVoice(id: string): Promise<boolean> {
  const target = shelf();
  try {
    const res = await editorRequest('/api/studio/voices', {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ voiceId: id }),
    });
    if (!res.ok) throw new Error(`voice not deleted: ${res.status}`);
    publish(target, { voices: (target.state.voices ?? []).filter((voice) => voice.id !== id), error: null });
    await loadVoiceLibrary(true);
    return true;
  } catch (error) {
    console.warn('[voices] the voice could not be deleted', error);
    toast.error(t('chatGen.voice.deleteFailed'));
    return false;
  }
}
