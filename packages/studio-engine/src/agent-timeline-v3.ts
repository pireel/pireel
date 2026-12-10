import { COLD_OPEN_MAX_SEC, introducedFindings } from './timeline-audit';
import { isCaptionAnimation, CAPTION_ANIMATION_IDS, captionAnimationId } from '@pireel/studio-engine/caption-animations';
import { DEFAULT_TRANSITION_SEC, maxTransitionFrames, transitionSlotAt } from '@pireel/studio-engine/editor-document/transitions';

import {
  applyEditorCommand,
  editorTimelineTotalFrames,
  secondsToTimelineFrames,
  type EditorCommandReceipt,
  type ClipPipLayout,
  type EditorDocumentV2,
  type MediaTimelineClip,
  type NarrativeTimelineClip,
  type TimelineClip,
} from '@pireel/studio-engine/editor-document';
import { CAPTION_PRESETS, getCaptionPreset } from '@pireel/studio-engine/caption-presets';
import { cutawayLayout, setCutawayLayout } from '@pireel/studio-engine/pip-layout';
import { clipCutout, cutOutCopy, setClipCutout } from '@pireel/studio-engine/clip-cutout';
import { moveClipBeside } from '@pireel/studio-engine/track-stack';
import { CUT_TRANSITION_EFFECTS, DIRECTIONAL_TRANSITIONS, PLACE_ANCHORS, applyBlockPlacement, blockId, blockKind, isSentenceCaption, placementFramingNotes, renderBlock, zoneOf, type Block, type CaptionStyle, type CutTransitionEffect, type ShotFilter, type TransitionDirection } from '@pireel/studio-engine/composition-core';
import { applyCanvasDocumentEdit } from '@pireel/studio-engine/canvas-document-edit';
import { applyCaptionDocumentEdit, captionPatchBreaksLines } from '@pireel/studio-engine/caption-document-edit';
import { applyCompositionLayout, canvasSizeFollowingFirstVideo, canvasSizeFromInput } from '@pireel/studio-engine/editing-primitives';
import { cornerPlacement, defaultCrop, describePlacement, fittedPlacement, fullPlacement, halfPlacement, normalizePlacement, placementAt, withPlacementKey, zoomedPlacement, type ClipPlacement, type CornerPosition, type HalfSide, type PictureRect, type PlacementKey } from '@pireel/studio-engine/placement';
import { CAMERA_MOVES, CAMERA_MOVE_SCALE_MAX, CAMERA_MOVE_SCALE_MIN, cameraMoveKeys, type CameraMovePreset } from '@pireel/studio-engine/camera-move';
import { applyLayoutDocumentEdit } from '@pireel/studio-engine/layout-document-edit';
import { applyNarrationDocumentEdit } from '@pireel/studio-engine/narration-document-edit';
import { applyNarrationSplitCommands, normalizeNarrationSplitPoints } from '@pireel/studio-engine/editor-document/commands/narration-split';
import { applyOverlayDocumentEdits, removeOverlayDocumentClips } from '@pireel/studio-engine/overlay-document-edit';
import { applyVideoClipSettingsPatches } from '@pireel/studio-engine/media-video-edit';
import { duplicateOverlayDocumentClip, retimeOverlayDocumentClip } from '@pireel/studio-engine/overlay-track-edit';
import { blockInItsBox } from '@pireel/studio-engine/assemble';
import { firstNarrativeAssetId, freeOverlayStackOrder, narrativeAtTimelineSecond, primaryNarrativeClips } from '@pireel/studio-engine/editor-document/read-model';
import { projectNarrativeShots, projectOverlayBlockById } from '@pireel/studio-engine/editor-document/legacy-projection';
import { documentCaptionsOn, documentCaptionStyle } from '@pireel/studio-engine/editor-document/caption-state';
import { clipCapabilityContext, clipFieldRefusal } from '@pireel/studio-engine/agent-surface-v3/clip-properties';
import { listDocumentAddressedWords, resolveDocumentWordIds, sourceSpanFrames } from '@pireel/studio-engine/editor-document/transcript-address';
import { patchNarrativeClips } from '@pireel/studio-engine/editor-document/commands/narrative-patch';
import { projectDocumentToComposition } from '@pireel/studio-engine/project-document';
import { boundCaptionSourceAssetId } from '@pireel/studio-engine/editor-document/commands/managed-captions';
import { type AsrSegment, applyCaptionTranslations, type CaptionTranslationItem, clearCaptionTranslations, desegmentCues } from '@pireel/studio-engine/build-blocks';
import { applyCaptionTextEdits } from '@pireel/studio-engine/caption-text-edit';
import { resolveCaptionSentenceEdits } from '@pireel/studio-engine/caption-sentence-edit';
import { captionYPctForCanvas } from '@pireel/studio-engine/delivery-safety';
import { isDisplayTextFontId } from '@pireel/studio-engine/display-text-presets';
import { resolveFontReference, webFontCatalogHint } from '@pireel/studio-engine/font-library';
import { packStorySpine } from '@pireel/studio-engine/story-spine';
import { planNarrationScriptSegments, planScriptCaptionSegments, splitScriptLines } from '@pireel/studio-engine/script-captions';
import { narrationRowMarks } from '@pireel/studio-engine/trim';
import { speakerOf, transcriptSpeakers } from '@pireel/studio-engine/speaker-voices';
import { applyWordDecorations, type WordDecorationPatch } from '@pireel/studio-engine/word-decorations';
import { phraseWordIndexes, rowWords } from '@pireel/studio-engine/caption-highlights';
import { joinWords } from '@pireel/studio-engine/caption-fx';
import { applyWordMasks, groupWordsByAsset, maskWordsSummary, parseMaskWordsInput } from '@pireel/studio-engine/word-masks-tool';
import { applyComponentValues, blockPropsReadback, componentSchemaOf, componentValuesView, componentPropertyInputError } from '@pireel/studio-engine/component-schema';
import { dataEditFields, setDataEditText } from '@pireel/studio-engine/component-props';
import { placeGraphicsV3, setConfirmListV3, setLookV3 } from '@pireel/studio-engine/look-tools';
import { captionTemplateCandidate, captionTemplatePropsPatch } from '@pireel/studio-engine/caption-template-tools';
import { captionTemplateView } from '@pireel/studio-engine/caption-template';
import { isComponentPropertyValue } from '@pireel/studio-engine/component-property-input';
import { CLIP_COLOR_FIELDS, clipColorOf, clipColorPatch, describeColor } from '@pireel/studio-engine/agent-surface-v3/clip-color';
import { normalizeColor } from '@pireel/studio-engine/color-grade';
import { describePortrait, normalizePortrait, PORTRAIT_KEYS } from '@pireel/studio-engine/portrait';
import { describePictureEffects, normalizePictureEffects, pictureEffectsProblem } from '@pireel/studio-engine/picture-effects';
import type { TranscriptSegment } from '@pireel/studio-engine/project-dto';
import {
  type AgentTimelineOutcome,
  type Input,
  addTexts,
  fail,
  importAssets,
  inspectAssets,
  locatedClip,
  manageLinks,
  manageTracks,
  mediaBox,
  mutation,
  placeClips,
  setClipPatches,
  setVideoSpeed,
  string,
  swapClipMedia,
  syncClips,
  updateTexts,
} from '@pireel/studio-engine/agent-timeline';


const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const isFrame = (value: unknown, min = 0): value is number => Number.isInteger(value) && (value as number) >= min;
const framesToSec = (frames: number, fps: number): number => frames / fps;

type OverlayKind = 'graphic' | 'text' | 'caption';
const OVERLAY_KINDS: ReadonlySet<string> = new Set<OverlayKind>(['graphic', 'text', 'caption']);
const isOverlayClip = (clip: TimelineClip): boolean => OVERLAY_KINDS.has(clip.kind);
const isVideoClip = (document: EditorDocumentV2, clip: TimelineClip): boolean =>
  (clip.kind === 'narrative' || clip.kind === 'media') && document.assets[clip.assetId]?.kind === 'video';
const isPictureClip = (document: EditorDocumentV2, clip: TimelineClip): boolean =>
  isVideoClip(document, clip) || (clip.kind === 'media' && document.assets[clip.assetId]?.kind === 'image');

const blockName = (block: Block): string => block.label?.slice(0, 10) || blockKind(block);

const LEGACY_CLIP_KEYS = ['startSec', 'durationSec', 'sourceInSec', 'sourceOutSec', 'fadeInSec', 'fadeOutSec', 'muted', 'toTrackId'] as const;

function clipRowToPlacement(document: EditorDocumentV2, row: Input, index: number, fps: number, path: string): Input | AgentTimelineOutcome {
  const legacy = LEGACY_CLIP_KEYS.filter((key) => row[key] !== undefined);
  if (legacy.length) {
    return fail(`${path}[${index}] uses ${legacy.join(', ')}; this tool takes startFrame, durationFrames, source [inSec, outSec] or words [firstWordId, lastWordId], fades {in, out} in frames and mute`, { path: `${path}[${index}]`, legacyKeys: legacy });
  }
  const { startFrame, durationFrames, source, words, fades, mute, ...rest } = row;
  const item: Input = { ...rest };
  if (words !== undefined) {
    if (source !== undefined) return fail('invalid_value', { path: `${path}[${index}].words`, fix: 'Pass either source [inSec, outSec] or words [firstWordId, lastWordId], not both.' });
    const ids = Array.isArray(words) ? words.filter((id): id is string => typeof id === 'string' && !!id.trim()).map((id) => id.trim()) : [];
    if (!ids.length || ids.length > 2) return fail('invalid_value', { path: `${path}[${index}].words`, value: words, fix: 'words is [firstWordId, lastWordId] (or one id for a single word) from get_transcript {granularity:"words"}.' });
    const resolved = resolveDocumentWordIds(document, ids);
    if (resolved.missing.length) return fail('unknown_id', { path: `${path}[${index}].words`, unknownIds: resolved.missing, fix: 'Word ids come only from get_transcript {granularity:"words"} and shift after cuts; re-read and send current ids.' });
    const assets = [...new Set(resolved.words.map((word) => word.assetId))];
    if (assets.length > 1) return fail('invalid_value', { path: `${path}[${index}].words`, fix: `The two words belong to different sources (${assets.join(', ')}); a clip plays one source.` });
    const assetId = assets[0]!;
    if (string(item.assetId) && item.assetId !== assetId) return fail('invalid_value', { path: `${path}[${index}].assetId`, value: item.assetId, fix: `The words belong to ${assetId}; omit assetId or pass that one.` });
    item.assetId = assetId;
    const start = Math.min(...resolved.words.map((word) => word.start));
    const end = Math.max(...resolved.words.map((word) => word.end));
    if (!(end > start)) return fail('invalid_value', { path: `${path}[${index}].words`, fix: 'The last word must end after the first word starts.' });
    item.sourceInSec = start;
    item.sourceOutSec = end;
    if (!string(item.role) && !string(item.trackId) && document.assets[assetId]?.kind === 'video') item.role = 'primary';
  }
  if (startFrame !== undefined) {
    if (!isFrame(startFrame)) return fail(`${path}[${index}].startFrame must be an integer frame ≥ 0`);
    item.startSec = framesToSec(startFrame, fps);
  }
  if (durationFrames !== undefined) {
    if (!isFrame(durationFrames, 1)) return fail(`${path}[${index}].durationFrames must be an integer frame count ≥ 1`);
    item.durationSec = framesToSec(durationFrames, fps);
  }
  if (source !== undefined) {
    if (!Array.isArray(source) || source.length !== 2 || !source.every(isFiniteNumber)) {
      return fail(`${path}[${index}].source is a two-number array [inSec, outSec], not a string`);
    }
    item.sourceInSec = source[0];
    item.sourceOutSec = source[1];
  }
  if (fades && typeof fades === 'object') {
    const f = fades as Input;
    if (isFiniteNumber(f.in)) item.fadeInSec = framesToSec(f.in, fps);
    if (isFiniteNumber(f.out)) item.fadeOutSec = framesToSec(f.out, fps);
  }
  if (typeof mute === 'boolean') item.muted = mute;
  if (!string(item.assetId)) return fail('missing_field', { path: `${path}[${index}].assetId`, fix: 'Pass assetId (from get_state or search_assets), or words [firstWordId, lastWordId] from get_transcript to place a spoken passage by its transcript.' });
  return item;
}

const isOutcome = (value: unknown): value is AgentTimelineOutcome =>
  typeof value === 'object' && value !== null && 'ok' in (value as Record<string, unknown>);


function duplicateGraphic(document: EditorDocumentV2, clipId: string, startFrame: number | undefined): AgentTimelineOutcome & { newClipId?: string } {
  const found = locatedClip(document, clipId);
  const block = projectOverlayBlockById(document, clipId);
  if (!block || !found || !isOverlayClip(found.clip)) return fail(`duplicate: ${clipId} is not a graphic or text clip`);
  const atFrame = startFrame !== undefined ? startFrame : found.clip.startFrame + found.clip.durationFrames;
  const at = framesToSec(atFrame, document.canvas.fps);
  const newClipId = blockId('ai');
  const stackOrder = freeOverlayStackOrder(document, atFrame, found.clip.durationFrames, block.trackIndex);
  const target = found.clip.kind === 'caption'
    ? found.track
    : document.timeline.tracks.find((track) => track.type === 'graphics' && track.stackOrder === stackOrder);
  const edit = duplicateOverlayDocumentClip({
    document,
    clipId,
    newClipId,
    startSec: at,
    ...(target ? { toTrackId: target.id } : { newTrack: { id: `track_graphics_${blockId('lane')}`, name: 'Graphics', stackOrder } }),
  });
  if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
  return { ...mutation(edit.document, `Duplicated "${blockName(block)}"`, edit.receipts, { newClipId }), newClipId };
}

function placementFault(before: EditorDocumentV2, after: EditorDocumentV2, mode: 'overwrite' | 'ripple'): AgentTimelineOutcome | null {
  const introduced = introducedFindings(before, after, ['spine-repeat', 'self-overlay']).filter((finding) => finding.severity === 'error');
  const overlay = introduced.filter((finding) => finding.code === 'self-overlay');
  if (overlay.length) {
    return fail('recording_over_itself', {
      findings: overlay.map((finding) => finding.message),
      fix: 'Nothing was placed. The story spine already shows this recording at that moment; B-roll is other footage. To show the speaker closer or reframed, change the spine clip itself: set_clip_framing for a crop or position, set_keyframes for a push-in.',
    });
  }
  const repeats = introduced.filter((finding) => finding.code === 'spine-repeat');
  if (!repeats.length) return null;
  return fail('repeats_spine_speech', {
    findings: repeats.map((finding) => finding.message),
    fix: mode === 'overwrite'
      ? 'Nothing was placed. add_clips on the primary role laid the recording over speech that is already on the story spine, so a passage would play twice. To bring back a cut passage, use insert_clips with words [firstWordId, lastWordId] (the cut words\' ids from get_transcript granularity=words with segmentIndexes): it opens time for the passage and carries its captions. To drop a passage use remove_words.'
      : `Nothing was placed. This would play speech twice that is already on the story spine. A cold open is one line of at most ${COLD_OPEN_MAX_SEC} s at frame 0; to bring back a cut passage, insert only the cut words (their ids are listed by get_transcript granularity=words with segmentIndexes), not words that still play.`,
  });
}

