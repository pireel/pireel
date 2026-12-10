import { AUDIO_DEFAULT_DB, musicPlacementFades } from '@pireel/studio-engine/audio-tracks';
import { applyAudioDocumentEdits, ensureFreeAudioDocumentTrack } from '@pireel/studio-engine/audio-document-edit';
import { applyOverlayDocumentEdits } from '@pireel/studio-engine/overlay-document-edit';
import { clearOverlayRetimePath, insertOverlayDocumentClip } from '@pireel/studio-engine/overlay-track-edit';
import { titleBlock } from '@pireel/studio-engine/block-factory';
import {
  applyEditorCommand,
  positiveDurationFrames,
  retimeEditorClip,
  secondsToTimelineFrames,
  timelineFramesToSeconds,
  type AudioTimelineClip,
  type EditorCommandReceipt,
  type ClipPatch,
  type EditorDocumentV2,
  type EditorMediaAsset,
  type EditorTrack,
  type EditorTrackRole,
  type EditorTrackType,
  type MediaFollow,
  type MediaTimelineClip,
  type NarrativeTimelineClip,
  type TimelineClip,
  type TimelineClipPlacement,
  normalizePeerNarrativeSources,
} from '@pireel/studio-engine/editor-document';
import type { TranscriptSegment } from '@pireel/studio-engine/project-dto';
import type { DetectedBeats } from '@pireel/studio-engine/providers';
import { canvasSizeFollowingFirstVideo } from '@pireel/studio-engine/editing-primitives';
import { applyNarrationDocumentEdit } from '@pireel/studio-engine/narration-document-edit';
import { planNarrationCuts } from '@pireel/studio-engine/editor-document/narration-cut-planner';
import { keepStorySpineWhole } from '@pireel/studio-engine/story-spine';
import { compileMontage, type MontageCompileShot } from '@pireel/studio-engine/montage-plan';
import { firstNarrativeAssetId } from '@pireel/studio-engine/editor-document/read-model';
import { dominantTimelineSpeechTrack } from '@pireel/studio-engine/editor-document/commands/managed-captions';
import { documentWordRanges, documentWordRangesToTimeline, resolveDocumentWordIds } from '@pireel/studio-engine/editor-document/transcript-address';
import { type CutSeamEntry, finalizeCutSeams, tightenCutRanges } from '@pireel/studio-engine/trim';
import { runV3DocumentTool } from '@pireel/studio-engine/agent-timeline-v3';
import { validFollow } from '@pireel/studio-engine/follow-track';
import { placementPercentToBox } from '@pireel/studio-engine/overlay-placement';
import { PLACEMENT_EASES, fittedPlacement, normalizePlacementKeys, placementKeysInSpan, type PictureRect, type PlacementEase, type PlacementKey } from '@pireel/studio-engine/placement';
import { isUnderTalk } from '@pireel/studio-engine/track-stack';
import { isDisplayTextAnimationId, isDisplayTextFontId, isDisplayTextPresetId } from '@pireel/studio-engine/display-text-presets';

export const AGENT_TIMELINE_TOOL_IDS = new Set([
  'register_media',
  'organize_media',
  'add_clips',
  'insert_clips',
  'move_clips',
  'remove_clips',
  'split_clips',
  'ripple_delete_ranges',
  'set_clip_properties',
  'set_clip_color',
  'set_clip_effects',
  'swap_clip_media',
  'set_clip_framing',
  'add_transition',
  'set_canvas',
  'apply_layout',
  'set_keyframes',
  'manage_tracks',
  'manage_clip_links',
  'set_texts',
  'set_captions',
  'mask_words',
  'remove_words',
  'get_beat_grid',
  'get_transcript',
  'inspect_media',
  'set_look',
  'place_graphics',
  'set_confirm_list',
]);

export interface AgentTimelineOutcome {
  ok: boolean;
  summary?: string;
  error?: string;
  data?: unknown;
  document?: EditorDocumentV2;
  receipts?: EditorCommandReceipt[];
}

export type Input = Record<string, unknown>;

export function fail(error: string, data?: unknown): AgentTimelineOutcome {
  return { ok: false, error, ...(data === undefined ? {} : { data }) };
}

export function mutation(document: EditorDocumentV2, summary: string, receipts: EditorCommandReceipt[], data?: unknown): AgentTimelineOutcome {
  return { ok: true, summary, document, receipts, ...(data === undefined ? {} : { data }) };
}

function sec(value: unknown, fallback = 0): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
}

function frameDeltaSec(frames: number, fps: number): number {
  return Number.isFinite(frames) && Number.isFinite(fps) && fps > 0 ? frames / fps : 0;
}

export function string(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

export function freeGraphicsStackOrder(document: EditorDocumentV2, startSec: number, durationSec: number): number {
  const startFrame = secondsToTimelineFrames(startSec, document.canvas.fps);
  const endFrame = startFrame + positiveDurationFrames(durationSec, document.canvas.fps);
  for (let stackOrder = 2; ; stackOrder++) {
    const track = document.timeline.tracks.find((candidate) => candidate.type === 'graphics' && candidate.stackOrder === stackOrder);
    if (!track || !track.clips.some((clip) => clip.startFrame < endFrame && clip.startFrame + clip.durationFrames > startFrame)) {
      return stackOrder;
    }
  }
}

export function mediaBox(value: unknown): { x: number; y: number; w: number; h: number } | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  const x = Number(raw.x); const y = Number(raw.y); const w = Number(raw.w); const h = Number(raw.h);
  if (![x, y, w, h].every(Number.isFinite) || w <= 0 || h <= 0) return undefined;
  return { x, y, w, h };
}

function unit(value: unknown): number | undefined {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 && number <= 1 ? number : undefined;
}

export function uniqueId(stem: string, used: ReadonlySet<string>): string {
  const clean = stem.replace(/[^A-Za-z0-9_-]+/g, '_') || 'item';
  let id = clean;
  let suffix = 2;
  while (used.has(id)) id = `${clean}_${suffix++}`;
  return id;
}

export function splitSpeechSentences(text: string): string[] {
  const normalized = text.trim().replace(/\s+/g, ' ');
  if (!normalized) return [];
  return normalized.match(/[^。！？!?；;\n]+[。！？!?；;]?/g)?.map((part) => part.trim()).filter(Boolean) ?? [normalized];
}

export function transcriptFromExactText(text: string, durationSec: number): TranscriptSegment[] {
  const sentences = splitSpeechSentences(text);
  if (!sentences.length) return [];
  const duration = Math.max(0.3, durationSec);
  const weights = sentences.map((sentence) => Math.max(1, [...sentence].length));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let cursor = 0;
  return sentences.map((sentence, index) => {
    const end = index === sentences.length - 1 ? duration : cursor + duration * (weights[index]! / total);
    const segment: TranscriptSegment = { start: cursor, end, text: sentence, scripted: true };
    cursor = end;
    return segment;
  });
}

function clipForAgent(clip: TimelineClip, fps: number) {
  const durationSec = timelineFramesToSeconds(clip.durationFrames, fps);
  const sourceInSec = 'sourceInSec' in clip ? Number(clip.sourceInSec) : NaN;
  const sourceOutSec = 'sourceOutSec' in clip ? Number(clip.sourceOutSec) : NaN;
  const playbackSpeed = Number.isFinite(sourceInSec) && Number.isFinite(sourceOutSec)
    ? (sourceOutSec - sourceInSec) / Math.max(1 / fps, durationSec)
    : undefined;
  return {
    ...clip,
    startSec: timelineFramesToSeconds(clip.startFrame, fps),
    durationSec,
    endSec: timelineFramesToSeconds(clip.startFrame + clip.durationFrames, fps),
    ...(playbackSpeed != null ? { playbackSpeed } : {}),
  };
}

export function locatedClip(document: EditorDocumentV2, clipId: string): { track: EditorTrack; clip: TimelineClip } | undefined {
  for (const track of document.timeline.tracks) {
    const clip = track.clips.find((candidate) => candidate.id === clipId);
    if (clip) return { track, clip };
  }
  return undefined;
}

export function importAssets(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const items = Array.isArray(input.assets) ? input.assets : input.asset ? [input.asset] : [];
  if (!items.length) return fail('assets is required');
  let assets = document.assets;
  let transcripts = document.semantics.transcripts;
  const imported: string[] = [];
  for (const [index, raw] of items.entries()) {
    const item = (raw ?? {}) as Input;
    const kind = item.kind === 'video' || item.kind === 'image' || item.kind === 'audio' ? item.kind : undefined;
    const requestedId = string(item.id) ?? string(item.assetId);
    if (!kind || !requestedId) return fail(`assets[${index}] requires id and kind`);
    const current = assets[requestedId];
    if (current && current.kind !== kind) return fail(`asset kind cannot change: ${requestedId}`);
    const locator = {
      ...(string(item.localSig) ? { localSig: string(item.localSig)! } : current?.locator.localSig ? { localSig: current.locator.localSig } : {}),
      ...(string(item.cloudKey) ? { cloudKey: string(item.cloudKey)! } : current?.locator.cloudKey ? { cloudKey: current.locator.cloudKey } : {}),
      ...(string(item.url) ? { remoteUrl: string(item.url)! } : current?.locator.remoteUrl ? { remoteUrl: current.locator.remoteUrl } : {}),
    };
    if (!locator.localSig && !locator.cloudKey && !locator.remoteUrl) return fail(`asset needs url, cloudKey, or localSig: ${requestedId}`);
    const sameSource = Object.values(assets).find((candidate) => candidate.id !== requestedId && (
      (locator.localSig && candidate.locator.localSig === locator.localSig)
      || (locator.cloudKey && candidate.locator.cloudKey === locator.cloudKey)
      || (locator.remoteUrl && candidate.locator.remoteUrl === locator.remoteUrl)
    ));
    const declaredDurationSec = sec(item.durationSec, -1);
    const estimatedDurationSec = sec(item.estimatedDurationSec, -1);
    const initialDurationSec = declaredDurationSec > 0
      ? declaredDurationSec
      : estimatedDurationSec > 0
        ? estimatedDurationSec
        : undefined;
    const metadata: EditorMediaAsset['metadata'] = {
      ...sameSource?.metadata,
      ...current?.metadata,
      ...(initialDurationSec ? { durationSec: initialDurationSec } : {}),
      ...(sec(item.width, -1) > 0 ? { width: Math.round(sec(item.width)) } : {}),
      ...(sec(item.height, -1) > 0 ? { height: Math.round(sec(item.height)) } : {}),
      ...(typeof item.hasAudio === 'boolean' ? { hasAudio: item.hasAudio } : {}),
      ...(string(item.description) ? { description: string(item.description) } : {}),
      ...(Array.isArray(item.tags) ? { tags: item.tags.map(string).filter((tag): tag is string => !!tag).slice(0, 30) } : {}),
      ...(string(item.collection) ? { collection: string(item.collection) } : {}),
      ...(string(item.transcriptText) ? { transcriptText: string(item.transcriptText)! } : {}),
      ...(sec(item.bpm, -1) > 0 ? { bpm: sec(item.bpm) } : {}),
      ...(Number.isFinite(Number(item.beatOffsetSec)) ? { beatOffsetSec: Math.max(0, sec(item.beatOffsetSec)) } : {}),
    };
    assets = { ...assets, [requestedId]: { id: requestedId, kind, ...(string(item.label) ? { label: string(item.label) } : current?.label ? { label: current.label } : sameSource?.label ? { label: sameSource.label } : {}), locator, metadata } };
    const exactText = string(item.transcriptText);
    const supplied = Array.isArray(item.transcript) ? item.transcript.filter((segment): segment is TranscriptSegment => {
      const value = segment as Partial<TranscriptSegment>;
      return Number.isFinite(value.start) && Number.isFinite(value.end) && typeof value.text === 'string' && value.end! > value.start!;
    }) : [];
    const generated = supplied.length ? supplied : exactText ? transcriptFromExactText(exactText, metadata.durationSec ?? 1) : [];
    if (generated.length) transcripts = { ...transcripts, [requestedId]: generated };
    imported.push(requestedId);
  }
  const next = { ...document, assets, semantics: { ...document.semantics, transcripts } };
  return mutation(next, `Imported ${imported.length} media asset${imported.length === 1 ? '' : 's'}`, [], { assetIds: imported });
}

export function inspectAssets(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const requested = Array.isArray(input.assetIds) ? input.assetIds.map(string).filter((id): id is string => !!id) : [];
  const clipIds = Array.isArray(input.clipIds) ? input.clipIds.map(string).filter((id): id is string => !!id) : [];
  const ids = new Set(requested);
  for (const clipId of clipIds) {
    const found = locatedClip(document, clipId);
    if (found && 'assetId' in found.clip && found.clip.assetId) ids.add(found.clip.assetId);
  }
  const selected = ids.size ? [...ids] : Object.keys(document.assets);
  const assets = selected.map((assetId) => {
    const asset = document.assets[assetId];
    if (!asset) return { assetId, missing: true };
    const occurrences = document.timeline.tracks.flatMap((track) => track.clips
      .filter((clip) => 'assetId' in clip && clip.assetId === assetId)
      .map((clip) => ({ trackId: track.id, trackRole: track.role, clip: clipForAgent(clip, document.canvas.fps) })));
    return { ...asset, transcriptSegments: document.semantics.transcripts[assetId]?.length ?? 0, occurrences };
  });
  return { ok: true, summary: `Inspected ${assets.length} media asset${assets.length === 1 ? '' : 's'}`, data: { assets } };
}

