
import type { AsrSegment } from './build-blocks';
import { applyCaptionTextEdits, removeCaptionCues } from './caption-text-edit';
import { canonicalEqual } from './stable-json';
import {
  clearManagedCaptionLayout,
  lockManagedCaptionLayout,
  managedCaptionEmphasis,
  remapCaptionCopyToManagedLayout,
  remapCaptionEmphasis,
} from './caption-layout-state';
import {
  applyEditorCommand,
  secondsToTimelineFrames,
  syncCaptionTranscripts,
  type CaptionStylePatch,
  type EditorCommandError,
  type EditorCommandReceipt,
  type EditorDocumentV2,
} from './editor-document';

const LINE_FIELDS = ['preset', 'scale', 'font', 'bold', 'wPct', 'bg'] as const;
export function captionPatchBreaksLines(stored: Partial<CaptionStylePatch> | undefined, patch: Partial<CaptionStylePatch>) {
  return LINE_FIELDS.some((field) => field in patch && patch[field] !== stored?.[field]);
}

export type ManagedCaptionResizeResult =
  | { ok: true; document: EditorDocumentV2 }
  | { ok: false; document: EditorDocumentV2; error: EditorCommandError };

export function resizeManagedCaptionTiming(
  document: EditorDocumentV2,
  clipId: string,
  edge: 'left' | 'right',
  atSec: number,
): ManagedCaptionResizeResult {
  const trackId = document.semantics.managedCaptionTrackId;
  const trackIndex = document.timeline.tracks.findIndex((track) => track.id === trackId);
  if (trackIndex < 0) {
    return { ok: false, document, error: { code: 'track-not-found', message: 'Managed caption track does not exist.', trackIds: trackId ? [trackId] : [] } };
  }
  const track = document.timeline.tracks[trackIndex]!;
  if (track.locked) {
    return { ok: false, document, error: { code: 'track-locked', message: `Track is locked: ${track.id}`, trackIds: [track.id] } };
  }
  const clipIndex = track.clips.findIndex((clip) => clip.id === clipId);
  const clip = track.clips[clipIndex];
  if (!clip || clip.kind !== 'caption' || !clip.managed) {
    return { ok: false, document, error: { code: 'clip-not-found', message: `Managed caption does not exist: ${clipId}` } };
  }
  if (!Number.isFinite(atSec)) {
    return { ok: false, document, error: { code: 'invalid-range', message: 'Caption trim time must be finite.' } };
  }

  const currentEndFrame = clip.startFrame + clip.durationFrames;
  const requestedFrame = secondsToTimelineFrames(Math.max(0, atSec), document.canvas.fps);
  const nextStartFrame = edge === 'left'
    ? Math.min(currentEndFrame - 1, requestedFrame)
    : clip.startFrame;
  const nextEndFrame = edge === 'right'
    ? Math.max(clip.startFrame + 1, requestedFrame)
    : currentEndFrame;
  if (nextStartFrame === clip.startFrame && nextEndFrame === currentEndFrame) {
    return { ok: true, document };
  }
  const prior = clip.timingOverride ?? { startOffsetFrames: 0, endOffsetFrames: 0 };
  const timingOverride = {
    startOffsetFrames: prior.startOffsetFrames + nextStartFrame - clip.startFrame,
    endOffsetFrames: prior.endOffsetFrames + nextEndFrame - currentEndFrame,
  };
  const clips = [...track.clips];
  clips[clipIndex] = {
    ...clip,
    startFrame: nextStartFrame,
    durationFrames: nextEndFrame - nextStartFrame,
    timingOverride,
  };
  const tracks = [...document.timeline.tracks];
  tracks[trackIndex] = { ...track, clips };
  return { ok: true, document: { ...document, timeline: { ...document.timeline, tracks } } };
}

export interface CaptionDocumentEditInput {
  document: EditorDocumentV2;
  patch?: CaptionStylePatch;
  relayout?: boolean;
  source?:
    | { mode: 'auto' }
    | { mode: 'track'; trackId: string }
    | { mode: 'clip'; clipId: string };
  mainTranscript: readonly AsrSegment[] | null;
  clipTranscripts: Readonly<Record<string, readonly AsrSegment[]>>;
  cueEdits?: readonly CaptionCueEdit[];
}

export interface CaptionCueEdit {
  assetId: string;
  index: number;
  w0?: number;
  w1?: number;
  text: string | null;
}

export type CaptionDocumentEditResult =
  | { ok: true; document: EditorDocumentV2; receipts: EditorCommandReceipt[] }
  | { ok: false; document: EditorDocumentV2; error: EditorCommandError };

