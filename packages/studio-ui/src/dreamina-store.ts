import { useEffect, useSyncExternalStore } from 'react';
import { studioProviders } from '@pireel/studio-engine/providers';
import type { DreaminaClient, DreaminaKind, DreaminaModel, DreaminaRegion, DreaminaState, DreaminaVoice } from '@pireel/studio-engine/dreamina';
import { t } from './i18n';

interface Snapshot {
  state: DreaminaState | null;
  models: Partial<Record<DreaminaKind, DreaminaModel[]>>;
  voices: Readonly<Record<string, DreaminaVoice[]>>;
}

export interface DreaminaView {
  available: boolean;
  icon?: string;
  state: DreaminaState | null;
  models(kind: DreaminaKind): DreaminaModel[] | undefined;
  connect(region: DreaminaRegion): void;
  cancel(): void;
  disconnect(): void;
}

const EMPTY: Snapshot = { state: null, models: {}, voices: {} };
let snapshot: Snapshot = EMPTY;
let bound: DreaminaClient | null = null;
let unbind: (() => void) | null = null;
let epoch = 0;
const loading = new Set<DreaminaKind>();
const failed = new Set<DreaminaKind>();
const voicesLoading = new Set<string>();
const voicesFailed = new Set<string>();
const listeners = new Set<() => void>();

function forget() {
  epoch += 1;
  loading.clear();
  failed.clear();
  voicesLoading.clear();
  voicesFailed.clear();
}

const publish = (next: Snapshot) => {
  snapshot = next;
  for (const listener of [...listeners]) listener();
};

const sameConnection = (before: DreaminaState | null, after: DreaminaState) =>
  before?.status === 'connected' && after.status === 'connected' && before.region === after.region;

function setState(client: DreaminaClient, state: DreaminaState) {
  if (client !== bound) return;
  if (sameConnection(snapshot.state, state)) {
    publish({ ...snapshot, state });
    return;
  }
  forget();
  publish({ state, models: {}, voices: {} });
}

function bind(): DreaminaClient | null {
  const client = studioProviders().dreamina ?? null;
  if (client === bound) return client;
  unbind?.();
  unbind = null;
  bound = client;
  forget();
  snapshot = EMPTY;
  if (!client) return null;
  let heard = false;
  unbind = client.subscribe((state) => {
    heard = true;
    setState(client, state);
  });
  void client.state().then((state) => { if (!heard) setState(client, state); }, () => undefined);
  return client;
}

function want(kind: DreaminaKind) {
  const client = bind();
  if (!client || snapshot.state?.status !== 'connected' || loading.has(kind)) return;
  if (snapshot.models[kind] && !failed.has(kind)) return;
  const at = epoch;
  loading.add(kind);
  failed.delete(kind);
  const settle = (list: DreaminaModel[], broke: boolean) => {
    if (at !== epoch || client !== bound) return;
    loading.delete(kind);
    if (broke) failed.add(kind);
    publish({ ...snapshot, models: { ...snapshot.models, [kind]: list } });
  };
  void client.models(kind).then((list) => settle(list, false), () => settle([], true));
}

function wantVoices(model: string) {
  const client = bind();
  if (!client || snapshot.state?.status !== 'connected' || voicesLoading.has(model)) return;
  if (snapshot.voices[model] && !voicesFailed.has(model)) return;
  const at = epoch;
  voicesLoading.add(model);
  voicesFailed.delete(model);
  const settle = (list: DreaminaVoice[], broke: boolean) => {
    if (at !== epoch || client !== bound) return;
    voicesLoading.delete(model);
    if (broke) voicesFailed.add(model);
    publish({ ...snapshot, voices: { ...snapshot.voices, [model]: list } });
  };
  void client.voices(model).then((list) => settle(list, false), () => settle([], true));
}

function settleWith(client: DreaminaClient, ask: Promise<DreaminaState>) {
  void ask.then((state) => setState(client, state), () => client.state().then((state) => setState(client, state), () => undefined));
}

export function connectDreamina(region: DreaminaRegion): void {
  const client = bind();
  if (client) settleWith(client, client.connect(region));
}

export function cancelDreamina(): void {
  const client = bind();
  if (client) settleWith(client, client.cancel().then(() => client.state()));
}

export function disconnectDreamina(): void {
  const client = bind();
  if (client) settleWith(client, client.disconnect());
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  bind();
  return () => { listeners.delete(listener); };
};

export function useDreamina(kind?: DreaminaKind | null): DreaminaView {
  const client = studioProviders().dreamina;
  const current = useSyncExternalStore(subscribe, () => snapshot, () => EMPTY);
  const status = current.state?.status;
  useEffect(() => {
    if (kind && status === 'connected') want(kind);
  }, [kind, status]);
  return {
    available: !!client,
    ...(client?.icon ? { icon: client.icon } : {}),
    state: client ? current.state : null,
    models: (asked) => current.models[asked],
    connect: connectDreamina,
    cancel: cancelDreamina,
    disconnect: disconnectDreamina,
  };
}

export function useDreaminaVoices(model: string | null): DreaminaVoice[] | undefined {
  const current = useSyncExternalStore(subscribe, () => snapshot, () => EMPTY);
  const status = current.state?.status;
  useEffect(() => {
    if (model && status === 'connected') wantVoices(model);
  }, [model, status]);
  return model ? current.voices[model] : undefined;
}

export function resetDreaminaStoreForTests(): void {
  unbind?.();
  unbind = null;
  bound = null;
  forget();
  snapshot = EMPTY;
}

export const dreaminaName = (region?: DreaminaRegion): string => region ? t(`chatGen.dreamina.name.${region}`) : t('chatGen.dreamina.title');

export function dreaminaMakerName(view: DreaminaView, kind: DreaminaKind, modelId: string): string {
  const model = view.models(kind)?.find((item) => item.id === modelId);
  return `${dreaminaName(view.state?.region)} · ${model?.name ?? modelId}`;
}