function organizeAssets(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const items = Array.isArray(input.items) ? input.items : [];
  if (!items.length) return fail('items is required');
  let assets = document.assets;
  for (const [index, raw] of items.entries()) {
    const item = (raw ?? {}) as Input;
    const assetId = string(item.assetId);
    if (!assetId || !assets[assetId]) return fail(`items[${index}] asset not found`);
    const current = assets[assetId]!;
    assets = {
      ...assets,
      [assetId]: {
        ...current,
        ...(typeof item.label === 'string' ? { label: item.label.trim() || undefined } : {}),
        metadata: {
          ...current.metadata,
          ...(typeof item.description === 'string' ? { description: item.description.trim() || undefined } : {}),
          ...(Array.isArray(item.tags) ? { tags: item.tags.map(string).filter((tag): tag is string => !!tag).slice(0, 30) } : {}),
          ...(typeof item.collection === 'string' ? { collection: item.collection.trim() || undefined } : {}),
          ...(typeof item.bpm === 'number' && item.bpm > 0 ? { bpm: item.bpm } : {}),
          ...(typeof item.beatOffsetSec === 'number' && item.beatOffsetSec >= 0 ? { beatOffsetSec: item.beatOffsetSec } : {}),
        },
      },
    };
  }
  return mutation({ ...document, assets }, `Organized ${items.length} media asset${items.length === 1 ? '' : 's'}`, []);
}

function expectedTrack(asset: EditorMediaAsset, requestedRole?: string): { type: EditorTrackType; role: EditorTrackRole } {
  if (asset.kind === 'audio') {
    const role = requestedRole === 'music' || requestedRole === 'sfx' || requestedRole === 'narration' ? requestedRole : 'narration';
    return { type: 'audio', role };
  }
  if (asset.kind === 'video' && requestedRole === 'primary') {
    return { type: 'visual', role: 'primaryNarrative' };
  }
  return { type: 'visual', role: 'broll' };
}

function ensureTrack(
  document: EditorDocumentV2,
  asset: EditorMediaAsset,
  item: Input,
  placement?: { startFrame: number; durationFrames: number },
): { document: EditorDocumentV2; track: EditorTrack; receipts: EditorCommandReceipt[] } | AgentTimelineOutcome {
  const requestedId = string(item.trackId);
  if (requestedId) {
    const track = document.timeline.tracks.find((candidate) => candidate.id === requestedId);
    if (!track) return fail(`track not found: ${requestedId}`);
    return { document, track, receipts: [] };
  }
  const desired = expectedTrack(asset, string(item.role));
  const roleTracks = document.timeline.tracks.filter((track) => track.type === desired.type && track.role === desired.role && !isUnderTalk(document, track));
  if (placement && desired.type === 'audio' && desired.role === 'sfx') {
    const allocated = ensureFreeAudioDocumentTrack({
      document,
      role: 'sfx',
      startFrame: placement.startFrame,
      durationFrames: placement.durationFrames,
      syncLocked: true,
    });
    if (!allocated.ok) return fail(allocated.error.message, allocated.error);
    return { document: allocated.document, track: allocated.track, receipts: allocated.receipts };
  }
  const useFreeLane = !!placement && desired.type === 'visual' && desired.role !== 'primaryNarrative';
  if (useFreeLane && asset.kind === 'video' && item.box === undefined) {
    const endFrame = placement.startFrame + placement.durationFrames;
    const overlaps = roleTracks.flatMap((track) => track.clips.flatMap((clip) => (
      clip.kind === 'media'
      && !clip.box
      && !clip.video?.personMatte
      && !clip.video?.objectMatte
      && document.assets[clip.assetId]?.kind === 'video'
      && clip.startFrame < endFrame
      && clip.startFrame + clip.durationFrames > placement.startFrame
        ? [{ trackId: track.id, clipId: clip.id, assetId: clip.assetId, frames: [clip.startFrame, clip.startFrame + clip.durationFrames] as [number, number] }]
        : []
    )));
    if (overlaps.length) {
      const first = overlaps[0]!;
      return fail(
        `${asset.id} at frames ${placement.startFrame}–${endFrame} overlaps the full-frame B-roll video ${first.clipId} (frames ${first.frames[0]}–${first.frames[1]}) on ${first.trackId}${overlaps.length > 1 ? ` and ${overlaps.length - 1} more` : ''}. Full-frame B-roll videos never stack: the upper one would hide the lower one completely. Choose frames inside a free gap, remove or move the existing clip first, or pass trackId: '${first.trackId}' to overwrite that lane deliberately. Nothing was placed.`,
        { reason: 'broll_overlap', overlaps },
      );
    }
  }
  const existing = desired.role === 'primaryNarrative'
    ? roleTracks[0]
    : useFreeLane
    ? [...roleTracks].sort((left, right) => right.stackOrder - left.stackOrder).find((track) => track.clips.every((clip) => (
        clip.startFrame + clip.durationFrames <= placement.startFrame
        || clip.startFrame >= placement.startFrame + placement.durationFrames
      )))
    : roleTracks[0];
  if (existing) return { document, track: existing, receipts: [] };
  const id = uniqueId(`track_${desired.role}`, new Set(document.timeline.tracks.map((track) => track.id)));
  const inserted = applyEditorCommand(document, {
    type: 'track.insert',
    track: { id, type: desired.type, role: desired.role, name: desired.role === 'broll' ? 'Visual media' : desired.role === 'narration' ? 'Narration' : desired.role.toUpperCase(), syncLocked: desired.role !== 'music' },
  });
  if (!inserted.ok) return fail(inserted.error.message, inserted.error);
  return { document: inserted.document, track: inserted.document.timeline.tracks.find((track) => track.id === id)!, receipts: [inserted.receipt] };
}

function placementFor(document: EditorDocumentV2, asset: EditorMediaAsset, item: Input, used: Set<string>): TimelineClipPlacement | AgentTimelineOutcome {
  const sourceInSec = Math.max(0, sec(item.sourceInSec));
  const explicitSourceOutSec = Number(item.sourceOutSec);
  const explicitDurationSec = Number(item.durationSec);
  const inferredDuration = Number.isFinite(explicitSourceOutSec) && explicitSourceOutSec > sourceInSec
    ? explicitSourceOutSec - sourceInSec
    : asset.kind === 'image'
      ? 5
      : asset.metadata.durationSec != null
        ? asset.metadata.durationSec - sourceInSec
        : 5;
  const remaining = asset.kind !== 'image' && asset.metadata.durationSec != null ? asset.metadata.durationSec - sourceInSec : Number.POSITIVE_INFINITY;
  const audioRate = asset.kind === 'audio' ? Math.max(0.5, sec(item.speed, 1)) : 1;
  const requestedDuration = Number.isFinite(explicitDurationSec) ? explicitDurationSec : Math.min(Math.max(0.2, inferredDuration), remaining) / audioRate;
  if (requestedDuration <= 0) return fail('durationSec must be positive');
  const durationFrames = positiveDurationFrames(requestedDuration, document.canvas.fps);
  const id = uniqueId(string(item.id) ?? `clip_${asset.id}`, used);
  used.add(id);
  const common = {
    id,
    offsetFrames: 0,
    durationFrames,
    enabled: item.enabled !== false,
    ...(string(item.linkGroupId) ? { linkGroupId: string(item.linkGroupId) } : {}),
  };
  if (asset.kind === 'audio') {
    const role = string(item.role) ?? 'narration';
    const requestedVolumeDb = typeof item.volumeDb === 'number' ? item.volumeDb : undefined;
    const initialVolumeDb = requestedVolumeDb ?? (role === 'narration' ? 4 : role === 'music' ? -24 : undefined);
    const sourceOutSec = sec(item.sourceOutSec, Math.min(sourceInSec + remaining, sourceInSec + requestedDuration * audioRate));
    const fades = role === 'music' ? musicPlacementFades(timelineFramesToSeconds(durationFrames, document.canvas.fps)) : null;
    const fadeInSec = typeof item.fadeInSec === 'number' ? item.fadeInSec : fades?.fadeInSec;
    const fadeOutSec = typeof item.fadeOutSec === 'number' ? item.fadeOutSec : fades?.fadeOutSec;
    const clip: TimelineClipPlacement = {
      ...common,
      kind: 'audio',
      assetId: asset.id,
      sourceInSec,
      sourceOutSec,
      properties: {
        ...(initialVolumeDb != null ? { volumeDb: initialVolumeDb } : {}),
        ...(fadeInSec != null ? { fadeInSec } : {}),
        ...(fadeOutSec != null ? { fadeOutSec } : {}),
        ...(typeof item.speed === 'number' ? { speed: item.speed } : {}),
        ...(typeof item.muted === 'boolean' ? { muted: item.muted } : {}),
      },
      anchor: { type: 'timeline' },
    } as AudioTimelineClip & { offsetFrames: number };
    return clip;
  }
  const wantsPrimary = string(item.role) === 'primary'
    || string(item.trackId) === document.semantics.primaryNarrativeTrackId;
  if (wantsPrimary && asset.kind !== 'video') {
    return fail('The primary narrative lane accepts video assets only; place images on a visual overlay lane.');
  }
  const box = item.box === undefined ? undefined : mediaBox(item.box);
  if (item.box !== undefined && !box) return fail('visual media box must be a positive normalized rect inside the canvas');
  const anchorX = item.anchorX === undefined ? undefined : unit(item.anchorX);
  const anchorY = item.anchorY === undefined ? undefined : unit(item.anchorY);
  const opacity = item.opacity === undefined ? undefined : unit(item.opacity);
  if (item.anchorX !== undefined && anchorX === undefined) return fail('anchorX must be within 0..1');
  if (item.anchorY !== undefined && anchorY === undefined) return fail('anchorY must be within 0..1');
  if (item.opacity !== undefined && opacity === undefined) return fail('opacity must be within 0..1');
  const source = asset.metadata.width && asset.metadata.height ? { width: asset.metadata.width, height: asset.metadata.height } : document.canvas;
  const placed = (fit: 'contain' | 'cover') => fittedPlacement(source, document.canvas, {
    fit,
    ...(box ? { area: box } : {}),
    ...(anchorX != null ? { anchorX } : {}),
    ...(anchorY != null ? { anchorY } : {}),
  });
  if (wantsPrimary) {
    const sourceOutSec = sec(item.sourceOutSec, sourceInSec + requestedDuration);
    const sourceDurationSec = sourceOutSec - sourceInSec;
    if (!(sourceDurationSec > 0)) return fail('primary video sourceOutSec must be after sourceInSec');
    if (typeof item.speed === 'number' && Math.abs(item.speed - 1) > 1e-6) {
      return fail('Primary clips are placed at natural speed. Remove speed and make durationSec match the selected source range; use set_video_speed only for an intentional creative retime, never to fill narration time.');
    }
    const naturalDurationFrames = positiveDurationFrames(sourceDurationSec, document.canvas.fps);
    if (Number.isFinite(explicitDurationSec) && Math.abs(durationFrames - naturalDurationFrames) > 2) {
      return fail(`Primary clip durationSec must match its ${sourceDurationSec.toFixed(3)}s source range at natural speed. Add another usable source interval or revise narration instead of stretching footage.`);
    }
    return {
      ...common,
      durationFrames: naturalDurationFrames,
      kind: 'narrative',
      assetId: asset.id,
      sourceInSec,
      sourceOutSec,
      ...placed('cover'),
      properties: {
        ...(typeof item.volumeDb === 'number' ? { volumeDb: item.volumeDb } : {}),
        ...(typeof item.muted === 'boolean' ? { audioMuted: item.muted } : {}),
        ...(typeof item.fadeInSec === 'number' ? { audioFadeInSec: item.fadeInSec } : {}),
        ...(typeof item.fadeOutSec === 'number' ? { audioFadeOutSec: item.fadeOutSec } : {}),
      },
    } as NarrativeTimelineClip & { offsetFrames: number };
  }
  const hasFades = typeof item.fadeInSec === 'number' || typeof item.fadeOutSec === 'number';
  if (hasFades && asset.kind !== 'video') {
    return fail(`fades are audio fades; ${asset.id} is an image and has no sound. Animate an image's entrance with set_keyframes opacity.`);
  }
  return {
    ...common,
    kind: 'media',
    assetId: asset.id,
    sourceInSec,
    sourceOutSec: sec(item.sourceOutSec, sourceInSec + requestedDuration),
    ...placed(item.fit === 'contain' ? 'contain' : 'cover'),
    ...(opacity != null ? { opacity } : {}),
    ...(asset.kind === 'video'
      ? {
          video: {
            audioMuted: typeof item.muted === 'boolean' ? item.muted : true,
            ...(typeof item.fadeInSec === 'number' ? { audioFadeInSec: item.fadeInSec } : {}),
            ...(typeof item.fadeOutSec === 'number' ? { audioFadeOutSec: item.fadeOutSec } : {}),
          },
        }
      : {}),
  } as MediaTimelineClip & { offsetFrames: number };
}

export type VisualTimelineResizeEdge = 'left' | 'right';