function overTheSpeaker(document: EditorDocumentV2, clipId: string): boolean {
  const spineId = document.semantics.primaryNarrativeTrackId;
  const found = locatedClip(document, clipId);
  if (!found || found.clip.kind !== 'media' || found.track.type !== 'visual' || found.track.id === spineId) return false;
  const spine = document.timeline.tracks.find((track) => track.id === spineId);
  const from = found.clip.startFrame;
  const to = from + found.clip.durationFrames;
  return !!spine && !spine.hidden && spine.clips.some((clip) => clip.kind === 'narrative' && clip.enabled && clip.startFrame < to && clip.startFrame + clip.durationFrames > from);
}

function addClipsV3(document: EditorDocumentV2, input: Input, mode: 'overwrite' | 'ripple'): AgentTimelineOutcome {
  const fps = document.canvas.fps;
  let next = document;
  const receipts: EditorCommandReceipt[] = [];
  const data: Record<string, unknown> = {};
  const summaries: string[] = [];
  if (Array.isArray(input.placementAssets) && input.placementAssets.length) {
    const missing = (input.placementAssets as Input[]).filter((asset) => typeof asset.id === 'string' && !next.assets[asset.id as string]);
    if (missing.length) {
      const registered = importAssets(next, { assets: missing });
      if (!registered.ok || !registered.document) return registered;
      next = registered.document;
      receipts.push(...(registered.receipts ?? []));
    }
  }
  if (mode === 'overwrite' && Array.isArray(input.duplicate) && input.duplicate.length) {
    const created: string[] = [];
    for (const [index, raw] of (input.duplicate as Input[]).entries()) {
      const clipId = string(raw?.clipId);
      if (!clipId) return fail(`duplicate[${index}].clipId is required`);
      if (raw.startFrame !== undefined && !isFrame(raw.startFrame)) return fail(`duplicate[${index}].startFrame must be an integer frame ≥ 0`);
      const duplicated = duplicateGraphic(next, clipId, raw.startFrame as number | undefined);
      if (!duplicated.ok || !duplicated.document) return duplicated;
      next = duplicated.document;
      receipts.push(...(duplicated.receipts ?? []));
      if (duplicated.newClipId) created.push(duplicated.newClipId);
    }
    data.duplicatedClipIds = created;
    summaries.push(`duplicated ${created.length} graphic${created.length === 1 ? '' : 's'}`);
  }
  if (Array.isArray(input.clips) && input.clips.length) {
    const rows: Input[] = [];
    const pips: unknown[] = [];
    for (const [index, raw] of (input.clips as Input[]).entries()) {
      const { pip, ...rest } = (raw ?? {}) as Input;
      if (pip !== undefined && rest.box !== undefined) return fail('conflicting_fields', { path: `clips[${index}]`, fields: ['pip', 'box'], fix: 'pip lays the picture out with the speaker; a box places it yourself. Send one.' });
      const row = clipRowToPlacement(next, rest, index, fps, 'clips');
      if (isOutcome(row)) return row;
      rows.push(row);
      pips.push(pip);
    }
    const call: Input = { clips: rows };
    if (input.includeLinked === false) call.includeLinked = false;
    if (input.atFrame !== undefined) {
      if (!isFrame(input.atFrame)) return fail('atFrame must be an integer frame ≥ 0');
      call.atSec = framesToSec(input.atFrame, fps);
    }
    const placed = placeClips(next, call, mode);
    if (!placed.ok || !placed.document) return placed;
    const fault = placementFault(next, placed.document, mode);
    if (fault) return fault;
    next = placed.document;
    receipts.push(...(placed.receipts ?? []));
    const { rowClipIds, ...placedData } = placed.data as Record<string, unknown>;
    Object.assign(data, placedData);
    summaries.unshift(placed.summary ?? '');
    const windows: { clipId: string; layout: string }[] = [];
    for (const [index, clipId] of ((rowClipIds as string[] | undefined) ?? []).entries()) {
      const pip = pips[index] as Input | undefined;
      const asked = pip !== undefined;
      if (asked && (!pip || typeof pip !== 'object' || pip.layout === 'none')) continue;
      if (!asked && (rows[index]!.box !== undefined || !overTheSpeaker(next, clipId))) continue;
      const layout = asked
        ? { layout: pip.layout, ...(pip.position !== undefined ? { position: pip.position } : {}), ...(pip.size !== undefined ? { size: pip.size } : {}) } as ClipPipLayout
        : { layout: 'presenter' } as ClipPipLayout;
      const laid = setCutawayLayout(next, { clipId, layout });
      if (!laid.ok) return fail(`clips[${index}].pip: ${laid.error}`, { path: `clips[${index}].pip` });
      next = laid.document;
      windows.push({ clipId, layout: cutawayLayout(next, clipId)?.layout ?? layout.layout });
    }
    if (windows.length) {
      data.layouts = windows;
      summaries.push(`the speaker sits in a window beside ${windows.length} picture${windows.length === 1 ? '' : 's'} (${windows.map((entry) => `${entry.clipId}: ${entry.layout}`).join(', ')}); a presenter picture is on a lane under the talk; pip {layout:'none'} on a row keeps a picture full frame over the speaker`);
    }
    const spine = next.timeline.tracks.find((track) => track.id === next.semantics.primaryNarrativeTrackId);
    const createdIds = new Set(Array.isArray(data.clipIds) ? data.clipIds as string[] : []);
    if (next.semantics.managedCaptionTrackId && spine?.clips.some((clip) => createdIds.has(clip.id))) {
      const relaid = applyEditorCommand(next, { type: 'captions.relay' });
      if (!relaid.ok) return fail(relaid.error.message, relaid.error);
      next = relaid.document;
      receipts.push(relaid.receipt);
    }
  }
  if (!summaries.length) return fail('clips is required', { fix: 'Pass clips: [{assetId, role?, startFrame?, …}] (or duplicate: [{clipId, startFrame?}] on add_clips).' });
  return mutation(next, summaries.filter(Boolean).join('; '), receipts, data);
}

function moveClipsV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const items = Array.isArray(input.items) ? (input.items as Input[]) : [];
  if (!items.length) return fail('items is required', { fix: 'Pass items: [{clipId, startFrame, trackId?}].' });
  let next = document;
  const receipts: EditorCommandReceipt[] = [];
  for (const [index, raw] of items.entries()) {
    const item = (raw ?? {}) as Input;
    const clipId = string(item.clipId);
    const found = clipId ? locatedClip(next, clipId) : undefined;
    if (!found) return fail(`items[${index}] clip not found: ${clipId ?? ''}`);
    const beside = string(item.above) ?? string(item.below);
    if (beside !== undefined) {
      if (string(item.above) && string(item.below)) return fail('conflicting_fields', { path: `items[${index}]`, fields: ['above', 'below'], fix: 'Name one lane: above or below.' });
      if (string(item.trackId)) return fail('conflicting_fields', { path: `items[${index}]`, fields: ['trackId', string(item.above) ? 'above' : 'below'], fix: 'trackId names the lane itself; above / below name the lane it goes next to. Send one.' });
      if (!next.timeline.tracks.some((track) => track.id === beside && track.type !== 'audio')) return fail('unknown_id', { path: `items[${index}].${string(item.above) ? 'above' : 'below'}`, value: beside, fix: 'Name a picture, graphics or talk lane from get_state.' });
      const moved = moveClipBeside(next, found.clip.id, beside, string(item.above) ? 'above' : 'below');
      if (moved === next && found.track.id !== beside && !(found.clip.kind === 'media' || found.clip.kind === 'graphic')) return fail('invalid_value', { path: `items[${index}].clipId`, fix: 'above / below move a picture or graphic clip between lanes; a talk or audio clip keeps its lane.' });
      next = moved;
      if (item.startFrame === undefined) continue;
    }
    const again = beside !== undefined ? locatedClip(next, found.clip.id) : found;
    if (!again) return fail(`items[${index}] clip not found: ${clipId ?? ''}`);
    if (!isFrame(item.startFrame)) return fail(`items[${index}].startFrame must be an integer frame ≥ 0`);
    if (isOverlayClip(again.clip) && !string(item.trackId)) {
      const edit = retimeOverlayDocumentClip({ document: next, clipId: again.clip.id, startSec: framesToSec(item.startFrame, next.canvas.fps) });
      if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
      next = edit.document;
      receipts.push(...edit.receipts);
      continue;
    }
    const spineId = next.semantics.primaryNarrativeTrackId;
    const onSpine = again.track.id === spineId && (!string(item.trackId) || string(item.trackId) === spineId);
    const moved = applyEditorCommand(next, {
      type: 'clip.move', trackId: again.track.id, clipId: again.clip.id,
      startFrame: item.startFrame,
      ...(string(item.trackId) ? { toTrackId: string(item.trackId) } : {}),
      includeLinked: input.includeLinked !== false,
    });
    if (!moved.ok) return fail(moved.error.message, moved.error);
    next = onSpine ? packStorySpine(moved.document, again.clip.id) : moved.document;
    receipts.push(moved.receipt);
  }
  const lanes = Object.fromEntries(items.map((raw) => string((raw as Input).clipId)).filter((id): id is string => !!id).map((id) => [id, locatedClip(next, id)?.track.id]));
  return mutation(next, `Moved ${items.length} clip${items.length === 1 ? '' : 's'}`, receipts, { trackIds: lanes });
}

function swapClipMediaV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const clipId = string(input.clipId);
  const assetId = string(input.assetId);
  if (!clipId) return fail('missing_field', { path: 'clipId', fix: 'Pass the clip whose media should change.' });
  if (!assetId) return fail('missing_field', { path: 'assetId', fix: 'Pass the replacement asset id from get_state or search_assets.' });
  const found = locatedClip(document, clipId);
  if (!found) return fail(`clip not found: ${clipId}`);
  if (!document.assets[assetId]) return fail('unknown_id', { path: 'assetId', value: assetId, fix: 'The replacement must be a registered asset: take its id from get_state (library entries included) or register_media it first.' });
  const swapped = swapClipMedia(document, { clipId, assetId });
  if (!swapped.ok) return swapped;
  const after = locatedClip(swapped.document!, clipId)?.clip;
  const span = after && 'sourceInSec' in after && 'sourceOutSec' in after ? { source: [after.sourceInSec, after.sourceOutSec] } : {};
  return mutation(swapped.document!, `Swapped the media on ${clipId}`, [], { clipId, assetId, frames: after ? [after.startFrame, after.startFrame + after.durationFrames] : undefined, ...span });
}

function removeClipsV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const clipIds = Array.isArray(input.clipIds) ? [...new Set(input.clipIds.map(string).filter((id): id is string => !!id))] : [];
  if (!clipIds.length) return fail('clipIds is required');
  let next = document;
  const receipts: EditorCommandReceipt[] = [];
  const missingClipIds: string[] = [];
  const overlays: string[] = [];
  const byTrack = new Map<string, string[]>();
  for (const id of clipIds) {
    const found = locatedClip(next, id);
    if (!found) { missingClipIds.push(id); continue; }
    if (isOverlayClip(found.clip)) overlays.push(id);
    else byTrack.set(found.track.id, [...(byTrack.get(found.track.id) ?? []), id]);
  }
  if (!overlays.length && !byTrack.size) return fail(`clip not found: ${missingClipIds.join(', ')}`);
  if (overlays.length) {
    const edit = removeOverlayDocumentClips({ document: next, clipIds: overlays });
    if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
    next = edit.document;
    receipts.push(...edit.receipts);
  }
  for (const [trackId, ids] of byTrack) {
    const remaining = ids.filter((id) => locatedClip(next, id)?.track.id === trackId);
    if (!remaining.length) continue;
    const removed = applyEditorCommand(next, { type: 'clips.remove', trackId, clipIds: remaining, includeLinked: input.includeLinked !== false });
    if (!removed.ok) return fail(removed.error.message, removed.error);
    next = removed.document;
    receipts.push(removed.receipt);
  }
  if (byTrack.has(document.semantics.primaryNarrativeTrackId)) {
    next = packStorySpine(next);
    const relaid = applyEditorCommand(next, { type: 'captions.relay' });
    if (!relaid.ok) return fail(relaid.error.message, relaid.error);
    next = relaid.document;
    receipts.push(relaid.receipt);
  }
  const removedCount = clipIds.length - missingClipIds.length;
  const summary = `Removed ${removedCount} clip${removedCount === 1 ? '' : 's'}`
    + (missingClipIds.length ? ` (${missingClipIds.length} already gone: ${missingClipIds.join(', ')})` : '');
  return mutation(next, summary, receipts, {
    removedClipIds: clipIds.filter((id) => !missingClipIds.includes(id)),
    ...(missingClipIds.length ? { missingClipIds } : {}),
  });
}

function splitClipsV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const items = Array.isArray(input.items) ? (input.items as Input[]) : [];
  if (!items.length) return fail('items is required', { fix: 'Pass items: [{clipId?, atFrame}].' });
  const fps = document.canvas.fps;
  const spinePoints: number[] = [];
  const clipCuts: Array<{ clipId: string; atFrame: number }> = [];
  for (const [index, raw] of items.entries()) {
    const item = (raw ?? {}) as Input;
    if (!isFrame(item.atFrame, 1)) return fail(`items[${index}].atFrame must be an integer frame ≥ 1`);
    const clipId = string(item.clipId);
    if (!clipId) { spinePoints.push(framesToSec(item.atFrame, fps)); continue; }
    const found = locatedClip(document, clipId);
    if (!found) return fail(`items[${index}] clip not found: ${clipId}`);
    if (found.clip.kind === 'narrative' && found.track.id === document.semantics.primaryNarrativeTrackId) spinePoints.push(framesToSec(item.atFrame, fps));
    else clipCuts.push({ clipId, atFrame: item.atFrame });
  }
  let next = document;
  const receipts: EditorCommandReceipt[] = [];
  const created: string[] = [];
  if (spinePoints.length) {
    if (!primaryNarrativeClips(next).length) return fail('no story-spine footage to split');
    const points = normalizeNarrationSplitPoints(spinePoints);
    if ('error' in points) return fail(points.error);
    const command = applyNarrationSplitCommands(next, points);
    if (!command.ok) return fail(command.error.message, { code: command.error.code, trackIds: command.error.trackIds });
    next = command.document;
    receipts.push(...command.receipts);
  }
  for (const cut of clipCuts) {
    const found = locatedClip(next, cut.clipId);
    if (!found) return fail(`clip not found after earlier splits: ${cut.clipId}`);
    const split = applyEditorCommand(next, { type: 'clip.split', trackId: found.track.id, clipId: found.clip.id, atFrame: cut.atFrame, includeLinked: input.includeLinked !== false });
    if (!split.ok) return fail(split.error.message, split.error);
    next = split.document;
    receipts.push(split.receipt);
    created.push(...split.receipt.createdClipIds);
  }
  const count = spinePoints.length + clipCuts.length;
  return mutation(next, `Split at ${count} point${count === 1 ? '' : 's'}`, receipts, {
    ...(created.length ? { createdClipIds: created } : {}),
    ...(spinePoints.length ? { spineCutFrames: spinePoints.map((sec) => secondsToTimelineFrames(sec, fps)) } : {}),
  });
}

