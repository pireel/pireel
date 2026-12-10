
import { applyPatch, type Operation as JsonPatchOperation } from 'fast-json-patch';
import { setCutawayLayout } from '@pireel/studio-engine/pip-layout';
import { clipCutout, cutOutCopy, setClipCutout } from '@pireel/studio-engine/clip-cutout';
import { clearClipMotion, type ClipMotionKind } from '@pireel/studio-engine/clip-motion';
import type { AsrSegment } from '@pireel/studio-engine/build-blocks';
import { canonicalHash } from '@pireel/studio-engine/stable-json';
import { editorLutOf } from '@pireel/studio-engine/editor-document/luts';
import { defineOwnProperty } from './structural-equal';
import type { Block, Composition, VideoShot } from '@pireel/studio-engine/composition-core';
import type { LocalAssetIndexEntry } from '@pireel/studio-engine/project-context';
import {
  applyEditorCommand,
  freezeEditorDocumentBlockVars,
  parseEditorDocumentV2,
  pruneEmptyNonPrimaryTracks,
  pruneUnusedEditorAssets,
  syncCaptionTranscripts,
  carryCaptionEdits,
  type EditorCommand,
  type EditorCommandError,
  type ClipPipLayout,
  type EditorDocumentV2,
  type EditorLut,
  type EditorMediaAsset,
  type NarrationSecondRange,
  type NarrativeClipPatchUpdate,
} from '@pireel/studio-engine/editor-document';
import {
  applyEditorDocumentPersistenceMetadata,
  prepareEditorDocumentForPersistence,
  projectDocumentToComposition,
} from '@pireel/studio-engine/project-document';
import { applyOverlayDocumentEdits, removeOverlayDocumentClips, type OverlayDocumentPatch } from '@pireel/studio-engine/overlay-document-edit';
import {
  duplicateOverlayDocumentClip,
  insertOverlayDocumentClip,
  moveOverlayDocumentClip,
  reorderOverlayDocumentTracks,
  retimeOverlayDocumentClip,
  type DuplicateOverlayDocumentClipInput,
  type InsertOverlayDocumentClipInput,
  type MoveOverlayDocumentClipInput,
  type RetimeOverlayDocumentClipInput,
} from '@pireel/studio-engine/overlay-track-edit';
import {
  addNarrativeDocumentClip,
  insertNarrativeAssetRange,
  moveNarrativeDocumentClip,
  moveNarrativeDocumentClipToVisualTrack,
  reorderNarrativeDocumentClips,
  type AddNarrativeDocumentClipInput,
  type InsertNarrativeAssetRangeInput,
  type MoveNarrativeDocumentClipInput,
  type MoveNarrativeDocumentClipToVisualTrackInput,
} from '@pireel/studio-engine/narrative-document-edit';
import { applyNarrationDocumentEdit, removeNarrationClipsWithoutRipple } from '@pireel/studio-engine/narration-document-edit';
import { moveVisualDocumentClip, type MoveVisualDocumentClipInput } from '@pireel/studio-engine/visual-document-edit';
import { applyMediaVideoSettingsPatch, type MediaVideoSettingsPatch } from '@pireel/studio-engine/media-video-edit';
import {
  addAudioDocumentClip,
  replaceAudioDocumentClip,
  applyAudioDocumentEdits,
  moveAudioDocumentClip,
  removeAudioDocumentClips,
  splitAudioDocumentClip,
  type AddAudioDocumentClipInput,
  type ReplaceAudioDocumentClipInput,
  type AudioDocumentPatchInput,
  type MoveAudioDocumentClipInput,
} from '@pireel/studio-engine/audio-document-edit';
import { applyCaptionDocumentEdit, resizeManagedCaptionTiming, type CaptionDocumentEditInput } from '@pireel/studio-engine/caption-document-edit';
import { applyCanvasDocumentEdit } from '@pireel/studio-engine/canvas-document-edit';
import { applyLayoutDocumentEdit, type LayoutDocumentEditInput, type LayoutDocumentEditResult } from '@pireel/studio-engine/layout-document-edit';
import { applyGeneratedDraftDocument } from '@pireel/studio-engine/generated-draft-document-edit';
import { patchNarrativeClips } from '@pireel/studio-engine/editor-document/commands/narrative-patch';
import { applyNarrationSplitCommands } from '@pireel/studio-engine/editor-document/commands/narration-split';
import { applyVideoClipSettingsPatches, type VideoClipSettingsPatchUpdate } from '@pireel/studio-engine/media-video-edit';
import { applyDirectorPlanToDocument } from '@pireel/studio-engine/director-plan-document';
import type { DirectorPlan } from '@pireel/studio-engine/director-plan';
import { withSceneDesignsInSemantics, type SceneDesignCollection } from '@pireel/studio-engine/scene-design';
import { bakeOverlayClipToMedia, type BakeOverlayClipToMediaInput } from '@pireel/studio-engine/overlay-bake';
import { withDeterministicIds } from '@pireel/studio-engine/deterministic-ids';
import {
  resizeNarrativeTimelineClip,
  resizeVisualTimelineClip,
  runAgentTimelineTool,
  slipNarrativeTimelineClip,
  type VisualTimelineResizeEdge,
} from '@pireel/studio-engine/agent-timeline';


