import type { EditorDocumentV2 } from './types';

export function normalizePeerNarrativeSources(document: EditorDocumentV2): EditorDocumentV2 {
  const legacySemantics = document.semantics as EditorDocumentV2['semantics'] & {
    primaryNarrativeAssetId?: string;
  };
  if (!legacySemantics.primaryNarrativeAssetId) return document;
  const { primaryNarrativeAssetId: _legacyFirstSource, ...semantics } = legacySemantics;
  return { ...document, semantics };
}