function rippleDeleteRangesV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const raw = Array.isArray(input.ranges) ? (input.ranges as unknown[]) : [];
  if (!raw.length) return fail('ranges is required', { fix: 'Pass ranges: [[fromFrame, toFrame), …].' });
  const parsed: Array<[number, number]> = [];
  for (const [index, range] of raw.entries()) {
    if (!Array.isArray(range) || range.length !== 2 || !isFrame(range[0]) || !isFrame(range[1]) || (range[1] as number) <= (range[0] as number)) {
      return fail(`ranges[${index}] must be [fromFrame, toFrame) with integer toFrame > fromFrame ≥ 0`);
    }
    parsed.push([range[0] as number, range[1] as number]);
  }
  parsed.sort((left, right) => left[0] - right[0]);
  for (let index = 1; index < parsed.length; index += 1) {
    if (parsed[index]![0] < parsed[index - 1]![1]) return fail('ranges overlap; merge them before calling', { path: 'ranges', value: [parsed[index - 1], parsed[index]] });
  }
  if (!primaryNarrativeClips(document).length) return fail('no story-spine footage on the timeline');
  const fps = document.canvas.fps;
  const total = editorTimelineTotalFrames(document);
  const clamped = parsed.map(([from, to]) => [from, Math.min(to, total)] as [number, number]).filter(([from, to]) => to > from);
  if (!clamped.length) return fail('ranges_not_on_timeline', { fix: `The output ends at frame ${total}; nothing to cut there.` });
  const edit = applyNarrationDocumentEdit({
    projectId: '',
    document,
    ranges: clamped.map(([from, to]) => ({ fromSec: framesToSec(from, fps), toSec: framesToSec(to, fps) })),
    mainTranscript: null,
    clipTranscripts: {},
  });
  if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
  const removedFrames = clamped.reduce((sum, [from, to]) => sum + (to - from), 0);
  return mutation(edit.document, `Cut ${clamped.length} range${clamped.length === 1 ? '' : 's'}, ${removedFrames} frames removed`, edit.receipts, { ranges: clamped, removedFrames });
}


function setComponentProps(document: EditorDocumentV2, clipId: string, pairs: unknown): AgentTimelineOutcome {
  const rows = Array.isArray(pairs) ? (pairs as unknown[]) : [];
  const valid = rows.length > 0 && rows.length <= 8 && rows.every((pair) => pair && typeof pair === 'object' && string((pair as Input).key) && isComponentPropertyValue((pair as Input).value));
  if (!valid) return fail('props is a non-empty array of {key, value} pairs; keys come from component.props in get_state');
  const block = projectOverlayBlockById(document, clipId);
  if (!block) return fail(`graphic clip not found: ${clipId}`);
  const look = document.appearance.look;
  const view = componentSchemaOf(block, look);
  if (!view) return fail('this component has no editable properties (media, caption, or a component without a properties schema)');
  const requested = Object.fromEntries(rows.map((pair) => [(pair as Input).key as string, (pair as Input).value]));
  const declared = Object.keys(view.schema.properties ?? {});
  const unknown = Object.keys(requested).filter((key) => !declared.includes(key));
  if (unknown.length) return fail(`unknown properties: ${unknown.join(', ')} — declared: ${declared.join(', ')}`);
  const valueError = componentPropertyInputError(view, requested);
  if (valueError) return fail(valueError);
  const slots = applyComponentValues(block, requested, look)!;
  const edit = applyOverlayDocumentEdits({ document, updates: [{ clipId: block.id, block: { slots } }] });
  if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
  const after = componentSchemaOf({ templateId: block.templateId, slots }, look)!;
  return mutation(edit.document, `Set ${rows.length} propert${rows.length === 1 ? 'y' : 'ies'} on "${blockName(block)}"`, edit.receipts, { clipId, props: componentValuesView(after) });
}

function setComponentTexts(document: EditorDocumentV2, clipId: string, pairs: unknown): AgentTimelineOutcome {
  const rows = Array.isArray(pairs) ? (pairs as unknown[]) : [];
  const valid = rows.length > 0 && rows.every((pair) => pair && typeof pair === 'object' && string((pair as Input).key) && typeof (pair as Input).value === 'string');
  if (!valid) return fail('texts is a non-empty array of {key, value} pairs; keys come from component.texts in get_state');
  const block = projectOverlayBlockById(document, clipId);
  if (!block) return fail(`graphic clip not found: ${clipId}`);
  let innerHtml = block.templateId === 'custom' && typeof block.slots.innerHtml === 'string' ? block.slots.innerHtml : '';
  const declared = dataEditFields(innerHtml).map((field) => field.key);
  if (!declared.length) return fail('this component has no editable text: a registered component keeps its wording in component.props; otherwise rewrite it with apply_component');
  const unknown = rows.map((pair) => (pair as Input).key as string).filter((key) => !declared.includes(key));
  if (unknown.length) return fail(`unknown text keys: ${unknown.join(', ')} — declared: ${declared.join(', ')}`);
  for (const pair of rows as Input[]) innerHtml = setDataEditText(innerHtml, pair.key as string, pair.value as string) ?? innerHtml;
  const edit = applyOverlayDocumentEdits({ document, updates: [{ clipId: block.id, block: { slots: { ...block.slots, innerHtml } } }] });
  if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
  return mutation(edit.document, `Set ${rows.length} text${rows.length === 1 ? '' : 's'} on "${blockName(block)}"`, edit.receipts, { clipId, texts: dataEditFields(innerHtml) });
}

function setClipPropertiesV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const items = Array.isArray(input.items) ? (input.items as Input[]) : [];
  if (!items.length) return fail('items is required', { fix: 'Pass items: [{clipId, …properties}].' });
  const fps = document.canvas.fps;
  let next = document;
  const receipts: EditorCommandReceipt[] = [];
  const notes: string[] = [];
  const copies: Array<{ of: string; clipId: string; trackId: string }> = [];
  let changes = 0;
  const step = (outcome: AgentTimelineOutcome): AgentTimelineOutcome | null => {
    if (!outcome.ok) return outcome;
    if (outcome.document) next = outcome.document;
    receipts.push(...(outcome.receipts ?? []));
    changes += 1;
    return null;
  };
  for (const [index, raw] of items.entries()) {
    const item = (raw ?? {}) as Input;
    const clipId = string(item.clipId);
    if (!clipId) return fail(`items[${index}].clipId is required`);
    const found = locatedClip(next, clipId);
    if (!found) return fail(`items[${index}] clip not found: ${clipId}`);
    const overlay = isOverlayClip(found.clip);
    const video = isVideoClip(next, found.clip);
    let failed: AgentTimelineOutcome | null = null;

    const capability = clipCapabilityContext(next, found.clip);
    for (const key of Object.keys(item)) {
      if (key === 'clipId' || item[key] === undefined) continue;
      const refusal = clipFieldRefusal(capability, key);
      if (refusal) return fail('unknown_field', { path: `items[${index}].${key}`, fix: refusal.fix });
    }

    if (item.source !== undefined) {
      if (!Array.isArray(item.source) || item.source.length !== 2 || !item.source.every(isFiniteNumber)) return fail(`items[${index}].source is a two-number array [inSec, outSec], not a string`);
      failed = step(setClipPatches(next, { items: [{ clipId, sourceInSec: item.source[0], sourceOutSec: item.source[1] }] }));
      if (failed) return failed;
    }
    if (item.durationFrames !== undefined) {
      if (!isFrame(item.durationFrames, 1)) return fail(`items[${index}].durationFrames must be an integer frame count ≥ 1`);
      const edit = retimeOverlayDocumentClip({ document: next, clipId, durationSec: framesToSec(item.durationFrames, fps) });
      if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
      next = edit.document; receipts.push(...edit.receipts); changes += 1;
    }
    if (isFiniteNumber(item.speed)) {
      if (video) failed = step(setVideoSpeed(next, { shotIds: [clipId], speed: item.speed, ...(typeof item.ripple === 'boolean' ? { ripple: item.ripple } : {}) }));
      else failed = step(setClipPatches(next, { items: [{ clipId, speed: item.speed }] }));
      if (failed) return failed;
    }
    const fades = item.fades && typeof item.fades === 'object' ? (item.fades as Input) : undefined;
    const fadeInSec = fades && isFiniteNumber(fades.in) ? framesToSec(fades.in, fps) : undefined;
    const fadeOutSec = fades && isFiniteNumber(fades.out) ? framesToSec(fades.out, fps) : undefined;
    const soundPatch = {
      ...(isFiniteNumber(item.volumeDb) ? { volumeDb: item.volumeDb } : {}),
      ...(typeof item.mute === 'boolean' ? { mute: item.mute } : {}),
      ...(fadeInSec !== undefined ? { fadeInSec } : {}),
      ...(fadeOutSec !== undefined ? { fadeOutSec } : {}),
    };
    if (Object.keys(soundPatch).length) {
      if (video) {
        const native = applyVideoClipSettingsPatches(next, [{ clipId, patch: { audio: soundPatch } }]);
        if (!native.ok) return fail(native.error, native.data);
        next = native.document; changes += 1;
      } else {
        failed = step(setClipPatches(next, { items: [{ clipId,
          ...(soundPatch.volumeDb !== undefined ? { volumeDb: soundPatch.volumeDb } : {}),
          ...(soundPatch.mute !== undefined ? { muted: soundPatch.mute } : {}),
          ...(fadeInSec !== undefined ? { fadeInSec } : {}),
          ...(fadeOutSec !== undefined ? { fadeOutSec } : {}),
        }] }));
        if (failed) return failed;
      }
    }
    if (item.filter && typeof item.filter === 'object') {
      const f = item.filter as Input;
      const patch = clipColorPatch(next, clipColorOf(found.clip), {
        ...(isFiniteNumber(f.brightness) ? { brightness: f.brightness } : {}),
        ...(isFiniteNumber(f.contrast) ? { contrast: f.contrast } : {}),
        ...(isFiniteNumber(f.saturate) ? { saturate: f.saturate } : {}),
      }, null);
      const filter = 'color' in patch ? patch.color : null;
      const native = applyVideoClipSettingsPatches(next, [{ clipId, patch: { filter } }]);
      if (!native.ok) return fail(native.error, native.data);
      next = native.document; changes += 1;
      notes.push(filter ? `graded ${clipId}: ${describeColor(filter)}` : `reset the colour grade on ${clipId}`);
    }
    if (item.portrait !== undefined) {
      const given = item.portrait as Input | null;
      if (!given || typeof given !== 'object' || Array.isArray(given)) return fail(`items[${index}].portrait is {blur, smooth, blemish}, each 0–1`);
      const current = clipColorOf(found.clip);
      const merged: Input = { ...(current?.portrait ?? {}) };
      for (const [key, value] of Object.entries(given)) {
        if (!(PORTRAIT_KEYS as readonly string[]).includes(key)) return fail('unknown_field', { path: `items[${index}].portrait.${key}`, fix: `portrait takes ${PORTRAIT_KEYS.join(', ')}` });
        if (!isFiniteNumber(value) || value < 0 || value > 1) return fail(`items[${index}].portrait.${key} is a number 0–1`);
        merged[key] = value;
      }
      const look = normalizePortrait(merged);
      const { portrait: _old, ...grade } = current ?? {};
      const filter = normalizeColor({ ...grade, ...(look ? { portrait: look } : {}) });
      const native = applyVideoClipSettingsPatches(next, [{ clipId, patch: { filter } }]);
      if (!native.ok) return fail(native.error, native.data);
      next = native.document; changes += 1;
      notes.push(look ? `${clipId} portrait: ${describePortrait(look)}; the desktop app renders it on this computer (preview, inspect_timeline and export), the browser shows the clip without it` : `${clipId} has no portrait effects now`);
    }
    if (typeof item.cutout === 'boolean') {
      if (found.clip.kind === 'narrative') {
        if (!item.cutout) return fail('invalid_value', { path: `items[${index}].cutout`, fix: 'A story-spine clip is never cut out itself. cutout true makes a cut-out copy of it on a lane over the talk, an ordinary clip from then on: remove that copy with remove_clips.' });
        const copy = cutOutCopy(next, clipId);
        if (!copy.ok) return fail(copy.error, { path: `items[${index}].cutout` });
        next = copy.document; changes += 1;
        copies.push({ of: clipId, clipId: copy.clipId, trackId: copy.trackId });
        notes.push(`${copy.clipId} on ${copy.trackId} is a cut-out copy of ${clipId} (its people only), an ordinary clip on a lane over the talk: what lies on the lanes between the talk and it shows behind the people, and it is moved, trimmed, changed (select_objects) or removed like any clip`);
      } else {
        const objects = clipCutout(found.clip)?.objects;
        const cut = setClipCutout(next, clipId, item.cutout ? { people: true, ...(objects ? { objects } : {}) } : null);
        if (!cut.ok) return fail(cut.error, { path: `items[${index}].cutout` });
        next = cut.document; changes += 1;
        notes.push(item.cutout ? `${clipId} shows only its people${objects ? ' and its chosen objects' : ''} now; what lies under it shows around them` : `${clipId} shows its whole picture again`);
      }
    }
    const common: Input = { clipId };
    if (typeof item.enabled === 'boolean') common.enabled = item.enabled;
    if (isFiniteNumber(item.opacity)) common.opacity = item.opacity;
    if (item.box !== undefined) {
      if (!mediaBox(item.box)) return fail(`items[${index}].box must be a positive normalized rect inside the canvas`);
      if (overlay) {
        const edit = applyOverlayDocumentEdits({ document: next, updates: [{ clipId, block: { box: mediaBox(item.box)!, contentBox: undefined, scale: undefined, fitScale: undefined, autoFit: false } }] });
        if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
        next = edit.document; receipts.push(...edit.receipts); changes += 1;
      } else common.box = item.box;
    }
    if (Object.keys(common).length > 1) {
      failed = step(setClipPatches(next, { items: [common] }));
      if (failed) return failed;
    }
    if (item.props !== undefined) {
      failed = step(setComponentProps(next, clipId, item.props));
      if (failed) return failed;
    }
    if (item.texts !== undefined) {
      failed = step(setComponentTexts(next, clipId, item.texts));
      if (failed) return failed;
    }
    if (item.motion !== undefined) {
      const motion = item.motion as Input;
      const speed = motion && isFiniteNumber(motion.speed) ? motion.speed : undefined;
      const delaySec = motion && isFiniteNumber(motion.delaySec) ? motion.delaySec : undefined;
      const off = motion && typeof motion.off === 'boolean' ? motion.off : undefined;
      if (speed === undefined && delaySec === undefined && off === undefined) return fail(`items[${index}].motion needs speed, delaySec and/or off`);
      if (speed !== undefined && (speed < 0.25 || speed > 4)) return fail(`items[${index}].motion.speed must be 0.25–4`);
      if (delaySec !== undefined && delaySec < 0) return fail(`items[${index}].motion.delaySec must be ≥ 0`);
      const block = projectOverlayBlockById(next, clipId);
      if (!block) return fail(`graphic clip not found: ${clipId}`);
      const merged = { ...block.motion, ...(speed !== undefined ? { speed } : {}), ...(delaySec !== undefined ? { delaySec } : {}), ...(off !== undefined ? { off } : {}) };
      const kept = { ...(merged.speed && merged.speed !== 1 ? { speed: merged.speed } : {}), ...(merged.delaySec ? { delaySec: merged.delaySec } : {}), ...(merged.off ? { off: true as const } : {}) };
      const edit = applyOverlayDocumentEdits({ document: next, updates: [{ clipId: block.id, block: { motion: Object.keys(kept).length ? kept : undefined } }] });
      if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
      next = edit.document; receipts.push(...edit.receipts); changes += 1;
    }
  }
  if (!changes) return fail('nothing_to_change', { fix: 'Each item needs at least one property besides clipId.' });
  return mutation(next, `Updated ${items.length} clip${items.length === 1 ? '' : 's'}${notes.length ? ` (${notes.join('; ')})` : ''}`, receipts, copies.length ? { cutoutCopies: copies } : undefined);
}