type Transcripts = {
  mainTranscript?: readonly AsrSegment[] | null;
  clipTranscripts?: Readonly<Record<string, readonly AsrSegment[]>>;
};

type WithoutDocument<T> = Omit<T, 'document'>;

export interface DocumentOpInputs {
  'document.replace': { document: EditorDocumentV2 };
  'document.patch': { baseHash: string; patch: readonly JsonPatchOperation[] };
  'document.foldMetadata': Transcripts & {
    plan?: unknown;
    localAssets?: readonly LocalAssetIndexEntry[];
    videoSig?: string | null;
    videoDurationSec?: number | null;
  };
  'command': { command: EditorCommand };
  'overlay.patch': { updates: readonly OverlayDocumentPatch[] };
  'overlay.remove': { clipIds: readonly string[] };
  'overlay.insert': WithoutDocument<InsertOverlayDocumentClipInput>;
  'overlay.move': WithoutDocument<MoveOverlayDocumentClipInput>;
  'overlay.retime': WithoutDocument<RetimeOverlayDocumentClipInput>;
  'overlay.duplicate': WithoutDocument<DuplicateOverlayDocumentClipInput>;
  'overlay.reorderTracks': { topToBottomTrackIds: readonly string[] };
  'narrative.add': WithoutDocument<AddNarrativeDocumentClipInput>;
  'narrative.insertRange': WithoutDocument<InsertNarrativeAssetRangeInput>;
  'narrative.reorder': { clipIds: readonly string[] };
  'narrative.move': WithoutDocument<MoveNarrativeDocumentClipInput>;
  'narrative.moveToVisualTrack': WithoutDocument<MoveNarrativeDocumentClipToVisualTrackInput>;
  'narrative.patch': { updates: readonly NarrativeClipPatchUpdate[] };
  'narrative.resize': { clipId: string; edge: VisualTimelineResizeEdge; atSec: number };
  'narrative.slip': { clipId: string; sourceDeltaSec: number };
  'narration.removeRanges': Transcripts & { ranges: readonly NarrationSecondRange[] };
  'narration.removeClips': Transcripts & { clipIds: readonly string[] };
  'visual.move': WithoutDocument<MoveVisualDocumentClipInput>;
  'visual.resize': { clipId: string; edge: VisualTimelineResizeEdge; atSec: number };
  'media.videoSettings': { trackId: string; clipId: string; patch: MediaVideoSettingsPatch };
  'audio.add': WithoutDocument<AddAudioDocumentClipInput>;
  'audio.replace': WithoutDocument<ReplaceAudioDocumentClipInput>;
  'media.pipLayout': { clipId: string; layout: ClipPipLayout | null };
  'clip.cutout': { clipId: string; on: boolean };
  'clip.clearMotion': { clipId: string; kind: ClipMotionKind };
  'audio.patch': WithoutDocument<AudioDocumentPatchInput>;
  'audio.move': WithoutDocument<MoveAudioDocumentClipInput>;
  'audio.remove': { clipIds: readonly string[] };
  'audio.split': { clipId: string; atSec: number };
  'captions.edit': Transcripts & WithoutDocument<Omit<CaptionDocumentEditInput, 'mainTranscript' | 'clipTranscripts'>>;
  'captions.resize': { clipId: string; edge: 'left' | 'right'; atSec: number };
  'canvas.resize': Transcripts & { width: number; height: number };
  'layout.apply': { layout: LayoutDocumentEditInput['layout'] };
  'generatedDraft.apply': { draft: Composition; plan?: unknown };
  'assets.prune': { assetIds: readonly string[] };
  'agent.timeline': { tool: string; input: Record<string, unknown> };
  'transcripts.set': {
    transcripts: Readonly<Record<string, readonly AsrSegment[]>>;
    discardEdits?: boolean;
  };
  'assets.patch': { assetId: string; label?: string; metadata?: Partial<EditorMediaAsset['metadata']> };
  'director.setPlan': { plan: DirectorPlan };
  'director.setSceneDesigns': { designs: SceneDesignCollection };
  'media.settingsPatches': { updates: readonly VideoClipSettingsPatchUpdate[] };
  'narration.split': { atSecs: readonly number[] };
  'overlay.bakeToMedia': WithoutDocument<BakeOverlayClipToMediaInput>;
  'assets.register': { asset: EditorMediaAsset };
  'luts.add': { lut: EditorLut };
}

