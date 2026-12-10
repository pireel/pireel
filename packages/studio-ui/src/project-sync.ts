
import type { EditorDocumentV2 } from '@pireel/studio-engine/composition';
import type { DocumentTransaction } from '@pireel/studio-engine/document-transaction';
import {
  ackedFromDto,
  buildSaveWire,
  canonicalHash,
  type AckedSections,
  type ProjectCommitAck,
  type StudioProjectDto,
  type ProjectSavePayload,
  type ProjectSaveResult,
  type ProjectSaveWire,
} from '@pireel/studio-engine/project-dto';

export type ProjectSyncSections = Omit<ProjectSavePayload, 'transactions'>;

export type ProjectSyncSendResult = ProjectSaveResult | 'need-full';

export type ProjectSaveFailureReason = 'space' | 'access' | 'other';

export interface ProjectSyncDeps {
  projectId: string;
  send: (wire: ProjectSaveWire) => Promise<ProjectSyncSendResult>;
  sections: () => ProjectSyncSections | null;
  canWrite: () => boolean;
  getDocument: () => EditorDocumentV2;
  onAck: (ack: ProjectCommitAck, info: { diverged: boolean; pending: DocumentTransaction[]; project: StudioProjectDto | null }) => void;
  load?: () => Promise<StudioProjectDto | null>;
  recover?: () => DocumentTransaction;
  onMigrationRequired?: () => void;
  onGone?: (gone: boolean) => void;
  onSaveFailing?: (failing: { reason: ProjectSaveFailureReason } | null) => void;
  store?: PendingTransactionStore;
  debounceMs?: number;
}

export interface PendingTransactionStore {
  load: () => DocumentTransaction[];
  save: (transactions: readonly DocumentTransaction[]) => void;
}

const INITIAL_RETRY_MS = 1_000;
const MAX_RETRY_MS = 30_000;
const DEFAULT_DEBOUNCE_MS = 1_200;
const IDLE_COMPARE_MS = 2_000;

export class ProjectSync {
  private deps: ProjectSyncDeps;
  private pending: DocumentTransaction[];
  private knownVersion: number | null = null;
  private acked: AckedSections | null = null;
  private sectionsRevision = 0;
  private sectionsSavedRevision = 0;
  private blocked = false;
  private gone = false;
  private failing: ProjectSaveFailureReason | null = null;
  private disposed = false;
  private inflight: Promise<void> | null = null;
  private again = false;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private retryMs = INITIAL_RETRY_MS;

  constructor(deps: ProjectSyncDeps) {
    this.deps = deps;
    this.pending = deps.store?.load() ?? [];
  }

  configure(deps: ProjectSyncDeps): void {
    this.deps = deps;
  }

  seed(project: { version: number; context: StudioProjectDto['context']; coverThumb: string | null; title: string; videoSig: string | null; videoDurationSec: number | null }): void {
    this.knownVersion = project.version;
    this.acked = ackedFromDto(project);
    this.sectionsSavedRevision = this.sectionsRevision;
  }

  get version(): number | null {
    return this.knownVersion;
  }

  get pendingTransactions(): readonly DocumentTransaction[] {
    return this.pending;
  }

  get hasPending(): boolean {
    return this.pending.length > 0 || this.sectionsSavedRevision < this.sectionsRevision;
  }

  record(transaction: DocumentTransaction): void {
    if (this.disposed) return;
    this.pending.push(transaction);
    this.persist();
    this.schedule();
  }

  markDirty(): void {
    if (this.disposed) return;
    this.sectionsRevision += 1;
    this.schedule();
  }

  flush(): Promise<void> {
    this.clearDebounce();
    if (this.inflight) {
      this.again = true;
      return this.inflight;
    }
    if (this.disposed || this.blocked || !this.hasPending || !this.deps.canWrite()) return Promise.resolve();
    this.clearRetry();
    const run = this.push().finally(() => {
      this.inflight = null;
      const more = this.again;
      this.again = false;
      if (more && !this.disposed && !this.blocked && this.hasPending && !this.retryTimer && this.deps.canWrite()) void this.flush();
    });
    this.inflight = run;
    return run;
  }

  async whenIdle(): Promise<void> {
    while (this.inflight) await this.inflight;
  }

  async pullRemote(): Promise<boolean> {
    if (this.disposed || !this.deps.load) return false;
    await this.whenIdle();
    let project: StudioProjectDto | null = null;
    try {
      project = await this.deps.load();
    } catch {
      project = null;
    }
    if (this.disposed || !project) return false;
    this.knownVersion = project.version;
    this.acked = ackedFromDto(project);
    const ack: ProjectCommitAck = {
      status: 'saved',
      version: project.version,
      updatedAt: project.updatedAt,
      baseVersion: project.version,
      applied: [],
      rejected: [],
      documentHash: canonicalHash(project.document),
      project,
    };
    this.deps.onAck(ack, { diverged: true, pending: [...this.pending], project });
    return true;
  }

  dispose(): void {
    this.disposed = true;
    this.clearDebounce();
    this.clearRetry();
  }

