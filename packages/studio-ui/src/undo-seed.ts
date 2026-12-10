import type { EditorDocumentV2 } from '@pireel/studio-engine/composition';
import { canonicalEqual } from '@pireel/studio-engine/stable-json';

export function undoFromCheckpoints(kept: readonly EditorDocumentV2[], current: EditorDocumentV2, cap: number, prepare: (document: EditorDocumentV2) => EditorDocumentV2): EditorDocumentV2[] {
  const steps: EditorDocumentV2[] = [];
  for (const document of kept) {
    let prepared: EditorDocumentV2;
    try {
      prepared = prepare(document);
    } catch {
      continue;
    }
    if (canonicalEqual(prepared, current)) continue;
    const last = steps[steps.length - 1];
    if (last && canonicalEqual(last, prepared)) continue;
    steps.push(prepared);
  }
  return cap > 0 ? steps.slice(-cap) : [];
}