function setClipColorV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const items = Array.isArray(input.items) ? (input.items as Input[]) : [];
  if (!items.length) return fail('items is required', { fix: 'Pass items: [{clipId, exposure?, temperature?, …, input?, lut?}].' });
  let next = document;
  const notes: string[] = [];
  const graded: Array<{ clipId: string; color: string }> = [];
  for (const [index, raw] of items.entries()) {
    const item = (raw ?? {}) as Input;
    const clipId = string(item.clipId);
    if (!clipId) return fail(`items[${index}].clipId is required`);
    const unknown = Object.keys(item).find((key) => !CLIP_COLOR_FIELDS.has(key));
    if (unknown) return fail('unknown_field', { path: `items[${index}].${unknown}`, fix: 'set_clip_color takes exposure, temperature, tint, brightness, contrast, saturate, lift, gamma, gain, input, lut, lutMix, copyFrom, matchTo and reset.' });
    const found = locatedClip(next, clipId);
    if (!found) return fail(`items[${index}] clip not found: ${clipId}`);
    if (!isPictureClip(next, found.clip)) return fail('not_picture', { path: `items[${index}].clipId`, fix: 'Only video and image clips take a grade; a graphic or a sound does not.' });
    if (item.matchTo !== undefined) return fail('match_needs_editor', { path: `items[${index}].matchTo`, fix: 'matchTo is measured from the pictures in the open editor; open the project in Pireel, or set the grade fields yourself from inspect_timeline measure.' });
    let source: ShotFilter | null = null;
    if (item.copyFrom !== undefined) {
      const from = typeof item.copyFrom === 'string' ? locatedClip(next, item.copyFrom) : null;
      if (!from || !isPictureClip(next, from.clip)) return fail(`items[${index}].copyFrom must be another video or image clip id`);
      source = clipColorOf(from.clip);
    }
    const patch = clipColorPatch(next, clipColorOf(found.clip), item, source);
    if ('error' in patch) return fail('invalid_value', { path: `items[${index}].${patch.path}`, fix: patch.error });
    if (isVideoClip(next, found.clip)) {
      const native = applyVideoClipSettingsPatches(next, [{ clipId, patch: { filter: patch.color } }]);
      if (!native.ok) return fail(native.error, native.data);
      next = native.document;
    } else {
      const image = applyEditorCommand(next, { type: 'clip.patch', trackId: found.track.id, clipId, patch: { filter: patch.color } });
      if (!image.ok) return fail(image.error.message, { code: image.error.code, trackIds: image.error.trackIds });
      next = image.document;
    }
    notes.push(...patch.notes.map((note) => `${clipId}: ${note}`));
    graded.push({ clipId, color: describeColor(patch.color) });
  }
  return mutation(next, `Graded ${graded.length} clip${graded.length === 1 ? '' : 's'}: ${graded.map((entry) => `${entry.clipId} (${entry.color})`).join('; ')}${notes.length ? ` — ${notes.join('; ')}` : ''}`, []);
}

function setClipEffectsV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const items = Array.isArray(input.items) ? (input.items as Input[]) : [];
  if (!items.length) return fail('items is required', { fix: 'Pass items: [{clipId, effects: [{id, strength?, regions?}]}]; effects [] clears a clip.' });
  let next = document;
  const set: string[] = [];
  for (const [index, raw] of items.entries()) {
    const item = (raw ?? {}) as Input;
    const clipId = string(item.clipId);
    if (!clipId) return fail(`items[${index}].clipId is required`);
    const unknown = Object.keys(item).find((key) => key !== 'clipId' && key !== 'effects');
    if (unknown) return fail('unknown_field', { path: `items[${index}].${unknown}`, fix: 'set_clip_effects takes clipId and effects.' });
    const problem = item.effects === undefined ? 'effects is required: a list of {id, strength?, regions?}; [] clears the clip' : pictureEffectsProblem(item.effects);
    if (problem) return fail('invalid_value', { path: `items[${index}].effects`, fix: problem });
    const found = locatedClip(next, clipId);
    if (!found) return fail(`items[${index}] clip not found: ${clipId}`);
    if (!isPictureClip(next, found.clip)) return fail('not_picture', { path: `items[${index}].clipId`, fix: 'Only video and image clips take effects; a graphic or a sound does not.' });
    const effects = normalizePictureEffects(item.effects);
    const { effects: _old, ...rest } = clipColorOf(found.clip) ?? {};
    const filter = normalizeColor({ ...rest, ...(effects ? { effects } : {}) });
    if (isVideoClip(next, found.clip)) {
      const native = applyVideoClipSettingsPatches(next, [{ clipId, patch: { filter } }]);
      if (!native.ok) return fail(native.error, native.data);
      next = native.document;
    } else {
      const image = applyEditorCommand(next, { type: 'clip.patch', trackId: found.track.id, clipId, patch: { filter } });
      if (!image.ok) return fail(image.error.message, { code: image.error.code, trackIds: image.error.trackIds });
      next = image.document;
    }
    set.push(`${clipId} (${describePictureEffects(effects)})`);
  }
  return mutation(next, `Set the effects of ${set.length} clip${set.length === 1 ? '' : 's'}: ${set.join('; ')}`, []);
}

const PLACEMENT_FIELDS = ['preset', 'fit', 'box', 'crop', 'radius', 'anchorX', 'anchorY'] as const;
const CORNERS = ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const;
const SIDES = ['left', 'right', 'top', 'bottom'] as const;

function unitRect(value: unknown): PictureRect | undefined {
  const rect = value as Partial<PictureRect> | null;
  if (!rect || typeof rect !== 'object') return undefined;
  const { x, y, w, h } = rect;
  if (![x, y, w, h].every(isFiniteNumber) || w! <= 0 || h! <= 0 || x! < -0.0005 || y! < -0.0005 || x! + w! > 1.0005 || y! + h! > 1.0005) return undefined;
  return { x: x!, y: y!, w: w!, h: h! };
}

function pictureFramingInput(
  document: EditorDocumentV2,
  clip: NarrativeTimelineClip | MediaTimelineClip,
  item: Input,
  path: string,
  start?: ClipPlacement,
): { placement: ClipPlacement; source: { width: number; height: number } } | AgentTimelineOutcome {
  const metadata = document.assets[clip.assetId]?.metadata;
  const source = metadata?.width && metadata.height ? { width: metadata.width, height: metadata.height } : { width: document.canvas.width, height: document.canvas.height };
  const canvas = document.canvas;
  const exclusive = ['preset', 'fit', 'crop'].filter((key) => item[key] !== undefined);
  if (exclusive.length > 1) return fail('conflicting_fields', { path, fields: exclusive, fix: 'preset, fit and crop each decide which part of the picture shows; send one of them.' });
  if (item.preset !== undefined && item.box !== undefined) return fail('conflicting_fields', { path, fields: ['preset', 'box'], fix: 'A preset places the box itself; send box alone (keeps the crop) or with fit.' });
  if ((item.anchorX !== undefined || item.anchorY !== undefined) && item.fit === undefined) return fail('invalid_value', { path: `${path}.anchorX`, fix: 'anchorX/anchorY go with fit: the point of the source that stays in view. A zoom preset takes its own anchorX/anchorY.' });
  for (const axis of ['anchorX', 'anchorY'] as const) {
    if (item[axis] !== undefined && (!isFiniteNumber(item[axis]) || (item[axis] as number) < 0 || (item[axis] as number) > 1)) return fail('invalid_value', { path: `${path}.${axis}`, value: item[axis], fix: `${axis} is 0–1 of the source.` });
  }
  let box: PictureRect | undefined;
  if (item.box !== undefined) {
    box = unitRect(item.box);
    if (!box) return fail('invalid_value', { path: `${path}.box`, value: item.box, fix: 'box is {x, y, w, h} inside the canvas (0–1) with positive size.' });
  }
  let crop: PictureRect | null | undefined;
  if (item.crop !== undefined) {
    crop = item.crop === null ? null : unitRect(item.crop);
    if (crop === undefined) return fail('invalid_value', { path: `${path}.crop`, value: item.crop, fix: 'crop is {x, y, w, h} of the source picture (0–1) with positive size, or null to show the whole source cut to the box.' });
  }
  if (item.radius !== undefined && item.radius !== null && (!isFiniteNumber(item.radius) || item.radius < 0 || item.radius > 0.5)) {
    return fail('invalid_value', { path: `${path}.radius`, value: item.radius, fix: 'radius is the corner rounding as a fraction of the canvas height, 0–0.5; 0 or null is square.' });
  }
  let placement: ClipPlacement = start ?? { ...(clip.box ? { box: clip.box } : {}), ...(clip.crop ? { crop: clip.crop } : {}), ...(clip.radius ? { radius: clip.radius } : {}) };
  if (item.preset !== undefined) {
    const preset = (item.preset && typeof item.preset === 'object' ? item.preset : {}) as Input;
    const kind = string(preset.kind);
    const number = (key: string, lo: number, hi: number) => preset[key] === undefined || (isFiniteNumber(preset[key]) && (preset[key] as number) >= lo && (preset[key] as number) <= hi);
    if (kind === 'full') placement = fullPlacement();
    else if (kind === 'zoom') {
      if (!isFiniteNumber(preset.scale) || preset.scale < 1 || preset.scale > 4) return fail('invalid_value', { path: `${path}.preset.scale`, value: preset.scale, fix: 'A zoom preset takes scale 1–4 (how far the picture is pushed in) and anchorX/anchorY 0–1 (the point of the source that stays put).' });
      if (!number('anchorX', 0, 1) || !number('anchorY', 0, 1)) return fail('invalid_value', { path: `${path}.preset`, fix: 'anchorX/anchorY are 0–1 of the source.' });
      placement = zoomedPlacement(source, canvas, { scale: preset.scale, ...(preset.anchorX !== undefined ? { anchorX: preset.anchorX as number } : {}), ...(preset.anchorY !== undefined ? { anchorY: preset.anchorY as number } : {}) });
    } else if (kind === 'corner') {
      const position = string(preset.position) ?? 'bottom-right';
      if (!(CORNERS as readonly string[]).includes(position)) return fail('invalid_value', { path: `${path}.preset.position`, value: preset.position, allowed: [...CORNERS] });
      if (!number('width', 0.05, 0.9)) return fail('invalid_value', { path: `${path}.preset.width`, value: preset.width, fix: 'width is the window width as a fraction of the canvas width, 0.05–0.9.' });
      placement = cornerPlacement(source, canvas, { position: position as CornerPosition, width: (preset.width as number | undefined) ?? 0.35, radius: 0.03 });
    } else if (kind === 'half') {
      const side = string(preset.side) ?? 'left';
      if (!(SIDES as readonly string[]).includes(side)) return fail('invalid_value', { path: `${path}.preset.side`, value: preset.side, allowed: [...SIDES] });
      if (!number('size', 0.3, 0.7) || !number('focus', 0, 1)) return fail('invalid_value', { path: `${path}.preset`, fix: 'size is the share of the canvas the picture takes, 0.3–0.7; focus 0–1 picks the part of the source (0 keeps the edge nearest the canvas edge).' });
      placement = halfPlacement(source, canvas, { side: side as HalfSide, ...(preset.size !== undefined ? { size: preset.size as number } : {}), ...(preset.focus !== undefined ? { focus: preset.focus as number } : {}) });
    } else {
      return fail('invalid_value', { path: `${path}.preset.kind`, value: preset.kind, allowed: ['full', 'zoom', 'corner', 'half'] });
    }
  } else if (item.fit !== undefined) {
    if (item.fit !== 'cover' && item.fit !== 'contain') return fail('invalid_value', { path: `${path}.fit`, value: item.fit, allowed: ['cover', 'contain'] });
    const area = box ?? placement.box;
    placement = {
      ...fittedPlacement(source, canvas, { fit: item.fit, ...(area ? { area } : {}), ...(item.anchorX !== undefined ? { anchorX: item.anchorX as number } : {}), ...(item.anchorY !== undefined ? { anchorY: item.anchorY as number } : {}) }),
      ...(clip.radius ? { radius: clip.radius } : {}),
    };
  } else {
    if (box) placement = { ...placement, box };
    if (crop !== undefined) {
      const { crop: _crop, ...rest } = placement;
      placement = crop ? { ...rest, crop } : rest;
    }
  }
  if (item.radius !== undefined) {
    const { radius: _radius, ...rest } = placement;
    placement = item.radius ? { ...rest, radius: item.radius as number } : rest;
  }
  return { placement: normalizePlacement(placement, source, canvas), source };
}

function writePlacement(
  document: EditorDocumentV2,
  trackId: string,
  clip: NarrativeTimelineClip | MediaTimelineClip,
  placement: ClipPlacement,
): { document: EditorDocumentV2; receipt: EditorCommandReceipt } | AgentTimelineOutcome {
  if (clip.kind === 'narrative') {
    const patched = patchNarrativeClips(document, [{ clipId: clip.id, patch: { placement } }]);
    if (!patched.ok) return fail(patched.error.message, { code: patched.error.code, trackIds: patched.error.trackIds });
    return { document: patched.document, receipt: patched.receipt };
  }
  const patched = applyEditorCommand(document, {
    type: 'clip.patch',
    trackId,
    clipId: clip.id,
    patch: { box: placement.box ?? { x: 0, y: 0, w: 1, h: 1 }, crop: placement.crop ?? null, radius: placement.radius ?? null },
  });
  if (!patched.ok) return fail(patched.error.message, { code: patched.error.code, trackIds: patched.error.trackIds });
  return { document: patched.document, receipt: patched.receipt };
}

function writePlacementKeys(
  document: EditorDocumentV2,
  trackId: string,
  clipId: string,
  keys: PlacementKey[] | null,
): { document: EditorDocumentV2; receipt: EditorCommandReceipt } | AgentTimelineOutcome {
  const patched = applyEditorCommand(document, { type: 'clip.patch', trackId, clipId, patch: { placementKeys: keys && keys.length ? keys : null } });
  if (!patched.ok) return fail(patched.error.message, { code: patched.error.code, trackIds: patched.error.trackIds });
  return { document: patched.document, receipt: patched.receipt };
}

