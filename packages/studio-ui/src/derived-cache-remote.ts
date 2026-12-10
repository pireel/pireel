import { editorRequest } from '@pireel/studio-ui/host-request';

export type DerivedCacheKind = 'visual-review' | 'tts';

export async function remoteDerivedGet(kind: DerivedCacheKind, key: string): Promise<unknown | null> {
  if (!key || typeof fetch !== 'function') return null;
  try {
    const response = await editorRequest(
      `/api/studio/derived-cache?kind=${encodeURIComponent(kind)}&key=${encodeURIComponent(key)}`,
    );
    if (!response.ok) return null;
    const body = (await response.json()) as { payload?: unknown };
    return body.payload ?? null;
  } catch {
    return null;
  }
}

export async function remoteDerivedClear(kind: DerivedCacheKind): Promise<number> {
  if (typeof fetch !== 'function') return 0;
  try {
    const response = await editorRequest(`/api/studio/derived-cache?kind=${encodeURIComponent(kind)}`, { method: 'DELETE' });
    if (!response.ok) return 0;
    const body = (await response.json()) as { deleted?: unknown };
    return typeof body.deleted === 'number' ? body.deleted : 0;
  } catch {
    return 0;
  }
}

export function remoteDerivedPut(kind: DerivedCacheKind, key: string, payload: unknown): void {
  if (!key || typeof fetch !== 'function') return;
  try {
    void Promise.resolve(editorRequest('/api/studio/derived-cache', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ kind, key, payload }),
    })).catch(() => undefined);
  } catch {
  }
}
