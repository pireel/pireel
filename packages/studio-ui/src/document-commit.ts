
import type { Composition, EditorDocumentV2 } from '@pireel/studio-engine/composition';
import {
  applyDocumentOp,
  applyDocumentTransaction,
  createDocumentTransactionId,
  encodeOpInput,
  isMissingTargetError,
  normalizeCommittedDocument,
  type DocumentOp,
  type DocumentOpName,
  type DocumentOpOutcome,
  type DocumentTransaction,
  type DocumentTransactionOrigin,
} from '@pireel/studio-engine/document-transaction';
import { canonicalEqual, canonicalHash, canonicalJson } from '@pireel/studio-engine/stable-json';
import { diffOps } from '@pireel/studio-engine/project-dto';
import { withDeterministicIds } from '@pireel/studio-engine/deterministic-ids';

export type CommitUndo = 'step' | 'none' | { coalesce: string };

export function fieldCoalesce(scope: string, before: unknown, after: unknown): { coalesce: string } {
  const record = (value: unknown): Record<string, unknown> =>
    value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
  const changed = (a: Record<string, unknown>, b: Record<string, unknown>) =>
    [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((key) => !canonicalEqual(a[key] ?? null, b[key] ?? null)).sort();
  const a = record(before);
  const b = record(after);
  let keys = changed(a, b);
  if (keys.length === 1) {
    const [key] = keys;
    const inner = changed(record(a[key!]), record(b[key!]));
    if (inner.length) keys = inner.map((field) => `${key}.${field}`);
  }
  return { coalesce: `${scope}:${keys.join(',')}` };
}

export interface CommitOptions {
  origin?: DocumentTransactionOrigin;
  undo?: CommitUndo;
  runtimeComposition?: Composition;
}

export interface ReplaceOptions {
  origin: 'hydrate' | 'restore';
  undo?: CommitUndo;
  runtimeComposition?: Composition;
}

export interface DocumentCommitterDeps {
  projectId: string;
  getDocument: () => EditorDocumentV2;
  publish: (document: EditorDocumentV2, runtimeComposition?: Composition) => void;
  undoStack: { current: EditorDocumentV2[] };
  redoStack: { current: EditorDocumentV2[] };
  undoCap: number;
  onTransaction: (transaction: DocumentTransaction) => void;
}

export interface TransactionScope {
  commit: DocumentCommitter['commit'];
  end: (outcome: 'keep' | 'discard') => void;
}

export class DocumentCommitter {
  private readonly deps: DocumentCommitterDeps;
  private staging: DocumentTransaction[] | null = null;
  private openCoalesce: string | null = null;

  constructor(deps: DocumentCommitterDeps) {
    this.deps = deps;
  }

  get projectId(): string {
    return this.deps.projectId;
  }

  get document(): EditorDocumentV2 {
    return this.deps.getDocument();
  }

  pushUndoSnapshot(): void {
    const { undoStack, redoStack, undoCap } = this.deps;
    undoStack.current.push(this.deps.getDocument());
    if (undoStack.current.length > undoCap) undoStack.current.shift();
    redoStack.current = [];
    this.openCoalesce = null;
  }

  commit<N extends DocumentOpName>(op: DocumentOp<N>, options?: CommitOptions): DocumentOpOutcome<N>;
  commit(ops: DocumentOp[], options?: CommitOptions): DocumentOpOutcome;
  commit(input: DocumentOp | DocumentOp[], options: CommitOptions = {}): DocumentOpOutcome {
    const ops = (Array.isArray(input) ? input : [input]).map((op) => encodeOpInput(op));
    const before = this.deps.getDocument();
    const ctx = { projectId: this.deps.projectId };
    const transactionId = createDocumentTransactionId();
    let current = before;
    let last = null as DocumentOpOutcome | null;
    const failed = withDeterministicIds(transactionId, (): DocumentOpOutcome | null => {
      for (const op of ops) {
        const outcome = applyDocumentOp(current, op, ctx);
        if (!outcome.ok) return outcome;
        current = outcome.document;
        last = outcome;
      }
      return null;
    });
    if (failed) return { ...failed, document: before };
    if (!last) return { ok: true, document: before };
    const normalized = current === before ? before : normalizeCommittedDocument(current);
    const origin = options.origin ?? (this.staging ? 'agent' : 'user');
    const unchanged = normalized === before
      || (origin === 'system' && canonicalEqual(normalized, before));
    const next = unchanged ? before : normalized;
    if (unchanged && !options.runtimeComposition) return { ...last, document: before };
    const undo = options.undo ?? 'step';
    const coalesce = typeof undo === 'object' ? undo.coalesce : null;
    if (!unchanged && !this.staging && (undo === 'step' || (coalesce !== null && coalesce !== this.openCoalesce))) this.pushUndoSnapshot();
    if (!unchanged && origin !== 'system') this.openCoalesce = coalesce;
    this.deps.publish(next, options.runtimeComposition);
    const published = this.deps.getDocument();
    if (!unchanged) this.record({ id: transactionId, origin, ops });
    return { ...last, document: published };
  }

  replace(document: EditorDocumentV2, options: ReplaceOptions): void {
    const before = this.deps.getDocument();
    this.openCoalesce = null;
    if (options.origin === 'restore' && (options.undo ?? 'none') === 'step') this.pushUndoSnapshot();
    this.deps.publish(document, options.runtimeComposition);
    if (options.origin !== 'restore') return;
    const published = this.deps.getDocument();
    if (published === before) return;
    this.record({ id: createDocumentTransactionId(), origin: 'restore', ops: [restoreOp(before, published)] });
  }

  replaceTransaction(): DocumentTransaction {
    return { id: createDocumentTransactionId(), origin: 'restore', ops: [{ op: 'document.replace', input: { document: this.deps.getDocument() } }] };
  }

  republish(runtimeComposition?: Composition): void {
    this.deps.publish(this.deps.getDocument(), runtimeComposition);
  }

  rebase(document: EditorDocumentV2, pending: readonly DocumentTransaction[]): { dropped: DocumentTransaction[] } {
    const ctx = { projectId: this.deps.projectId };
    let current = document;
    const dropped: DocumentTransaction[] = [];
    for (const transaction of pending) {
      const result = applyDocumentTransaction(current, transaction, ctx, { skipMissing: true });
      if (!result.ok) {
        dropped.push(transaction);
        continue;
      }
      current = result.document;
    }
    this.deps.publish(current);
    return { dropped };
  }

  scope(): TransactionScope {
    if (this.staging) return { commit: this.commit.bind(this) as DocumentCommitter['commit'], end: () => {} };
    const staged: DocumentTransaction[] = [];
    this.staging = staged;
    return {
      commit: this.commit.bind(this) as DocumentCommitter['commit'],
      end: (outcome) => {
        if (this.staging !== staged) return;
        this.staging = null;
        if (outcome === 'keep') for (const transaction of staged) this.deps.onTransaction(transaction);
      },
    };
  }

  get scoped(): boolean {
    return this.staging !== null;
  }

  private record(transaction: DocumentTransaction): void {
    if (this.staging) this.staging.push(transaction);
    else this.deps.onTransaction(transaction);
  }
}

const PATCH_WORTH_RATIO = 0.5;

export function restoreOp(before: EditorDocumentV2, after: EditorDocumentV2): DocumentOp {
  const replace: DocumentOp = { op: 'document.replace', input: { document: after } };
  let patch: ReturnType<typeof diffOps>;
  let afterLength: number;
  try {
    const afterJson = canonicalJson(after);
    afterLength = afterJson.length;
    patch = diffOps(JSON.parse(canonicalJson(before)), JSON.parse(afterJson));
  } catch {
    return replace;
  }
  if (!patch.length || JSON.stringify(patch).length > afterLength * PATCH_WORTH_RATIO) return replace;
  return { op: 'document.patch', input: { baseHash: canonicalHash(before), patch } };
}

export const failedOnMissingTarget = (outcome: DocumentOpOutcome): boolean => !outcome.ok && isMissingTargetError(outcome.error);
