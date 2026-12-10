import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { emptyComposition, type EditorDocumentV2 } from '@pireel/studio-engine/composition';
import { compositionToEditorDocument } from '@pireel/studio-engine/project-document';
import { canonicalJson, hashSection, sanitizeProjectContext, type ProjectCommitAck, type ProjectSaveWire, type StudioProjectDto } from '@pireel/studio-engine/project-dto';
import type { DocumentTransaction } from '@pireel/studio-engine/document-transaction';
import { ProjectSync, type PendingTransactionStore, type ProjectSyncSendResult } from '@pireel/studio-ui/project-sync';

const tx = (id: string): DocumentTransaction => ({ id, origin: 'user', ops: [{ op: 'command', input: { command: { type: 'canvas.patch', patch: { width: 720, height: 1280 } } } }] });

function memoryStore(): PendingTransactionStore & { value: DocumentTransaction[] } {
  const store = {
    value: [] as DocumentTransaction[],
    load: () => store.value,
    save: (transactions: readonly DocumentTransaction[]) => { store.value = [...transactions]; },
  };
  return store;
}

function dto(document: EditorDocumentV2, version: number): StudioProjectDto {
  return { id: 'p', title: 'Project', document, context: sanitizeProjectContext(null), videoSig: null, videoDurationSec: null, coverThumb: null, version, updatedAt: 1 };
}

function ackFor(document: EditorDocumentV2, wire: ProjectSaveWire, baseVersion: number, extra: Partial<ProjectCommitAck> = {}): ProjectCommitAck {
  return {
    status: 'saved',
    version: baseVersion + 1,
    updatedAt: 1,
    project: dto(document, baseVersion + 1),
    applied: (wire.transactions ?? []).map((t) => t.id),
    rejected: [],
    baseVersion,
    documentHash: hashSection(canonicalJson(document)),
    ...extra,
  };
}

