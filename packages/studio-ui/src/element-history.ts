'use client';


import { studioProviders, type StoredElement } from '@pireel/studio-engine/providers';

export interface GenElementResult {
  seedId: string;
  innerHtml: string;
  timelineBody: string;
  label: string;
  presetId?: string;
  presetVersion?: number;
  designW?: number;
  designH?: number;
  previewFit?: 'canvas';
  insertFit?: 'canvas';
  insertScale?: number;
  kit?: { component: string; props: Record<string, unknown> };
}

export interface ElementEntry {
  id: string;
  prompt: string;
  createdAt: number;
  element: GenElementResult;
}

const ELS_KEY_PREFIX = 'studio:gen-elements:v2:';
const ELS_CAP = 60;

const cacheKey = (projectId: string) => `${ELS_KEY_PREFIX}${projectId}`;

interface RawEntry {
  id?: string;
  type?: string;
  status?: string;
  prompt?: string;
  createdAt?: number;
  element?: GenElementResult;
}

export function loadElementEntries(projectId: string): ElementEntry[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(cacheKey(projectId)) ?? '[]') as RawEntry[];
    if (!Array.isArray(raw)) return [];
    return raw
      .filter((e) => e.element && (e.type === undefined || e.type === 'element') && (e.status === undefined || e.status === 'succeeded'))
      .map((e) => ({ id: e.id ?? '', prompt: e.prompt ?? '', createdAt: e.createdAt ?? 0, element: e.element! }))
      .filter((e) => e.id);
  } catch {
    return [];
  }
}

export function saveElementEntries(projectId: string, entries: ElementEntry[]): void {
  try {
    const done = entries.slice(-ELS_CAP).map((e) => ({ ...e, type: 'element', status: 'succeeded' }));
    window.localStorage.setItem(cacheKey(projectId), JSON.stringify(done));
  } catch {
  }
}

const toWire = (e: ElementEntry): StoredElement => ({ id: e.id, prompt: e.prompt, label: e.element.label, createdAt: e.createdAt, element: e.element });

export function pushElementToCloud(projectId: string, e: ElementEntry): void {
  void studioProviders().elements?.save(projectId, toWire(e)).catch(() => {});
}

export async function syncElementEntries(projectId: string): Promise<ElementEntry[] | null> {
  const store = studioProviders().elements;
  if (!store) return null;
  const cloud = await store.list(projectId).catch(() => null);
  if (!cloud) return null;
  const cloudEntries: ElementEntry[] = cloud
    .filter((c) => c.element && typeof c.element.innerHtml === 'string')
    .map((c) => ({ id: c.id, prompt: c.prompt, createdAt: c.createdAt, element: c.element }));
  const cloudIds = new Set(cloudEntries.map((e) => e.id));
  const localOnly = loadElementEntries(projectId).filter((e) => !cloudIds.has(e.id));
  for (const e of localOnly) pushElementToCloud(projectId, e);
  const merged = [...cloudEntries, ...localOnly].sort((a, b) => a.createdAt - b.createdAt);
  saveElementEntries(projectId, merged);
  return merged.slice(-ELS_CAP);
}

export function addElementEntry(projectId: string, entry: ElementEntry): void {
  saveElementEntries(projectId, [...loadElementEntries(projectId).filter((e) => e.id !== entry.id), entry]);
  pushElementToCloud(projectId, entry);
}

export function removeElementEntry(projectId: string, id: string): void {
  saveElementEntries(projectId, loadElementEntries(projectId).filter((e) => e.id !== id));
  void studioProviders().elements?.remove(projectId, id).catch(() => {});
}