function resizedMediaKeyframes(
  clip: MediaTimelineClip,
  newStartFrame: number,
  newDurationFrames: number,
): MediaTimelineClip['keyframes'] {
  if (!clip.keyframes) return undefined;
  const shift = clip.startFrame - newStartFrame;
  const opacity = clip.keyframes.opacity
    ?.map((value) => ({ ...value, frame: value.frame + shift }))
    .filter((value) => value.frame >= 0 && value.frame <= newDurationFrames);
  const placement = placementKeysInSpan(clip, -shift, newDurationFrames - shift);
  const follow = clip.keyframes.follow;
  return {
    ...(placement?.length ? { placement } : {}),
    ...(opacity?.length ? { opacity } : {}),
    ...(follow ? { follow } : {}),
  };
}

export function resizeVisualTimelineClip(
  document: EditorDocumentV2,
  clipId: string,
  edge: VisualTimelineResizeEdge,
  atSec: number,
): AgentTimelineOutcome {
  if (!Number.isFinite(atSec)) return fail('visual clip resize time must be finite');
  const found = locatedClip(document, clipId);
  if (!found || found.track.type === 'audio' || found.clip.kind !== 'media') {
    return fail(`visual media clip not found: ${clipId}`);
  }
  if (found.track.locked) return fail(`track is locked: ${found.track.id}`);
  const asset = document.assets[found.clip.assetId];
  if (!asset || (asset.kind !== 'image' && asset.kind !== 'video')) return fail(`visual asset not found: ${found.clip.assetId}`);

  const fps = document.canvas.fps;
  const minFrames = positiveDurationFrames(0.2, fps);
  const oldStartFrame = found.clip.startFrame;
  const oldEndFrame = oldStartFrame + found.clip.durationFrames;
  const siblings = found.track.clips
    .filter((clip) => clip.id !== clipId)
    .sort((left, right) => left.startFrame - right.startFrame || left.id.localeCompare(right.id));
  const previousEndFrame = siblings
    .filter((clip) => clip.startFrame + clip.durationFrames <= oldStartFrame)
    .reduce((end, clip) => Math.max(end, clip.startFrame + clip.durationFrames), 0);
  const nextStartFrame = siblings
    .filter((clip) => clip.startFrame >= oldEndFrame)
    .reduce((start, clip) => Math.min(start, clip.startFrame), Number.POSITIVE_INFINITY);
  const requestedFrame = secondsToTimelineFrames(Math.max(0, atSec), fps);
  const sourceRate = asset.kind === 'video'
    ? (found.clip.sourceOutSec - found.clip.sourceInSec) / timelineFramesToSeconds(found.clip.durationFrames, fps)
    : 0;

  let newStartFrame = oldStartFrame;
  let newEndFrame = oldEndFrame;
  let sourceInSec = found.clip.sourceInSec;
  let sourceOutSec = found.clip.sourceOutSec;
  if (edge === 'left') {
    const sourceFloorFrame = asset.kind === 'video' && sourceRate > 0
      ? oldStartFrame - secondsToTimelineFrames(sourceInSec / sourceRate, fps)
      : 0;
    newStartFrame = Math.max(previousEndFrame, sourceFloorFrame, Math.min(requestedFrame, oldEndFrame - minFrames));
    if (asset.kind === 'video' && sourceRate > 0) {
      sourceInSec = Math.max(0, sourceInSec + frameDeltaSec(newStartFrame - oldStartFrame, fps) * sourceRate);
    }
  } else {
    const sourceCeilingFrame = asset.kind === 'video' && sourceRate > 0 && asset.metadata.durationSec != null
      ? oldEndFrame + secondsToTimelineFrames(Math.max(0, asset.metadata.durationSec - sourceOutSec) / sourceRate, fps)
      : Number.POSITIVE_INFINITY;
    newEndFrame = Math.min(nextStartFrame, sourceCeilingFrame, Math.max(requestedFrame, oldStartFrame + minFrames));
    if (asset.kind === 'video' && sourceRate > 0) {
      sourceOutSec += frameDeltaSec(newEndFrame - oldEndFrame, fps) * sourceRate;
      if (asset.metadata.durationSec != null) sourceOutSec = Math.min(asset.metadata.durationSec, sourceOutSec);
    }
  }
  const newDurationFrames = newEndFrame - newStartFrame;
  if (newStartFrame === oldStartFrame && newDurationFrames === found.clip.durationFrames) {
    return mutation(document, 'Visual clip duration unchanged', [], {
      clipId, startSec: timelineFramesToSeconds(oldStartFrame, fps), endSec: timelineFramesToSeconds(oldEndFrame, fps),
    });
  }

  const resized: MediaTimelineClip = {
    ...found.clip,
    startFrame: newStartFrame,
    durationFrames: newDurationFrames,
    sourceInSec,
    sourceOutSec,
    keyframes: resizedMediaKeyframes(found.clip, newStartFrame, newDurationFrames),
  };
  const tracks = document.timeline.tracks.map((track) => track.id === found.track.id
    ? { ...track, clips: track.clips.map((clip) => clip.id === clipId ? resized : clip).sort((left, right) => left.startFrame - right.startFrame || left.id.localeCompare(right.id)) }
    : track);
  const next = { ...document, timeline: { ...document.timeline, tracks } };
  return mutation(next, `Resized visual clip to ${timelineFramesToSeconds(newDurationFrames, fps)}s`, [], {
    clipId,
    startSec: timelineFramesToSeconds(newStartFrame, fps),
    endSec: timelineFramesToSeconds(newEndFrame, fps),
    durationSec: timelineFramesToSeconds(newDurationFrames, fps),
    sourceInSec,
    sourceOutSec,
  });
}

export function resizeNarrativeTimelineClip(
  document: EditorDocumentV2,
  clipId: string,
  edge: VisualTimelineResizeEdge,
  atSec: number,
): AgentTimelineOutcome {
  if (!Number.isFinite(atSec)) return fail('narrative clip resize time must be finite');
  const found = locatedClip(document, clipId);
  if (!found || found.clip.kind !== 'narrative' || found.track.id !== document.semantics.primaryNarrativeTrackId) {
    return fail(`primary narrative clip not found: ${clipId}`);
  }
  if (found.track.locked) return fail(`track is locked: ${found.track.id}`);
  const asset = document.assets[found.clip.assetId];
  if (!asset || asset.kind !== 'video') return fail(`narrative video asset not found: ${found.clip.assetId}`);

  const fps = document.canvas.fps;
  const minFrames = positiveDurationFrames(0.2, fps);
  const oldStartFrame = found.clip.startFrame;
  const oldEndFrame = oldStartFrame + found.clip.durationFrames;
  const siblings = found.track.clips
    .filter((clip): clip is NarrativeTimelineClip => clip.id !== clipId && clip.kind === 'narrative')
    .sort((left, right) => left.startFrame - right.startFrame || left.id.localeCompare(right.id));
  const previousEndFrame = siblings
    .filter((clip) => clip.startFrame + clip.durationFrames <= oldStartFrame)
    .reduce((end, clip) => Math.max(end, clip.startFrame + clip.durationFrames), 0);
  const requestedFrame = edge === 'left' ? Math.round(atSec * fps) : secondsToTimelineFrames(Math.max(0, atSec), fps);
  const sourceRate = (found.clip.sourceOutSec - found.clip.sourceInSec)
    / timelineFramesToSeconds(found.clip.durationFrames, fps);

  let newStartFrame = oldStartFrame;
  let newEndFrame = oldEndFrame;
  let sourceInSec = found.clip.sourceInSec;
  let sourceOutSec = found.clip.sourceOutSec;
  let rippleHeadExtension = false;
  if (edge === 'left') {
    const sourceFloorFrame = sourceRate > 0
      ? oldStartFrame - secondsToTimelineFrames(sourceInSec / sourceRate, fps)
      : oldStartFrame;
    rippleHeadExtension = requestedFrame < oldStartFrame && previousEndFrame === oldStartFrame;
    if (rippleHeadExtension) {
      const requestedSourceEdgeFrame = Math.max(sourceFloorFrame, requestedFrame);
      newEndFrame = oldEndFrame + oldStartFrame - requestedSourceEdgeFrame;
      if (sourceRate > 0) {
        sourceInSec = Math.max(0, sourceInSec + frameDeltaSec(requestedSourceEdgeFrame - oldStartFrame, fps) * sourceRate);
      }
    } else {
      newStartFrame = Math.max(previousEndFrame, sourceFloorFrame, Math.min(requestedFrame, oldEndFrame - minFrames));
      if (sourceRate > 0) {
        sourceInSec = Math.max(0, sourceInSec + frameDeltaSec(newStartFrame - oldStartFrame, fps) * sourceRate);
      }
    }
  } else {
    const sourceCeilingFrame = sourceRate > 0 && asset.metadata.durationSec != null
      ? oldEndFrame + secondsToTimelineFrames(Math.max(0, asset.metadata.durationSec - sourceOutSec) / sourceRate, fps)
      : Number.POSITIVE_INFINITY;
    newEndFrame = Math.min(sourceCeilingFrame, Math.max(requestedFrame, oldStartFrame + minFrames));
    if (sourceRate > 0) {
      sourceOutSec += frameDeltaSec(newEndFrame - oldEndFrame, fps) * sourceRate;
      if (asset.metadata.durationSec != null) sourceOutSec = Math.min(asset.metadata.durationSec, sourceOutSec);
    }
  }
  const newDurationFrames = newEndFrame - newStartFrame;
  if (newStartFrame === oldStartFrame && newDurationFrames === found.clip.durationFrames) {
    return mutation(document, 'Narrative clip duration unchanged', [], {
      clipId, startSec: timelineFramesToSeconds(oldStartFrame, fps), endSec: timelineFramesToSeconds(oldEndFrame, fps),
    });
  }

  let baseDocument = document;
  const receipts: EditorCommandReceipt[] = [];
  if (edge === 'right' || rippleHeadExtension) {
    const retimed = rippleHeadExtension
      ? retimeEditorClip(document, {
          trackId: found.track.id,
          clipId,
          durationFrames: newDurationFrames,
          ripple: true,
          rippleFromFrame: oldStartFrame,
        })
      : applyEditorCommand(document, {
          type: 'clip.retime',
          trackId: found.track.id,
          clipId,
          durationFrames: newDurationFrames,
          ripple: true,
        });
    if (!retimed.ok) return fail(retimed.error.message, retimed.error);
    baseDocument = retimed.document;
    receipts.push(retimed.receipt);
  }
  const baseFound = locatedClip(baseDocument, clipId);
  if (!baseFound || baseFound.clip.kind !== 'narrative') return fail(`primary narrative clip not found after resize: ${clipId}`);
  const resized: NarrativeTimelineClip = {
    ...baseFound.clip,
    startFrame: newStartFrame,
    durationFrames: newDurationFrames,
    sourceInSec,
    sourceOutSec,
    ...(edge === 'left'
      ? { properties: (() => {
          const { transIn: _removed, ...properties } = found.clip.properties;
          return properties;
        })() }
      : {}),
  };
  const tracks = baseDocument.timeline.tracks.map((track) => track.id === found.track.id
    ? {
        ...track,
        clips: track.clips.map((clip) => {
          if (clip.id === clipId) return resized;
          if (edge !== 'right' || clip.kind !== 'narrative' || clip.properties.transIn?.prevId !== clipId) return clip;
          const { transIn: _removed, ...properties } = clip.properties;
          return { ...clip, properties };
        }).sort((left, right) => left.startFrame - right.startFrame || left.id.localeCompare(right.id)),
      }
    : track);
  const next = { ...baseDocument, timeline: { ...baseDocument.timeline, tracks } };
  return mutation(next, `Resized narrative clip to ${timelineFramesToSeconds(newDurationFrames, fps)}s`, receipts, {
    clipId,
    startSec: timelineFramesToSeconds(newStartFrame, fps),
    endSec: timelineFramesToSeconds(newEndFrame, fps),
    durationSec: timelineFramesToSeconds(newDurationFrames, fps),
    sourceInSec,
    sourceOutSec,
  });
}

export function slipNarrativeTimelineClip(
  document: EditorDocumentV2,
  clipId: string,
  sourceDeltaSec: number,
): AgentTimelineOutcome {
  if (!Number.isFinite(sourceDeltaSec)) return fail('slip delta must be finite');
  const found = locatedClip(document, clipId);
  if (!found || found.clip.kind !== 'narrative' || found.track.id !== document.semantics.primaryNarrativeTrackId) {
    return fail(`primary narrative clip not found: ${clipId}`);
  }
  if (found.track.locked) return fail(`track is locked: ${found.track.id}`);
  const asset = document.assets[found.clip.assetId];
  if (!asset || asset.kind !== 'video') return fail(`narrative video asset not found: ${found.clip.assetId}`);

  const span = found.clip.sourceOutSec - found.clip.sourceInSec;
  let delta = Math.max(-found.clip.sourceInSec, sourceDeltaSec);
  if (asset.metadata.durationSec != null) {
    delta = Math.min(delta, Math.max(0, asset.metadata.durationSec - found.clip.sourceOutSec));
  }
  const sourceInSec = Math.max(0, found.clip.sourceInSec + delta);
  const sourceOutSec = sourceInSec + span;
  if (Math.abs(sourceInSec - found.clip.sourceInSec) < 1e-6) {
    return mutation(document, 'Clip source window unchanged', [], {
      clipId, sourceInSec: found.clip.sourceInSec, sourceOutSec: found.clip.sourceOutSec,
    });
  }
  const tracks = document.timeline.tracks.map((track) => track.id === found.track.id
    ? {
        ...track,
        clips: track.clips.map((clip) => (clip.id === clipId
          ? { ...clip, sourceInSec, sourceOutSec }
          : clip)),
      }
    : track);
  const next = { ...document, timeline: { ...document.timeline, tracks } };
  return mutation(next, `Slipped clip source window to ${Math.round(sourceInSec * 10) / 10}s`, [], {
    clipId,
    sourceInSec,
    sourceOutSec,
  });
}

