'use client';


import { useEffect, useSyncExternalStore } from 'react';
import { ConfirmDialog } from './confirm-dialog';

export interface ConfirmOptions {
  title: string;
  description?: React.ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
}

export interface ConfirmChoiceOptions extends ConfirmOptions {
  secondaryLabel: string;
}

export type ConfirmChoice = 'confirm' | 'secondary' | null;

interface Pending {
  id: string;
  options: ConfirmOptions & { secondaryLabel?: string };
  resolve: (v: ConfirmChoice) => void;
}

const listeners = new Set<() => void>();
let queue: Pending[] = [];

function emit() {
  for (const l of listeners) l();
}

export function confirm(options: ConfirmOptions): Promise<boolean> {
  return ask(options).then((choice) => choice === 'confirm');
}

export function confirmChoice(options: ConfirmChoiceOptions): Promise<ConfirmChoice> {
  return ask(options);
}

function ask(options: Pending['options']): Promise<ConfirmChoice> {
  return new Promise((resolve) => {
    const id = `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    queue = [...queue, { id, options, resolve }];
    emit();
  });
}

function settle(id: string, value: ConfirmChoice) {
  const pending = queue.find((p) => p.id === id);
  if (!pending) return;
  queue = queue.filter((p) => p.id !== id);
  emit();
  pending.resolve(value);
}

const EMPTY: Pending[] = [];
function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}
function getSnapshot() {
  return queue;
}
function getServerSnapshot() {
  return EMPTY;
}

export function ConfirmHost() {
  const items = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const current = items[0];

  useEffect(() => {
    return () => {
      for (const p of queue) p.resolve(null);
      queue = [];
    };
  }, []);

  if (!current) return null;
  return (
    <ConfirmDialog
      open
      title={current.options.title}
      description={current.options.description}
      confirmLabel={current.options.confirmLabel}
      cancelLabel={current.options.cancelLabel}
      tone={current.options.tone}
      secondaryLabel={current.options.secondaryLabel}
      onCancel={() => settle(current.id, null)}
      onConfirm={() => settle(current.id, 'confirm')}
      onSecondary={() => settle(current.id, 'secondary')}
    />
  );
}
