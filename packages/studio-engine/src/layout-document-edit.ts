
import type { Composition } from './composition-core';
import {
  applyCompositionLayout,
  type LayoutInput,
  type LayoutResult,
} from './editing-primitives';
import {
  patchNarrativeClips,
  type EditorCommandError,
  type EditorCommandReceipt,
  type EditorDocumentV2,
  type NarrativeClipPatchUpdate,
  type NarrativeTimelineClip,
} from './editor-document';
import { describePlacement, halfPlacement } from './placement';
import { applyOverlayDocumentEdits, type OverlayDocumentPatch } from './overlay-document-edit';

export interface LayoutDocumentEditInput {
  document: EditorDocumentV2;
  composition: Composition;
  layout: LayoutInput;
}

export type LayoutDocumentEditResult =
  | {
      ok: true;
      document: EditorDocumentV2;
      receipts: EditorCommandReceipt[];
      layout: Omit<LayoutResult, 'comp'>;
    }
  | { ok: false; document: EditorDocumentV2; error: EditorCommandError };

function invalid(document: EditorDocumentV2, message: string): LayoutDocumentEditResult {
  return { ok: false, document, error: { code: 'invalid-command', message } };
}

export function applyLayoutDocumentEdit(input: LayoutDocumentEditInput): LayoutDocumentEditResult {
  const applied = applyCompositionLayout(input.composition, input.layout);
  if ('error' in applied) return invalid(input.document, applied.error);

  let document = input.document;
  const receipts: EditorCommandReceipt[] = [];
  const fps = input.document.canvas.fps;
  const timing = new Map(input.document.timeline.tracks.flatMap((track) => track.clips
    .filter((clip) => applied.blockIds.includes(clip.id))
    .map((clip) => [clip.id, { startFrame: clip.startFrame, durationFrames: clip.durationFrames }] as const)));
  if (applied.shotId) {
    const side = applied.videoSide;
    const clip = input.document.timeline.tracks.flatMap((track) => track.clips).find((candidate): candidate is NarrativeTimelineClip => candidate.id === applied.shotId && candidate.kind === 'narrative');
    if (!clip || !side) return invalid(input.document, 'layout did not produce the targeted shot framing');
    const asset = input.document.assets[clip.assetId]?.metadata;
    const source = asset?.width && asset.height ? { width: asset.width, height: asset.height } : input.document.canvas;
    const current = describePlacement(clip, source, input.document.canvas);
    const placement = side === 'full'
      ? {}
      : halfPlacement(source, input.document.canvas, { side, size: current.kind === 'half' && current.side === side ? current.size : 0.5 });
    const updates: NarrativeClipPatchUpdate[] = [{
      clipId: clip.id,
      patch: { placement, partnerBlockId: applied.blockIds[0]! },
    }];
    const narrative = patchNarrativeClips(document, updates);
    if (!narrative.ok) return { ok: false, document: input.document, error: narrative.error };
    document = narrative.document;
    receipts.push(narrative.receipt);
  }

  const byId = new Map(applied.comp.blocks.map((block) => [block.id, block] as const));
  const placedNow = new Map(document.timeline.tracks.flatMap((track) => track.clips.map((clip) => [clip.id, clip] as const)));
  const updates: OverlayDocumentPatch[] = applied.blockIds.map((clipId) => {
    const block = byId.get(clipId)!;
    const before = timing.get(clipId);
    const now = placedNow.get(clipId);
    const retimed = before && now && (now.startFrame !== before.startFrame || now.durationFrames !== before.durationFrames);
    return {
      clipId,
      ...(retimed ? { startSec: before.startFrame / fps, durationSec: before.durationFrames / fps } : {}),
      block: {
        box: block.box,
        contentBox: undefined,
        fitScale: undefined,
      },
    };
  });
  const overlays = applyOverlayDocumentEdits({ document, updates });
  if (!overlays.ok) return { ok: false, document: input.document, error: overlays.error };
  receipts.push(...overlays.receipts);
  const { comp: _renderProjection, ...layout } = applied;
  return { ok: true, document: overlays.document, receipts, layout };
}