function boundedEditDistance(left: string, right: string, cap: number): number {
  if (Math.abs(left.length - right.length) > cap) return cap + 1;
  let previous = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i += 1) {
    const current = [i];
    let rowMin = i;
    for (let j = 1; j <= right.length; j += 1) {
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      current[j] = Math.min(previous[j]! + 1, current[j - 1]! + 1, previous[j - 1]! + cost);
      if (current[j]! < rowMin) rowMin = current[j]!;
    }
    if (rowMin > cap) return cap + 1;
    previous = current;
  }
  return previous[right.length]!;
}

function closestAssetId(assets: EditorDocumentV2['assets'], requested: string): string | null {
  const needle = requested.replace(/^local:/, '');
  let best: string | null = null;
  let bestDistance = 7;
  for (const id of Object.keys(assets)) {
    const distance = boundedEditDistance(needle, id, 6);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = id;
    }
  }
  if (best) return best;
  let bestPrefix: string | null = null;
  let bestLength = 0;
  let ambiguous = false;
  for (const id of Object.keys(assets)) {
    let length = 0;
    while (length < needle.length && length < id.length && needle[length] === id[length]) length += 1;
    if (length > bestLength) {
      bestPrefix = id;
      bestLength = length;
      ambiguous = false;
    } else if (length === bestLength && bestPrefix && id !== bestPrefix) {
      ambiguous = true;
    }
  }
  return !ambiguous && bestLength >= 'local_'.length + 8 ? bestPrefix : null;
}

function brollBatchOverlaps(document: EditorDocumentV2, items: Input[], input: Input): AgentTimelineOutcome | null {
  const fps = document.canvas.fps;
  type Span = { label: string; assetId: string; start: number; end: number; clipId?: string; trackId?: string };
  const existing: Span[] = document.timeline.tracks
    .filter((track) => track.type === 'visual' && track.role === 'broll')
    .flatMap((track) => track.clips.flatMap((clip) => (
      clip.kind === 'media' && !clip.box && !clip.video?.personMatte && !clip.video?.objectMatte && document.assets[clip.assetId]?.kind === 'video'
        ? [{ label: `${clip.id} on ${track.id}`, assetId: clip.assetId, start: clip.startFrame, end: clip.startFrame + clip.durationFrames, clipId: clip.id, trackId: track.id }]
        : []
    )));
  const planned: Span[] = [];
  const conflicts: string[] = [];
  const overlaps: Array<{ clipId: string; trackId: string; assetId: string; frames: [number, number] }> = [];
  for (const [index, raw] of items.entries()) {
    const item = (raw ?? {}) as Input;
    const asset = string(item.assetId) ? document.assets[string(item.assetId)!] : undefined;
    if (!asset || asset.kind !== 'video' || item.box !== undefined || string(item.trackId)) continue;
    const role = string(item.role);
    if (role === 'primary' || role === 'narration' || role === 'music' || role === 'sfx') continue;
    const hasExplicitStart = item.startSec != null || input.atSec != null;
    if (!hasExplicitStart) continue;
    const sourceInSec = Math.max(0, sec(item.sourceInSec));
    const sourceOutSec = Number(item.sourceOutSec);
    const durationSec = Number.isFinite(Number(item.durationSec))
      ? Number(item.durationSec)
      : Number.isFinite(sourceOutSec) && sourceOutSec > sourceInSec
        ? sourceOutSec - sourceInSec
        : asset.metadata.durationSec != null ? asset.metadata.durationSec - sourceInSec : 5;
    const start = secondsToTimelineFrames(Math.max(0, sec(item.startSec, sec(input.atSec))), fps);
    const end = start + positiveDurationFrames(durationSec, fps);
    const hit = [...existing, ...planned].find((span) => span.start < end && span.end > start);
    if (hit) {
      conflicts.push(`clips[${index}] ${asset.id} at frames ${start}–${end} overlaps ${hit.label} (frames ${hit.start}–${hit.end})`);
      if (hit.clipId && hit.trackId) overlaps.push({ clipId: hit.clipId, trackId: hit.trackId, assetId: hit.assetId, frames: [hit.start, hit.end] });
    }
    planned.push({ label: `clips[${index}] (${string(item.id) ?? `clip_${asset.id}`}, ${asset.id})`, assetId: asset.id, start, end });
  }
  if (!conflicts.length) return null;
  const outputEnd = document.timeline.tracks.reduce((end, track) => track.clips.reduce((inner, clip) => Math.max(inner, clip.startFrame + clip.durationFrames), end), 0);
  const occupied = [...existing].sort((left, right) => left.start - right.start);
  const gaps: string[] = [];
  let cursor = 0;
  for (const span of occupied) {
    if (span.start > cursor) gaps.push(`${cursor}–${span.start}`);
    cursor = Math.max(cursor, span.end);
  }
  if (outputEnd > cursor) gaps.push(`${cursor}–${outputEnd}`);
  const lane = overlaps[0]?.trackId ?? 'track_broll';
  return fail(
    `Nothing was placed: ${conflicts.length} full-frame B-roll overlap${conflicts.length === 1 ? '' : 's'} in this batch. ${conflicts.join('; ')}. Full-frame B-roll never stacks. Free B-roll frames right now: ${gaps.length ? gaps.join(', ') : 'none'}. Fix every row and send the batch again, remove or move the existing clip first, or pass trackId: '${lane}' on a row to overwrite that lane deliberately.`,
    { reason: 'broll_overlap', overlaps, conflicts, freeGaps: gaps },
  );
}

export function placeClips(document: EditorDocumentV2, input: Input, mode: 'overwrite' | 'ripple'): AgentTimelineOutcome {
  document = normalizePeerNarrativeSources(document);
  const items = Array.isArray(input.clips) ? input.clips : [];
  if (!items.length) return fail('clips is required');
  const hadVideoPlacement = document.timeline.tracks.some((track) => track.clips.some((clip) => {
    if (clip.kind !== 'narrative' && clip.kind !== 'media') return false;
    return document.assets[clip.assetId]?.kind === 'video';
  }));
  const used = new Set(document.timeline.tracks.flatMap((track) => track.clips.map((clip) => clip.id)));
  if (mode === 'overwrite') {
    const conflicts = brollBatchOverlaps(document, items as Input[], input);
    if (conflicts) return conflicts;
  }
  let next = document;
  const receipts: EditorCommandReceipt[] = [];
  const created: string[] = [];
  for (const [index, raw] of items.entries()) {
    const item = (raw ?? {}) as Input;
    const assetId = string(item.assetId);
    const asset = assetId ? next.assets[assetId] : undefined;
    if (!asset) {
      const suggestion = assetId ? closestAssetId(next.assets, assetId) : null;
      return fail(`clips[${index}] asset not found: ${assetId ?? ''}.${suggestion ? ` Closest registered id: ${suggestion}.` : ''} Copy ids exactly from receipts; never retype them.`);
    }
    const placement = placementFor(next, asset, item, used);
    if ('ok' in placement) return placement;
    const hasExplicitStart = item.startSec != null || input.atSec != null;
    let atFrame: number;
    if (hasExplicitStart) {
      atFrame = secondsToTimelineFrames(Math.max(0, sec(item.startSec, sec(input.atSec))), next.canvas.fps);
    } else {
      const requestedTrack = string(item.trackId)
        ? next.timeline.tracks.find((track) => track.id === string(item.trackId))
        : undefined;
      const desired = expectedTrack(asset, string(item.role));
      const laneTracks = requestedTrack
        ? [requestedTrack]
        : next.timeline.tracks.filter((track) => track.type === desired.type && track.role === desired.role);
      atFrame = laneTracks
        .flatMap((track) => track.clips.map((clip) => clip.startFrame + clip.durationFrames))
        .reduce((latest, end) => Math.max(latest, end), 0);
    }
    const ensured = ensureTrack(
      next,
      asset,
      item,
      mode === 'overwrite'
        ? { startFrame: atFrame, durationFrames: placement.durationFrames }
        : undefined,
    );
    if ('ok' in ensured) return ensured;
    next = ensured.document;
    receipts.push(...ensured.receipts);
    const inserted = applyEditorCommand(next, {
      type: 'clips.insert',
      trackId: ensured.track.id,
      atFrame,
      clips: [placement],
      mode,
      includeLinked: input.includeLinked !== false,
      ...(string(item.sceneId) ? { sceneId: string(item.sceneId) } : {}),
    });
    if (!inserted.ok) {
      const ofRow = inserted.error.code !== 'invalid-document' && inserted.error.path?.startsWith('timeline.');
      return fail(ofRow ? `clips[${index}] (${string(item.id) ?? placement.id}): ${inserted.error.message}` : inserted.error.message, inserted.error);
    }
    next = inserted.document;
    receipts.push(inserted.receipt);
    created.push(placement.id);
  }
  if (!hadVideoPlacement && !document.canvas.configured) {
    const sourceCanvas = canvasSizeFollowingFirstVideo(next);
    if (sourceCanvas) {
      next = {
        ...next,
        canvas: {
          ...next.canvas,
          ...sourceCanvas,
          configured: true,
        },
      };
    }
  }
  const audibleNarration = next.timeline.tracks.flatMap((track) => (
    track.role !== 'narration' || track.muted
      ? []
      : track.clips.flatMap((clip) => (
          clip.kind === 'audio' && clip.enabled && !clip.properties.muted
            ? [{ trackId: track.id, clip }]
            : []
        ))
  ));
  for (let index = 0; index < audibleNarration.length; index += 1) {
    const left = audibleNarration[index]!;
    const leftEnd = left.clip.startFrame + left.clip.durationFrames;
    const conflict = audibleNarration.slice(index + 1).find((right) => (
      right.trackId !== left.trackId
      && right.clip.startFrame < leftEnd
      && right.clip.startFrame + right.clip.durationFrames > left.clip.startFrame
    ));
    if (conflict) {
      return fail(
        'Narration clips cannot overlap in one output. Replace or remove the current narration. If the user requested another finished version, create and switch to its independent output before placing that output\'s narration.',
        { clipIds: [left.clip.id, conflict.clip.id], trackIds: [left.trackId, conflict.trackId] },
      );
    }
  }
  const explicitLevelClipIds = new Set(items.flatMap((item) => (typeof item.volumeDb === 'number' && string(item.id) ? [string(item.id)!] : [])));
  const autoMix: { clipId: string; fromDb: number; toDb: number }[] = [];
  const hasNarration = next.timeline.tracks.some((track) => track.role === 'narration' && track.clips.some((clip) => clip.kind === 'audio' && clip.enabled));
  if (hasNarration) {
    const musicUpdates = next.timeline.tracks
      .filter((track) => track.role === 'music')
      .flatMap((track) => track.clips.flatMap((clip) => {
        if (clip.kind !== 'audio' || explicitLevelClipIds.has(clip.id)) return [];
        const fromDb = clip.properties.volumeDb ?? AUDIO_DEFAULT_DB;
        if (fromDb <= -24) return [];
        autoMix.push({ clipId: clip.id, fromDb, toDb: -24 });
        return [{ clipId: clip.id, patch: { volumeDb: -24 } }];
      }));
    if (musicUpdates.length) {
      const mixed = applyAudioDocumentEdits({ document: next, updates: musicUpdates });
      if (!mixed.ok) return fail(mixed.error.message, mixed.error);
      next = mixed.document;
      receipts.push(...mixed.receipts);
    }
  }
  const activePlacements = created.flatMap((clipId) => {
    const found = locatedClip(next, clipId);
    if (!found) return [];
    return [{
      clipId,
      trackId: found.track.id,
      ...('assetId' in found.clip ? { assetId: found.clip.assetId } : {}),
      startSec: timelineFramesToSeconds(found.clip.startFrame, next.canvas.fps),
      endSec: timelineFramesToSeconds(found.clip.startFrame + found.clip.durationFrames, next.canvas.fps),
      durationSec: timelineFramesToSeconds(found.clip.durationFrames, next.canvas.fps),
      ...((found.clip.kind === 'media' || found.clip.kind === 'narrative' || found.clip.kind === 'audio')
        ? { sourceInSec: found.clip.sourceInSec, sourceOutSec: found.clip.sourceOutSec }
        : {}),
    }];
  });
  const overwrittenClipIds = [...new Set(receipts.flatMap((receipt) => receipt.removedClipIds))];
  const pictureEndFrame = Math.max(0, ...next.timeline.tracks.flatMap((track) => track.type === 'audio' ? [] : track.clips
    .filter((clip) => (clip.kind === 'narrative' || clip.kind === 'media') && clip.enabled)
    .map((clip) => clip.startFrame + clip.durationFrames)));
  const pastPictureEnd = created.flatMap((clipId) => {
    const found = locatedClip(next, clipId);
    if (!found || found.clip.kind !== 'audio' || !pictureEndFrame) return [];
    const byFrames = found.clip.startFrame + found.clip.durationFrames - pictureEndFrame;
    return byFrames > 0 ? [{ clipId, byFrames }] : [];
  });
  const notes = [
    ...(autoMix.length ? [`music ducked to -24 dB under narration: ${autoMix.map((entry) => `${entry.clipId} (was ${entry.fromDb})`).join(', ')}; set volumeDb explicitly to override`] : []),
    ...pastPictureEnd.map((entry) => `${entry.clipId} runs ${entry.byFrames} frames past the last picture clip`),
  ];
  return mutation(
    next,
    `${mode === 'ripple' ? 'Inserted' : 'Added'} ${activePlacements.length} clip${activePlacements.length === 1 ? '' : 's'}${overwrittenClipIds.length ? `; replaced ${overwrittenClipIds.length}` : ''}${notes.length ? `. ${notes.join('. ')}` : ''}`,
    receipts,
    {
      ...(autoMix.length ? { autoMix } : {}),
      ...(pastPictureEnd.length ? { pastPictureEnd } : {}),
      clipIds: activePlacements.map((placement) => placement.clipId),
      rowClipIds: created,
      placements: activePlacements,
      ...(overwrittenClipIds.length ? { overwrittenClipIds } : {}),
    },
  );
}

