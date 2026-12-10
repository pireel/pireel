'use client';
import { editorRequest } from '@pireel/studio-ui/host-request';


import { imageThumb } from '@pireel/ui/image-url';
import { t } from '@pireel/studio-ui/i18n';

const SPACE_LS_PREFIX = 'pireel.studio.gen-space:v3:';

const spaceCacheKey = (projectId: string) => `${SPACE_LS_PREFIX}${projectId}`;

export interface GenAsset {
  key: string;
  url: string;
  mime: string;
}

export type GenStatus = 'pending' | 'succeeded' | 'failed';

export {
  generatedAssetIndexEntry,
  generatedRecordsFromJobs,
  type GeneratedAssetRecord,
} from '@pireel/studio-engine/generated-assets';

export interface GenJob {
  coverRunId?: string;
  id: string;
  status: GenStatus;
  prompt: string;
  assets: GenAsset[];
  error?: string;
  createdAt: number;
}

export function generationFailureMessage(error?: string): string {
  if (error && /sensitive|moderat|policy|copyright|rejected|privacy|safety|nsfw|violat|inappropriate/i.test(error)) return t('common.generationRejected');
  if (error && /time ?out|timed out/i.test(error)) return t('common.generationTimedOut');
  return t('common.generationFailedRetry');
}

export type StartResult =
  | { ok: true; ids: string[]; reused?: true }
  | { ok: false; kind: 'credits'; need: number; balance: number }
  | { ok: false; kind: 'plan'; requires: 'pro' | 'max'; message: string }
  | { ok: false; kind: 'error'; message: string };

function clearSpaceCache(projectId: string) {
  try {
    localStorage.removeItem(spaceCacheKey(projectId));
  } catch {
  }
}

function cacheSpaceId(projectId: string, id: string): string {
  try {
    localStorage.setItem(spaceCacheKey(projectId), id);
  } catch {
  }
  return id;
}

function cachedSpaceId(projectId: string): string | null {
  try {
    return localStorage.getItem(spaceCacheKey(projectId));
  } catch {
    return null;
  }
}

export async function getStudioSpaceId(projectId: string): Promise<string> {
  const cached = cachedSpaceId(projectId);
  if (cached) return cached;
  const r = await editorRequest(`/api/studio/projects/${encodeURIComponent(projectId)}/gen-space`, {
    method: 'POST',
  });
  const j = (await r.json().catch(() => null)) as { space?: { id?: string } } | null;
  const id = j?.space?.id;
  if (!r.ok || !id) throw new Error('space_create_failed');
  return cacheSpaceId(projectId, id);
}

export async function resolveStudioSpaceId(projectId: string): Promise<string | null> {
  const cached = cachedSpaceId(projectId);
  if (cached) return cached;
  const r = await editorRequest(`/api/studio/projects/${encodeURIComponent(projectId)}/gen-space`);
  if (!r.ok) return null;
  const j = (await r.json().catch(() => null)) as { space?: { id?: string } | null } | null;
  const id = j?.space?.id;
  return id ? cacheSpaceId(projectId, id) : null;
}

async function postGeneration(spaceId: string, toolId: 'image-gen' | 'video-gen', params: Record<string, unknown>, idempotencyKey?: string): Promise<{ status: number; result: StartResult }> {
  const r = await editorRequest('/api/create', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ space_id: spaceId, tool_id: toolId, params, ...(idempotencyKey ? { idempotency_key: idempotencyKey } : {}) }),
  });
  const j = (await r.json().catch(() => null)) as
    | { ok?: boolean; id?: string; ids?: string[]; error?: string; need?: number; balance?: number; requires?: string; reused?: boolean }
    | null;
  if (r.status === 402 && j?.error === 'insufficient_tokens') {
    return { status: r.status, result: { ok: false, kind: 'credits', need: j.need ?? 0, balance: j.balance ?? 0 } };
  }
  if (r.status === 403 && j?.error === 'plan_locked') {
    const requires = j.requires === 'max' ? 'max' : 'pro';
    return { status: r.status, result: { ok: false, kind: 'plan', requires, message: t('chatGen.planLocked', { plan: requires === 'max' ? 'Max' : 'Pro' }) } };
  }
  if (!r.ok || !j?.ok || !j.id) {
    return { status: r.status, result: { ok: false, kind: 'error', message: typeof j?.error === 'string' && /\s/.test(j.error) ? j.error : t('chatGen.generationRequestFailedStatus', { status: r.status }) } };
  }
  return { status: r.status, result: { ok: true, ids: Array.isArray(j.ids) && j.ids.length > 0 ? j.ids : [j.id], ...(j.reused ? { reused: true as const } : {}) } };
}