function setClipFramingV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const items = Array.isArray(input.items) ? (input.items as Input[]) : [];
  if (!items.length) return fail('items is required', { fix: 'Pass items: [{clipId, preset? | fit? | box? | crop? | radius? | zoom? | pip?}].' });
  let next = document;
  const receipts: EditorCommandReceipt[] = [];
  const updates: unknown[] = [];
  for (const [index, raw] of items.entries()) {
    const item = (raw ?? {}) as Input;
    const clipId = string(item.clipId);
    if (!clipId) return fail(`items[${index}].clipId is required`);
    const found = locatedClip(next, clipId);
    if (!found) return fail(`items[${index}] clip not found: ${clipId}`);
    if (item.zoom !== undefined && !isPictureClip(next, found.clip)) return fail('unknown_field', { path: `items[${index}].zoom`, fix: 'zoom moves video and image clips (set_keyframes placement); a graphic clip moves through its component.' });
    if (isOverlayClip(found.clip)) {
      const block = projectOverlayBlockById(next, clipId);
      if (!block) return fail(`items[${index}] graphic clip not found: ${clipId}`);
      if (isSentenceCaption(block)) return fail(`items[${index}] is the caption layer — position it with set_captions yPct/scale`);
      if (!block.box) return fail(`items[${index}] has no screen box (full-canvas element) and cannot be repositioned`);
      if (string(item.anchor) && !(PLACE_ANCHORS as readonly string[]).includes(string(item.anchor)!)) return fail(`items[${index}].anchor must be one of ${PLACE_ANCHORS.join(' / ')}`);
      const box = item.box && typeof item.box === 'object' ? (item.box as Input) : undefined;
      const place: Input = {};
      if (string(item.anchor)) place.anchor = item.anchor;
      if (box) {
        if (isFiniteNumber(box.x)) place.xPct = box.x * 100;
        if (isFiniteNumber(box.y)) place.yPct = box.y * 100;
        if (isFiniteNumber(box.w)) place.widthPct = box.w * 100;
        if (isFiniteNumber(box.h)) place.heightPct = box.h * 100;
      }
      if (isFiniteNumber(item.scale)) place.scale = item.scale;
      if (!Object.keys(place).length) return fail(`items[${index}] takes box {x,y,w,h} in canvas units, anchor, or scale for a graphic or text clip`);
      const placed = applyBlockPlacement(block, place as Parameters<typeof applyBlockPlacement>[1]);
      if (!placed) return fail(`items[${index}]: no effective position or size change`);
      const edit = applyOverlayDocumentEdits({ document: next, updates: [{ clipId: block.id, block: { box: placed.box, contentBox: placed.contentBox } }] });
      if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
      next = edit.document;
      receipts.push(...edit.receipts);
      const framing = placementFramingNotes(projectNarrativeShots(next), placed.startSec, placed.durationSec);
      updates.push({ clipId, box: placed.box, zone: zoneOf(placed.box!), ...(framing.length ? { hint: framing.join('; ') } : {}) });
      continue;
    }
    if (found.clip.kind !== 'narrative' && found.clip.kind !== 'media') return fail(`items[${index}] framing applies to video, image and graphic clips`);
    let touched = false;
    if (item.pip !== undefined) {
      const placed = PLACEMENT_FIELDS.filter((key) => item[key] !== undefined);
      if (placed.length) return fail('conflicting_fields', { path: `items[${index}]`, fields: ['pip', ...placed], fix: 'pip places the picture itself; send it without preset, fit, box, crop or radius (zoom may stay).' });
      const pip = (item.pip && typeof item.pip === 'object' ? item.pip : {}) as Input;
      const layout = pip.layout === 'none' ? null : { layout: pip.layout, ...(pip.position !== undefined ? { position: pip.position } : {}), ...(pip.size !== undefined ? { size: pip.size } : {}) } as ClipPipLayout;
      const laid = setCutawayLayout(next, { clipId, layout });
      if (!laid.ok) return fail(laid.error, { path: `items[${index}].pip`, ...(laid.code === 'invalid-command' && found.clip.kind === 'narrative' ? { fix: 'pip arranges a B-roll picture over the speaker; place the picture with add_clips role broll, then give that clip the pip.' } : {}) });
      next = laid.document;
      const lane = locatedClip(next, clipId)?.track.id;
      updates.push({ clipId, pip: cutawayLayout(next, clipId) ?? 'none', ...(lane && lane !== found.track.id ? { trackId: lane } : {}), ...(laid.spineClipIds.length ? { spineClipIds: laid.spineClipIds } : {}), ...(laid.droppedKeyframes.length ? { droppedKeyframes: laid.droppedKeyframes, note: `The picture's ${laid.droppedKeyframes.join(' and ')} keyframes were removed: ${layout ? 'this layout sets its own window' : 'the picture is back to full frame'}. Its zoom keys stay.` } : {}) });
      touched = true;
    }
    if (PLACEMENT_FIELDS.some((key) => item[key] !== undefined)) {
      const clip = locatedClip(next, clipId)!.clip as NarrativeTimelineClip | MediaTimelineClip;
      const keys = clip.keyframes?.placement ?? [];
      const clipStart = clip.startFrame;
      const clipEnd = clip.startFrame + clip.durationFrames;
      if (item.atFrame !== undefined && (!isFrame(item.atFrame) || item.atFrame < clipStart || item.atFrame > clipEnd)) {
        return fail('invalid_value', { path: `items[${index}].atFrame`, value: item.atFrame, fix: `atFrame is a timeline frame inside the clip: ${clipStart} ≤ atFrame ≤ ${clipEnd}.` });
      }
      const keyFrame = item.atFrame !== undefined ? (item.atFrame as number) - clipStart : undefined;
      const start = keyFrame !== undefined ? placementAt(clip, keyFrame) : undefined;
      const placed = pictureFramingInput(next, clip, item, `items[${index}]`, start);
      if ('ok' in placed) return placed;
      const setsBox = item.preset !== undefined || item.fit !== undefined || item.box !== undefined;
      const setsCrop = item.preset !== undefined || item.fit !== undefined || item.crop !== undefined;
      const statics: ClipPlacement = keyFrame !== undefined
        ? { ...(clip.box ? { box: clip.box } : {}), ...(clip.crop ? { crop: clip.crop } : {}), ...(placed.placement.radius ? { radius: placed.placement.radius } : {}) }
        : placed.placement;
      const written = writePlacement(next, found.track.id, clip, statics);
      if ('ok' in written) return written;
      next = written.document;
      receipts.push(written.receipt);
      let nextKeys: PlacementKey[] | undefined;
      if (keyFrame !== undefined && (setsBox || setsCrop)) {
        const box = placed.placement.box ?? { x: 0, y: 0, w: 1, h: 1 };
        nextKeys = withPlacementKey(keys, {
          frame: keyFrame,
          ...(setsBox ? { box } : {}),
          ...(setsCrop ? { crop: placed.placement.crop ?? defaultCrop(placed.source, next.canvas, box) } : {}),
        });
      } else if (keyFrame === undefined && keys.length && (setsBox || setsCrop)) {
        nextKeys = keys.flatMap(({ box, crop, ...key }) => {
          const kept = { ...key, ...(box && !setsBox ? { box } : {}), ...(crop && !setsCrop ? { crop } : {}) };
          return kept.box || kept.crop ? [kept] : [];
        });
      }
      if (nextKeys) {
        const keyed = writePlacementKeys(next, found.track.id, clipId, nextKeys);
        if ('ok' in keyed) return keyed;
        next = keyed.document;
        receipts.push(keyed.receipt);
      }
      const now = locatedClip(next, clipId)!.clip as NarrativeTimelineClip | MediaTimelineClip;
      const nowKeys = now.keyframes?.placement?.length ?? 0;
      updates.push({
        clipId,
        ...(now.box ? { box: now.box } : {}),
        ...(now.crop ? { crop: now.crop } : {}),
        ...(now.radius ? { radius: now.radius } : {}),
        ...(nowKeys || keys.length ? { placementKeys: nowKeys } : {}),
        framing: describePlacement(keyFrame !== undefined ? placementAt(now, keyFrame) : now, placed.source, next.canvas),
      });
      touched = true;
    }
    if (item.zoom !== undefined) {
      const zoom = item.zoom && typeof item.zoom === 'object' ? (item.zoom as Input) : {};
      const preset = string(zoom.preset);
      const presetIds = CAMERA_MOVES.map((entry) => entry.id) as readonly string[];
      if (!preset || (preset !== 'none' && !presetIds.includes(preset))) return fail('invalid_value', { path: `items[${index}].zoom.preset`, value: zoom.preset, allowed: [...presetIds, 'none'] });
      const clip = locatedClip(next, clipId)!.clip as NarrativeTimelineClip | MediaTimelineClip;
      if (preset === 'none') {
        const keyed = writePlacementKeys(next, found.track.id, clipId, null);
        if ('ok' in keyed) return keyed;
        next = keyed.document;
        receipts.push(keyed.receipt);
        updates.push({ clipId, zoom: null });
      } else {
        const clipStart = clip.startFrame;
        const clipEnd = clip.startFrame + clip.durationFrames;
        const atFrame = zoom.atFrame === undefined ? clipStart : zoom.atFrame;
        if (!isFrame(atFrame) || atFrame < clipStart || atFrame >= clipEnd) return fail('invalid_value', { path: `items[${index}].zoom.atFrame`, value: zoom.atFrame, fix: `atFrame is a timeline frame inside the clip: ${clipStart} ≤ atFrame < ${clipEnd}.` });
        if (zoom.durationFrames !== undefined && !isFrame(zoom.durationFrames, 1)) return fail('invalid_value', { path: `items[${index}].zoom.durationFrames`, value: zoom.durationFrames, fix: 'durationFrames is an integer frame count ≥ 1; omit it to run to the end of the clip.' });
        const scale = zoom.scale === undefined ? CAMERA_MOVES.find((entry) => entry.id === preset)!.scale : zoom.scale;
        if (!isFiniteNumber(scale) || scale < CAMERA_MOVE_SCALE_MIN || scale > CAMERA_MOVE_SCALE_MAX) return fail('invalid_value', { path: `items[${index}].zoom.scale`, value: zoom.scale, fix: `scale is a magnification between ${CAMERA_MOVE_SCALE_MIN} and ${CAMERA_MOVE_SCALE_MAX} on top of the clip's framing.` });
        for (const axis of ['anchorX', 'anchorY'] as const) {
          if (zoom[axis] !== undefined && (!isFiniteNumber(zoom[axis]) || (zoom[axis] as number) < 0 || (zoom[axis] as number) > 1)) return fail('invalid_value', { path: `items[${index}].zoom.${axis}`, value: zoom[axis], fix: `${axis} is the point 0–1 of the picture that stays still while zooming.` });
        }
        const metadata = next.assets[clip.assetId]?.metadata;
        const source = metadata?.width && metadata.height ? { width: metadata.width, height: metadata.height } : { width: next.canvas.width, height: next.canvas.height };
        const statics: ClipPlacement = { ...(clip.box ? { box: clip.box } : {}), ...(clip.crop ? { crop: clip.crop } : {}) };
        const move = cameraMoveKeys(statics, source, next.canvas, next.canvas.fps, clip.durationFrames, {
          preset: preset as CameraMovePreset,
          atFrame: (atFrame as number) - clipStart,
          ...(zoom.durationFrames !== undefined ? { durationFrames: zoom.durationFrames as number } : {}),
          scale,
          ...(zoom.anchorX !== undefined ? { anchorX: zoom.anchorX as number } : {}),
          ...(zoom.anchorY !== undefined ? { anchorY: zoom.anchorY as number } : {}),
        });
        const boxes = (clip.keyframes?.placement ?? []).flatMap(({ crop: _crop, ...key }) => (key.box ? [key] : []));
        const keyed = writePlacementKeys(next, found.track.id, clipId, [...boxes, ...move]);
        if ('ok' in keyed) return keyed;
        next = keyed.document;
        receipts.push(keyed.receipt);
        updates.push({ clipId, zoom: { preset, atFrame, ...(zoom.durationFrames !== undefined ? { durationFrames: zoom.durationFrames } : {}), scale, ...(zoom.anchorX !== undefined ? { anchorX: zoom.anchorX } : {}), ...(zoom.anchorY !== undefined ? { anchorY: zoom.anchorY } : {}) }, placementKeys: move.length });
      }
      touched = true;
    }
    if (!touched) return fail(`items[${index}] takes preset {kind: full | zoom | corner | half}, fit (cover | contain, inside box), box {x,y,w,h}, crop {x,y,w,h} of the source or null, radius, zoom or pip`);
  }
  return mutation(next, `Updated framing for ${items.length} clip${items.length === 1 ? '' : 's'}`, receipts, { updates });
}


function addTransitionV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const allowed = [...CUT_TRANSITION_EFFECTS.map(({ id }) => id), 'none'];
  if (input.effect !== undefined && !allowed.includes(input.effect as string)) return fail('invalid_value', { path: 'effect', value: input.effect, allowed });
  if (input.direction !== undefined && !['up', 'down', 'left', 'right'].includes(input.direction as string)) return fail('invalid_value', { path: 'direction', value: input.direction, allowed: ['up', 'down', 'left', 'right'] });
  if (input.atFrame !== undefined && !isFrame(input.atFrame)) return fail('atFrame must be an integer frame ≥ 0');
  if (input.durationFrames !== undefined && !isFrame(input.durationFrames, 1)) return fail('durationFrames must be an integer frame count ≥ 1');
  const fps = document.canvas.fps;
  const list = document.timeline.transitions ?? [];
  const maxFrames = maxTransitionFrames(fps);
  const direction = string(input.direction) as TransitionDirection | undefined;
  const id = string(input.id);
  if (id) {
    const current = list.find((transition) => transition.id === id);
    if (!current) return fail('unknown_id', { path: 'id', value: id, fix: `Transitions are ${list.map((transition) => transition.id).join(', ') || '(none)'} — read get_state transitions.` });
    if (input.effect === 'none') {
      const removed = applyEditorCommand(document, { type: 'transitions.remove', ids: [id] });
      if (!removed.ok) return fail(removed.error.message, { code: removed.error.code });
      return mutation(removed.document, `Removed transition ${id}`, [removed.receipt], { id, removed: true });
    }
    const patch = {
      ...(string(input.effect) ? { effect: input.effect as CutTransitionEffect } : {}),
      ...(direction ? { direction } : {}),
      ...(isFrame(input.atFrame) ? { startFrame: input.atFrame } : {}),
      ...(isFrame(input.durationFrames, 1) ? { durationFrames: Math.min(maxFrames, input.durationFrames) } : {}),
    };
    const patched = applyEditorCommand(document, { type: 'transitions.patch', id, patch });
    if (!patched.ok) return fail(patched.error.message, { code: patched.error.code, fix: 'Transitions may not overlap; move it or shorten it.' });
    const next = patched.document.timeline.transitions!.find((transition) => transition.id === id)!;
    return mutation(patched.document, `Updated transition ${id}: ${next.effect} at frames ${next.startFrame}–${next.startFrame + next.durationFrames}`, [patched.receipt], { id, frames: [next.startFrame, next.startFrame + next.durationFrames], effect: next.effect, ...(next.direction ? { direction: next.direction } : {}) });
  }
  if (!isFrame(input.atFrame)) return fail('missing_field', { path: 'atFrame', fix: 'Pass atFrame to add a transition there, or id to change one.' });
  if (input.effect === 'none' || !string(input.effect)) return fail('missing_field', { path: 'effect', fix: 'Pass an effect to add; to remove one pass its id with effect "none".' });
  const effect = input.effect as CutTransitionEffect;
  const startFrame = transitionSlotAt(list, input.atFrame);
  const following = list.filter((transition) => transition.startFrame >= startFrame).sort((left, right) => left.startFrame - right.startFrame)[0];
  const wanted = isFrame(input.durationFrames, 1) ? Math.min(maxFrames, input.durationFrames) : Math.round(DEFAULT_TRANSITION_SEC * fps);
  const durationFrames = Math.min(wanted, following ? following.startFrame - startFrame : Number.POSITIVE_INFINITY);
  if (durationFrames < 1) return fail(`no room for a transition at frame ${input.atFrame}`, { fix: 'Transitions there fill the lane; pick another frame or shorten a neighbour.' });
  const taken = new Set(list.map((transition) => transition.id));
  let ordinal = list.length + 1;
  while (taken.has(`transition_${ordinal}`)) ordinal += 1;
  const newId = `transition_${ordinal}`;
  const inserted = applyEditorCommand(document, { type: 'transitions.insert', transition: { id: newId, startFrame, durationFrames, effect, ...(direction && DIRECTIONAL_TRANSITIONS.has(effect) ? { direction } : {}) } });
  if (!inserted.ok) return fail(inserted.error.message, { code: inserted.error.code });
  const note = startFrame !== input.atFrame ? ` (queued after the transition already at frame ${input.atFrame})` : '';
  return mutation(inserted.document, `Added a ${effect} transition at frames ${startFrame}–${startFrame + durationFrames}${note}`, [inserted.receipt], { id: newId, frames: [startFrame, startFrame + durationFrames], effect });
}

