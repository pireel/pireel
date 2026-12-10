
import { useSyncExternalStore } from 'react';

let t = 0;
const subs = new Set<() => void>();

export function monotonicPlaybackSecond(current: number, incoming: number): number {
  return Math.max(current, incoming);
}

export const playhead = {
  get: (): number => t,
  set(v: number): void {
    if (v === t) return;
    t = v;
    subs.forEach((f) => f());
  },
  subscribe(f: () => void): () => void {
    subs.add(f);
    return () => subs.delete(f);
  },
};

export function usePlayheadT(): number {
  return useSyncExternalStore(playhead.subscribe, playhead.get, () => 0);
}
