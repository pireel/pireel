
import type { WordMask } from '@pireel/studio-engine/word-masks';
import type { WordDecoration } from '@pireel/studio-engine/build-blocks';
import { applyPatch, type Operation } from 'fast-json-patch';
import { create as createDiffer } from 'jsondiffpatch';
import { format as formatJsonPatch } from 'jsondiffpatch/formatters/jsonpatch';
import { parseEditorDocumentV2, type EditorCommandError, type EditorDocumentV2 } from '@pireel/studio-engine/editor-document';
import { replayDocumentTransactions, sanitizeDocumentTransactions, type DocumentTransaction } from '@pireel/studio-engine/document-transaction';
import {
  isProjectContextInput,
  sanitizeProjectContext,
  type StudioProjectContext,
} from '@pireel/studio-engine/project-context';
import {
  prepareEditorDocumentForPersistence,
} from '@pireel/studio-engine/project-document';
import { canonicalEqual, canonicalHash, canonicalJson, hashSection } from '@pireel/studio-engine/stable-json';
export {
  sanitizeProjectContext,
  STUDIO_PROJECT_CONTEXT_SCHEMA_VERSION,
  type LocalAssetIndexEntry,
  type StudioProjectContext,
} from '@pireel/studio-engine/project-context';

export { canonicalEqual, canonicalHash, canonicalJson, hashSection } from '@pireel/studio-engine/stable-json';

export interface TranscriptSegment {
  start: number;
  end: number;
  text: string;
  masks?: Record<string, WordMask>;
  wordDecorations?: Record<string, WordDecoration>;
  lang?: string;
  speaker?: string;
  words?: { text: string; start: number; end: number; emphasis?: boolean; timing?: 'estimated' }[];
  sub?: string;
  cueSubs?: Record<string, string>;
  captionText?: string;
  cueTexts?: Record<string, string>;
  cueEmphasis?: Record<string, { text: string; words: number[] }>;
  cueLayout?: string[];
  scripted?: boolean;
  subLang?: string;
  cue?: boolean;
}

export interface StudioProjectDto {
  id: string;
  title: string;
  document: EditorDocumentV2;
  context: StudioProjectContext;
  videoSig: string | null;
  videoDurationSec: number | null;
  coverThumb: string | null;
  version: number;
  updatedAt: number;
}

export interface StudioProjectMeta {
  id: string;
  title: string;
  videoDurationSec: number | null;
  coverThumb: string | null;
  version: number;
  updatedAt: number;
}

export interface ProjectSavePayload {
  title?: string;
  transactions?: DocumentTransaction[];
  context?: StudioProjectContext;
  videoSig: string | null;
  videoDurationSec: number | null;
  coverThumb?: string | null;
}

export interface ProjectCommitAck {
  status: 'saved';
  version: number;
  updatedAt: number;
  project?: StudioProjectDto;
  applied: string[];
  rejected: Array<{ id: string; error: EditorCommandError }>;
  baseVersion: number;
  documentHash: string;
}
export type ProjectSaveResult = 'ok' | 'skip' | 'gone' | 'migration-required' | ProjectCommitAck;

export const MAX_PROJECT_BYTES = 8 * 1024 * 1024;

type Row = {
  id: string;
  title: string;
  comp: unknown;
  context?: unknown;
  videoSig: string | null;
  videoDurationSec: string | number | null;
  coverThumb: string | null;
  version: number;
  updatedAt: Date;
};

type ProjectMetaRow = Pick<
  Row,
  'id' | 'title' | 'videoDurationSec' | 'coverThumb' | 'version' | 'updatedAt'
>;

export function rowToDto(r: Row): StudioProjectDto {
  const videoDurationSec = r.videoDurationSec == null ? null : Number(r.videoDurationSec);
  const parsed = parseEditorDocumentV2(r.comp);
  if (!parsed) throw new Error(`project document is not V2: ${r.id}`);
  const document = prepareEditorDocumentForPersistence(parsed);
  return {
    id: r.id,
    title: r.title,
    document,
    context: sanitizeProjectContext(r.context),
    videoSig: r.videoSig,
    videoDurationSec,
    coverThumb: r.coverThumb,
    version: r.version,
    updatedAt: r.updatedAt.getTime(),
  };
}

