import type { EditorDocumentV2 } from './editor-document/types';
import { spokenSourceAtTimelineSecond } from './editor-document/commands/managed-captions';
import { transcriptWindowAround } from './transcript-context';

export function documentTranscriptContextAt(document: EditorDocumentV2, atSec: number, maxChars?: number): string {
  const hit = spokenSourceAtTimelineSecond(document, atSec);
  if (!hit) return '';
  return transcriptWindowAround(document.semantics.transcripts[hit.clip.assetId] ?? [], hit.sourceSec, maxChars);
}
