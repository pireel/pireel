'use client';


import { useSyncExternalStore } from 'react';

interface Pending {
  id: number;
  kind: string;
  payload: unknown;
  resolve: (value: unknown) => void;
}

let pending: Pending | null = null;
let seq = 0;
const subs = new Set<() => void>();
const emit = (): void => {
  for (const f of subs) f();
};

export function parkInteraction<P, R>(kind: string, payload: P, opts?: { signal?: AbortSignal }): Promise<R | null> {
  return new Promise<R | null>((resolve) => {
    const id = ++seq;
    pending = { id, kind, payload, resolve: resolve as (v: unknown) => void };
    emit();
    opts?.signal?.addEventListener(
      'abort',
      () => {
        if (pending?.id === id) {
          pending = null;
          emit();
        }
        resolve(null);
      },
      { once: true },
    );
  });
}

export function resolveInteraction(value: unknown): void {
  const p = pending;
  if (!p) return;
  pending = null;
  emit();
  p.resolve(value);
}

function subscribe(f: () => void): () => void {
  subs.add(f);
  return () => {
    subs.delete(f);
  };
}
const snapshot = (): Pending | null => pending;
const server = (): Pending | null => null;

export function usePendingInteraction<P>(kind: string): P | null {
  const p = useSyncExternalStore(subscribe, snapshot, server);
  return p && p.kind === kind ? (p.payload as P) : null;
}