function setCanvasV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const followsSource = typeof input.preset === 'string' && ['source', 'auto', 'follow-source'].includes(input.preset.toLowerCase());
  const size = followsSource ? canvasSizeFollowingFirstVideo(document) : canvasSizeFromInput(input);
  if (!size) return fail(followsSource ? 'cannot follow source: place a video with known dimensions first' : 'invalid canvas: use preset source / portrait / landscape / square or width+height (240..7680)');
  const current = document.canvas;
  if (size.width === current.width && size.height === current.height && current.configured) {
    return { ok: true, summary: `Canvas already ${size.width}×${size.height}`, data: { canvas: size, changed: false } };
  }
  const edit = applyCanvasDocumentEdit({ projectId: '', document, ...size, mainTranscript: null, clipTranscripts: {} });
  if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
  return mutation(edit.document, `Set canvas to ${size.width}×${size.height}`, edit.receipts, { canvas: size });
}

function applyLayoutV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const layout = string(input.layout);
  const layouts = ['picture-in-picture', 'split-left-right', 'split-top-bottom', 'grid'];
  if (!layout || !layouts.includes(layout)) return fail('invalid_value', { path: 'layout', value: input.layout, allowed: layouts });
  const blockIds = Array.isArray(input.blockIds) ? input.blockIds.map(string).filter((id): id is string => !!id) : [];
  if (!blockIds.length) return fail('blockIds is required');
  const c = projectDocumentToComposition(document);
  const mediaLocations = new Map(document.timeline.tracks.flatMap((track) => track.clips.filter((clip) => clip.kind === 'media').map((clip) => [clip.id, { trackId: track.id, clip }] as const)));
  const layoutKind = layout as Parameters<typeof applyCompositionLayout>[1]['layout'];
  if (!input.shotId && blockIds.every((id) => mediaLocations.has(id))) {
    const stand: Block[] = blockIds.map((id, index) => ({ id, templateId: 'custom', slots: { innerHtml: '<div></div>', timelineBody: '' }, startSec: 0, durationSec: 1, trackIndex: index + 1 }));
    const planned = applyCompositionLayout({ ...c, blocks: [...c.blocks, ...stand] }, { layout: layoutKind, blockIds });
    if ('error' in planned) return fail(planned.error);
    let next = document;
    const receipts: EditorCommandReceipt[] = [];
    for (const id of blockIds) {
      const box = planned.comp.blocks.find((block) => block.id === id)?.box;
      if (!box) return fail(`layout did not produce geometry for media clip: ${id}`);
      const patched = applyEditorCommand(next, { type: 'clip.patch', trackId: mediaLocations.get(id)!.trackId, clipId: id, patch: { box } });
      if (!patched.ok) return fail(patched.error.message, patched.error);
      next = patched.document;
      receipts.push(patched.receipt);
    }
    return mutation(next, `Applied ${layout} layout to ${blockIds.length} media clip${blockIds.length === 1 ? '' : 's'}`, receipts, { blockIds, mediaClipIds: blockIds });
  }
  let shotId = string(input.shotId);
  if (!shotId) {
    const firstGraphic = blockIds.map((id) => locatedClip(document, id)).find((found) => found && found.clip.kind !== 'media');
    if (firstGraphic) {
      const hit = narrativeAtTimelineSecond(document, framesToSec(firstGraphic.clip.startFrame, document.canvas.fps));
      if (!hit) return fail(`no footage plays under ${firstGraphic.clip.id}: pass shotId (a narrative clip) to compose with`);
      shotId = hit.clip.id;
    }
  }
  const edit = applyLayoutDocumentEdit({
    document,
    composition: c,
    layout: {
      layout: layoutKind,
      blockIds,
      ...(shotId ? { shotId } : {}),
      ...(string(input.videoPosition) ? { videoPosition: input.videoPosition as 'left' | 'right' | 'top' | 'bottom' } : {}),
    },
  });
  if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
  return mutation(edit.document, `Applied ${layout} layout`, edit.receipts, edit.layout);
}


function manageTracksV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const { order, ...rest } = input;
  return manageTracks(document, { ...rest, ...(isFiniteNumber(order) ? { stackOrder: order } : {}) });
}

function manageClipLinksV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  if (input.action === 'sync') {
    const { action: _action, ...rest } = input;
    return syncClips(document, rest);
  }
  return manageLinks(document, input);
}


function setTextsV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const items = Array.isArray(input.items) ? (input.items as Input[]) : [];
  if (!items.length) return fail('items is required');
  const fps = document.canvas.fps;
  const adds: Input[] = [];
  const updates: Input[] = [];
  for (const [index, raw] of items.entries()) {
    const { id, startFrame, durationFrames, ...rest } = (raw ?? {}) as Input;
    const converted: Input = { ...rest };
    if (startFrame !== undefined) {
      if (!isFrame(startFrame)) return fail(`items[${index}].startFrame must be an integer frame ≥ 0`);
      converted.startSec = framesToSec(startFrame, fps);
    }
    if (durationFrames !== undefined) {
      if (!isFrame(durationFrames, 1)) return fail(`items[${index}].durationFrames must be an integer frame count ≥ 1`);
      converted.durationSec = framesToSec(durationFrames, fps);
    }
    const existing = string(id) ? locatedClip(document, string(id)!) : undefined;
    if (existing) updates.push({ clipId: id, ...converted });
    else {
      if (!string(converted.text) || converted.startSec === undefined) {
        return fail(string(id) ? `items[${index}]: no text clip with id "${id}" to update` : `items[${index}]: a new text needs text and startFrame; an update needs id`, string(id) ? { unknownIds: [id] } : undefined);
      }
      adds.push(string(id) ? { id, ...converted } : converted);
    }
  }
  let next = document;
  const receipts: EditorCommandReceipt[] = [];
  const data: Record<string, unknown> = {};
  const summaries: string[] = [];
  if (adds.length) {
    const added = addTexts(next, { items: adds });
    if (!added.ok || !added.document) return added;
    next = added.document;
    receipts.push(...(added.receipts ?? []));
    Object.assign(data, added.data as Record<string, unknown>);
    summaries.push(added.summary ?? '');
  }
  if (updates.length) {
    const updated = updateTexts(next, { items: updates });
    if (!updated.ok) return updated;
    if (updated.document) next = updated.document;
    receipts.push(...(updated.receipts ?? []));
    Object.assign(data, updated.data as Record<string, unknown>);
    summaries.push(updated.summary ?? '');
  }
  return mutation(next, summaries.filter(Boolean).join('; '), receipts, data);
}


const CAPTION_FIX = 'Pass on, preset/template/templateProps/yPct/scale/font, source, script, corrections, highlights, translations or relayout.';

function captionTranscriptOwner(document: EditorDocumentV2, clipId: string | undefined, explicitAssetId: string | undefined): { assetId: string } | AgentTimelineOutcome {
  if (explicitAssetId) {
    if (!document.assets[explicitAssetId]) return fail('unknown_id', { path: 'assetId', value: explicitAssetId, fix: 'assetId is a registered, transcribed asset from get_state.' });
    return { assetId: explicitAssetId };
  }
  if (clipId) {
    const found = locatedClip(document, clipId);
    if (!found) return fail('unknown_id', { path: 'clipId', value: clipId, fix: 'clipId is a clip from get_state that plays speech (spine, B-roll or narration audio).' });
    if (found.clip.kind === 'graphic' || found.clip.kind === 'caption') return fail('wrong_kind', { path: 'clipId', value: clipId, fix: 'Name the clip that plays the speech (spine, B-roll or narration audio), not a graphic or caption cue.' });
    return { assetId: found.clip.assetId };
  }
  const bound = boundCaptionSourceAssetId(document) ?? firstNarrativeAssetId(document);
  return bound ? { assetId: bound } : fail('no speech source on the timeline', { fix: 'Place footage or narration with add_clips and turn captions on first.' });
}

function captionCorrections(document: EditorDocumentV2, rows: unknown[], clipId: string | undefined, explicitAssetId: string | undefined): AgentTimelineOutcome {
  const items = rows
    .map((row) => { const value = (row ?? {}) as Input; return { index: Number(value.index), text: typeof value.text === 'string' ? value.text.trim() : '' }; })
    .filter((item) => Number.isInteger(item.index) && item.index >= 0 && item.text.length > 0);
  if (!items.length) return fail('corrections need {index, text} rows: index is the transcript row, text the complete corrected sentence');
  const owner = captionTranscriptOwner(document, clipId, explicitAssetId);
  if (isOutcome(owner)) return owner;
  const { assetId } = owner;
  const segments = document.semantics.transcripts[assetId] as AsrSegment[] | undefined;
  if (!segments?.length) return fail('no transcript for this source — read get_transcript first');
  const bad = items.filter((item) => item.index >= segments.length);
  if (bad.length) return fail(`index out of range: ${bad.map((item) => item.index).join(', ')} (this transcript has ${segments.length} rows)`);
  const resolved = resolveCaptionSentenceEdits(document, assetId, items);
  if (!resolved.ok) return fail(resolved.error);
  const next = applyCaptionTextEdits(segments, resolved.items);
  if (next === segments) return { ok: true, summary: 'Caption text already matches' };
  const edit = applyCaptionDocumentEdit({
    document: { ...document, semantics: { ...document.semantics, transcripts: { ...document.semantics.transcripts, [assetId]: next } } },
    mainTranscript: null,
    clipTranscripts: {},
  });
  if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
  return mutation(edit.document, `Corrected ${items.length} caption row${items.length === 1 ? '' : 's'}`, edit.receipts);
}

function captionHighlights(document: EditorDocumentV2, highlights: Input, clipId: string | undefined): AgentTimelineOutcome {
  const rawItems = Array.isArray(highlights.items) ? highlights.items : [];
  const replace = highlights.clear === true && rawItems.length > 0;
  const color = highlights.clear === true && !replace ? 'off' : highlights.color === undefined ? 'style' : highlights.color;
  if (color !== 'style' && color !== 'off' && !(typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color))) {
    return fail('invalid_value', { path: 'highlights.color', value: color, fix: 'Use "style" (follow the caption highlight color), #RRGGBB, or "off" to clear.' });
  }
  const owner = captionTranscriptOwner(document, clipId, string(highlights.assetId));
  if (isOutcome(owner)) return owner;
  const { assetId } = owner;
  const segments = document.semantics.transcripts[assetId] as AsrSegment[] | undefined;
  if (!segments?.length) return fail('no transcript for this source — read get_transcript first');
  const patch: WordDecorationPatch = color === 'off' ? { highlight: null, color: null } : { highlight: 'color', color: color === 'style' ? null : color as string };
  const targets: { sentenceIndex: number; wordIndex: number }[] = [];
  let base = segments;
  if (replace) {
    const decorated: { sentenceIndex: number; wordIndex: number }[] = [];
    segments.forEach((segment, sentenceIndex) => Object.keys(segment.wordDecorations ?? {}).forEach((key) => decorated.push({ sentenceIndex, wordIndex: Number(key) })));
    base = decorated.length ? applyWordDecorations(segments, decorated, { highlight: null, color: null }) : segments;
  }
  if (highlights.clear === true && !replace) {
    segments.forEach((segment, sentenceIndex) => Object.keys(segment.wordDecorations ?? {}).forEach((key) => targets.push({ sentenceIndex, wordIndex: Number(key) })));
  } else {
    const items = rawItems.map((row) => { const value = (row ?? {}) as Input; return { index: Number(value.index), text: typeof value.text === 'string' ? value.text.trim() : '' }; });
    if (!items.length || items.some((item) => !Number.isInteger(item.index) || item.index < 0 || !item.text)) {
      return fail('invalid_value', { path: 'highlights.items', fix: 'items are {index, text}: index is the get_transcript row, text the exact word(s) copied from that row.' });
    }
    for (const item of items) {
      const segment = base[item.index];
      if (!segment) return fail(`index out of range: ${item.index} (this transcript has ${base.length} rows)`);
      const found = phraseWordIndexes(rowWords(segment), item.text);
      if (!found) return fail('invalid_value', { path: 'highlights.items', value: item, fix: `"${item.text}" is not in row ${item.index}: ${JSON.stringify(segment.captionText ?? segment.text)}. Copy the words exactly from that row.` });
      for (const wordIndex of found) targets.push({ sentenceIndex: item.index, wordIndex });
    }
  }
  if (!targets.length) return { ok: true, summary: 'No key words to clear' };
  const next = applyWordDecorations(base, targets, patch);
  const edit = applyCaptionDocumentEdit({
    document: { ...document, semantics: { ...document.semantics, transcripts: { ...document.semantics.transcripts, [assetId]: next } } },
    mainTranscript: null,
    clipTranscripts: {},
  });
  if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
  const n = targets.length;
  return mutation(edit.document, replace ? `Replaced the key words: highlighted ${n} word${n === 1 ? '' : 's'}` : color === 'off' ? `Cleared highlight on ${n} word${n === 1 ? '' : 's'}` : `Highlighted ${n} key word${n === 1 ? '' : 's'} (${color === 'style' ? 'caption highlight color' : color})`, edit.receipts);
}

