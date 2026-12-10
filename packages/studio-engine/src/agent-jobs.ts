export const JOB_WAIT_DEFAULT_SEC = 45;
export const JOB_WAIT_MAX_SEC = 50;
export const JOB_WAIT_MAX_IDS = 20;
export const JOB_START_TOOLS: ReadonlySet<string> = new Set(['generate_image', 'generate_video', 'lip_sync']);

const VOLATILE_KEYS = new Set(['idempotencyKey', 'place']);

function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (!value || typeof value !== 'object') return value;
  return Object.fromEntries(Object.keys(value as Record<string, unknown>).sort().filter((key) => (value as Record<string, unknown>)[key] !== undefined).map((key) => [key, stable((value as Record<string, unknown>)[key])]));
}

export async function deriveJobKey(tool: string, args: Record<string, unknown>): Promise<string> {
  const explicit = typeof args.idempotencyKey === 'string' ? args.idempotencyKey.trim() : '';
  if (explicit) return `key:${explicit.slice(0, 200)}`;
  const kept = Object.fromEntries(Object.entries(args).filter(([key]) => !VOLATILE_KEYS.has(key)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([tool, stable(kept)])));
  return `args:${[...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

export function jobWaitMs(raw: unknown): number {
  const sec = Number(raw);
  return Math.round((Number.isFinite(sec) ? Math.max(0, Math.min(JOB_WAIT_MAX_SEC, sec)) : JOB_WAIT_DEFAULT_SEC) * 1000);
}

export function jobIds(raw: unknown): string[] {
  return Array.isArray(raw) ? [...new Set(raw.filter((id): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]{8,80}$/.test(id)))].slice(0, JOB_WAIT_MAX_IDS) : [];
}