export function rowToMeta(r: ProjectMetaRow): StudioProjectMeta {
  return {
    id: r.id,
    title: r.title,
    videoDurationSec: r.videoDurationSec == null ? null : Number(r.videoDurationSec),
    coverThumb: r.coverThumb,
    version: r.version,
    updatedAt: r.updatedAt.getTime(),
  };
}


export interface ProjectSaveWire {
  documentSchemaVersion: 2;
  knownVersion: number | null;
  transactions?: DocumentTransaction[];
  context?: StudioProjectContext;
  contextPatch?: Operation[];
  contextHash?: string;
  coverThumb?: string | null;
  title?: string;
  videoSig?: string | null;
  videoDurationSec?: number | null;
}

export interface SectionHashes {
  context: string;
  coverThumb: string;
  meta: string;
}

export interface AckedSections {
  values: {
    context: StudioProjectContext;
    title?: string;
    videoSig: string | null;
    videoDurationSec: number | null;
  };
  hashes: SectionHashes;
}

const metaHashOf = (title: string | null | undefined, videoSig: string | null, dur: number | null) =>
  hashSection(JSON.stringify([title ?? null, videoSig, dur]));

export function ackedFromDto(p: {
  context: StudioProjectContext;
  coverThumb: string | null;
  title: string;
  videoSig: string | null;
  videoDurationSec: number | null;
}): AckedSections {
  const contextCanon = canonicalJson(sanitizeProjectContext(p.context));
  return {
    values: {
      context: JSON.parse(contextCanon) as StudioProjectContext,
      title: p.title,
      videoSig: p.videoSig,
      videoDurationSec: p.videoDurationSec,
    },
    hashes: {
      context: hashSection(contextCanon),
      coverThumb: hashSection(p.coverThumb ?? ''),
      meta: metaHashOf(p.title, p.videoSig, p.videoDurationSec),
    },
  };
}


const elementHash = (v: unknown): string =>
  v && typeof v === 'object' && typeof (v as { id?: unknown }).id === 'string' ? `id:${(v as { id: string }).id}` : JSON.stringify(v);

const differ = createDiffer({
  objectHash: elementHash,
  arrays: { detectMove: true },
});

export function diffOps(base: unknown, target: unknown): Operation[] {
  const delta = differ.diff(base, target);
  return delta === undefined ? [] : (formatJsonPatch(delta) as Operation[]);
}

const PATCH_WORTH_RATIO = 0.6;

