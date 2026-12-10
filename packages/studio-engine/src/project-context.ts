import { normalizeProjectOutputs, type StudioProjectOutputs } from './project-outputs';

export const STUDIO_PROJECT_CONTEXT_SCHEMA_VERSION = 3;

export interface LocalAssetIndexEntry {
  assetId: string;
  contentSig: string;
  cloudKey?: string;
  posterKey?: string;
  sig: string;
  label: string;
  kind?: 'video' | 'image' | 'audio';
  w?: number | null;
  h?: number | null;
  durationSec?: number | null;
  size?: number | null;
  mime?: string | null;
  folder?: {
    id: string;
    name: string;
    path: string;
  };
  createdAt: number;
}

export interface StudioProjectContext {
  schemaVersion: typeof STUDIO_PROJECT_CONTEXT_SCHEMA_VERSION;
  outputs?: StudioProjectOutputs;
  localAssets?: LocalAssetIndexEntry[];
}

function sanitizeLocalAssets(value: unknown): LocalAssetIndexEntry[] {
  if (!Array.isArray(value)) return [];
  const out: LocalAssetIndexEntry[] = [];
  const seen = new Set<string>();
  for (const raw of value) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const entry = raw as Partial<LocalAssetIndexEntry>;
    const contentSig = typeof entry.contentSig === 'string' && entry.contentSig ? entry.contentSig : '';
    if (!contentSig) continue;
    const assetId = typeof entry.assetId === 'string' && entry.assetId ? entry.assetId.slice(0, 200) : '';
    if (!assetId || seen.has(assetId)) continue;
    const kind = entry.kind === 'video' || entry.kind === 'image' || entry.kind === 'audio' ? entry.kind : undefined;
    const rawFolder = entry.folder;
    const cloudKey = typeof entry.cloudKey === 'string' && entry.cloudKey ? entry.cloudKey.slice(0, 300) : '';
    const posterKey = typeof entry.posterKey === 'string' && entry.posterKey ? entry.posterKey.slice(0, 300) : '';
    const durationSec = typeof entry.durationSec === 'number' && Number.isFinite(entry.durationSec) && entry.durationSec > 0
      ? entry.durationSec
      : undefined;
    const size = typeof entry.size === 'number' && Number.isSafeInteger(entry.size) && entry.size > 0 ? entry.size : undefined;
    const mime = typeof entry.mime === 'string' && entry.mime ? entry.mime.slice(0, 120) : undefined;
    const folder = rawFolder
      && typeof rawFolder.id === 'string' && rawFolder.id
      && typeof rawFolder.name === 'string' && rawFolder.name
      && typeof rawFolder.path === 'string' && rawFolder.path
      ? { id: rawFolder.id, name: rawFolder.name, path: rawFolder.path }
      : undefined;
    seen.add(assetId);
    out.push({
      assetId,
      contentSig,
      sig: contentSig,
      ...(cloudKey ? { cloudKey } : {}),
      ...(posterKey ? { posterKey } : {}),
      label: typeof entry.label === 'string' && entry.label ? entry.label : contentSig,
      ...(kind ? { kind } : {}),
      ...(typeof entry.w === 'number' || entry.w === null ? { w: entry.w } : {}),
      ...(typeof entry.h === 'number' || entry.h === null ? { h: entry.h } : {}),
      ...(durationSec !== undefined ? { durationSec } : {}),
      ...(size !== undefined ? { size } : {}),
      ...(mime !== undefined ? { mime } : {}),
      ...(folder ? { folder } : {}),
      createdAt: typeof entry.createdAt === 'number' && Number.isFinite(entry.createdAt) ? entry.createdAt : 0,
    });
  }
  return out.sort((left, right) => right.createdAt - left.createdAt);
}

export function sanitizeProjectContext(value: unknown): StudioProjectContext {
  const record = value && typeof value === 'object' && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
  return {
    schemaVersion: STUDIO_PROJECT_CONTEXT_SCHEMA_VERSION,
    ...(record.outputs ? { outputs: normalizeProjectOutputs(record.outputs) } : {}),
    ...(Object.prototype.hasOwnProperty.call(record, 'localAssets')
      ? { localAssets: sanitizeLocalAssets(record.localAssets) }
      : {}),
  };
}

export function isProjectContextInput(value: unknown): value is Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return Object.keys(record).every((key) => key === 'schemaVersion' || key === 'outputs' || key === 'localAssets')
    && record.schemaVersion === STUDIO_PROJECT_CONTEXT_SCHEMA_VERSION;
}
