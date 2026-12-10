'use client';

import { useEffect, useSyncExternalStore } from 'react';
import { studioProviders } from '@pireel/studio-engine/providers';
import { materializeRemoteMedia } from './remote-media';

export type LibraryDownloadState = 'checking' | 'remote' | 'downloading' | 'ready';

export interface LibraryDownload {
  state: LibraryDownloadState;
  sig?: string;
}

const entries = new Map<string, LibraryDownload>();
const listeners = new Set<() => void>();
const set = (url: string, entry: LibraryDownload) => {
  entries.set(url, entry);
  for (const listener of listeners) listener();
};
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const recordKey = (url: string) => `library-download:${url}`;
const READY: LibraryDownload = { state: 'ready' };

async function check(url: string): Promise<void> {
  if (entries.has(url)) return;
  set(url, { state: 'checking' });
  const kept = studioProviders().localBytes.keep;
  const recorded = await studioProviders().cacheStore.get(recordKey(url)).catch(() => null);
  const sig = typeof recorded === 'string' ? recorded : null;
  const present = sig ? await kept.has(sig).catch(() => false) : false;
  if (entries.get(url)?.state !== 'checking') return;
  set(url, present && sig ? { state: 'ready', sig } : { state: 'remote' });
}

export async function downloadLibraryMedia(url: string, meta: { name: string; type: string }): Promise<string | null> {
  const current = entries.get(url);
  if (current?.state === 'ready' && current.sig) return current.sig;
  if (current?.state === 'downloading') return null;
  set(url, { state: 'downloading' });
  try {
    const { sig } = await materializeRemoteMedia(url, { ...meta, origin: 'library', onSig: (known) => set(url, { state: 'downloading', sig: known }) });
    await studioProviders().cacheStore.set(recordKey(url), sig).catch(() => undefined);
    set(url, { state: 'ready', sig });
    return sig;
  } catch (error) {
    console.warn('[studio/library] download failed', url, error);
    set(url, { state: 'remote' });
    return null;
  }
}

export function libraryNeedsDownload(url: string): boolean {
  return entries.get(url)?.state !== 'ready';
}

export function keptLibrarySig(url: string): string | undefined {
  const entry = entries.get(url);
  return entry?.state === 'ready' ? entry.sig : undefined;
}

export function useLibraryDownload(url: string | null | undefined): LibraryDownload {
  useEffect(() => {
    if (url) void check(url);
  }, [url]);
  const read = () => (!url ? READY : entries.get(url) ?? CHECKING);
  return useSyncExternalStore(subscribe, read, () => READY);
}
const CHECKING: LibraryDownload = { state: 'checking' };