function captionTranslations(document: EditorDocumentV2, translations: Input, clipId: string | undefined): AgentTimelineOutcome {
  const clear = translations.clear === true;
  const currentSub = document.appearance.captionStyle?.sub ?? {};
  const lang = string(translations.lang) ?? currentSub.lang;
  const items: CaptionTranslationItem[] = [];
  for (const row of Array.isArray(translations.items) ? translations.items : []) {
    const o = (row ?? {}) as Input;
    const index = Number(o.index);
    const text = typeof o.text === 'string' ? o.text.trim() : null;
    if (!Number.isInteger(index) || index < 0 || text === null) continue;
    const w0 = o.w0 === undefined ? undefined : Number(o.w0);
    const w1 = o.w1 === undefined ? undefined : Number(o.w1);
    if ((w0 === undefined) !== (w1 === undefined) || (w0 !== undefined && (!Number.isInteger(w0) || !Number.isInteger(w1) || w0 < 0 || w1! < w0))) {
      return fail('invalid_value', { path: 'translations.items', value: { index, w0, w1 }, fix: 'w0 and w1 are optional together: the first and last word of one cue, w0 <= w1' });
    }
    items.push(w0 === undefined ? { index, text } : { index, text, w0, w1: w1! });
  }
  if (!clear && !items.length) return fail('translations need {lang, items:[{index, text}]} or clear:true');
  let next = document;
  let summary: string;
  let subPatch: Record<string, unknown> | undefined;
  if (clear) {
    next = { ...next, semantics: { ...next.semantics, transcripts: Object.fromEntries(Object.entries(next.semantics.transcripts).map(([assetId, segments]) => [assetId, clearCaptionTranslations(segments as AsrSegment[])])) } };
    if (currentSub.lang) { const { lang: _lang, ...rest } = currentSub; subPatch = { sub: rest }; }
    summary = 'Cleared all caption translations';
  } else {
    if (!lang) return fail('translations need lang: the target language name (it also becomes the second caption line’s language)');
    const explicitAsset = string(translations.assetId);
    const owner = captionTranscriptOwner(next, clipId, explicitAsset);
    if (isOutcome(owner)) return owner;
    const { assetId } = owner;
    const segments = next.semantics.transcripts[assetId] as AsrSegment[] | undefined;
    if (!segments?.length) return fail(explicitAsset ? `no transcript for asset ${assetId}` : 'no transcript for this source — read get_transcript first');
    const bad = items.filter((row) => row.index >= segments.length);
    if (bad.length) return fail(`index out of range: ${bad.map((row) => row.index).join(', ')} (this transcript has ${segments.length} rows)`);
    next = { ...next, semantics: { ...next.semantics, transcripts: { ...next.semantics.transcripts, [assetId]: applyCaptionTranslations(segments, items, lang) } } };
    if (currentSub.lang !== lang) subPatch = { sub: { ...currentSub, lang } };
    summary = `Set ${items.filter((row) => row.text).length} translation${items.length === 1 ? '' : 's'}`;
  }
  const edit = applyCaptionDocumentEdit({ document: next, ...(subPatch ? { patch: subPatch } : {}), mainTranscript: null, clipTranscripts: {} });
  if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
  return mutation(edit.document, documentCaptionsOn(edit.document) ? summary : `${summary} (captions are off; they show after set_captions on:true)`, edit.receipts);
}

function setCaptionsV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  let next = document;
  const receipts: EditorCommandReceipt[] = [];
  const summaries: string[] = [];
  const data: Record<string, unknown> = {};
  const take = (outcome: AgentTimelineOutcome): AgentTimelineOutcome | null => {
    if (!outcome.ok) return outcome;
    if (outcome.document) next = outcome.document;
    receipts.push(...(outcome.receipts ?? []));
    if (outcome.summary) summaries.push(outcome.summary);
    if (outcome.data && typeof outcome.data === 'object') Object.assign(data, outcome.data as Record<string, unknown>);
    return null;
  };
  const clipId = string(input.clipId);

  if (input.on === false) {
    if (documentCaptionsOn(next)) {
      const edit = applyCaptionDocumentEdit({ document: next, patch: { on: false }, mainTranscript: null, clipTranscripts: {} });
      if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
      next = edit.document; receipts.push(...edit.receipts);
    }
    summaries.push('Captions off');
  }

  const preset = string(input.preset);
  if (preset && !CAPTION_PRESETS.some((entry) => entry.id === preset)) return fail('invalid_value', { path: 'preset', value: preset, allowed: CAPTION_PRESETS.map((entry) => entry.id) });
  if (input.animation !== undefined && !isCaptionAnimation(input.animation)) return fail('invalid_value', { path: 'animation', value: input.animation, allowed: CAPTION_ANIMATION_IDS });
  const yPct = captionYPctForCanvas(next.canvas, input.yPct);
  const patch: Record<string, number | string | undefined> = {};
  if (isCaptionAnimation(input.animation)) patch.animation = input.animation;
  else if (preset) patch.animation = captionAnimationId(next.appearance.captionStyle ?? {});
  if (typeof input.highlightColor === 'string') {
    if (input.highlightColor === 'animation') patch.emphasis = undefined;
    else if (/^#[0-9a-f]{6}$/i.test(input.highlightColor)) patch.emphasis = input.highlightColor;
    else return fail('invalid_value', { path: 'highlightColor', value: input.highlightColor, fix: 'Pass #RRGGBB, or "animation" for the animation\'s own color.' });
  }
  if (yPct != null) patch.yPct = yPct;
  if (isFiniteNumber(input.scale)) patch.scale = input.scale;
  if (typeof input.font === 'string') {
    if (input.font === 'preset') patch.font = undefined;
    else if (isDisplayTextFontId(input.font)) patch.font = input.font;
    else if (resolveFontReference(input.font)) patch.font = resolveFontReference(input.font)!;
    else return fail(`unknown caption font: ${input.font}. Use an id from search_assets kind font (user:<id> for the creator's own fonts, web:<id>, google:<Family>, local:<family> on this computer), sans | serif | mono | preset, or a library font by name: ${webFontCatalogHint()}`);
  }
  const currentStyle = next.appearance.captionStyle;
  const templatePatch: Partial<CaptionStyle> = {};
  let freshTemplate = false;
  if (input.template !== undefined) {
    if (preset) return fail('invalid_value', { path: 'template', fix: 'preset and template are two different looks: send one of them.' });
    const built = captionTemplateCandidate(currentStyle?.template, input.template);
    if ('ok' in built) return built;
    templatePatch.template = built.template;
    freshTemplate = built.fresh;
    if (built.fresh) templatePatch.templateProps = undefined;
  }
  if (input.templateProps !== undefined) {
    const props = captionTemplatePropsPatch(templatePatch.template ?? currentStyle?.template, freshTemplate ? undefined : currentStyle?.templateProps, input.templateProps);
    if ('ok' in props) return props;
    templatePatch.templateProps = props.templateProps;
  }
  if (preset && currentStyle?.template) {
    templatePatch.template = undefined;
    templatePatch.templateProps = undefined;
  }
  const templated = Object.keys(templatePatch).length > 0;
  const source = input.source && typeof input.source === 'object' ? (input.source as Input) : undefined;
  let captionSource = source
    ? string(source.trackId) ? { mode: 'track' as const, trackId: string(source.trackId)! }
      : string(source.clipId) ? { mode: 'clip' as const, clipId: string(source.clipId)! }
        : { mode: 'auto' as const }
    : undefined;
  const sourceAssetId = source && captionSource?.mode === 'auto' ? string(source.assetId) : undefined;
  if (sourceAssetId) {
    const carriers = next.timeline.tracks.flatMap((track) => track.clips.flatMap((clip) => ('assetId' in clip && clip.assetId === sourceAssetId ? [{ trackId: track.id, clipId: clip.id }] : [])));
    if (!carriers.length) return fail('unknown_id', { path: 'source.assetId', value: sourceAssetId, fix: 'Place the asset with add_clips first, or pass source.clipId / source.trackId.' });
    const trackIds = new Set(carriers.map((carrier) => carrier.trackId));
    if (carriers.length > 1 && trackIds.size > 1) {
      return fail('ambiguous', { path: 'source.assetId', value: sourceAssetId, fix: `The asset plays on ${trackIds.size} tracks; pass source.trackId (${[...trackIds].join(', ')}) or source.clipId.` });
    }
    captionSource = carriers.length === 1
      ? { mode: 'clip' as const, clipId: carriers[0]!.clipId }
      : { mode: 'track' as const, trackId: carriers[0]!.trackId };
  }
  const script = typeof input.script === 'string' ? input.script.trim() : '';
  const styling = input.on === true || !!preset || Object.keys(patch).length > 0 || templated || !!captionSource || !!script;
  let placed = false;

  if (script) {
    const lines = splitScriptLines(script);
    if (!lines.length) return fail('script is empty: provide the lines to show');
    const narrationTrack = next.timeline.tracks.find((track) => track.role === 'narration' && !track.muted
      && track.clips.some((clip) => clip.kind === 'audio' && clip.enabled !== false));
    const spineId = next.semantics.primaryNarrativeTrackId;
    const primary = spineId ? next.timeline.tracks.find((track) => track.id === spineId) : undefined;
    const shots = [...(primary?.clips ?? [])]
      .filter((clip) => clip.kind === 'narrative' && clip.enabled !== false)
      .sort((left, right) => left.startFrame - right.startFrame)
      .map((clip) => (clip.kind === 'narrative' ? { src: clip.assetId, srcStart: clip.sourceInSec, srcEnd: clip.sourceOutSec } : { srcStart: 0, srcEnd: 0 }));
    const voice = narrationTrack ? [...narrationTrack.clips]
      .filter((clip) => clip.kind === 'audio' && clip.enabled !== false)
      .sort((left, right) => left.startFrame - right.startFrame)
      .flatMap((clip) => (clip.kind === 'audio' ? [{ src: clip.assetId, srcStart: clip.sourceInSec, srcEnd: clip.sourceOutSec ?? clip.sourceInSec + clip.durationFrames / next.canvas.fps, timing: next.semantics.transcripts[clip.assetId] }] : [])) : [];
    const trackId = voice.length ? narrationTrack!.id : spineId;
    if (!trackId || (!voice.length && !shots.length)) return fail('no picture clips on the timeline can carry captions: assemble the picture first');
    const plan = voice.length ? planNarrationScriptSegments(voice, lines) : planScriptCaptionSegments(shots, lines);
    const carrier = voice.length ? { ...next, semantics: { ...next.semantics, transcripts: { ...next.semantics.transcripts, ...plan.clips } } } : next;
    const edit = applyCaptionDocumentEdit({
      document: carrier,
      patch: { on: true, ...(preset ? { preset, color: undefined, bg: undefined } : {}), ...patch, ...templatePatch },
      source: { mode: 'track', trackId },
      mainTranscript: null,
      clipTranscripts: voice.length ? {} : plan.clips,
    });
    if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
    const captionTrack = edit.document.semantics.managedCaptionTrackId ? edit.document.timeline.tracks.find((track) => track.id === edit.document.semantics.managedCaptionTrackId) : undefined;
    if (!captionTrack?.clips.length) return fail('no picture clip could carry the script (sources without an audio track cannot hold transcript truth)');
    next = edit.document; receipts.push(...edit.receipts);
    summaries.push(`Captions laid from the script: ${plan.lineCount} lines`);
    data.source = 'script'; data.lines = plan.lineCount;
    placed = true;
  } else if (styling && input.on !== false) {
    const turningOn = input.on === true || !!preset || !!captionSource || !!templatePatch.template;
    const stylePatch = { ...(turningOn ? { on: true } : {}), ...(preset ? { preset, color: undefined, bg: undefined } : {}), ...patch, ...templatePatch };
    if (input.on === true && !preset && !documentCaptionsOn(next)) stylePatch.preset = documentCaptionStyle(next).preset;
    const relayout = documentCaptionsOn(next) && captionPatchBreaksLines(next.appearance.captionStyle, stylePatch);
    const edit = applyCaptionDocumentEdit({ document: next, patch: stylePatch, ...(captionSource ? { source: captionSource } : {}), ...(relayout ? { relayout: true } : {}), mainTranscript: null, clipTranscripts: {} });
    if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
    if (turningOn) {
      const captionTrack = edit.document.semantics.managedCaptionTrackId ? edit.document.timeline.tracks.find((track) => track.id === edit.document.semantics.managedCaptionTrackId) : undefined;
      if (!captionTrack?.clips.length) return fail('no transcript for a placed caption source — read get_transcript (it transcribes when needed) or pass script for silent picture');
    }
    next = edit.document; receipts.push(...edit.receipts);
    const style = documentCaptionStyle(next);
    summaries.push(`${turningOn ? 'Captions on' : 'Captions adjusted'}: ${style.template ? `template ${style.template.label}` : getCaptionPreset(style.preset).name}`);
    placed = true;
  }
  if (placed && yPct != null && isFiniteNumber(input.yPct) && yPct !== input.yPct) {
    summaries.push(`yPct ${input.yPct} is below this canvas's caption safe area (platform buttons cover it); placed at ${yPct}, the lowest allowed`);
    data.yPct = yPct;
  }

  if (Array.isArray(input.corrections) && input.corrections.length) {
    const source = (input.source ?? {}) as Input;
    const failed = take(captionCorrections(next, input.corrections as unknown[], clipId, string(source.assetId)));
    if (failed) return failed;
  }
  if (input.translations && typeof input.translations === 'object') {
    const failed = take(captionTranslations(next, input.translations as Input, clipId));
    if (failed) return failed;
  }
  if (input.relayout === true) {
    if (!documentCaptionsOn(next)) return fail('no captions to re-lay: turn them on first');
    const edit = applyCaptionDocumentEdit({ document: next, relayout: true, mainTranscript: null, clipTranscripts: {} });
    if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
    next = edit.document; receipts.push(...edit.receipts);
    summaries.push('Re-laid captions for the current canvas and font size');
  }
  if (input.highlights !== undefined) {
    const failed = take(captionHighlights(next, (input.highlights ?? {}) as Input, clipId));
    if (failed) return failed;
  }
  if (!summaries.length) return fail('nothing_to_change', { fix: CAPTION_FIX });
  if (templated) {
    const view = captionTemplateView(next.appearance.captionStyle);
    data.template = view ?? null;
  }
  return mutation(next, summaries.join('; '), receipts, Object.keys(data).length ? data : undefined);
}


function maskWordsV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const parsed = parseMaskWordsInput(input);
  if ('error' in parsed) return fail(parsed.error);
  const resolved = resolveDocumentWordIds(document, parsed.ids);
  if (resolved.missing.length) return fail(`unknown or stale word ids: ${resolved.missing.join(', ')}`, { missing: resolved.missing, fix: 'Word ids shift after every cut; re-read get_transcript {granularity:"words"} and send the current ids.' });
  const transcripts = { ...document.semantics.transcripts };
  for (const [assetId, words] of groupWordsByAsset(resolved.words)) {
    const segments = transcripts[assetId] as AsrSegment[] | undefined;
    if (!segments) continue;
    transcripts[assetId] = applyWordMasks(segments, words, parsed.patch);
  }
  const edit = applyCaptionDocumentEdit({ document: { ...document, semantics: { ...document.semantics, transcripts } }, mainTranscript: null, clipTranscripts: {} });
  if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
  return mutation(edit.document, maskWordsSummary(parsed.ids.length, parsed.patch), edit.receipts, { wordIds: parsed.ids, ...parsed.patch });
}