export function setVideoSpeed(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const speed = Number(input.speed);
  if (!Number.isFinite(speed) || speed < 0.25 || speed > 4) return fail('speed must be within 0.25..4');
  const requestedIds = Array.isArray(input.shotIds)
    ? input.shotIds.map(string).filter((id): id is string => !!id)
    : [];
  if (!input.all && !requestedIds.length) return fail('shotIds or all:true is required');

  const videoLocations = document.timeline.tracks.flatMap((track) => track.clips.flatMap((clip) => {
    if ((clip.kind !== 'narrative' && clip.kind !== 'media') || document.assets[clip.assetId]?.kind !== 'video') return [];
    return [{ trackId: track.id, clip }];
  }));
  const ids = input.all ? videoLocations.map(({ clip }) => clip.id) : [...new Set(requestedIds)];
  const targets = ids.map((clipId) => {
    const found = videoLocations.find(({ clip }) => clip.id === clipId);
    return found ? { ...found, originalStartFrame: found.clip.startFrame } : null;
  });
  const missing = ids.filter((_clipId, index) => !targets[index]);
  if (missing.length) return fail(`video clip not found: ${missing.join(', ')}`);
  if (!targets.length) return fail('no video clips found');

  let next = document;
  const receipts: EditorCommandReceipt[] = [];
  for (const target of targets.filter((item): item is NonNullable<typeof item> => !!item)
    .sort((left, right) => left.originalStartFrame - right.originalStartFrame || left.clip.id.localeCompare(right.clip.id))) {
    const found = locatedClip(next, target.clip.id);
    if (!found || (found.clip.kind !== 'narrative' && found.clip.kind !== 'media')) return fail(`video clip not found: ${target.clip.id}`);
    const sourceDurationSec = found.clip.sourceOutSec - found.clip.sourceInSec;
    if (found.clip.kind === 'narrative' && input.ripple === false) {
      const sourceOutSec = Math.round((found.clip.sourceInSec + (found.clip.durationFrames / next.canvas.fps) * speed) * 1000) / 1000;
      const available = next.assets[found.clip.assetId]?.metadata.durationSec;
      if (typeof available === 'number' && sourceOutSec > available + 1e-3) return fail(`${found.clip.id} has ${Math.max(0, available - found.clip.sourceInSec).toFixed(2)}s of source after its in point; at ${speed}x its slot needs ${(sourceOutSec - found.clip.sourceInSec).toFixed(2)}s — ripple it instead, or pick a lower speed`);
      const kept = applyEditorCommand(next, { type: 'clip.patch', trackId: found.track.id, clipId: found.clip.id, patch: { sourceOutSec } });
      if (!kept.ok) return fail(kept.error.message, kept.error);
      next = kept.document;
      receipts.push(kept.receipt);
      continue;
    }
    const retimed = applyEditorCommand(next, {
      type: 'clip.retime',
      trackId: found.track.id,
      clipId: found.clip.id,
      durationFrames: positiveDurationFrames(sourceDurationSec / speed, next.canvas.fps),
      ripple: typeof input.ripple === 'boolean' ? input.ripple : found.clip.kind === 'narrative',
    });
    if (!retimed.ok) return fail(retimed.error.message, retimed.error);
    next = retimed.document;
    receipts.push(retimed.receipt);
  }

  if (next.semantics.managedCaptionTrackId) {
    const relayed = applyEditorCommand(next, { type: 'captions.relay' });
    if (!relayed.ok) return fail(relayed.error.message, relayed.error);
    next = relayed.document;
    receipts.push(relayed.receipt);
  }
  return mutation(next, `Set ${targets.length} video clip${targets.length === 1 ? '' : 's'} to ${speed}x`, receipts, {
    clipIds: targets.map((target) => target!.clip.id),
    speed,
  });
}

export function setClipPatches(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const items = Array.isArray(input.items) ? input.items : [];
  if (!items.length) return fail('items is required');
  let next = document;
  const receipts: EditorCommandReceipt[] = [];
  let visualSourceChanged = false;
  for (const [index, raw] of items.entries()) {
    const item = (raw ?? {}) as Input;
    const clipId = string(item.clipId);
    let found = clipId ? locatedClip(next, clipId) : undefined;
    if (!found) return fail(`items[${index}] clip not found`);
    if (typeof item.startSec === 'number') {
      const moved = applyEditorCommand(next, { type: 'clip.move', trackId: found.track.id, clipId: found.clip.id, startFrame: secondsToTimelineFrames(Math.max(0, item.startSec), next.canvas.fps), includeLinked: false });
      if (!moved.ok) return fail(moved.error.message, moved.error);
      next = moved.document;
      receipts.push(moved.receipt);
      found = locatedClip(next, clipId!);
    }
    if (!found) return fail(`items[${index}] clip not found after move`);
    const visualAsset = (found.clip.kind === 'media' || found.clip.kind === 'narrative')
      ? next.assets[found.clip.assetId]
      : undefined;
    const patchesVisualSource = typeof item.sourceInSec === 'number' || typeof item.sourceOutSec === 'number';
    if (patchesVisualSource && visualAsset?.kind === 'video' && (found.clip.kind === 'media' || found.clip.kind === 'narrative')) {
      const sourceInSec = typeof item.sourceInSec === 'number' ? item.sourceInSec : found.clip.sourceInSec;
      const sourceOutSec = typeof item.sourceOutSec === 'number' ? item.sourceOutSec : found.clip.sourceOutSec;
      if (!Number.isFinite(sourceInSec) || !Number.isFinite(sourceOutSec) || sourceInSec < 0 || sourceOutSec <= sourceInSec || (visualAsset.metadata.durationSec != null && sourceOutSec > visualAsset.metadata.durationSec + 0.001)) {
        return fail(`items[${index}] video source range must be positive, ordered, and inside the asset duration`);
      }
      const oldSourceDurationSec = found.clip.sourceOutSec - found.clip.sourceInSec;
      const oldTimelineDurationSec = timelineFramesToSeconds(found.clip.durationFrames, next.canvas.fps);
      const playbackSpeed = oldTimelineDurationSec > 0 ? oldSourceDurationSec / oldTimelineDurationSec : 1;
      const newDurationFrames = positiveDurationFrames((sourceOutSec - sourceInSec) / Math.max(0.01, playbackSpeed), next.canvas.fps);
      const ripple = found.clip.kind === 'narrative';
      const framesPerSourceSec = found.clip.durationFrames / Math.max(1e-6, oldSourceDurationSec);
      const headFrames = ripple ? Math.round((found.clip.sourceInSec - sourceInSec) * framesPerSourceSec) : 0;
      const steps = ripple
        ? [{ durationFrames: newDurationFrames - headFrames }, { durationFrames: newDurationFrames, head: true }]
        : [{ durationFrames: newDurationFrames }];
      for (const step of steps) {
        const current = locatedClip(next, clipId!);
        if (!current) return fail(`items[${index}] clip not found after source-range retime`);
        if (step.durationFrames === current.clip.durationFrames || step.durationFrames <= 0) continue;
        const rippleFromFrame = step.head ? current.clip.startFrame + Math.max(0, current.clip.durationFrames - step.durationFrames) : undefined;
        const retimed = applyEditorCommand(next, {
          type: 'clip.retime',
          trackId: current.track.id,
          clipId: current.clip.id,
          durationFrames: step.durationFrames,
          ripple,
          ...(rippleFromFrame !== undefined ? { rippleFromFrame } : {}),
        });
        if (!retimed.ok) return fail(retimed.error.message, retimed.error);
        next = retimed.document;
        receipts.push(retimed.receipt);
      }
      found = locatedClip(next, clipId!);
      if (!found) return fail(`items[${index}] clip not found after source-range retime`);
      visualSourceChanged = true;
    } else if (patchesVisualSource && found.clip.kind !== 'audio') {
      return fail(`items[${index}] sourceInSec/sourceOutSec require a video or audio clip`);
    }
    if (typeof item.speed === 'number' && visualAsset?.kind === 'video') {
      return fail(`items[${index}] use set_video_speed for video speed changes`);
    }
    const commonPatch: ClipPatch = {
      ...(typeof item.enabled === 'boolean' ? { enabled: item.enabled } : {}),
      ...(patchesVisualSource && visualAsset?.kind === 'video' && typeof item.sourceInSec === 'number' ? { sourceInSec: item.sourceInSec } : {}),
      ...(patchesVisualSource && visualAsset?.kind === 'video' && typeof item.sourceOutSec === 'number' ? { sourceOutSec: item.sourceOutSec } : {}),
    };
    let box: { x: number; y: number; w: number; h: number } | undefined;
    if (item.box !== undefined) {
      box = mediaBox(item.box);
      if (!box) return fail(`items[${index}] box must be a positive normalized rect inside the canvas`);
    }
    const anchors: { anchorX?: number; anchorY?: number } = {};
    for (const axis of ['anchorX', 'anchorY'] as const) {
      if (item[axis] === undefined) continue;
      const value = unit(item[axis]);
      if (value === undefined) return fail(`items[${index}] ${axis} must be within 0..1`);
      anchors[axis] = value;
    }
    const fits = item.fit === 'contain' || item.fit === 'cover' || anchors.anchorX !== undefined || anchors.anchorY !== undefined;
    if (fits && (found.clip.kind === 'media' || found.clip.kind === 'narrative')) {
      const metadata = next.assets[found.clip.assetId]?.metadata;
      const source = metadata?.width && metadata.height ? { width: metadata.width, height: metadata.height } : next.canvas;
      const area = box ?? found.clip.box;
      const fitted = fittedPlacement(source, next.canvas, { fit: item.fit === 'contain' ? 'contain' : 'cover', ...(area ? { area } : {}), ...anchors });
      commonPatch.box = fitted.box ?? { x: 0, y: 0, w: 1, h: 1 };
      commonPatch.crop = fitted.crop ?? null;
    } else if (box) {
      commonPatch.box = box;
    }
    if (item.opacity !== undefined) {
      const value = unit(item.opacity);
      if (value === undefined) return fail(`items[${index}] opacity must be within 0..1`);
      commonPatch.opacity = value;
    }
    if (Object.keys(commonPatch).length) {
      const patched = applyEditorCommand(next, { type: 'clip.patch', trackId: found.track.id, clipId: found.clip.id, patch: commonPatch });
      if (!patched.ok) return fail(patched.error.message, patched.error);
      next = patched.document;
      receipts.push(patched.receipt);
    }
    if (found.clip.kind === 'audio') {
      const audioPatch = {
        ...(typeof item.volumeDb === 'number' ? { volumeDb: item.volumeDb } : {}),
        ...(typeof item.fadeInSec === 'number' ? { fadeInSec: item.fadeInSec } : {}),
        ...(typeof item.fadeOutSec === 'number' ? { fadeOutSec: item.fadeOutSec } : {}),
        ...(typeof item.speed === 'number' ? { speed: item.speed } : {}),
        ...(typeof item.sourceInSec === 'number' ? { inSec: item.sourceInSec } : {}),
        ...(typeof item.sourceOutSec === 'number' ? { outSec: item.sourceOutSec } : {}),
        ...(typeof item.muted === 'boolean' ? { muted: item.muted } : {}),
      };
      if (Object.keys(audioPatch).length) {
        const edited = applyAudioDocumentEdits({ document: next, updates: [{ clipId: found.clip.id, patch: audioPatch }] });
        if (!edited.ok) return fail(edited.error.message, edited.error);
        next = edited.document;
        receipts.push(...edited.receipts);
      }
    }
  }
  if (visualSourceChanged && next.semantics.managedCaptionTrackId) {
    const relayed = applyEditorCommand(next, { type: 'captions.relay' });
    if (!relayed.ok) return fail(relayed.error.message, relayed.error);
    next = relayed.document;
    receipts.push(relayed.receipt);
  }
  return mutation(next, `Updated ${items.length} clip${items.length === 1 ? '' : 's'}`, receipts);
}

