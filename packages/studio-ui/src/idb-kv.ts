import { studioProviders } from '@pireel/studio-engine/providers';

export interface KvBackend {
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  delete(key: string): Promise<void>;
  keys?(): Promise<string[]>;
}

let testBackend: KvBackend | null = null;
const resolveBackend = (): KvBackend => testBackend ?? studioProviders().cacheStore;

export async function kvGet(key: string): Promise<unknown> {
  try {
    return await resolveBackend().get(key);
  } catch {
    return undefined;
  }
}

export async function kvSet(key: string, value: unknown): Promise<void> {
  try { await resolveBackend().set(key, value); } catch {}
}

export async function kvSetConfirmed(key: string, value: unknown): Promise<boolean> {
  try {
    await resolveBackend().set(key, value);
    return true;
  } catch {
    return false;
  }
}

export async function kvDelete(key: string): Promise<void> {
  try {
    await resolveBackend().delete(key);
  } catch {
  }
}

export async function kvDeleteByPrefix(prefix: string): Promise<number> {
  try {
    const store = resolveBackend();
    const keys = (await store.keys?.()) ?? [];
    const doomed = keys.filter((key) => key.startsWith(prefix));
    await Promise.all(doomed.map((key) => store.delete(key)));
    return doomed.length;
  } catch {
    return 0;
  }
}

export function __setKvBackendForTest(next: KvBackend | null): void {
  testBackend = next;
}