export function buildSaveWire(
  p: ProjectSavePayload,
  knownVersion: number | null,
  acked: AckedSections | null,
): { wire: ProjectSaveWire; acked: AckedSections } | null {
  const context = p.context ? sanitizeProjectContext(p.context) : null;
  const contextCanon = context ? canonicalJson(context) : null;
  const effectiveTitle = p.title !== undefined ? p.title : acked?.values.title;
  const effectiveVideoSig = p.videoSig ?? acked?.values.videoSig ?? null;
  const effectiveDuration = p.videoDurationSec ?? acked?.values.videoDurationSec ?? null;
  const hashes: SectionHashes = {
    context: contextCanon != null
      ? hashSection(contextCanon)
      : (acked?.hashes.context ?? canonicalHash(sanitizeProjectContext(null))),
    coverThumb: p.coverThumb !== undefined
      ? hashSection(p.coverThumb ?? '')
      : (acked?.hashes.coverThumb ?? hashSection('')),
    meta: metaHashOf(effectiveTitle, effectiveVideoSig, effectiveDuration),
  };
  const values: AckedSections['values'] = {
    context: contextCanon != null
      ? (JSON.parse(contextCanon) as StudioProjectContext)
      : (acked?.values.context ?? sanitizeProjectContext(null)),
    ...(effectiveTitle !== undefined ? { title: effectiveTitle } : {}),
    videoSig: effectiveVideoSig,
    videoDurationSec: effectiveDuration,
  };
  const wire: ProjectSaveWire = { documentSchemaVersion: 2, knownVersion };
  const w = wire as unknown as Record<string, unknown>;
  let changed = false;
  if (p.transactions?.length) {
    wire.transactions = p.transactions;
    changed = true;
  }

  const emitBig = (key: 'context', canon: string, withHash: boolean) => {
    if (acked && acked.hashes[key] === hashes[key]) return;
    changed = true;
    if (acked) {
      try {
        const ops = diffOps(acked.values[key], values[key]);
        if (JSON.stringify(ops).length < canon.length * PATCH_WORTH_RATIO) {
          w[`${key}Patch`] = ops;
          if (withHash) w[`${key}Hash`] = hashes[key];
          return;
        }
      } catch {
      }
    }
    w[key] = values[key];
  };
  if (contextCanon != null) emitBig('context', contextCanon, true);

  if (p.coverThumb !== undefined && (!acked || acked.hashes.coverThumb !== hashes.coverThumb)) {
    wire.coverThumb = p.coverThumb;
    changed = true;
  }
  if (!acked || acked.hashes.meta !== hashes.meta) {
    if (p.title !== undefined) wire.title = p.title;
    wire.videoSig = effectiveVideoSig;
    wire.videoDurationSec = effectiveDuration;
    changed = true;
  }
  return changed ? { wire, acked: { values, hashes } } : null;
}

function sanitizeOps(v: unknown): Operation[] | undefined {
  if (!Array.isArray(v) || v.length > 10_000) return undefined;
  return v.every((o) => o && typeof o === 'object' && typeof (o as { op?: unknown }).op === 'string' && typeof (o as { path?: unknown }).path === 'string')
    ? (v as Operation[])
    : undefined;
}

const RETIRED_SAVE_FIELDS = ['comp', 'compPatch', 'compHash', 'chat', 'chatPatch', 'chatHash', 'document', 'documentPatch', 'documentHash', 'baseVersion'];

export function isRetiredSaveProtocol(body: unknown): boolean {
  if (!body || typeof body !== 'object') return false;
  const b = body as Record<string, unknown>;
  return ['document', 'documentPatch', 'documentHash', 'baseVersion'].some((key) => key in b);
}

export function sanitizeSavePayload(body: unknown): {
  title?: string;
  transactions?: DocumentTransaction[];
  context?: StudioProjectContext;
  contextPatch?: Operation[];
  contextHash?: string;
  videoSig: string | null;
  videoDurationSec: number | null;
  coverThumb: string | null | undefined;
  knownVersion: number | null;
  documentSchemaVersion: 2 | null;
} | null {
  if (!body || typeof body !== 'object') return null;
  const b = body as Record<string, unknown>;
  if (RETIRED_SAVE_FIELDS.some((key) => key in b)) return null;
  const dur = b.videoDurationSec;
  const videoSig = typeof b.videoSig === 'string' ? b.videoSig.slice(0, 200) : null;
  const videoDurationSec = typeof dur === 'number' && Number.isFinite(dur) ? dur : null;
  let transactions: DocumentTransaction[] | undefined;
  if ('transactions' in b) {
    const parsed = sanitizeDocumentTransactions(b.transactions);
    if (!parsed) return null;
    if (parsed.length) transactions = parsed;
  }
  let context: StudioProjectContext | undefined;
  if ('context' in b) {
    if (!isProjectContextInput(b.context)) return null;
    context = sanitizeProjectContext(b.context);
  }
  return {
    ...(typeof b.title === 'string' && b.title.trim() ? { title: b.title.slice(0, 120) } : {}),
    ...(transactions ? { transactions } : {}),
    ...(context ? { context } : {}),
    ...(sanitizeOps(b.contextPatch) ? { contextPatch: sanitizeOps(b.contextPatch) } : {}),
    ...(typeof b.contextHash === 'string' ? { contextHash: b.contextHash.slice(0, 64) } : {}),
    videoSig,
    videoDurationSec,
    coverThumb: b.coverThumb === null
      ? null
      : (typeof b.coverThumb === 'string' ? b.coverThumb.slice(0, 500_000) : undefined),
    knownVersion: typeof b.knownVersion === 'number' ? b.knownVersion : null,
    documentSchemaVersion: b.documentSchemaVersion === 2 ? 2 : null,
  };
}

