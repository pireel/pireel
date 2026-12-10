import { describe, expect, it } from 'vitest';
import { editorSignal, openEditorLifetime } from './editor-lifetime';

describe("the open editor's lifetime", () => {
  it('ends when the editor closes or another project opens, and only its own', () => {
    expect(editorSignal()).toBeUndefined();
    const closeFirst = openEditorLifetime();
    const first = editorSignal()!;
    const closeSecond = openEditorLifetime();
    const second = editorSignal()!;
    closeFirst();
    expect([first.aborted, second.aborted, editorSignal()]).toEqual([true, false, second]);
    closeSecond();
    expect([second.aborted, editorSignal()]).toEqual([true, undefined]);
  });
});
