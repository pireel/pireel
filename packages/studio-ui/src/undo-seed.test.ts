import { describe, expect, it } from 'vitest';
import { emptyEditorDocumentV2, type EditorDocumentV2 } from '@pireel/studio-engine/editor-document';
import { undoFromCheckpoints } from './undo-seed';

const doc = (label: string): EditorDocumentV2 => ({
  ...emptyEditorDocumentV2(),
  assets: { a: { id: 'a', kind: 'video', label, locator: { localSig: 'sig' }, metadata: {} } },
});
const labels = (steps: EditorDocumentV2[]) => steps.map((step) => step.assets.a?.label);
const same = (document: EditorDocumentV2) => document;

describe('undo steps from the edits kept before earlier agent turns', () => {
  it('keeps them oldest first and leaves out the edit as it is now', () => {
    expect(labels(undoFromCheckpoints([doc('one'), doc('two'), doc('now')], doc('now'), 20, same))).toEqual(['one', 'two']);
  });

  it('leaves out a turn that changed nothing and one that cannot be read', () => {
    const prepare = (document: EditorDocumentV2) => {
      if (document.assets.a?.label === 'broken') throw new Error('not a document');
      return document;
    };
    expect(labels(undoFromCheckpoints([doc('one'), doc('one'), doc('broken'), doc('now'), doc('one'), doc('two'), doc('two')], doc('now'), 20, prepare))).toEqual(['one', 'two']);
  });

  it('keeps only the newest steps the editor holds, as each is prepared', () => {
    const kept = Array.from({ length: 25 }, (_, n) => doc(`t${n}`));
    expect(labels(undoFromCheckpoints(kept, doc('now'), 20, same))).toEqual(kept.slice(5).map((step) => step.assets.a?.label));
    expect(labels(undoFromCheckpoints([doc('one')], doc('now'), 20, (document) => ({ ...document, assets: { a: { ...document.assets.a!, label: 'migrated' } } })))).toEqual(['migrated']);
    expect(undoFromCheckpoints([doc('now')], doc('now'), 20, same)).toEqual([]);
  });
});