function applySectionPatch(base: unknown, ops: Operation[], verifyHash?: string): unknown | null {
  try {
    const doc = base && typeof base === 'object' ? base : {};
    const result = applyPatch(doc as object, ops, true, false).newDocument as unknown;
    if (verifyHash && canonicalHash(result) !== verifyHash) return null;
    return result;
  } catch {
    return null;
  }
}

export function mergeSaveIntoRow(
  existing: {
    title: string;
    document: unknown;
    context?: unknown;
    videoSig: string | null;
    videoDurationSec: string | number | null;
    coverThumb: string | null;
  },
  p: NonNullable<ReturnType<typeof sanitizeSavePayload>>,
): {
  title: string;
  document: unknown;
  context: StudioProjectContext;
  videoSig: string | null;
  videoDurationSec: string | null;
  coverThumb: string | null;
} | null {
  const document = existing.document;

  let context = sanitizeProjectContext(existing.context);
  if (p.context) context = sanitizeProjectContext(p.context);
  else if (p.contextPatch) {
    if (!p.contextHash) return null;
    const patched = applySectionPatch(context, p.contextPatch);
    if (patched === null) return null;
    const prepared = sanitizeProjectContext(patched);
    if (canonicalHash(prepared) !== p.contextHash) return null;
    context = prepared;
  }

  const exDur = existing.videoDurationSec;
  return {
    title: p.title ?? existing.title,
    document,
    context,
    videoSig: p.videoSig ?? existing.videoSig,
    videoDurationSec: p.videoDurationSec != null ? String(p.videoDurationSec) : exDur == null ? null : String(exDur),
    coverThumb: p.coverThumb === undefined ? existing.coverThumb : p.coverThumb,
  };
}


export interface ProjectSaveApplication {
  title: string;
  document: EditorDocumentV2;
  context: StudioProjectContext;
  videoSig: string | null;
  videoDurationSec: string | null;
  coverThumb: string | null;
  appliedTransactionIds: string[];
  applied: string[];
  duplicates: string[];
  rejected: Array<{ id: string; error: EditorCommandError }>;
  documentChanged: boolean;
}

export const APPLIED_TRANSACTIONS_CAP = 200;

export function applyProjectSave(
  existing: {
    title: string;
    document: EditorDocumentV2;
    context?: unknown;
    videoSig: string | null;
    videoDurationSec: string | number | null;
    coverThumb: string | null;
    appliedTransactionIds?: readonly string[] | null;
  },
  p: NonNullable<ReturnType<typeof sanitizeSavePayload>>,
  ctx: { projectId: string },
): ProjectSaveApplication | null {
  const known = existing.appliedTransactionIds ?? [];
  const base = parseEditorDocumentV2(existing.document) ?? existing.document;
  const replay = replayDocumentTransactions(base, p.transactions ?? [], ctx, new Set(known));
  const merged = mergeSaveIntoRow({ ...existing, document: replay.document }, p);
  if (!merged) return null;
  const appliedTransactionIds = [...known, ...replay.applied].slice(-APPLIED_TRANSACTIONS_CAP);
  return {
    ...merged,
    document: merged.document as EditorDocumentV2,
    appliedTransactionIds,
    applied: [...replay.applied, ...replay.duplicates],
    duplicates: replay.duplicates,
    rejected: replay.rejected.map(({ id, error }) => ({ id, error })),
    documentChanged: (replay.changed || merged.document !== replay.document)
      && !canonicalEqual(merged.document, existing.document),
  };
}