export type DocumentOpName = keyof DocumentOpInputs;

export interface DocumentOp<N extends DocumentOpName = DocumentOpName> {
  op: N;
  input: DocumentOpInputs[N];
}

export interface DocumentOpResults {
  'document.replace': Record<never, never>;
  'document.patch': Record<never, never>;
  'document.foldMetadata': Record<never, never>;
  'command': Record<never, never>;
  'overlay.patch': Record<never, never>;
  'overlay.remove': Record<never, never>;
  'overlay.insert': { clipId?: string; trackId?: string; assetId?: string; sceneId?: string };
  'overlay.move': Record<never, never>;
  'overlay.retime': Record<never, never>;
  'overlay.duplicate': Record<never, never>;
  'overlay.reorderTracks': Record<never, never>;
  'narrative.add': { clipId?: string; assetId?: string };
  'narrative.insertRange': { clipId?: string; assetId?: string };
  'narrative.reorder': Record<never, never>;
  'narrative.move': { clipId?: string; assetId?: string };
  'narrative.moveToVisualTrack': { clipId?: string; assetId?: string };
  'narrative.patch': Record<never, never>;
  'narrative.resize': { summary?: string; data?: unknown };
  'narrative.slip': { summary?: string; data?: unknown };
  'narration.removeRanges': { composition: Composition; removedFrames: number };
  'narration.removeClips': { composition: Composition; removedFrames: number };
  'visual.move': { clipId: string; assetId: string };
  'visual.resize': { summary?: string; data?: unknown };
  'media.videoSettings': { shot: VideoShot };
  'audio.add': { clipId?: string; trackId?: string; assetId?: string };
  'audio.replace': { clipId?: string; trackId?: string; assetId?: string };
  'media.pipLayout': Record<never, never>;
  'clip.cutout': Record<never, never>;
  'clip.clearMotion': Record<never, never>;
  'audio.patch': Record<never, never>;
  'audio.move': { trackId?: string };
  'audio.remove': Record<never, never>;
  'audio.split': { newClipId?: string };
  'captions.edit': Record<never, never>;
  'captions.resize': Record<never, never>;
  'canvas.resize': { composition: Composition };
  'layout.apply': { layout: Extract<LayoutDocumentEditResult, { ok: true }>['layout'] };
  'generatedDraft.apply': Record<never, never>;
  'assets.prune': { removedAssetIds: string[] };
  'agent.timeline': { summary?: string; data?: unknown };
  'transcripts.set': Record<never, never>;
  'assets.patch': Record<never, never>;
  'director.setPlan': { createdClipIds: string[] };
  'director.setSceneDesigns': Record<never, never>;
  'media.settingsPatches': Record<never, never>;
  'narration.split': Record<never, never>;
  'overlay.bakeToMedia': { assetId: string; startFrame: number; durationFrames: number };
  'assets.register': { existed: boolean };
  'luts.add': Record<never, never>;
}

export type DocumentOpOutcome<N extends DocumentOpName = DocumentOpName> =
  | ({ ok: true; document: EditorDocumentV2 } & DocumentOpResults[N])
  | { ok: false; document: EditorDocumentV2; error: EditorCommandError };

export interface DocumentOpContext {
  projectId: string;
}

const fail = (document: EditorDocumentV2, code: EditorCommandError['code'], message: string): DocumentOpOutcome =>
  ({ ok: false, document, error: { code, message } });

function fromAgentOutcome(document: EditorDocumentV2, outcome: ReturnType<typeof runAgentTimelineTool>): DocumentOpOutcome<'agent.timeline'> {
  if (!outcome.ok) {
    const message = outcome.error ?? 'agent timeline tool failed';
    const missing = /does not exist|not found|unknown clip|unknown track/i.test(message);
    return { ok: false, document, error: { code: missing ? 'clip-not-found' : 'invalid-command', message, ...(outcome.data !== undefined ? { details: outcome.data } : {}) } };
  }
  return { ok: true, document: outcome.document ?? document, ...(outcome.summary ? { summary: outcome.summary } : {}), ...(outcome.data !== undefined ? { data: outcome.data } : {}) };
}

const transcripts = (input: Transcripts) => ({
  mainTranscript: input.mainTranscript ? [...input.mainTranscript] : null,
  clipTranscripts: Object.fromEntries(Object.entries(input.clipTranscripts ?? {}).map(([key, value]) => [key, [...value]])),
});

type Handler<N extends DocumentOpName> = (document: EditorDocumentV2, input: DocumentOpInputs[N], ctx: DocumentOpContext) => DocumentOpOutcome<N>;

const strip = <T extends { ok: boolean; document: EditorDocumentV2 }>(result: T): T => {
  if (!result.ok) return result;
  const { receipts: _receipts, ...rest } = result as T & { receipts?: unknown };
  return rest as T;
};