export async function startSpaceGeneration(spaceId: string, toolId: 'image-gen' | 'video-gen', params: Record<string, unknown>): Promise<StartResult> {
  return (await postGeneration(spaceId, toolId, params)).result;
}

export async function startGeneration(
  projectId: string,
  toolId: 'image-gen' | 'video-gen',
  params: Record<string, unknown>,
  idempotencyKey?: string,
): Promise<StartResult> {
  for (let attempt = 0; attempt < 2; attempt++) {
    let spaceId: string;
    try {
      spaceId = await getStudioSpaceId(projectId);
    } catch {
      return { ok: false, kind: 'error', message: t('common.generationSpaceFailed') };
    }
    const { status, result } = await postGeneration(spaceId, toolId, params, idempotencyKey);
    if (!result.ok && result.kind === 'error' && attempt === 0 && (status === 400 || status === 404)) {
      clearSpaceCache(projectId);
      continue;
    }
    return result;
  }
  return { ok: false, kind: 'error', message: t('chatGen.generationRequestFailed') };
}

export interface RawCreation {
  id?: string;
  status?: string;
  prompt?: string;
  params?: { user_prompt?: string; _cover_run_id?: string };
  error?: string;
  created_at?: number | string;
  output_data?: { assets?: Array<{ url?: string; mime?: string }> };
}

function toAssets(data: RawCreation['output_data']): GenAsset[] {
  return (data?.assets ?? [])
    .filter((a): a is { url: string; mime?: string } => typeof a?.url === 'string')
    .map((a) => ({ key: a.url, url: imageThumb(a.url, 'original'), mime: a.mime ?? '' }));
}

export function genJobFromCreation(raw: RawCreation): GenJob {
  const status: GenStatus = raw.status === 'succeeded' ? 'succeeded' : raw.status === 'failed' ? 'failed' : 'pending';
  const at = typeof raw.created_at === 'number' ? raw.created_at : Date.parse(String(raw.created_at ?? '')) || Date.now();
  return {
    id: raw.id ?? '',
    ...(typeof raw.params?._cover_run_id === 'string' ? { coverRunId: raw.params._cover_run_id } : {}),
    status,
    prompt: raw.params?.user_prompt || raw.prompt || '',
    assets: toAssets(raw.output_data),
    ...(raw.error ? { error: raw.error } : {}),
    createdAt: at,
  };
}

export async function pollCreation(id: string): Promise<GenJob | null> {
  const r = await editorRequest(`/api/create/${encodeURIComponent(id)}`);
  if (!r.ok) return null;
  const j = (await r.json().catch(() => null)) as RawCreation | null;
  if (!j) return null;
  return genJobFromCreation({ ...j, id });
}

export async function listSpaceGens(spaceId: string, type: 'image' | 'video' | 'audio', limit = 30): Promise<GenJob[] | null> {
  const creationType = type === 'audio' ? 'bgm' : type;
  const r = await editorRequest(`/api/create/list?space_id=${encodeURIComponent(spaceId)}&type=${creationType}&limit=${limit}`);
  if (!r.ok) return r.status === 400 || r.status === 404 ? null : [];
  const j = (await r.json().catch(() => null)) as { items?: RawCreation[] } | null;
  return (j?.items ?? []).map(genJobFromCreation).filter((x) => x.id);
}

export async function listStudioGens(projectId: string, type: 'image' | 'video' | 'audio', limit = 30): Promise<GenJob[]> {
  const spaceId = await resolveStudioSpaceId(projectId).catch(() => null);
  if (!spaceId) return [];
  const jobs = await listSpaceGens(spaceId, type, limit);
  if (!jobs) clearSpaceCache(projectId);
  return jobs ?? [];
}