  private async push(): Promise<void> {
    const batch = [...this.pending];
    const sectionsRevision = this.sectionsRevision;
    const sections = this.deps.sections() ?? { videoSig: null, videoDurationSec: null };
    const built = buildSaveWire({ ...sections, ...(batch.length ? { transactions: batch } : {}) }, this.knownVersion, this.acked);
    if (!built) {
      this.sectionsSavedRevision = Math.max(this.sectionsSavedRevision, sectionsRevision);
      this.retryMs = INITIAL_RETRY_MS;
      return;
    }
    const versionAtSend = this.knownVersion;
    const documentAtSend = this.deps.getDocument();
    const pendingAtSend = this.pending.length;

    let result: ProjectSyncSendResult;
    let sentAcked = built.acked;
    try {
      result = await this.deps.send(built.wire);
      if (result === 'need-full') {
        this.acked = null;
        const whole = buildSaveWire({ ...sections, ...(batch.length ? { transactions: batch } : {}) }, this.knownVersion, null);
        if (whole) sentAcked = whole.acked;
        result = whole ? await this.deps.send(whole.wire) : 'ok';
      }
    } catch (error) {
      result = 'skip';
      if (!this.disposed) this.reportFailing(saveFailureReason(error));
    }
    if (this.disposed) return;

    if (result === 'migration-required') {
      this.blocked = true;
      this.deps.onMigrationRequired?.();
      return;
    }
    if (result === 'gone') {
      if (!this.gone) {
        this.gone = true;
        this.deps.onGone?.(true);
      }
      this.scheduleRetry();
      return;
    }
    if (result === 'skip' || result === 'need-full') {
      this.scheduleRetry();
      return;
    }
    if (this.gone) {
      this.gone = false;
      this.deps.onGone?.(false);
    }
    if (this.failing) this.reportFailing(null);
    this.retryMs = INITIAL_RETRY_MS;
    this.sectionsSavedRevision = Math.max(this.sectionsSavedRevision, sectionsRevision);
    if (result === 'ok') return;

    const settled = new Set([...result.applied, ...result.rejected.map((entry) => entry.id)]);
    this.pending = this.pending.filter((transaction) => !settled.has(transaction.id));
    this.knownVersion = result.version;
    this.acked = result.project ? ackedFromDto(result.project) : sentAcked;
    const refusedPatch = result.rejected.some((entry) => batch.find((transaction) => transaction.id === entry.id)?.ops.some((op) => op.op === 'document.patch'));
    if (refusedPatch && this.deps.recover) {
      this.pending = [this.deps.recover()];
      this.persist();
      this.deps.onAck(result, { diverged: false, pending: [...this.pending], project: null });
      this.schedule();
      return;
    }
    this.persist();
    const editedMeanwhile = this.pending.length !== pendingAtSend - batch.length;
    const diverged = (versionAtSend ?? 0) !== result.baseVersion || result.rejected.length > 0;
    if (!diverged) {
      this.deps.onAck(result, { diverged: false, pending: [...this.pending], project: result.project ?? null });
      if (!editedMeanwhile) this.compareWhenIdle(result, documentAtSend);
      return;
    }
    await this.adopt(result, true);
  }

  private compareWhenIdle(ack: ProjectCommitAck, documentAtSend: EditorDocumentV2): void {
    const compare = () => {
      if (this.disposed || this.inflight || this.pending.length || this.deps.getDocument() !== documentAtSend) return;
      if (ack.documentHash === canonicalHash(documentAtSend)) return;
      void this.adopt(ack, false);
    };
    if (typeof requestIdleCallback === 'function') requestIdleCallback(compare, { timeout: IDLE_COMPARE_MS });
    else setTimeout(compare, 0);
  }

  private async adopt(result: ProjectCommitAck, fromAck: boolean): Promise<void> {
    let project = fromAck ? result.project ?? null : null;
    if (!project && this.deps.load) {
      try {
        project = await this.deps.load();
      } catch {
        project = null;
      }
      if (this.disposed) return;
      if (project) this.acked = ackedFromDto(project);
    }
    this.deps.onAck(result, { diverged: true, pending: [...this.pending], project });
  }

  private reportFailing(reason: ProjectSaveFailureReason | null): void {
    if (this.failing === reason) return;
    this.failing = reason;
    this.deps.onSaveFailing?.(reason ? { reason } : null);
  }

  private schedule(): void {
    if (this.debounceTimer || this.disposed) return;
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      void this.flush();
    }, this.deps.debounceMs ?? DEFAULT_DEBOUNCE_MS);
  }

  private scheduleRetry(): void {
    if (this.retryTimer || this.disposed || this.blocked) return;
    const delay = this.retryMs;
    this.retryMs = Math.min(MAX_RETRY_MS, delay * 2);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      void this.flush();
    }, delay);
  }

  private clearDebounce(): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);
    this.debounceTimer = null;
  }

  private clearRetry(): void {
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
  }

  private persist(): void {
    try {
      this.deps.store?.save(this.pending);
    } catch {
    }
  }
}

function saveFailureReason(error: unknown): ProjectSaveFailureReason {
  const code = typeof error === 'object' && error && 'code' in error ? String((error as { code: unknown }).code) : '';
  const text = `${code} ${error instanceof Error ? error.message : String(error)}`;
  if (/\b(ENOSPC|EDQUOT)\b/.test(text)) return 'space';
  if (/\b(EACCES|EPERM|EROFS)\b/.test(text)) return 'access';
  return 'other';
}

const PENDING_PREFIX = 'studio:pending-tx:';

export function localPendingTransactionStore(projectId: string): PendingTransactionStore {
  const key = `${PENDING_PREFIX}${projectId}`;
  return {
    load: () => {
      try {
        const raw = window.localStorage.getItem(key);
        const parsed = raw ? (JSON.parse(raw) as unknown) : null;
        return Array.isArray(parsed) ? (parsed as DocumentTransaction[]) : [];
      } catch {
        return [];
      }
    },
    save: (transactions) => {
      try {
        if (transactions.length) window.localStorage.setItem(key, JSON.stringify(transactions));
        else window.localStorage.removeItem(key);
      } catch {
      }
    },
  };
}

export function clearPendingTransactions(projectId: string): void {
  try {
    window.localStorage.removeItem(`${PENDING_PREFIX}${projectId}`);
  } catch {
  }
}