const FORBIDDEN_PATCH_SEGMENTS = new Set(['__proto__', 'constructor', 'prototype']);

const decodePointerToken = (token: string): string => (token.includes('~') ? token.replace(/~1/g, '/').replace(/~0/g, '~') : token);

function hasForbiddenPointerSegment(pointer: string): boolean {
  if (pointer === '' || !pointer.startsWith('/')) return false;
  const parts = pointer.slice(1).split('/');
  for (let i = 0; i < parts.length; i += 1) {
    if (FORBIDDEN_PATCH_SEGMENTS.has(decodePointerToken(parts[i]!))) return true;
  }
  return false;
}

function shallowCloneContainer(node: object): object {
  if (Array.isArray(node)) return node.slice();
  if (Object.getPrototypeOf(node) === null) return Object.assign(Object.create(null), node);
  return { ...(node as Record<string, unknown>) };
}

function cloneParentChain(root: unknown, pointer: string, cloned: WeakSet<object>): unknown {
  if (!root || typeof root !== 'object' || pointer === '' || !pointer.startsWith('/')) return root;
  const parts = pointer.slice(1).split('/');
  let nextRoot = root;
  if (!cloned.has(root)) {
    nextRoot = shallowCloneContainer(root);
    cloned.add(nextRoot as object);
  }
  let cursor: unknown = nextRoot;
  for (let i = 0; i < parts.length - 1; i += 1) {
    if (!cursor || typeof cursor !== 'object') break;
    const token = decodePointerToken(parts[i]!);
    if (Array.isArray(cursor)) {
      const idx = Number(token);
      if (!Number.isInteger(idx) || idx < 0 || idx >= cursor.length) break;
      const child = cursor[idx];
      if (!child || typeof child !== 'object') break;
      if (!cloned.has(child)) {
        const copy = shallowCloneContainer(child);
        cloned.add(copy);
        cursor[idx] = copy;
        cursor = copy;
      } else {
        cursor = child;
      }
    } else {
      const rec = cursor as Record<string, unknown>;
      if (!Object.hasOwn(rec, token)) break;
      const child = rec[token];
      if (!child || typeof child !== 'object') break;
      if (!cloned.has(child)) {
        const copy = shallowCloneContainer(child);
        cloned.add(copy);
        defineOwnProperty(rec, token, copy);
        cursor = copy;
      } else {
        cursor = child;
      }
    }
  }
  return nextRoot;
}

function clonePatchValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(clonePatchValue);
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = Object.getPrototypeOf(value) === null ? Object.create(null) : {};
    for (const key in value) {
      if (Object.hasOwn(value, key)) defineOwnProperty(out, key, clonePatchValue(value[key]));
    }
    return out;
  }
  return structuredClone(value);
}