function settleUnchanged(input: EditorDocumentV2, output: EditorDocumentV2): EditorDocumentV2 {
  if (output === input) return output;
  return canonicalEqual(output, input) ? input : output;
}

function uniqueTrackId(document: EditorDocumentV2): string {
  const used = new Set(document.timeline.tracks.map((track) => track.id));
  const stem = 'track_managed_captions';
  let id = stem;
  let suffix = 2;
  while (used.has(id)) id = `${stem}_${suffix++}`;
  return id;
}

function captionsOn(document: EditorDocumentV2): boolean {
  const track = document.semantics.managedCaptionTrackId
    ? document.timeline.tracks.find((candidate) => candidate.id === document.semantics.managedCaptionTrackId)
    : undefined;
  return document.appearance.captionStyle?.on ?? Boolean(track?.clips.length);
}

export function applyCaptionDocumentEdit(input: CaptionDocumentEditInput): CaptionDocumentEditResult {
  let document = lockManagedCaptionLayout(syncCaptionTranscripts(input.document, input.mainTranscript, input.clipTranscripts));
  const receipts: EditorCommandReceipt[] = [];
  if (input.cueEdits?.length) {
    const transcripts = { ...document.semantics.transcripts };
    let changed = false;
    for (const edit of input.cueEdits) {
      const segments = transcripts[edit.assetId];
      if (!segments) {
        return { ok: false, document: input.document, error: { code: 'invalid-range', message: `No transcript for asset ${edit.assetId}` } };
      }
      const next = edit.text === null
        ? removeCaptionCues(segments, [edit])
        : applyCaptionTextEdits(segments, [{ index: edit.index, w0: edit.w0, w1: edit.w1, text: edit.text, lock: true }]);
      if (next !== segments) {
        transcripts[edit.assetId] = next;
        changed = true;
      }
    }
    if (changed) document = { ...document, semantics: { ...document.semantics, transcripts } };
  }
  const nextOn = input.patch?.on ?? captionsOn(document);
  if (nextOn && !document.semantics.managedCaptionTrackId) {
    const inserted = applyEditorCommand(document, {
      type: 'track.insert',
      track: {
        id: uniqueTrackId(document),
        type: 'caption',
        role: 'managedCaptions',
        name: 'Managed captions',
        syncLocked: true,
        stackOrder: document.timeline.tracks.reduce((max, track) => Math.max(max, track.stackOrder), 0) + 1,
      },
    });
    if (!inserted.ok) return { ok: false, document: input.document, error: inserted.error };
    document = inserted.document;
    receipts.push(inserted.receipt);
  }
  if (input.patch && Object.keys(input.patch).length) {
    const styled = applyEditorCommand(document, { type: 'captions.style', patch: input.patch });
    if (!styled.ok) return { ok: false, document: input.document, error: styled.error };
    document = styled.document;
    receipts.push(styled.receipt);
  }

  const trackId = document.semantics.managedCaptionTrackId;
  const track = trackId ? document.timeline.tracks.find((candidate) => candidate.id === trackId) : undefined;
  if (!nextOn) {
    if (track?.clips.length) {
      const removed = applyEditorCommand(document, {
        type: 'clips.remove',
        trackId: track.id,
        clipIds: track.clips.map((clip) => clip.id),
        includeLinked: false,
      });
      if (!removed.ok) return { ok: false, document: input.document, error: removed.error };
      document = removed.document;
      receipts.push(removed.receipt);
    }
    return { ok: true, document: settleUnchanged(input.document, document), receipts };
  }

  const emphasis = input.relayout ? managedCaptionEmphasis(document) : undefined;
  if (input.relayout) document = clearManagedCaptionLayout(document);
  const relaid = applyEditorCommand(document, { type: 'captions.relay', ...(input.source ? { source: input.source } : {}) });
  if (!relaid.ok) return { ok: false, document: input.document, error: relaid.error };
  document = relaid.document;
  receipts.push(relaid.receipt);
  if (input.relayout) {
    document = remapCaptionEmphasis(remapCaptionCopyToManagedLayout(document), emphasis!);
    const copyRelaid = applyEditorCommand(document, { type: 'captions.relay', ...(input.source ? { source: input.source } : {}) });
    if (!copyRelaid.ok) return { ok: false, document: input.document, error: copyRelaid.error };
    document = copyRelaid.document;
    receipts.push(copyRelaid.receipt);
  }
  return { ok: true, document: settleUnchanged(input.document, lockManagedCaptionLayout(document)), receipts };
}