function keyRect(value: unknown, inside: boolean): PictureRect | undefined {
  const rect = value as Partial<PictureRect> | null;
  if (!rect || typeof rect !== 'object') return undefined;
  const { x, y, w, h } = rect;
  if (![x, y, w, h].every((n) => typeof n === 'number' && Number.isFinite(n)) || !(w! > 0 && h! > 0)) return undefined;
  if (inside && (x! < -0.0005 || y! < -0.0005 || x! + w! > 1.0005 || y! + h! > 1.0005)) return undefined;
  return { x: x!, y: y!, w: w!, h: h! };
}

function setPlacementKeys(document: EditorDocumentV2, trackId: string, clip: NarrativeTimelineClip | MediaTimelineClip, rows: unknown[]): AgentTimelineOutcome {
  const fps = document.canvas.fps;
  const keys: PlacementKey[] = [];
  for (const [index, raw] of rows.entries()) {
    if (!raw || typeof raw !== 'object') return fail(`keyframes[${index}] must be an object`);
    const row = raw as Input;
    const frame = row.frame !== undefined ? Number(row.frame) : Number(row.atSec) * fps;
    if (!Number.isFinite(frame) || frame < 0) return fail(`keyframes[${index}] needs frame (clip-relative frame) or atSec (clip-relative seconds), not negative`);
    if (frame > clip.durationFrames) return fail(`keyframes[${index}] falls after the clip's end (frame ${clip.durationFrames})`);
    const box = row.box === undefined ? undefined : keyRect(row.box, false);
    if (row.box !== undefined && !box) return fail(`keyframes[${index}].box is {x, y, w, h} in canvas units with positive size`);
    const crop = row.crop === undefined ? undefined : keyRect(row.crop, true);
    if (row.crop !== undefined && !crop) return fail(`keyframes[${index}].crop is {x, y, w, h} of the source picture (0–1) with positive size`);
    if (!box && !crop) return fail(`keyframes[${index}] needs box, crop or both`);
    if (row.ease !== undefined && !PLACEMENT_EASES.includes(row.ease as PlacementEase)) return fail(`keyframes[${index}].ease must be one of ${PLACEMENT_EASES.join(', ')}`);
    keys.push({ frame, ...(box ? { box } : {}), ...(crop ? { crop } : {}), ...(row.ease !== undefined ? { ease: row.ease as PlacementEase } : {}) });
  }
  const placement = normalizePlacementKeys(keys, clip.durationFrames);
  const follow = clip.kind === 'media' && placement.some((key) => key.box) ? clip.keyframes?.follow : undefined;
  const result = applyEditorCommand(document, { type: 'clip.patch', trackId, clipId: clip.id, patch: { placementKeys: placement.length ? placement : null } });
  if (!result.ok) return fail(result.error.message, result.error);
  let next = result.document;
  const receipts = [result.receipt];
  if (follow) {
    const updated = locatedClip(next, clip.id)!.clip as MediaTimelineClip;
    const { follow: _follow, ...rest } = updated.keyframes ?? {};
    const cleared = applyEditorCommand(next, { type: 'clip.patch', trackId, clipId: clip.id, patch: { keyframes: Object.keys(rest).length ? rest : null } });
    if (!cleared.ok) return fail(cleared.error.message, cleared.error);
    next = cleared.document;
    receipts.push(cleared.receipt);
  }
  return mutation(next, `${placement.length ? 'Set' : 'Cleared'} placement keyframes on clip ${clip.id}`, receipts, { clipId: clip.id, property: 'placement', keyframeCount: placement.length, ...(follow ? { note: 'The follow was removed: the keys now move the box.' } : {}) });
}

function setKeyframes(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const clipId = string(input.clipId);
  const property = string(input.property);
  const found = clipId ? locatedClip(document, clipId) : undefined;
  if (property === 'box') return fail('property box is now placement: keys {frame or atSec, box {x,y,w,h}, crop?, ease?}');
  if (property === 'placement') {
    if (!found || (found.clip.kind !== 'media' && found.clip.kind !== 'narrative')) return fail('clipId must identify a video or image clip');
    if (!Array.isArray(input.keyframes)) return fail('keyframes is required');
    return setPlacementKeys(document, found.track.id, found.clip, input.keyframes);
  }
  if (!found || found.clip.kind !== 'media') return fail('clipId must identify a visual media clip');
  if (property === 'follow') return setFollow(document, found.track.id, found.clip, input.follow);
  if (property !== 'opacity') return fail('property must be placement, opacity or follow');
  if (!Array.isArray(input.keyframes)) return fail('keyframes is required');
  const fps = document.canvas.fps;
  const rowsByFrame = new Map<number, { frame: number; value: number }>();
  for (const [index, raw] of input.keyframes.entries()) {
    if (!raw || typeof raw !== 'object') return fail(`keyframes[${index}] must be an object`);
    const row = raw as Input;
    const frame = row.frame !== undefined ? Number(row.frame) : secondsToTimelineFrames(Number(row.atSec), fps);
    if (!Number.isInteger(frame) || frame < 0) return fail(`keyframes[${index}] needs frame (a clip-relative whole frame) or atSec (clip-relative seconds), not negative`);
    if (frame > found.clip.durationFrames) return fail(`keyframes[${index}] falls after the clip duration`);
    const value = unit(row.value);
    if (value === undefined) return fail(`keyframes[${index}].value must be within 0..1`);
    rowsByFrame.set(frame, { frame, value });
  }
  const current = found.clip.keyframes ?? {};
  const ordered = [...rowsByFrame.values()].sort((left, right) => left.frame - right.frame);
  const keyframes = { ...current, opacity: ordered };
  if (!keyframes.opacity.length) delete (keyframes as { opacity?: unknown }).opacity;
  const result = applyEditorCommand(document, {
    type: 'clip.patch', trackId: found.track.id, clipId: found.clip.id,
    patch: { keyframes: Object.keys(keyframes).length ? keyframes : null },
  });
  if (!result.ok) return fail(result.error.message, result.error);
  return mutation(result.document, `${ordered.length ? 'Set' : 'Cleared'} ${property} keyframes on clip ${clipId}`, [result.receipt], { clipId, property, keyframeCount: ordered.length });
}

function setFollow(document: EditorDocumentV2, trackId: string, clip: MediaTimelineClip, raw: unknown): AgentTimelineOutcome {
  const current = clip.keyframes ?? {};
  if (raw === null || raw === undefined) {
    const { follow: _old, ...rest } = current;
    const result = applyEditorCommand(document, { type: 'clip.patch', trackId, clipId: clip.id, patch: { keyframes: rest.placement?.length || rest.opacity?.length ? rest : null } });
    if (!result.ok) return fail(result.error.message, result.error);
    return mutation(result.document, `Cleared follow on clip ${clip.id}`, [result.receipt], { clipId: clip.id, property: 'follow', following: false });
  }
  if (!validFollow(raw)) return fail('follow needs assetId (the footage) and track: [sourceSec, x, y, …] in time order, x and y 0–1 of that footage\'s picture');
  if (!document.assets[raw.assetId]) return fail(`follow.assetId ${raw.assetId} is not an asset of this project`);
  if (!clip.box) return fail('give the clip a box first (set_clip_framing or add_clips box): the follow moves that box, keeping its size');
  const follow: MediaFollow = { assetId: raw.assetId, track: raw.track.map((n) => Math.round(n * 10000) / 10000), ...(raw.point ? { point: raw.point } : {}), ...(raw.offset ? { offset: raw.offset } : {}) };
  const { placement, ...rest } = current;
  const crops = (placement ?? []).flatMap(({ box: _box, ...key }) => (key.crop ? [key] : []));
  const result = applyEditorCommand(document, { type: 'clip.patch', trackId, clipId: clip.id, patch: { keyframes: { ...rest, ...(crops.length ? { placement: crops } : {}), follow } } });
  if (!result.ok) return fail(result.error.message, result.error);
  return mutation(result.document, `Clip ${clip.id} now follows ${follow.point ?? 'a point'} of ${follow.assetId}`, [result.receipt], { clipId: clip.id, property: 'follow', rows: follow.track.length / 3 });
}

export function manageTracks(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const action = string(input.action);
  let result;
  if (action === 'create') {
    const type = input.type === 'visual' || input.type === 'graphics' || input.type === 'audio' || input.type === 'caption' ? input.type : undefined;
    if (!type) return fail('type is required for track creation');
    const id = string(input.trackId) ?? uniqueId(`track_${type}`, new Set(document.timeline.tracks.map((track) => track.id)));
    result = applyEditorCommand(document, { type: 'track.insert', track: {
      id, type, ...(string(input.role) ? { role: string(input.role) as EditorTrackRole } : {}), ...(string(input.name) ? { name: string(input.name) } : {}),
      ...(typeof input.muted === 'boolean' ? { muted: input.muted } : {}), ...(typeof input.hidden === 'boolean' ? { hidden: input.hidden } : {}),
      ...(typeof input.locked === 'boolean' ? { locked: input.locked } : {}), ...(typeof input.syncLocked === 'boolean' ? { syncLocked: input.syncLocked } : {}),
      ...(typeof input.stackOrder === 'number' ? { stackOrder: Math.trunc(input.stackOrder) } : {}),
      keepEmpty: true,
    } });
  } else if (action === 'update') {
    const trackId = string(input.trackId);
    if (!trackId) return fail('trackId is required');
    result = applyEditorCommand(document, { type: 'track.patch', trackId, patch: {
      ...(typeof input.name === 'string' ? { name: input.name } : {}), ...(typeof input.muted === 'boolean' ? { muted: input.muted } : {}),
      ...(typeof input.hidden === 'boolean' ? { hidden: input.hidden } : {}), ...(typeof input.locked === 'boolean' ? { locked: input.locked } : {}),
      ...(typeof input.syncLocked === 'boolean' ? { syncLocked: input.syncLocked } : {}), ...(typeof input.stackOrder === 'number' ? { stackOrder: Math.trunc(input.stackOrder) } : {}),
    } });
  } else if (action === 'move') {
    const trackId = string(input.trackId);
    if (!trackId || !Number.isInteger(input.toIndex)) return fail('trackId and integer toIndex are required');
    result = applyEditorCommand(document, { type: 'track.move', trackId, toIndex: Number(input.toIndex) });
  } else if (action === 'remove') {
    const trackId = string(input.trackId);
    if (!trackId) return fail('trackId is required');
    result = applyEditorCommand(document, { type: 'track.remove', trackId });
  } else return fail('action must be create, update, move, or remove');
  if (!result.ok) return fail(result.error.message, result.error);
  const trackId = action === 'create' ? result.receipt.affectedTrackIds[0] : string(input.trackId);
  return mutation(result.document, `${action === 'create' ? 'Created' : action === 'remove' ? 'Removed' : 'Updated'} track`, [result.receipt], { trackId });
}

export function manageLinks(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const clipIds = Array.isArray(input.clipIds) ? input.clipIds.map(string).filter((id): id is string => !!id) : [];
  const action = string(input.action);
  const result = action === 'link'
    ? applyEditorCommand(document, { type: 'clips.link', clipIds, ...(string(input.groupId) ? { groupId: string(input.groupId) } : {}) })
    : action === 'unlink'
      ? applyEditorCommand(document, { type: 'clips.unlink', clipIds })
      : null;
  if (!result) return fail('action must be link or unlink');
  if (!result.ok) return fail(result.error.message, result.error);
  const groupId = action === 'link' ? locatedClip(result.document, clipIds[0]!)?.clip.linkGroupId : undefined;
  return mutation(result.document, `${action === 'link' ? 'Linked' : 'Unlinked'} ${clipIds.length} clips`, [result.receipt], { clipIds, ...(groupId ? { groupId } : {}) });
}