const asAsr = (segments: TranscriptSegment[] | undefined): AsrSegment[] => desegmentCues((segments ?? []) as AsrSegment[]);

function formatTranscript(document: EditorDocumentV2, assetIds: readonly string[], only?: ReadonlySet<number>): string {
  const rd = (x: number) => Math.round(x * 10) / 10;
  const keys = (segment: TranscriptSegment) => {
    const marks = (segment as AsrSegment).wordDecorations ?? {};
    const runs: string[][] = [];
    rowWords(segment as AsrSegment).forEach((word, index) => {
      if (!marks[String(index)]?.highlight) return;
      if (marks[String(index - 1)]?.highlight && runs.length) runs[runs.length - 1]!.push(word.text);
      else runs.push([word.text]);
    });
    return runs.length ? ` 〈key: ${runs.map((run) => joinWords(run)).join(' · ')}〉` : '';
  };
  const copy = (segment: TranscriptSegment) => (segment.captionText && segment.captionText !== segment.text ? `${segment.captionText} 〈ASR: ${segment.text}〉` : segment.text) + keys(segment);
  const narrativeShots = projectNarrativeShots(document);
  const spine = primaryNarrativeClips(document);
  const parts: string[] = [];
  for (const assetId of assetIds) {
    const asset = document.assets[assetId];
    const segments = asAsr(document.semantics.transcripts[assetId]);
    const spineClips = spine.filter((clip) => clip.assetId === assetId);
    const label = JSON.stringify(asset?.label || assetId);
    const speakers = transcriptSpeakers(segments);
    const tagged = speakers.length > 1;
    const who = (segment: AsrSegment) => (tagged ? `(${speakerOf(segment) ?? '?'}) ` : '');
    const voices = speakers.some((row) => row.voiceRange)
      ? `\n  voice sample (one speaker alone, for manage_voices clone range): ${speakers.map((row) => `${tagged ? `${row.speaker ?? '?'} ` : ''}${row.voiceRange ? `[${row.voiceRange[0]}–${row.voiceRange[1]}s]` : 'none of 10 s'}`).join('; ')}`
      : '';
    if (spineClips.length) {
      const shots = narrativeShots.filter((shot) => spineClips.some((clip) => clip.id === shot.id));
      const marks = narrationRowMarks(segments, shots, () => true, asset?.metadata.durationSec);
      const rows = segments.map((segment, index) => `  ${index}. [${rd(segment.start)}–${rd(segment.end)}s] ${who(segment)}${marks.rows[index]!.prefix}${copy(segment)}${marks.rows[index]!.gapNote}`);
      const lines = only
        ? rows.filter((_, index) => only.has(index))
        : [...(marks.head ? [`  ${marks.head}`] : []), ...rows, ...(marks.tail ? [`  ${marks.tail}`] : [])];
      const head = `NARRATIVE SOURCE ${label} (asset ${assetId}; clips ${spineClips.map((clip) => clip.id).join(', ')}; its own source seconds${only ? `; ${lines.length} of ${rows.length} rows` : ''})`;
      parts.push(segments.length ? `${head}:${only ? '' : voices}\n${lines.join('\n')}` : `${head}: (no transcript stored)`);
    } else {
      const rows = segments.map((segment, index) => `  ${index}. [${rd(segment.start)}–${rd(segment.end)}s] ${who(segment)}${copy(segment)}`);
      const lines = only ? rows.filter((_, index) => only.has(index)) : rows;
      const head = `${(asset?.kind ?? 'media').toUpperCase()} TRANSCRIPT ${label} (asset ${assetId}; source-file seconds${only ? `; ${lines.length} of ${rows.length} rows` : ''})`;
      parts.push(segments.length ? `${head}:${only ? '' : voices}\n${lines.join('\n')}` : `${head}: (no speech)`);
    }
  }
  return parts.join('\n\n');
}

export function transcriptTargets(document: EditorDocumentV2, input: Input): { assetIds: string[]; error?: string } {
  const ids = new Set<string>();
  const assetId = string(input.assetId);
  const clipId = string(input.clipId);
  const trackId = string(input.trackId);
  if (assetId) {
    if (!document.assets[assetId]) return { assetIds: [], error: `asset not found: ${assetId}` };
    ids.add(assetId);
  }
  if (clipId) {
    const found = locatedClip(document, clipId);
    if (found && 'assetId' in found.clip && found.clip.assetId) ids.add(found.clip.assetId);
    else if (document.assets[clipId]) ids.add(clipId);
    else return { assetIds: [], error: `clip not found or has no media asset: ${clipId} — pass timeline clip ids as clipId and asset ids as assetId` };
  }
  if (trackId) {
    const track = document.timeline.tracks.find((candidate) => candidate.id === trackId);
    if (!track) return { assetIds: [], error: `track not found: ${trackId}` };
    for (const clip of track.clips) if ('assetId' in clip && clip.assetId) ids.add(clip.assetId);
  }
  if (!ids.size) {
    for (const clip of primaryNarrativeClips(document)) ids.add(clip.assetId);
    for (const track of document.timeline.tracks) if (track.role === 'narration' && !track.muted) {
      for (const clip of track.clips) if ('assetId' in clip && clip.assetId) ids.add(clip.assetId);
    }
    if (!ids.size) for (const [id, segments] of Object.entries(document.semantics.transcripts)) if (segments.length) ids.add(id);
  }
  return { assetIds: [...ids] };
}

function getTranscriptV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const granularity = input.granularity ?? 'segments';
  if (granularity !== 'segments' && granularity !== 'words') return fail('invalid_value', { path: 'granularity', value: granularity, allowed: ['segments', 'words'] });
  if (granularity === 'words') {
    if (!Object.values(document.semantics.transcripts).some((segments) => segments.length)) return fail('no transcript stored yet — call get_transcript (segments) first so the source is transcribed');
    if (input.fromFrame !== undefined && !isFrame(input.fromFrame)) return fail('fromFrame must be an integer frame ≥ 0');
    if (input.toFrame !== undefined && !isFrame(input.toFrame)) return fail('toFrame must be an integer frame ≥ 0');
    const framesOf = sourceSpanFrames(document);
    const fromFrame = isFrame(input.fromFrame) ? input.fromFrame as number : 0;
    const toFrame = isFrame(input.toFrame) ? input.toFrame as number : Number.POSITIVE_INFINITY;
    const windowed = isFrame(input.fromFrame) || isFrame(input.toFrame);
    const query = {
      ...(string(input.clipId) ? { shotId: string(input.clipId) } : {}),
      ...(string(input.assetId) ? { assetId: string(input.assetId) } : {}),
      ...(string(input.trackId) ? { trackId: string(input.trackId) } : {}),
      ...(Array.isArray(input.segmentIndexes) ? { sentenceIndexes: input.segmentIndexes.map(Number).filter(Number.isInteger) } : {}),
      ...(windowed ? { where: (word: { assetId: string; start: number; end: number }) => {
        const placed = framesOf(word.assetId, word.start, word.end);
        return !!placed && placed.frames[1] > fromFrame && placed.frames[0] < toFrame;
      }, orderBy: (word: { assetId: string; start: number; end: number }) => framesOf(word.assetId, word.start, word.end)?.frames[0] ?? 0 } : {}),
      ...(Number.isInteger(input.offset) ? { offset: input.offset as number } : {}),
      ...(Number.isInteger(input.limit) ? { limit: input.limit as number } : {}),
      ...(Array.isArray(input.segmentIndexes) ? { includeCut: true } : {}),
    };
    const found = listDocumentAddressedWords(document, query);
    if ('error' in found) return fail(found.error);
    const listed = { ...found, words: found.words.map((word) => {
      const decoration = (document.semantics.transcripts[word.assetId]?.[word.sentenceIndex] as AsrSegment | undefined)?.wordDecorations?.[String(word.wordIndex)];
      const placed = word.cut ? undefined : framesOf(word.assetId, word.start, word.end);
      return {
        id: word.id,
        text: word.text,
        ...(placed ? { startFrame: placed.frames[0], endFrame: placed.frames[1], ...(placed.clipped ? { clipped: true } : {}) } : {}),
        sentenceIndex: word.sentenceIndex,
        wordIndex: word.wordIndex,
        ...(word.cut ? { cut: true } : {}),
        ...(decoration?.highlight ? { highlight: decoration.color ?? 'style' } : {}),
      };
    }) };
    return {
      ok: true,
      summary: `Listed ${listed.words.length} transcript words`,
      data: listed.wordTiming === 'estimated'
        ? { ...listed, hint: document.assets[listed.assetId]?.metadata?.transcriptText
          ? 'word timing is ESTIMATED from sentence timing (script-backed source, not yet measured); the studio tab can measure it — call get_transcript {assetId} there before exact word edits'
          : 'word timing is ESTIMATED from sentence timing: this transcript came without word timing. Cuts inside a sentence can clip a word, so cut at sentence ends or leave air; for exact word timing, import the file again with the current import helper (it keeps the recognizer\'s word timing).' }
        : listed,
    };
  }
  const targets = transcriptTargets(document, input);
  if (targets.error) return fail(targets.error);
  if (!targets.assetIds.length) return fail('no speech-bearing source on the timeline or in the library');
  const stored = targets.assetIds.filter((id) => Object.prototype.hasOwnProperty.call(document.semantics.transcripts, id));
  if (!stored.length) return fail('transcript_missing', { assetIds: targets.assetIds, fix: 'These sources are not transcribed yet; the studio tab transcribes them when get_transcript runs there.' });
  const segments = stored.reduce((sum, id) => sum + (document.semantics.transcripts[id]?.length ?? 0), 0);
  const asked = Array.isArray(input.segmentIndexes) ? input.segmentIndexes.map(Number).filter((index) => Number.isInteger(index) && index >= 0) : [];
  const only = asked.length ? new Set(asked) : undefined;
  if (only && !stored.some((id) => [...only].some((index) => index < (document.semantics.transcripts[id]?.length ?? 0)))) {
    return fail('invalid_value', { path: 'segmentIndexes', value: asked.slice(0, 12), fix: `No such sentence row: this transcript has rows 0–${Math.max(0, ...stored.map((id) => (document.semantics.transcripts[id]?.length ?? 0) - 1))}.` });
  }
  const read = only ? stored.reduce((sum, id) => sum + [...only].filter((index) => index < (document.semantics.transcripts[id]?.length ?? 0)).length, 0) : segments;
  return {
    ok: true,
    summary: !segments ? 'No speech in the selected source' : only ? `Read ${read} of ${segments} transcript segments` : `Read ${segments} transcript segments`,
    data: {
      transcript: formatTranscript(document, stored, only),
      assetIds: stored,
      ...(targets.assetIds.length > stored.length ? { untranscribedAssetIds: targets.assetIds.filter((id) => !stored.includes(id)) } : {}),
    },
  };
}


function inspectMediaV3(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const mode = input.mode ?? 'metadata';
  const ids = Array.isArray(input.ids) ? (input.ids as unknown[]).map(string).filter((id): id is string => !!id) : [];
  if (mode === 'metadata') {
    const clipIds = Array.isArray(input.clipIds) ? (input.clipIds as unknown[]).map(string).filter((id): id is string => !!id) : [];
    const extra = string(input.clipId) && !locatedClip(document, string(input.clipId)!) ? [string(input.clipId)!] : [];
    return inspectAssets(document, { assetIds: [...ids, ...extra], clipIds: [...clipIds, ...(string(input.clipId) && locatedClip(document, string(input.clipId)!) ? [string(input.clipId)!] : [])] });
  }
  if (mode === 'component') {
    if (ids.length !== 1) return fail('component mode inspects exactly one graphic clip id', { path: 'ids' });
    const block = projectOverlayBlockById(document, ids[0]!);
    if (!block) return fail(`graphic clip not found: ${ids[0]}`, { unknownIds: ids });
    const slots = block.slots as { innerHtml?: unknown; timelineBody?: unknown };
    const rendered = block.templateId === 'custom'
      ? { innerHtml: String(slots.innerHtml ?? ''), timelineBody: String(slots.timelineBody ?? '') }
      : renderBlock(blockInItsBox(block, document.canvas.width, document.canvas.height));
    const cap = (text: string, n: number) => (text.length > n ? `${text.slice(0, n)}\n…(truncated, ${text.length} chars total)` : text);
    const fps = document.canvas.fps;
    return {
      ok: true,
      summary: `"${blockName(block)}"`,
      data: {
        clipId: block.id,
        templateId: block.templateId,
        kind: blockKind(block),
        label: block.label,
        frames: [secondsToTimelineFrames(block.startSec, fps), secondsToTimelineFrames(block.startSec + block.durationSec, fps)],
        box: block.box ?? null,
        fitScale: block.fitScale ?? null,
        innerHtml: cap(rendered.innerHtml, 4000),
        timelineBody: cap(rendered.timelineBody, 2000),
        ...blockPropsReadback(block, document.appearance.look),
      },
    };
  }
  return fail(`inspect_media mode ${String(mode)} needs the live studio tab (media bytes, rendering or a paid analysis)`, { mode });
}


export function runV3DocumentTool(document: EditorDocumentV2, tool: string, input: Input): AgentTimelineOutcome | null {
  switch (tool) {
    case 'add_clips': return addClipsV3(document, input, 'overwrite');
    case 'insert_clips': return addClipsV3(document, input, 'ripple');
    case 'swap_clip_media': return swapClipMediaV3(document, input);
    case 'move_clips': return moveClipsV3(document, input);
    case 'remove_clips': return removeClipsV3(document, input);
    case 'split_clips': return splitClipsV3(document, input);
    case 'ripple_delete_ranges': return rippleDeleteRangesV3(document, input);
    case 'set_clip_properties': return setClipPropertiesV3(document, input);
    case 'set_clip_color': return setClipColorV3(document, input);
    case 'set_clip_effects': return setClipEffectsV3(document, input);
    case 'set_clip_framing': return setClipFramingV3(document, input);
    case 'add_transition': return addTransitionV3(document, input);
    case 'set_canvas': return setCanvasV3(document, input);
    case 'apply_layout': return applyLayoutV3(document, input);
    case 'manage_tracks': return manageTracksV3(document, input);
    case 'manage_clip_links': return manageClipLinksV3(document, input);
    case 'set_texts': return setTextsV3(document, input);
    case 'set_captions': return setCaptionsV3(document, input);
    case 'mask_words': return maskWordsV3(document, input);
    case 'get_transcript': return getTranscriptV3(document, input);
    case 'inspect_media': return inspectMediaV3(document, input);
    case 'set_look': return setLookV3(document, input);
    case 'place_graphics': return placeGraphicsV3(document, input);
    case 'set_confirm_list': return setConfirmListV3(document, input);
    default: return null;
  }
}
