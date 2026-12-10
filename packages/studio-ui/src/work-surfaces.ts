import type { ComponentType } from 'react';

export interface WorkSurfaceFile { path: string; name: string; kind: string }

export interface WorkSurfaceOpenRequest { path: string; nonce: number }

export interface WorkspaceViewProps { projectId: string; active: boolean; request: WorkSurfaceOpenRequest | null }

export interface WorkSurfaceKind {
  id: string;
  label(): string;
  beta?: boolean;
  before?: boolean;
  opens(file: WorkSurfaceFile): boolean;
  canOpen?(projectId: string, path: string): Promise<boolean>;
  Icon: ComponentType<{ size?: number; className?: string }>;
  View: ComponentType<WorkspaceViewProps>;
}

export interface WorkSurfaceRequest { projectId: string; path: string; activate: boolean; kind?: string }

export const TIMELINE_SURFACE = 'timeline';

let provided: readonly WorkSurfaceKind[] = [];

export function provideWorkSurfaces(kinds: readonly WorkSurfaceKind[]): void {
  provided = kinds;
}

export function workSurfaces(): readonly WorkSurfaceKind[] {
  return provided;
}

export const isWorkSurface = (id: string) => id === TIMELINE_SURFACE || provided.some((kind) => kind.id === id);

const DOCUMENT_NAME = /\.(md|markdown|txt|table)$/i;

export const workSurfaceName = (path: string) => path.split('/').pop() ?? path;

export const workSurfaceTitle = (path: string) => workSurfaceName(path).replace(/\.[^./]+$/, '') || workSurfaceName(path);

export function workSurfaceFile(path: string, kind?: string): WorkSurfaceFile {
  const name = workSurfaceName(path);
  return { path, name, kind: kind ?? (DOCUMENT_NAME.test(name) ? 'doc' : 'file') };
}

export function workSurfaceKindFor(file: WorkSurfaceFile): WorkSurfaceKind | null {
  return provided.find((kind) => kind.opens(file)) ?? null;
}

const requestListeners = new Set<(request: WorkSurfaceRequest) => void>();

export function requestWorkSurface(request: WorkSurfaceRequest): void {
  for (const listener of [...requestListeners]) listener(request);
}

export function onWorkSurfaceRequest(listener: (request: WorkSurfaceRequest) => void): () => void {
  requestListeners.add(listener);
  return () => void requestListeners.delete(listener);
}

const showListeners = new Set<(projectId: string, id: string) => void>();

export function showWorkSurface(projectId: string, id: string): void {
  for (const listener of [...showListeners]) listener(projectId, id);
}

export function onWorkSurfaceShow(listener: (projectId: string, id: string) => void): () => void {
  showListeners.add(listener);
  return () => void showListeners.delete(listener);
}

const attention = new Set<string>();
const attentionListeners = new Set<() => void>();
const attentionKey = (projectId: string, kindId: string) => `${projectId}\n${kindId}`;

export function setWorkSurfaceAttention(projectId: string, kindId: string, on: boolean): void {
  const key = attentionKey(projectId, kindId);
  if (attention.has(key) === on) return;
  if (on) attention.add(key);
  else attention.delete(key);
  for (const listener of [...attentionListeners]) listener();
}

export function workSurfaceAttention(projectId: string, kindId: string): boolean {
  return attention.has(attentionKey(projectId, kindId));
}

export function onWorkSurfaceAttention(listener: () => void): () => void {
  attentionListeners.add(listener);
  return () => void attentionListeners.delete(listener);
}

const writes = new Map<string, { version: string | null; writing: Promise<unknown> | null }>();
const writeKey = (projectId: string, path: string) => `${projectId}\n${path}`;

export function trackWorkSurfaceWrite(projectId: string, path: string, write: Promise<string | null>): void {
  const key = writeKey(projectId, path);
  const entry = { version: writes.get(key)?.version ?? null, writing: write as Promise<unknown> | null };
  writes.set(key, entry);
  void write.then((version) => {
    if (version) entry.version = version;
  }, () => undefined).finally(() => {
    if (entry.writing === write) entry.writing = null;
  });
}

export async function isWorkSurfaceWrite(projectId: string, path: string, version: string): Promise<boolean> {
  const entry = writes.get(writeKey(projectId, path));
  if (!entry) return false;
  while (entry.writing) await entry.writing.catch(() => undefined);
  return entry.version === version;
}

const storageKey = (projectId: string) => `pireel-workspace:${projectId}`;
const retiredKey = (projectId: string) => `pireel-work-surfaces:${projectId}`;

export function rememberedWorkSurface(projectId: string): string {
  try {
    localStorage.removeItem(retiredKey(projectId));
    const saved = localStorage.getItem(storageKey(projectId));
    return saved && isWorkSurface(saved) ? saved : TIMELINE_SURFACE;
  } catch {
    return TIMELINE_SURFACE;
  }
}

export function rememberWorkSurface(projectId: string, id: string): void {
  try {
    if (id === TIMELINE_SURFACE) localStorage.removeItem(storageKey(projectId));
    else localStorage.setItem(storageKey(projectId), id);
  } catch {
  }
}