const handlers: { [N in DocumentOpName]: Handler<N> } = {
  'document.replace': (_document, input) => ({ ok: true, document: input.document }),
  'document.patch': (document, input) => {
    if (canonicalHash(document) !== input.baseHash) {
      return fail(document, 'stale-base', 'The patch was made against a document this host does not hold') as DocumentOpOutcome<'document.patch'>;
    }
    if (!Array.isArray(input.patch)) {
      return fail(document, 'invalid-document', 'Patch does not apply: Patch must be an array') as DocumentOpOutcome<'document.patch'>;
    }
    if (input.patch.length === 0) {
      const parsed = parseEditorDocumentV2(document);
      if (!parsed) return fail(document, 'invalid-document', 'Patch result is not a V2 document') as DocumentOpOutcome<'document.patch'>;
      return { ok: true, document: parsed };
    }
    for (const rawOp of input.patch as unknown[]) {
      if (!rawOp || typeof rawOp !== 'object') continue;
      const opObj = rawOp as { path?: unknown; from?: unknown };
      if (
        (typeof opObj.path === 'string' && hasForbiddenPointerSegment(opObj.path))
        || (typeof opObj.from === 'string' && hasForbiddenPointerSegment(opObj.from))
      ) {
        return fail(document, 'invalid-document', 'Patch does not apply: Forbidden patch path segment') as DocumentOpOutcome<'document.patch'>;
      }
    }
    let patched: unknown = document;
    try {
      const cloned = new WeakSet<object>();
      const ops = input.patch as JsonPatchOperation[];
      for (let i = 0; i < ops.length; i += 1) {
        const op = ops[i]!;
        if (!op || typeof op !== 'object') {
          patched = applyPatch(patched, [op], true, true).newDocument;
          continue;
        }
        if (op.op === 'test') {
          applyPatch(patched, [op], true, true);
          continue;
        }
        if (op.op === 'move' && typeof op.from === 'string') {
          patched = cloneParentChain(patched, op.from, cloned);
        }
        if (typeof op.path === 'string' && op.path !== '') {
          patched = cloneParentChain(patched, op.path, cloned);
        }
        const safeOp = (op.op === 'add' || op.op === 'replace') && 'value' in op
          ? { ...op, value: clonePatchValue(op.value) }
          : op;
        patched = applyPatch(patched, [safeOp], true, true).newDocument;
      }
    } catch (error) {
      return fail(document, 'invalid-document', `Patch does not apply: ${error instanceof Error ? error.message : String(error)}`) as DocumentOpOutcome<'document.patch'>;
    }
    const parsed = parseEditorDocumentV2(patched);
    if (!parsed) return fail(document, 'invalid-document', 'Patch result is not a V2 document') as DocumentOpOutcome<'document.patch'>;
    return { ok: true, document: parsed };
  },
  'document.foldMetadata': (document, input, ctx) => ({
    ok: true,
    document: applyEditorDocumentPersistenceMetadata({ projectId: ctx.projectId, document, ...input }),
  }),
  'command': (document, input) => {
    const result = applyEditorCommand(document, input.command);
    return result.ok ? { ok: true, document: result.document } : { ok: false, document, error: result.error };
  },
  'overlay.patch': (document, input) => strip(applyOverlayDocumentEdits({ document, updates: input.updates })),
  'overlay.remove': (document, input) => strip(removeOverlayDocumentClips({ document, clipIds: input.clipIds })),
  'overlay.insert': (document, input) => strip(insertOverlayDocumentClip({ document, ...input })),
  'overlay.move': (document, input) => strip(moveOverlayDocumentClip({ document, ...input })),
  'overlay.retime': (document, input) => strip(retimeOverlayDocumentClip({ document, ...input })),
  'overlay.duplicate': (document, input) => strip(duplicateOverlayDocumentClip({ document, ...input })),
  'overlay.reorderTracks': (document, input) => strip(reorderOverlayDocumentTracks(document, input.topToBottomTrackIds)),
  'narrative.add': (document, input) => strip(addNarrativeDocumentClip({ document, ...input })),
  'narrative.insertRange': (document, input) => strip(insertNarrativeAssetRange({ document, ...input })),
  'narrative.reorder': (document, input) => strip(reorderNarrativeDocumentClips(document, input.clipIds)),
  'narrative.move': (document, input) => strip(moveNarrativeDocumentClip({ document, ...input })),
  'narrative.moveToVisualTrack': (document, input) => strip(moveNarrativeDocumentClipToVisualTrack({ document, ...input })),
  'narrative.patch': (document, input) => {
    const result = patchNarrativeClips(document, input.updates);
    return result.ok ? { ok: true, document: result.document } : { ok: false, document, error: result.error };
  },
  'narrative.resize': (document, input) => fromAgentOutcome(document, resizeNarrativeTimelineClip(document, input.clipId, input.edge, input.atSec)),
  'narrative.slip': (document, input) => fromAgentOutcome(document, slipNarrativeTimelineClip(document, input.clipId, input.sourceDeltaSec)),
  'narration.removeRanges': (document, input, ctx) => strip(applyNarrationDocumentEdit({
    projectId: ctx.projectId, document, ranges: input.ranges, ...transcripts(input),
  })),
  'narration.removeClips': (document, input, ctx) => strip(removeNarrationClipsWithoutRipple({
    projectId: ctx.projectId, document, clipIds: input.clipIds, ...transcripts(input),
  })),
  'visual.move': (document, input) => strip(moveVisualDocumentClip({ document, ...input })),
  'visual.resize': (document, input) => fromAgentOutcome(document, resizeVisualTimelineClip(document, input.clipId, input.edge, input.atSec)),
  'media.videoSettings': (document, input) => {
    const result = applyMediaVideoSettingsPatch(document, input);
    if (result.ok) return { ok: true, document: result.document, shot: result.shot };
    const missing = /does not exist/i.test(result.error);
    return { ok: false, document, error: { code: missing ? 'clip-not-found' : 'invalid-command', message: result.error } };
  },
  'audio.add': (document, input) => strip(addAudioDocumentClip({ document, ...input })),
  'audio.replace': (document, input) => strip(replaceAudioDocumentClip({ document, ...input })),
  'media.pipLayout': (document, input) => {
    const result = setCutawayLayout(document, input);
    return result.ok ? { ok: true, document: result.document } : { ok: false, document, error: { code: result.code, message: result.error } };
  },
  'clip.cutout': (document, input) => {
    const clip = document.timeline.tracks.flatMap((track) => track.clips).find((candidate) => candidate.id === input.clipId);
    const objects = clip ? clipCutout(clip)?.objects : undefined;
    const result = clip?.kind === 'narrative' && input.on
      ? cutOutCopy(document, input.clipId)
      : setClipCutout(document, input.clipId, input.on ? { people: true, ...(objects ? { objects } : {}) } : null);
    return result.ok ? { ok: true, document: result.document } : { ok: false, document, error: { code: 'invalid-command', message: result.error } };
  },
  'clip.clearMotion': (document, input) => {
    const result = clearClipMotion(document, input.clipId, input.kind);
    return result.ok ? { ok: true, document: result.document } : { ok: false, document, error: result.error };
  },
  'audio.patch': (document, input) => strip(applyAudioDocumentEdits({ document, updates: input.updates })),
  'audio.move': (document, input) => strip(moveAudioDocumentClip({ document, ...input })),
  'audio.remove': (document, input) => strip(removeAudioDocumentClips(document, input.clipIds)),
  'audio.split': (document, input) => strip(splitAudioDocumentClip(document, input.clipId, input.atSec)),
  'captions.edit': (document, input) => {
    const { mainTranscript: _main, clipTranscripts: _clips, ...rest } = input;
    return strip(applyCaptionDocumentEdit({ document, ...rest, ...transcripts(input) }));
  },
  'captions.resize': (document, input) => resizeManagedCaptionTiming(document, input.clipId, input.edge, input.atSec),
  'canvas.resize': (document, input, ctx) => strip(applyCanvasDocumentEdit({
    projectId: ctx.projectId, document, width: input.width, height: input.height, ...transcripts(input),
  })),
  'layout.apply': (document, input) => strip(applyLayoutDocumentEdit({
    document, composition: projectDocumentToComposition(document), layout: input.layout,
  })),
  'generatedDraft.apply': (document, input, ctx) => strip(applyGeneratedDraftDocument({
    projectId: ctx.projectId, document, draft: input.draft, ...(input.plan !== undefined ? { plan: input.plan } : {}),
  })),
  'assets.prune': (document, input) => {
    const result = pruneUnusedEditorAssets(document, input.assetIds);
    return { ok: true, document: result.document, removedAssetIds: result.removedAssetIds };
  },
  'agent.timeline': (document, input) => fromAgentOutcome(document, runAgentTimelineTool(document, input.tool, input.input)),
  'transcripts.set': (document, input) => {
    const transcripts = { ...document.semantics.transcripts };
    for (const [assetId, segments] of Object.entries(input.transcripts)) {
      const existing = Object.hasOwn(transcripts, assetId) ? transcripts[assetId] : undefined;
      defineOwnProperty(
        transcripts as Record<string, unknown>,
        assetId,
        input.discardEdits ? [...segments] : carryCaptionEdits(existing, segments),
      );
    }
    return { ok: true, document: { ...document, semantics: { ...document.semantics, transcripts } } };
  },
  'assets.patch': (document, input) => {
    const asset = Object.hasOwn(document.assets, input.assetId) ? document.assets[input.assetId] : undefined;
    if (!asset) return fail(document, 'clip-not-found', `Asset does not exist: ${input.assetId}`) as DocumentOpOutcome<'assets.patch'>;
    const next = {
      ...asset,
      ...(input.label !== undefined ? { label: input.label } : {}),
      metadata: { ...asset.metadata, ...(input.metadata ?? {}) },
    };
    return { ok: true, document: { ...document, assets: { ...document.assets, [input.assetId]: next } } };
  },
  'director.setPlan': (document, input) => {
    const result = applyDirectorPlanToDocument(document, input.plan);
    if (!result.ok) return fail(document, 'invalid-command', result.error) as DocumentOpOutcome<'director.setPlan'>;
    return { ok: true, document: result.document, createdClipIds: result.createdClipIds };
  },
  'director.setSceneDesigns': (document, input) => ({
    ok: true,
    document: { ...document, semantics: withSceneDesignsInSemantics(document.semantics, input.designs) },
  }),
  'media.settingsPatches': (document, input) => {
    const result = applyVideoClipSettingsPatches(document, input.updates);
    if (result.ok) return { ok: true, document: result.document };
    return { ok: false, document, error: { code: /does not exist/i.test(result.error) ? 'clip-not-found' : 'invalid-command', message: result.error } };
  },
  'narration.split': (document, input) => strip(applyNarrationSplitCommands(document, input.atSecs)),
  'overlay.bakeToMedia': (document, input) => bakeOverlayClipToMedia({ document, ...input }),
  'assets.register': (document, input) => {
    if (Object.hasOwn(document.assets, input.asset.id)) return { ok: true, document, existed: true };
    return { ok: true, document: { ...document, assets: { ...document.assets, [input.asset.id]: input.asset } }, existed: false };
  },
  'luts.add': (document, input) => {
    const lut = editorLutOf(input.lut);
    if (!lut) return fail(document, 'invalid-command', 'A LUT needs an id, a label, a size from 2 to 65 and where its file is.') as DocumentOpOutcome<'luts.add'>;
    return { ok: true, document: { ...document, luts: { ...document.luts, [lut.id]: lut } } };
  },
};