export function syncClips(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const referenceClipId = string(input.referenceClipId);
  const reference = referenceClipId ? locatedClip(document, referenceClipId) : undefined;
  const targets = Array.isArray(input.targets) ? input.targets : [];
  if (!reference || !targets.length) return fail('referenceClipId and targets are required');
  const referenceMarkerSec = Math.max(0, sec(input.referenceMarkerSec));
  if (referenceMarkerSec > timelineFramesToSeconds(reference.clip.durationFrames, document.canvas.fps)) return fail('referenceMarkerSec falls after the reference clip');
  const referenceMarkerFrame = reference.clip.startFrame + secondsToTimelineFrames(referenceMarkerSec, document.canvas.fps);
  const desired = new Map<string, number>();
  const before = new Map<string, number>([[referenceClipId!, reference.clip.startFrame]]);
  for (const [index, raw] of targets.entries()) {
    const target = (raw ?? {}) as Input;
    const clipId = string(target.clipId);
    const found = clipId ? locatedClip(document, clipId) : undefined;
    if (!found || clipId === referenceClipId) return fail(`targets[${index}] must identify a different clip`);
    before.set(clipId!, found.clip.startFrame);
    const markerSec = Number(target.markerSec);
    if (!Number.isFinite(markerSec) || markerSec < 0 || markerSec > timelineFramesToSeconds(found.clip.durationFrames, document.canvas.fps)) {
      return fail(`targets[${index}].markerSec must be inside the clip`);
    }
    desired.set(clipId!, referenceMarkerFrame - secondsToTimelineFrames(markerSec, document.canvas.fps));
  }
  const shiftFrames = Math.max(0, -Math.min(reference.clip.startFrame, ...desired.values()));
  let next = document;
  const receipts: EditorCommandReceipt[] = [];
  if (shiftFrames) {
    const movedReference = applyEditorCommand(next, {
      type: 'clip.move', trackId: reference.track.id, clipId: reference.clip.id,
      startFrame: reference.clip.startFrame + shiftFrames, includeLinked: false,
    });
    if (!movedReference.ok) return fail(movedReference.error.message, movedReference.error);
    next = movedReference.document;
    receipts.push(movedReference.receipt);
  }
  for (const [clipId, startFrame] of desired) {
    const found = locatedClip(next, clipId)!;
    const moved = applyEditorCommand(next, {
      type: 'clip.move', trackId: found.track.id, clipId, startFrame: startFrame + shiftFrames, includeLinked: false,
    });
    if (!moved.ok) return fail(moved.error.message, moved.error);
    next = moved.document;
    receipts.push(moved.receipt);
  }
  const clipIds = [referenceClipId!, ...desired.keys()];
  if (input.link !== false) {
    const linked = applyEditorCommand(next, { type: 'clips.link', clipIds });
    if (!linked.ok) return fail(linked.error.message, linked.error);
    next = linked.document;
    receipts.push(linked.receipt);
  }
  const moves = [...before].map(([clipId, fromFrame]) => {
    const toFrame = clipId === referenceClipId ? fromFrame + shiftFrames : desired.get(clipId)! + shiftFrames;
    return { clipId, fromFrame, toFrame, byFrames: toFrame - fromFrame };
  });
  return mutation(next, `Synced ${desired.size} clip${desired.size === 1 ? '' : 's'} to ${referenceClipId}`, receipts, {
    referenceClipId, targetClipIds: [...desired.keys()], moves,
  });
}

interface BeatPoint { index: number; sourceSec: number; downbeat?: boolean; beatInBar?: number }

function detectedPoints(detected: DetectedBeats, subdivision: number, sourceDuration: number): BeatPoint[] {
  const downs = new Set(detected.downbeats.map((at) => Math.round(at * 1000)));
  const points: BeatPoint[] = [];
  let inBar = 0;
  detected.beats.forEach((at, i) => {
    const downbeat = downs.has(Math.round(at * 1000));
    inBar = downbeat ? 1 : inBar ? inBar + 1 : 0;
    const next = detected.beats[i + 1];
    const step = next !== undefined ? (next - at) / subdivision : 0;
    for (let k = 0; k < (next !== undefined ? subdivision : 1); k++) {
      const sourceSec = Math.round((at + k * step) * 1000) / 1000;
      if (sourceDuration > 0 && sourceSec > sourceDuration + 1e-6) break;
      points.push({ index: points.length, sourceSec, ...(k === 0 && downbeat ? { downbeat: true } : {}), ...(k === 0 && inBar ? { beatInBar: inBar } : {}) });
    }
  });
  return points;
}

function getBeatGrid(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const clipId = string(input.clipId);
  const found = clipId ? locatedClip(document, clipId) : undefined;
  const assetId = string(input.assetId) ?? (found && 'assetId' in found.clip ? found.clip.assetId : undefined);
  const asset = assetId ? document.assets[assetId] : undefined;
  if (!asset) return fail('assetId or a media-bearing clipId is required');
  const bpmSet = sec(input.bpm, asset.metadata.bpm ?? 0);
  const detected = !(bpmSet > 0) ? detectedBeatsOf(input.detectedBeats) : null;
  if (!(bpmSet > 0 && bpmSet <= 400) && !detected) {
    return fail(bpmSet > 400
      ? 'bpm must be within 1..400'
      : 'this asset has no BPM set and its beats could not be detected here (detection runs in the Pireel desktop app on files on this computer): pass bpm and offsetSec, or set them with organize_media');
  }
  const subdivision = input.subdivision === 2 || input.subdivision === 4 ? input.subdivision : 1;
  const sourceDuration = asset.metadata.durationSec ?? (found && (found.clip.kind === 'media' || found.clip.kind === 'narrative') ? found.clip.sourceOutSec : found?.clip.kind === 'audio' ? found.clip.sourceOutSec : undefined) ?? 0;
  const offset = Math.max(0, sec(input.offsetSec, asset.metadata.beatOffsetSec ?? 0));
  const bpm = detected ? detected.bpm : bpmSet;
  let points: BeatPoint[];
  if (detected) points = detectedPoints(detected, subdivision, sourceDuration);
  else {
    const step = 60 / bpmSet / subdivision;
    const limit = sourceDuration > 0 ? sourceDuration : offset + step * 4000;
    points = [];
    for (let index = 0; points.length < 20_000; index++) {
      const sourceSec = offset + index * step;
      if (sourceSec > limit + 1e-6) break;
      points.push({ index, sourceSec });
    }
  }
  if (input.downbeatsOnly === true && !detected) return fail('downbeatsOnly needs detected beats: this grid comes from a BPM, so take every 4th beat (or the meter you know) instead');
  if (input.downbeatsOnly === true) points = points.filter((point) => point.downbeat);
  const requestedStart = Math.max(0, sec(input.startSec));
  const requestedEnd = sec(input.endSec, found ? timelineFramesToSeconds(found.clip.startFrame + found.clip.durationFrames, document.canvas.fps) : sourceDuration || Infinity);
  const beats: Array<BeatPoint & { timelineSec?: number; timelineFrame?: number }> = [];
  let sourceInSec = 0;
  let sourceOutSec = sourceDuration;
  let rate = 1;
  if (found) {
    if (found.clip.kind === 'media' || found.clip.kind === 'narrative') {
      sourceInSec = found.clip.sourceInSec;
      sourceOutSec = found.clip.sourceOutSec;
      rate = (sourceOutSec - sourceInSec) / timelineFramesToSeconds(found.clip.durationFrames, document.canvas.fps);
    } else if (found.clip.kind === 'audio') {
      sourceInSec = found.clip.sourceInSec;
      sourceOutSec = found.clip.sourceOutSec ?? sourceDuration;
      rate = found.clip.properties.speed ?? 1;
    } else return fail('clipId must identify media, narrative, or audio');
  }
  for (const point of points) {
    if (beats.length >= 1000) break;
    if (!found) {
      if (point.sourceSec >= requestedStart - 1e-6 && point.sourceSec <= requestedEnd + 1e-6) beats.push(point);
      if (point.sourceSec > requestedEnd + 1e-6) break;
      continue;
    }
    if (point.sourceSec < sourceInSec - 1e-6) continue;
    if (point.sourceSec > sourceOutSec + 1e-6) break;
    const timelineSec = timelineFramesToSeconds(found.clip.startFrame, document.canvas.fps) + (point.sourceSec - sourceInSec) / Math.max(1e-9, rate);
    if (timelineSec < requestedStart - 1e-6) continue;
    if (timelineSec > requestedEnd + 1e-6) break;
    beats.push({ ...point, timelineSec, timelineFrame: secondsToTimelineFrames(timelineSec, document.canvas.fps) });
  }
  return {
    ok: true,
    summary: detected ? `${beats.length} detected beat${beats.length === 1 ? '' : 's'}${bpm ? ` at about ${bpm} BPM` : ''}` : `${beats.length} beat-grid points at ${bpm} BPM`,
    data: {
      assetId,
      ...(clipId ? { clipId } : {}),
      source: detected ? 'detected' : 'bpm',
      bpm,
      ...(detected ? { beatsPerBar: detected.beatsPerBar, ...(detected.tempo.length > 1 ? { tempo: detected.tempo } : {}), ...(detected.analysedSec < detected.durationSec - 1 ? { analysedSec: detected.analysedSec } : {}) } : { offsetSec: offset }),
      subdivision,
      beats,
      truncated: beats.length >= 1000,
      ...(detected ? { note: 'No BPM is set for this asset: these beats were detected from its sound (downbeat marks the first beat of a bar). Pass bpm to use a fixed grid instead.' } : {}),
    },
  };
}

function detectedBeatsOf(value: unknown): DetectedBeats | null {
  const row = value as Partial<DetectedBeats> | null | undefined;
  if (!row || !Array.isArray(row.beats) || !row.beats.length) return null;
  const numbers = (list: unknown) => (Array.isArray(list) ? list.filter((item): item is number => typeof item === 'number' && Number.isFinite(item)) : []);
  return {
    durationSec: Number(row.durationSec) || 0,
    analysedSec: Number(row.analysedSec) || 0,
    bpm: typeof row.bpm === 'number' ? row.bpm : null,
    beatsPerBar: typeof row.beatsPerBar === 'number' ? row.beatsPerBar : null,
    beats: numbers(row.beats),
    downbeats: numbers(row.downbeats),
    tempo: Array.isArray(row.tempo) ? row.tempo.filter((span) => span && typeof span.bpm === 'number') : [],
  };
}

export function swapClipMedia(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const clipId = string(input.clipId);
  const assetId = string(input.assetId);
  const found = clipId ? locatedClip(document, clipId) : undefined;
  if (!found || !assetId) return fail('clipId and assetId are required');
  const result = applyEditorCommand(document, { type: 'clip.swapAsset', trackId: found.track.id, clipId: found.clip.id, assetId });
  if (!result.ok) return fail(result.error.message, result.error);
  return mutation(result.document, `Swapped media on clip ${clipId}`, [result.receipt], { clipId, assetId });
}

const OVERLAY_TEXT_SAFE_TOP = 0.06;
const CAPTION_BAND_HEIGHT_FRAC = 0.14;
const OVERLAY_TEXT_GAP = 0.02;
function overlayTextLayoutGuard(
  document: EditorDocumentV2,
  requested: { x: number; y: number; w: number; h: number },
  startSec: number,
  durationSec: number,
): { x: number; y: number; w: number; h: number } {
  const box = { ...requested };
  const caption = document.appearance.captionStyle;
  if (caption?.on) {
    const captionBottom = Math.min(1, Math.max(0, (caption.yPct ?? 88) / 100));
    const bandTop = captionBottom - CAPTION_BAND_HEIGHT_FRAC;
    if (box.y + box.h > bandTop - OVERLAY_TEXT_GAP && box.y < captionBottom + OVERLAY_TEXT_GAP) {
      box.y = Math.max(OVERLAY_TEXT_SAFE_TOP, bandTop - OVERLAY_TEXT_GAP - box.h);
    }
  }
  const windowEnd = startSec + durationSec;
  const peers = document.timeline.tracks.flatMap((track) => track.clips.flatMap((clip) => {
    if (clip.kind !== 'graphic' || clip.block.templateId !== 'title' || !clip.block.box) return [];
    const clipStart = timelineFramesToSeconds(clip.startFrame, document.canvas.fps);
    const clipEnd = clipStart + timelineFramesToSeconds(clip.durationFrames, document.canvas.fps);
    return clipEnd > startSec && clipStart < windowEnd ? [clip.block.box] : [];
  }));
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const hit = peers.find((peer) => (
      box.x < peer.x + peer.w && box.x + box.w > peer.x
      && box.y < peer.y + peer.h && box.y + box.h > peer.y
    ));
    if (!hit) break;
    const lifted = Math.max(OVERLAY_TEXT_SAFE_TOP, hit.y - OVERLAY_TEXT_GAP - box.h);
    if (lifted === box.y) break;
    box.y = lifted;
  }
  return box;
}

