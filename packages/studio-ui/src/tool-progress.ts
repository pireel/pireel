'use client';


import { useSyncExternalStore } from 'react';

export interface ToolProgress {
  id: string;
  text: string;
  frac?: number;
  blockIds?: string[];
  report?: unknown;
  items?: Array<{
    id: string;
    label: string;
    frac: number;
  }>;
}

let map: Record<string, ToolProgress> = {};
const subs = new Set<() => void>();
const emit = () => {
  for (const f of subs) f();
};

export function setToolProgress(p: ToolProgress | null): void {
  if (p === null) {
    map = {};
  } else {
    map = { ...map, [p.id]: p };
  }
  emit();
}

export function clearToolProgress(id: string): void {
  if (!(id in map)) return;
  const next = { ...map };
  delete next[id];
  map = next;
  emit();
}

function subscribe(f: () => void): () => void {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
}

const snapshot = (): Record<string, ToolProgress> => map;
const empty: Record<string, ToolProgress> = {};
const server = (): Record<string, ToolProgress> => empty;

export function useToolProgress(id: string): ToolProgress | null {
  const m = useSyncExternalStore(subscribe, snapshot, server);
  return m[id] ?? null;
}