export const DOCUMENT_OP_NAMES: ReadonlySet<string> = new Set(Object.keys(handlers));

export function isDocumentOpName(value: unknown): value is DocumentOpName {
  return typeof value === 'string' && DOCUMENT_OP_NAMES.has(value);
}

const UNDEFINED_SENTINEL = '$undefined';

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null);

export function encodeOpInput<T>(value: T): T {
  if (Array.isArray(value)) {
    let out: unknown[] | null = null;
    for (let i = 0; i < value.length; i += 1) {
      const item = value[i];
      const encoded = item === undefined ? { [UNDEFINED_SENTINEL]: true } : encodeOpInput(item);
      if (out) {
        out[i] = encoded;
      } else if (encoded !== item && !Number.isNaN(item)) {
        out = value.slice();
        out[i] = encoded;
      }
    }
    return (out ?? value) as unknown as T;
  }
  if (!isPlainObject(value)) return value;
  const keys = Object.keys(value);
  let out: Record<string, unknown> | null = null;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i]!;
    const item = value[key];
    const encoded = item === undefined ? { [UNDEFINED_SENTINEL]: true } : encodeOpInput(item);
    if (out) {
      defineOwnProperty(out, key, encoded);
    } else if (encoded !== item && (encoded === encoded || item === item)) {
      out = shallowCloneContainer(value) as Record<string, unknown>;
      defineOwnProperty(out, key, encoded);
    }
  }
  return (out ?? value) as T;
}