export function addTexts(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const items = Array.isArray(input.items) ? input.items : [];
  if (!items.length) return fail('items is required');
  let next = document;
  const receipts: EditorCommandReceipt[] = [];
  const clipIds: string[] = [];
  const skippedDuplicates: string[] = [];
  const relocated: string[] = [];
  const used = new Set(next.timeline.tracks.flatMap((track) => track.clips.map((clip) => clip.id)));
  for (const [index, raw] of items.entries()) {
    const item = (raw ?? {}) as Input;
    const text = string(item.text);
    if (!text) return fail(`items[${index}] text is required`);
    const preset = isDisplayTextPresetId(item.preset) ? item.preset : 'clean';
    const animation = isDisplayTextAnimationId(item.animation) ? item.animation : undefined;
    const fontFamily = isDisplayTextFontId(item.fontFamily) ? item.fontFamily : undefined;
    const align = item.align === 'left' || item.align === 'right' || item.align === 'center' ? item.align : undefined;
    const placement = placementPercentToBox(item.placement, next.canvas.width, next.canvas.height);
    if (placement.error) return fail(`items[${index}] ${placement.error}`);
    const startSec = Math.max(0, sec(item.startSec));
    const durationSec = Math.max(0.2, sec(item.durationSec, 3));
    const itemEndSec = startSec + durationSec;
    const duplicate = next.timeline.tracks.some((track) => track.clips.some((clip) => {
      if (clip.kind !== 'graphic' || clip.block.templateId !== 'title') return false;
      const clipStart = timelineFramesToSeconds(clip.startFrame, next.canvas.fps);
      const clipEnd = clipStart + timelineFramesToSeconds(clip.durationFrames, next.canvas.fps);
      const clipText = typeof clip.block.slots?.text === 'string' ? clip.block.slots.text.trim() : '';
      return clipText === text && clipEnd > startSec && clipStart < itemEndSec;
    }));
    if (duplicate) {
      skippedDuplicates.push(text.slice(0, 24));
      continue;
    }
    const block = titleBlock({
      text,
      startSec,
      durationSec,
      trackIndex: typeof item.trackIndex === 'number'
        ? Math.round(item.trackIndex)
        : freeGraphicsStackOrder(next, startSec, durationSec),
      preset,
      ...(animation ? { animation } : {}),
      ...(string(item.color) ? { color: string(item.color) } : {}),
      ...(string(item.accentColor) ? { accentColor: string(item.accentColor) } : {}),
      ...(typeof item.fontSize === 'number' ? { fontSize: item.fontSize } : {}),
      ...(typeof item.fontWeight === 'number' ? { fontWeight: item.fontWeight } : {}),
      ...(fontFamily ? { fontFamily } : {}),
      ...(align ? { align } : {}),
    });
    block.box = overlayTextLayoutGuard(
      next,
      placement.box ?? { x: 0.1, y: 0.34, w: 0.8, h: 0.32 },
      startSec,
      durationSec,
    );
    block.id = uniqueId(string(item.id) ?? block.id, used);
    used.add(block.id);
    const requestedTrackId = string(item.trackId);
    const requestedTrack = requestedTrackId ? next.timeline.tracks.find((track) => track.id === requestedTrackId) : undefined;
    const startFrame = secondsToTimelineFrames(startSec, next.canvas.fps);
    const endFrame = startFrame + positiveDurationFrames(durationSec, next.canvas.fps);
    const occupied = !!requestedTrack && requestedTrack.clips.some((clip) => clip.startFrame < endFrame && clip.startFrame + clip.durationFrames > startFrame);
    if (occupied) relocated.push(block.id);
    const inserted = insertOverlayDocumentClip({
      document: next,
      block,
      ...(requestedTrackId && !occupied ? { toTrackId: requestedTrackId } : {}),
      ...(string(item.sceneId) ? { sceneId: string(item.sceneId) } : {}),
    });
    if (!inserted.ok) return fail(inserted.error.message, inserted.error);
    next = inserted.document;
    receipts.push(...inserted.receipts);
    clipIds.push(block.id);
  }
  return mutation(
    next,
    `Added ${clipIds.length} text clip${clipIds.length === 1 ? '' : 's'}${skippedDuplicates.length ? `; skipped ${skippedDuplicates.length} duplicate${skippedDuplicates.length === 1 ? '' : 's'}` : ''}`,
    receipts,
    {
      clipIds,
      ...(skippedDuplicates.length ? {
        skippedDuplicates,
        instruction: 'Identical on-screen text already exists in that time window. Use update_texts to restyle or move the existing clip instead of adding a copy.',
      } : {}),
      ...(relocated.length ? {
        relocatedClipIds: relocated,
        note: `${relocated.map((id) => JSON.stringify(id)).join(', ')} ${relocated.length === 1 ? 'was' : 'were'} placed on a free lane instead of the requested track, which already has a clip in that time window (trackId in the delta). Nothing was overwritten.`,
      } : {}),
    },
  );
}

export function updateTexts(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const items = Array.isArray(input.items) ? input.items : [];
  if (!items.length) return fail('items is required');
  const updates: Parameters<typeof applyOverlayDocumentEdits>[0]['updates'][number][] = [];
  for (const [index, raw] of items.entries()) {
    const item = (raw ?? {}) as Input;
    const clipId = string(item.clipId);
    const found = clipId ? locatedClip(document, clipId) : undefined;
    if (!found) return fail(`items[${index}]: no clip with id ${clipId ? JSON.stringify(clipId) : '(missing)'} in this project`);
    if (found.clip.kind !== 'graphic' || found.clip.block.templateId !== 'title') return fail(`items[${index}]: ${JSON.stringify(found.clip.id)} is not a title text clip`);
    const text = typeof item.text === 'string' ? item.text.trim() : undefined;
    const preset = isDisplayTextPresetId(item.preset) ? item.preset : undefined;
    const animation = isDisplayTextAnimationId(item.animation) ? item.animation : undefined;
    const fontFamily = isDisplayTextFontId(item.fontFamily) ? item.fontFamily : undefined;
    const align = item.align === 'left' || item.align === 'right' || item.align === 'center' ? item.align : undefined;
    const color = typeof item.color === 'string' ? item.color.trim() : undefined;
    const accentColor = typeof item.accentColor === 'string' ? item.accentColor.trim() : undefined;
    const fontSize = typeof item.fontSize === 'number' ? item.fontSize : undefined;
    const fontWeight = typeof item.fontWeight === 'number' ? item.fontWeight : undefined;
    const visualChanged = preset !== undefined || animation !== undefined || align !== undefined
      || color !== undefined || accentColor !== undefined || fontSize !== undefined
      || fontWeight !== undefined || fontFamily !== undefined;
    const placement = placementPercentToBox(item.placement, document.canvas.width, document.canvas.height);
    if (placement.error) return fail(`items[${index}] ${placement.error}`);
    updates.push({
      clipId: found.clip.id,
      ...(typeof item.startSec === 'number' ? { startSec: Math.max(0, item.startSec) } : {}),
      ...(typeof item.durationSec === 'number' ? { durationSec: Math.max(0.2, item.durationSec) } : {}),
      ...((text !== undefined || visualChanged || placement.box) ? { block: {
        slots: {
          ...found.clip.block.slots,
          ...(text !== undefined ? { text } : {}),
          ...(preset !== undefined ? { preset } : {}),
          ...(animation !== undefined ? { animation } : {}),
          ...(align !== undefined ? { align } : {}),
          ...(color !== undefined ? { color } : {}),
          ...(accentColor !== undefined ? { accentColor } : {}),
          ...(fontSize !== undefined ? { fontSize } : {}),
          ...(fontWeight !== undefined ? { fontWeight } : {}),
          ...(fontFamily !== undefined ? { fontFamily } : {}),
        },
        ...(text !== undefined ? { label: text } : {}),
        ...(placement.box ? { box: placement.box } : {}),
      } } : {}),
    });
  }
  let laned = document;
  const laneReceipts: EditorCommandReceipt[] = [];
  for (const update of updates) {
    if (update.startSec === undefined && update.durationSec === undefined) continue;
    const path = clearOverlayRetimePath(laned, update.clipId, update);
    if (!path.ok) return fail(path.error.message, path.error);
    laned = path.document; laneReceipts.push(...path.receipts);
  }
  const edited = applyOverlayDocumentEdits({ document: laned, updates });
  if (!edited.ok) return fail(edited.error.message, edited.error);
  return mutation(edited.document, `Updated ${items.length} text clip${items.length === 1 ? '' : 's'}`, [...laneReceipts, ...edited.receipts]);
}

const RANGES_NOT_ON_TIMELINE_FIX = 'None of these source-second spans is still on the timeline: they were cut already, sit outside every remaining clip that plays this transcript (any lane), or lie entirely inside protected speech that is not fully covered. Re-read get_transcript for what remains, or pass wordIds for exact words.';

function removeWords(document: EditorDocumentV2, input: Input): AgentTimelineOutcome {
  const rawRanges = Array.isArray(input.ranges) ? input.ranges : [];
  const wordIds = Array.isArray(input.wordIds) ? [...new Set(input.wordIds.map(String).filter(Boolean))] : [];
  if (!rawRanges.length && !wordIds.length) {
    return fail('remove_words needs ranges or wordIds', { fix: 'Pass ranges as [[inSec, outSec], …] from get_transcript segments, or wordIds from get_transcript words.' });
  }
  const explicitAsset = string(input.assetId);
  if (explicitAsset && !document.assets[explicitAsset]) return fail('unknown_id', { path: 'assetId', value: explicitAsset, fix: 'assetId is a registered asset from get_state or get_transcript.' });
  const assetId = explicitAsset ?? firstNarrativeAssetId(document) ?? dominantTimelineSpeechTrack(document)?.clips[0]?.assetId;
  if (rawRanges.length && !assetId) return fail('no speech on the timeline', { fix: 'Place footage or narration with add_clips before cutting speech, or pass wordIds.' });
  const seams: CutSeamEntry[] = [];
  const keepGapSec = Number(input.keepGapSec);
  const keepsGap = Number.isFinite(keepGapSec) && keepGapSec > 0;

  if (rawRanges.length) {
    const sourceRanges: { from: number; to: number }[] = [];
    for (const [index, range] of rawRanges.entries()) {
      const pair = Array.isArray(range) ? range : [];
      const from = Number(pair[0]);
      const to = Number(pair[1]);
      if (!Number.isFinite(from) || !Number.isFinite(to) || from < 0 || to <= from) {
        return fail(`ranges[${index}] must be [inSec, outSec] with outSec > inSec ≥ 0`, { fix: 'Ranges are source seconds from get_transcript segments, as two-number arrays.' });
      }
      sourceRanges.push({ from, to });
    }
    const transcriptRows = document.semantics.transcripts[assetId!] ?? [];
    const words = transcriptRows.flatMap((segment) => segment.words ?? []);
    const snippetOf = (from: number, to: number): string | undefined => {
      const inside = words.filter((word) => word.start >= from - 0.02 && word.end <= to + 0.02).map((word) => word.text.trim());
      if (!inside.length) return undefined;
      const joined = inside.join('');
      return joined.length > 16 ? `${joined.slice(0, 16)}…` : joined;
    };
    const tightened = keepsGap ? tightenCutRanges(sourceRanges, keepGapSec) : sourceRanges;
    const plan = planNarrationCuts(document, {
      assetId: assetId!,
      sourceRanges: tightened.map((range) => ({ fromSec: range.from, toSec: range.to })),
      transcriptSegments: transcriptRows,
      transcriptProtection: 'outside-candidates',
      clipEdgeSnapSec: 0.5,
    });
    if (!plan.timelineRanges.length) return fail('ranges_not_on_timeline', { fix: RANGES_NOT_ON_TIMELINE_FIX });
    for (const mapped of plan.timelineRanges) {
      const text = snippetOf(mapped.sourceFromSec, mapped.sourceToSec);
      seams.push({ at: mapped.fromSec, len: mapped.toSec - mapped.fromSec, ...(text ? { text } : {}) });
    }
  }

  if (wordIds.length) {
    const resolved = resolveDocumentWordIds(document, wordIds);
    if (resolved.missing.length) {
      return fail(`unknown or stale word ids: ${resolved.missing.join(', ')}`, { missing: resolved.missing, fix: 'Word ids shift after every cut; re-read get_transcript {granularity:"words"} and send the current ids.' });
    }
    const mapped = documentWordRangesToTimeline(document, documentWordRanges(resolved.words));
    if (!mapped.length) return fail('the selected words are not on the timeline', { fix: 'Their clip was cut, disabled, or trimmed past them. Re-read get_transcript {granularity:"words"}: it lists only words that still play.' });
    for (const range of mapped) seams.push({ at: range.fromSec, len: range.toSec - range.fromSec, ...(range.text ? { text: range.text } : {}) });
  }

  const edit = applyNarrationDocumentEdit({
    projectId: '',
    document,
    ranges: seams.map((seam) => ({ fromSec: seam.at, toSec: seam.at + seam.len })),
    mainTranscript: null,
    clipTranscripts: {},
  });
  if (!edit.ok) return fail(edit.error.message, { code: edit.error.code, trackIds: edit.error.trackIds });
  const cuts = finalizeCutSeams(seams);
  const removedTotalSec = Math.round(cuts.reduce((total, cut) => total + cut.removedSec, 0) * 10) / 10;
  const parts = [
    rawRanges.length ? `${rawRanges.length} passage${rawRanges.length === 1 ? '' : 's'}` : '',
    wordIds.length ? `${wordIds.length} word${wordIds.length === 1 ? '' : 's'}` : '',
  ].filter(Boolean).join(' and ');
  return mutation(
    edit.document,
    `Cut ${parts} by transcript, ${removedTotalSec.toFixed(1)}s removed${keepsGap ? ` (kept ${keepGapSec}s of air per seam)` : ''}`,
    edit.receipts,
    { cuts, removedTotalSec, ...(wordIds.length ? { wordIds } : {}), ...(keepsGap ? { keepGapSec } : {}) },
  );
}

export function runAgentTimelineTool(document: EditorDocumentV2, tool: string, input: Input): AgentTimelineOutcome {
  const outcome = runTimelineToolOnce(document, tool, input);
  if (!outcome.ok || !outcome.document || outcome.document === document) return outcome;
  const whole = keepStorySpineWhole(document, outcome.document);
  if (!whole.ok) return fail(whole.error);
  return whole.document === outcome.document ? outcome : { ...outcome, document: whole.document, receipts: [...(outcome.receipts ?? []), ...whole.receipts] };
}

function runTimelineToolOnce(document: EditorDocumentV2, tool: string, input: Input): AgentTimelineOutcome {
  const v3 = runV3DocumentTool(document, tool, input);
  if (v3) return v3;
  switch (tool) {
    case 'register_media': return importAssets(document, input);
    case 'organize_media': return organizeAssets(document, input);
    case 'set_keyframes': return setKeyframes(document, input);
    case 'get_beat_grid': return getBeatGrid(document, input);
    case 'remove_words': return removeWords(document, input);
    case 'lay_montage': return compileMontage(document, Array.isArray(input.shots) ? input.shots as MontageCompileShot[] : []);
    default: return fail(`unsupported timeline tool: ${tool}`);
  }
}
