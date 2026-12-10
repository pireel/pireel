import { useSyncExternalStore } from 'react';
import type { FilmstripFrame } from '@pireel/studio-ui/media';

export type ClipStrips = Readonly<Record<string, FilmstripFrame[]>>;

export interface ClipStripsStore {
  get(): ClipStrips;
  set(next: ClipStrips): void;
  subscribe(listener: () => void): () => void;
}

export function createClipStripsStore(): ClipStripsStore {
  let strips: ClipStrips = {};
  const listeners = new Set<() => void>();
  return {
    get: () => strips,
    set(next) {
      if (next === strips) return;
      strips = next;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

const NO_STRIPS: ClipStrips = {};
const noStore: ClipStripsStore = { get: () => NO_STRIPS, set: () => {}, subscribe: () => () => {} };

export function useClipStrips(store: ClipStripsStore | undefined): ClipStrips {
  const from = store ?? noStore;
  return useSyncExternalStore(from.subscribe, from.get, from.get);
}