export function decodeOpInput<T>(value: T): T {
  if (Array.isArray(value)) {
    let out: unknown[] | null = null;
    for (let i = 0; i < value.length; i += 1) {
      const item = value[i];
      const decoded = decodeOpInput(item);
      if (out) {
        out[i] = decoded;
      } else if (decoded !== item && !Number.isNaN(item)) {
        out = value.slice();
        out[i] = decoded;
      }
    }
    return (out ?? value) as unknown as T;
  }
  if (!isPlainObject(value)) return value;
  const keys = Object.keys(value);
  if (keys.length === 1 && keys[0] === UNDEFINED_SENTINEL && value[UNDEFINED_SENTINEL] === true) return undefined as T;
  let out: Record<string, unknown> | null = null;
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i]!;
    const item = value[key];
    const decoded = decodeOpInput(item);
    if (out) {
      defineOwnProperty(out, key, decoded);
    } else if (decoded !== item && (decoded === decoded || item === item)) {
      out = shallowCloneContainer(value) as Record<string, unknown>;
      defineOwnProperty(out, key, decoded);
    }
  }
  return (out ?? value) as T;
}

export function applyDocumentOp<N extends DocumentOpName>(
  document: EditorDocumentV2,
  op: DocumentOp<N>,
  ctx: DocumentOpContext,
): DocumentOpOutcome<N> {
  const handler = Object.hasOwn(handlers, op.op) ? (handlers[op.op] as Handler<N>) : undefined;
  if (!handler) return fail(document, 'invalid-command', `Unknown document operation: ${String(op.op)}`) as DocumentOpOutcome<N>;
  try {
    const outcome = handler(document, decodeOpInput(op.input), ctx);
    return outcome.ok ? outcome : { ...outcome, document };
  } catch (error) {
    return fail(document, 'invalid-command', error instanceof Error ? error.message : String(error)) as DocumentOpOutcome<N>;
  }
}


export type DocumentTransactionOrigin = 'user' | 'agent' | 'system' | 'restore';

export interface DocumentTransaction {
  id: string;
  origin: DocumentTransactionOrigin;
  ops: DocumentOp[];
}

export const DOCUMENT_TRANSACTION_MAX_OPS = 500;
export const DOCUMENT_TRANSACTION_ID = /^[A-Za-z0-9_-]{8,64}$/;

let transactionCounter = 0;
export function createDocumentTransactionId(): string {
  transactionCounter += 1;
  const random = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID().replace(/-/g, '').slice(0, 20)
    : Math.random().toString(36).slice(2, 12) + Math.random().toString(36).slice(2, 12);
  return `tx_${Date.now().toString(36)}_${transactionCounter.toString(36)}_${random}`;
}

export function normalizeCommittedDocument(document: EditorDocumentV2): EditorDocumentV2 {
  const prepared = freezeEditorDocumentBlockVars(prepareEditorDocumentForPersistence(document));
  return pruneEmptyNonPrimaryTracks(prepared).document;
}

export function isMissingTargetError(error: EditorCommandError): boolean {
  return error.code === 'clip-not-found' || error.code === 'track-not-found';
}

export interface ApplyTransactionOptions {
  skipMissing?: boolean;
  raw?: boolean;
}

