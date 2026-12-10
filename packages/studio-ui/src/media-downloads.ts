'use client';

import { useSyncExternalStore } from 'react';

export interface MediaDownload {
  fraction: number | null;
}

const downloads = new Map<string, MediaDownload>();
const listeners = new Set<() => void>();
const notify = () => { for (const listener of listeners) listener(); };

export function noteMediaDownload(sig: string, received: number, total: number | null): void {
  const fraction = total && total > 0 ? Math.min(1, Math.round((received / total) * 100) / 100) : null;
  const current = downloads.get(sig);
  if (current && current.fraction === fraction) return;
  downloads.set(sig, { fraction });
  notify();
}

export function endMediaDownload(sig: string): void {
  if (downloads.delete(sig)) notify();
}

export const mediaDownloads = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  get: (sig: string): MediaDownload | undefined => downloads.get(sig),
  any: (): boolean => downloads.size > 0,
};

export function useMediaDownload(sig: string | null | undefined): MediaDownload | undefined {
  const read = () => (sig ? downloads.get(sig) : undefined);
  return useSyncExternalStore(mediaDownloads.subscribe, read, () => undefined);
}