describe('ProjectSync', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function harness(results: Array<(wire: ProjectSaveWire) => ProjectSyncSendResult>) {
    const document = compositionToEditorDocument({ projectId: 'p', composition: emptyComposition() }).document;
    const queue = [...results];
    const sent: ProjectSaveWire[] = [];
    const send = vi.fn(async (wire: ProjectSaveWire) => { sent.push(wire); return (queue.shift() ?? (() => 'ok' as const))(wire); });
    const onAck = vi.fn();
    const store = memoryStore();
    const sync = new ProjectSync({
      projectId: 'p',
      send,
      sections: () => ({ videoSig: null, videoDurationSec: null }),
      canWrite: () => true,
      getDocument: () => document,
      onAck,
      store,
      debounceMs: 100,
    });
    return { sync, send, sent, onAck, store, document };
  }

  it('pushes pending transactions after the debounce and removes acknowledged ones', async () => {
    const h = harness([(wire) => ackFor(h.document, wire, 0)]);
    h.sync.record(tx('tx_a_0000000000001'));
    h.sync.record(tx('tx_b_0000000000001'));
    expect(h.store.value).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(100);
    await h.sync.whenIdle();
    expect(h.send).toHaveBeenCalledOnce();
    expect(h.sent[0]!.transactions?.map((t) => t.id)).toEqual(['tx_a_0000000000001', 'tx_b_0000000000001']);
    expect(h.sent[0]!.knownVersion).toBeNull();
    expect(h.sync.pendingTransactions).toHaveLength(0);
    expect(h.store.value).toHaveLength(0);
    expect(h.sync.version).toBe(1);
    expect(h.onAck).toHaveBeenCalledWith(expect.anything(), { diverged: false, pending: [], project: expect.anything() });
  });

  it('keeps transactions pending across a failed push and resends the same ids', async () => {
    const h = harness([() => 'skip', (wire) => ackFor(h.document, wire, 0)]);
    h.sync.record(tx('tx_a_0000000000001'));
    await h.sync.flush();
    expect(h.sync.pendingTransactions).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    await h.sync.whenIdle();
    expect(h.send).toHaveBeenCalledTimes(2);
    expect(h.sent[1]!.transactions?.[0]!.id).toBe('tx_a_0000000000001');
    expect(h.sync.pendingTransactions).toHaveLength(0);
  });

  it('reports divergence when another writer landed first and hands back what is still pending', async () => {
    let release: ((value: ProjectSyncSendResult) => void) | undefined;
    const h = harness([() => new Promise<ProjectSyncSendResult>((resolve) => { release = resolve; }) as unknown as ProjectSyncSendResult]);
    h.sync.seed(dto(h.document, 3));
    h.sync.record(tx('tx_a_0000000000001'));
    const flushing = h.sync.flush();
    await vi.waitFor(() => expect(h.send).toHaveBeenCalledOnce());
    h.sync.record(tx('tx_b_0000000000001'));
    release!(ackFor(h.document, h.sent[0]!, 5, { documentHash: 'server-moved' }));
    await flushing;
    expect(h.onAck).toHaveBeenCalledOnce();
    const [, info] = h.onAck.mock.calls[0]!;
    expect(info.diverged).toBe(true);
    expect(info.pending.map((t: DocumentTransaction) => t.id)).toEqual(['tx_b_0000000000001']);
  });

  it('answers a save at once and compares the documents afterwards, adopting the saved one when they differ', async () => {
    const h = harness([(wire) => { const ack = ackFor(h.document, wire, 0, { documentHash: 'saved-differently' }); delete ack.project; return ack; }]);
    const load = vi.fn(async () => dto(h.document, 1));
    h.sync.configure({ ...(h.sync as unknown as { deps: ConstructorParameters<typeof ProjectSync>[0] }).deps, load });
    h.sync.record(tx('tx_a_0000000000001'));
    await h.sync.flush();
    expect(h.onAck.mock.calls.map(([, info]) => info.diverged)).toEqual([false]);
    expect(load).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    expect(load).toHaveBeenCalledOnce();
    expect(h.onAck.mock.calls.map(([, info]) => info.diverged)).toEqual([false, true]);
  });

  it('compares nothing afterwards when the documents agree or the editor moved on', async () => {
    const same = harness([(wire) => ackFor(same.document, wire, 0)]);
    same.sync.record(tx('tx_a_0000000000001'));
    await same.sync.flush();
    await vi.runAllTimersAsync();
    expect(same.onAck.mock.calls.map(([, info]) => info.diverged)).toEqual([false]);
    const moved = harness([(wire) => ackFor(moved.document, wire, 0, { documentHash: 'saved-differently' })]);
    moved.sync.record(tx('tx_a_0000000000001'));
    await moved.sync.flush();
    moved.sync.record(tx('tx_b_0000000000001'));
    await vi.advanceTimersByTimeAsync(10);
    expect(moved.onAck.mock.calls.map(([, info]) => info.diverged)).toEqual([false]);
  });

  it('treats a rejected transaction as divergence and drops it from the queue', async () => {
    const h = harness([(wire) => ackFor(h.document, wire, 0, { applied: [], rejected: [{ id: 'tx_a_0000000000001', error: { code: 'invalid-range', message: 'bad' } }] })]);
    h.sync.record(tx('tx_a_0000000000001'));
    await h.sync.flush();
    expect(h.sync.pendingTransactions).toHaveLength(0);
    expect(h.onAck.mock.calls[0]![1].diverged).toBe(true);
  });

  it('resends the sections whole when the server cannot apply the section patch', async () => {
    const h = harness([() => 'need-full', (wire) => ackFor(h.document, wire, 0)]);
    h.sync.markDirty();
    await h.sync.flush();
    expect(h.send).toHaveBeenCalledTimes(2);
    expect(h.sync.hasPending).toBe(false);
  });

  it('says once that the project cannot be reached, keeps the edits and saves them when it is back', async () => {
    const onGone = vi.fn();
    const h = harness([() => 'gone', () => 'gone', (wire) => ackFor(h.document, wire, 0)]);
    h.sync.configure({ ...(h.sync as unknown as { deps: ConstructorParameters<typeof ProjectSync>[0] }).deps, onGone });
    h.sync.record(tx('tx_a_0000000000001'));
    await h.sync.flush();
    expect(onGone.mock.calls).toEqual([[true]]);
    expect(h.sync.pendingTransactions).toHaveLength(1);
    expect(h.store.value).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1_000);
    await h.sync.whenIdle();
    expect(onGone.mock.calls).toEqual([[true]]);
    await vi.advanceTimersByTimeAsync(2_000);
    await h.sync.whenIdle();
    expect(h.send).toHaveBeenCalledTimes(3);
    expect(h.sent[2]!.transactions?.[0]!.id).toBe('tx_a_0000000000001');
    expect(onGone.mock.calls).toEqual([[true], [false]]);
    expect(h.sync.pendingTransactions).toHaveLength(0);
  });

  it('says once that saving fails when the disk is full, keeps retrying and clears it when a save lands', async () => {
    const onSaveFailing = vi.fn();
    const full = () => { throw new Error("Error invoking remote method 'desktop:projects:write': Error: ENOSPC: no space left on device, write"); };
    const h = harness([full, full, full, (wire) => ackFor(h.document, wire, 0)]);
    h.sync.configure({ ...(h.sync as unknown as { deps: ConstructorParameters<typeof ProjectSync>[0] }).deps, onSaveFailing });
    h.sync.record(tx('tx_a_0000000000001'));
    await h.sync.flush();
    expect(onSaveFailing.mock.calls).toEqual([[{ reason: 'space' }]]);
    await vi.advanceTimersByTimeAsync(1_000);
    await h.sync.whenIdle();
    await vi.advanceTimersByTimeAsync(2_000);
    await h.sync.whenIdle();
    expect(h.send).toHaveBeenCalledTimes(3);
    expect(onSaveFailing.mock.calls).toEqual([[{ reason: 'space' }]]);
    expect(h.sync.pendingTransactions).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(4_000);
    await h.sync.whenIdle();
    expect(h.send).toHaveBeenCalledTimes(4);
    expect(onSaveFailing.mock.calls).toEqual([[{ reason: 'space' }], [null]]);
    expect(h.sync.pendingTransactions).toHaveLength(0);
  });

  it('tells a write refusal and other failures apart, reporting again only when the reason changes', async () => {
    const onSaveFailing = vi.fn();
    const refused = () => { throw Object.assign(new Error('permission denied'), { code: 'EACCES' }); };
    const other = () => { throw new Error('boom'); };
    const h = harness([refused, refused, other]);
    h.sync.configure({ ...(h.sync as unknown as { deps: ConstructorParameters<typeof ProjectSync>[0] }).deps, onSaveFailing });
    h.sync.record(tx('tx_a_0000000000001'));
    await h.sync.flush();
    await vi.advanceTimersByTimeAsync(1_000);
    await h.sync.whenIdle();
    await vi.advanceTimersByTimeAsync(2_000);
    await h.sync.whenIdle();
    expect(onSaveFailing.mock.calls).toEqual([[{ reason: 'access' }], [{ reason: 'other' }]]);
  });

  it('stops after a migration block and keeps the intent', async () => {
    const onMigrationRequired = vi.fn();
    const h = harness([() => 'migration-required']);
    h.sync.configure({ ...(h.sync as unknown as { deps: ConstructorParameters<typeof ProjectSync>[0] }).deps, onMigrationRequired });
    h.sync.record(tx('tx_a_0000000000001'));
    await h.sync.flush();
    await vi.runAllTimersAsync();
    expect(onMigrationRequired).toHaveBeenCalledOnce();
    expect(h.send).toHaveBeenCalledOnce();
    expect(h.sync.pendingTransactions).toHaveLength(1);
  });

  it('loads the project itself when a slim acknowledgement reveals a divergence', async () => {
    const h = harness([(wire) => {
      const ack = ackFor(h.document, wire, 5);
      delete ack.project;
      return ack;
    }]);
    const load = vi.fn(async () => dto(h.document, 6));
    h.sync.configure({ ...(h.sync as unknown as { deps: ConstructorParameters<typeof ProjectSync>[0] }).deps, load });
    h.sync.seed(dto(h.document, 3));
    h.sync.record(tx('tx_a_0000000000001'));
    await h.sync.flush();
    expect(load).toHaveBeenCalledOnce();
    const [, info] = h.onAck.mock.calls[0]!;
    expect(info.diverged).toBe(true);
    expect(info.project?.version).toBe(6);
    expect(h.sync.version).toBe(6);
  });

  it('keeps the sections it sent as the baseline when the acknowledgement carries no project', async () => {
    const h = harness([(wire) => { const ack = ackFor(h.document, wire, 0); delete ack.project; return ack; }, () => 'ok']);
    h.sync.record(tx('tx_a_0000000000001'));
    await h.sync.flush();
    expect(h.onAck.mock.calls[0]![1]).toMatchObject({ diverged: false, project: null });
    h.sync.markDirty();
    await h.sync.flush();
    expect(h.send).toHaveBeenCalledOnce();
  });

  it('answers a refused restore patch with the whole document, superseding the pending list', async () => {
    const patchTx: DocumentTransaction = { id: 'tx_patch_00000000001', origin: 'restore', ops: [{ op: 'document.patch', input: { baseHash: 'not-what-the-server-holds', patch: [] } }] };
    const h = harness([
      (wire) => ackFor(h.document, wire, 0, { applied: [], rejected: [{ id: patchTx.id, error: { code: 'stale-base', message: 'stale' } }] }),
      (wire) => ackFor(h.document, wire, 1),
    ]);
    const recover = vi.fn((): DocumentTransaction => ({ id: 'tx_whole_00000000001', origin: 'restore', ops: [{ op: 'document.replace', input: { document: h.document } }] }));
    h.sync.configure({ ...(h.sync as unknown as { deps: ConstructorParameters<typeof ProjectSync>[0] }).deps, recover });
    h.sync.record(patchTx);
    h.sync.record(tx('tx_after_0000000001'));
    await h.sync.flush();
    expect(recover).toHaveBeenCalledOnce();
    expect(h.sync.pendingTransactions.map((t) => t.id)).toEqual(['tx_whole_00000000001']);
    expect(h.onAck.mock.calls[0]![1].diverged).toBe(false);
    await vi.advanceTimersByTimeAsync(100);
    await h.sync.whenIdle();
    expect(h.sent[1]!.transactions?.map((t) => t.id)).toEqual(['tx_whole_00000000001']);
    expect(h.sync.pendingTransactions).toHaveLength(0);
  });

  it('reloads the pending list it persisted', () => {
    const store = memoryStore();
    store.value = [tx('tx_a_0000000000001')];
    const document = compositionToEditorDocument({ projectId: 'p', composition: emptyComposition() }).document;
    const sync = new ProjectSync({ projectId: 'p', send: async () => 'ok', sections: () => null, canWrite: () => true, getDocument: () => document, onAck: () => {}, store });
    expect(sync.pendingTransactions.map((t) => t.id)).toEqual(['tx_a_0000000000001']);
    expect(sync.hasPending).toBe(true);
  });
});