export type ApplyTransactionResult =
  | { ok: true; document: EditorDocumentV2; outcomes: DocumentOpOutcome[]; skipped: number; changed: boolean }
  | { ok: false; document: EditorDocumentV2; error: EditorCommandError; opIndex: number };

export function applyDocumentTransaction(
  document: EditorDocumentV2,
  transaction: Pick<DocumentTransaction, 'ops'> & Partial<Omit<DocumentTransaction, 'ops'>>,
  ctx: DocumentOpContext,
  options: ApplyTransactionOptions = {},
): ApplyTransactionResult {
  const run = (): ApplyTransactionResult => {
    let current = document;
    let skipped = 0;
    const outcomes: DocumentOpOutcome[] = [];
    for (const [opIndex, op] of transaction.ops.entries()) {
      const outcome = applyDocumentOp(current, op, ctx);
      if (!outcome.ok) {
        if (options.skipMissing && isMissingTargetError(outcome.error)) {
          skipped += 1;
          outcomes.push(outcome);
          continue;
        }
        return { ok: false, document, error: outcome.error, opIndex };
      }
      outcomes.push(outcome);
      current = outcome.document;
    }
    const next = options.raw || current === document ? current : normalizeCommittedDocument(current);
    return { ok: true, document: next, outcomes, skipped, changed: next !== document };
  };
  return transaction.id ? withDeterministicIds(transaction.id, run) : run();
}

export interface ReplayResult {
  document: EditorDocumentV2;
  applied: string[];
  duplicates: string[];
  rejected: Array<{ id: string; error: EditorCommandError; opIndex: number }>;
  changed: boolean;
}

export function replayDocumentTransactions(
  document: EditorDocumentV2,
  transactions: readonly DocumentTransaction[],
  ctx: DocumentOpContext,
  alreadyApplied: ReadonlySet<string> = new Set(),
): ReplayResult {
  let current = document;
  const applied: string[] = [];
  const duplicates: string[] = [];
  const rejected: ReplayResult['rejected'] = [];
  const seen = new Set<string>();
  for (const transaction of transactions) {
    if (alreadyApplied.has(transaction.id) || seen.has(transaction.id)) {
      duplicates.push(transaction.id);
      continue;
    }
    seen.add(transaction.id);
    const result = applyDocumentTransaction(current, transaction, ctx, { skipMissing: true });
    if (!result.ok) {
      rejected.push({ id: transaction.id, error: result.error, opIndex: result.opIndex });
      continue;
    }
    current = result.document;
    applied.push(transaction.id);
  }
  return { document: current, applied, duplicates, rejected, changed: current !== document };
}

export function sanitizeDocumentTransactions(value: unknown): DocumentTransaction[] | null {
  if (!Array.isArray(value) || value.length > 1000) return null;
  const out: DocumentTransaction[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') return null;
    const tx = raw as Record<string, unknown>;
    if (typeof tx.id !== 'string' || !DOCUMENT_TRANSACTION_ID.test(tx.id)) return null;
    const origin = tx.origin === 'user' || tx.origin === 'agent' || tx.origin === 'system' || tx.origin === 'restore' ? tx.origin : null;
    if (!origin) return null;
    if (!Array.isArray(tx.ops) || tx.ops.length === 0 || tx.ops.length > DOCUMENT_TRANSACTION_MAX_OPS) return null;
    const ops: DocumentOp[] = [];
    for (const rawOp of tx.ops) {
      if (!rawOp || typeof rawOp !== 'object') return null;
      const op = rawOp as Record<string, unknown>;
      if (!isDocumentOpName(op.op) || !op.input || typeof op.input !== 'object' || Array.isArray(op.input)) return null;
      ops.push({ op: op.op, input: op.input as never });
    }
    out.push({ id: tx.id, origin, ops });
  }
  return out;
}

export function transcriptInputsFor(
  document: EditorDocumentV2,
  mainTranscript: readonly AsrSegment[] | null | undefined,
  clipTranscripts: Readonly<Record<string, readonly AsrSegment[]>> | undefined,
): Transcripts {
  const clips = clipTranscripts ?? {};
  const synced = syncCaptionTranscripts(document, mainTranscript ?? null, clips);
  if (synced === document) return {};
  const withMain = syncCaptionTranscripts(document, mainTranscript ?? null, {});
  const changedClips = Object.fromEntries(Object.entries(clips).filter(([key, segments]) =>
    segments.length > 0 && syncCaptionTranscripts(withMain, mainTranscript ?? null, { [key]: segments }) !== withMain));
  return {
    ...(withMain !== document ? { mainTranscript } : {}),
    ...(Object.keys(changedClips).length ? { clipTranscripts: changedClips } : {}),
  };
}

export type { Block, EditorMediaAsset };
