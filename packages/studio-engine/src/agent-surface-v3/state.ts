import { userFontFontId, userFonts, webFontCatalog } from '@pireel/studio-engine/font-library';
import { captionTemplateView } from '@pireel/studio-engine/caption-template';
import { captionAnimationId } from '@pireel/studio-engine/caption-animations';
import { documentCaptionStyle } from '@pireel/studio-engine/editor-document/caption-state';
import { componentSchemaOf, componentValuesView, type ComponentValueType } from '@pireel/studio-engine/component-schema';
import type { DocumentLook } from '@pireel/studio-engine/look';
import { editingSkillsOf } from '@pireel/studio-engine/editing-skills';
import { dataEditFields } from '@pireel/studio-engine/component-props';
import { isUnderTalk } from '@pireel/studio-engine/track-stack';
import { cutawayLayout } from '@pireel/studio-engine/pip-layout';
import { describeCameraMove } from '@pireel/studio-engine/camera-move';
import { timelineClipMotion, type ClipMotionKind } from '@pireel/studio-engine/clip-motion';
import type { PlacementKey } from '@pireel/studio-engine/placement';
import type { ObjectMatte, ShotCutout } from '@pireel/studio-engine/object-matte';
import { clipPropertyDefaults, effectiveAudioClipProperties } from '@pireel/studio-engine/agent-surface-v3/clip-properties';
import { defineOwnProperty, structuralEqual, structuralEqualExcept } from '../structural-equal';

import type {
  ClipPipLayout,
  EditorDocumentV2,
  EditorTrack,
  TimelineClip,
} from '@pireel/studio-engine/editor-document/types';

export const V3_DELTA_CLIP_LIMIT = 30;
export const V3_SHIFT_RULE_MIN = 3;

export interface V3ClipView {
  id: string;
  kind: 'narrative' | 'media' | 'graphic' | 'audio' | 'caption';
  trackId: string;
  frames: [number, number];
  assetId?: string;
  source?: [number, number];
  box?: { x: number; y: number; w: number; h: number };
  anchor?: unknown;
  audio?: { clipId: string; volumeDb?: number; mute?: boolean };
  linkGroupId?: string;
  enabled?: false;
  component?: { componentId?: string; box?: unknown; props?: Array<{ key: string; type: ComponentValueType; value: unknown }>; texts?: Array<{ key: string; text: string }>; motion?: { speed?: number; delaySec?: number; off?: true } };
  cutout?: true | { people: boolean; objects: Array<{ prompts: number }>; tracked: [number, number] };
  layout?: ClipPipLayout['layout'];
  motion?: ClipMotionKind[];
  [property: string]: unknown;
}

export interface V3TrackView {
  id: string;
  type: EditorTrack['type'];
  role?: EditorTrack['role'];
  name?: string;
  order: number;
  underTalk?: true;
  muted?: true;
  hidden?: true;
  locked?: true;
  syncLocked?: false;
  gaps?: Array<[number, number]>;
  clips?: V3ClipView[];
  captions?: V3CaptionsView;
  linkedClips?: number;
  totalClips?: number;
}

export interface V3CaptionsView {
  on: boolean;
  cueCount: number;
  source?: unknown;
  preview?: string;
  style: { preset: string; animation: string; highlightColor?: string; yPct: number; scale: number; font?: string };
  template?: { id: string; label: string; layout: string; props: Record<string, string | number | boolean> };
}

export interface V3StateView {
  canvas: { width: number; height: number; fps: number };
  durationFrames: number;
  loudness?: { targetLufs: number; gainDb: number };
  tracks: V3TrackView[];
  transitions?: V3TransitionView[];
  assets: Array<{ id: string; kind: string; label?: string; durationSec?: number; hasAudio?: boolean; library?: true }>;
  luts?: Array<{ ref: string; label: string; size: number }>;
  semantics: { primaryTrackId: string; sceneIds: string[] };
  confirmList?: Array<{ id: string; kind: string; text: string; status: string; answer?: string }>;
  editingSkills?: Array<{ id: string; instruction: string }>;
  fonts: Array<{ id: string; zh: string; en: string }>;
}

export interface V3TransitionView { id: string; frames: [number, number]; effect: string; direction?: string }

export function transitionsView(document: EditorDocumentV2): V3TransitionView[] {
  return (document.timeline.transitions ?? []).map((transition) => ({
    id: transition.id,
    frames: [transition.startFrame, transition.startFrame + transition.durationFrames],
    effect: transition.effect,
    ...(transition.direction ? { direction: transition.direction } : {}),
  }));
}

export interface V3Delta {
  clips?: V3ClipView[];
  shifted?: Array<{ trackId: string; fromFrame: number; byFrames: number; count: number }>;
  removedClipIds?: string[];
  removedSource?: Array<{ clipId: string; assetId: string; source: [number, number]; fromFrame: number }>;
  createdTracks?: Array<{ id: string; type: string; role?: string; order: number }>;
  removedTrackIds?: string[];
  captions?: { cueCount: number; change: 'relaid' | 'shifted' | 'removed' | 'restyled' };
  transitions?: V3TransitionView[];
  durationFrames?: [number, number];
  canvas?: { from: [number, number]; to: [number, number] };
  notes?: string[];
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;

function assignOwn(target: Record<string, unknown>, source: Record<string, unknown>): void {
  for (const key in source) {
    if (Object.hasOwn(source, key)) defineOwnProperty(target, key, source[key]);
  }
}

function stripDefaults(value: Record<string, unknown> | undefined, defaults: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!value) return out;
  for (const key in value) {
    if (!Object.hasOwn(value, key)) continue;
    const raw = value[key];
    if (raw === undefined || raw === null) continue;
    if (Object.hasOwn(defaults, key) && structuralEqual(defaults[key], raw)) continue;
    defineOwnProperty(out, key, raw);
  }
  return out;
}

const NARRATIVE_DEFAULTS = clipPropertyDefaults('narrative');
const MEDIA_DEFAULTS = clipPropertyDefaults('media');

function withLayout(view: V3ClipView, document: EditorDocumentV2, clip: TimelineClip): V3ClipView {
  const layout = clip.kind === 'media' ? cutawayLayout(document, clip.id) : null;
  if (layout) view.layout = layout.layout;
  if ((clip.kind === 'narrative' || clip.kind === 'media') && clip.keyframes?.placement?.length) {
    const metadata = document.assets[clip.assetId]?.metadata;
    const source = metadata?.width && metadata.height ? { width: metadata.width, height: metadata.height } : { width: document.canvas.width, height: document.canvas.height };
    const move = describeCameraMove(clip.keyframes.placement, { ...(clip.box ? { box: clip.box } : {}), ...(clip.crop ? { crop: clip.crop } : {}) }, source, document.canvas, document.canvas.fps, clip.durationFrames);
    if (move) {
      view.zoom = {
        preset: move.preset,
        atFrame: clip.startFrame + Math.round(move.atFrame),
        ...(move.durationFrames != null ? { durationFrames: Math.round(move.durationFrames) } : {}),
        scale: move.scale,
        ...(move.anchorX != null && move.anchorX !== 0.5 ? { anchorX: move.anchorX } : {}),
        ...(move.anchorY != null && move.anchorY !== 0.5 ? { anchorY: move.anchorY } : {}),
      };
    }
  }
  return view;
}

const rectView = (rect: { x: number; y: number; w: number; h: number }) => ({ x: round3(rect.x), y: round3(rect.y), w: round3(rect.w), h: round3(rect.h) });

function placementKeysView(keys: readonly PlacementKey[] | undefined): Array<Record<string, unknown>> | undefined {
  if (!keys?.length) return undefined;
  return keys.map((key) => ({
    frame: round3(key.frame),
    ...(key.box ? { box: rectView(key.box) } : {}),
    ...(key.crop ? { crop: rectView(key.crop) } : {}),
    ...(key.ease ? { ease: key.ease } : {}),
  }));
}

function placementView(view: V3ClipView, clip: { box?: unknown; crop?: unknown; radius?: number }): void {
  if (clip.box) view.box = clip.box as V3ClipView['box'];
  if (clip.crop) view.crop = clip.crop;
  if (clip.radius) view.radius = clip.radius;
}
const AUDIO_DEFAULTS = clipPropertyDefaults('audio', 'audio');

function isManagedCaptionTrack(document: EditorDocumentV2, track: EditorTrack): boolean {
  return track.id === document.semantics.managedCaptionTrackId || track.role === 'managedCaptions';
}

function filterView(filter: Record<string, unknown>): Record<string, unknown> {
  const { portrait, effects, ...grade } = filter;
  return { ...(Object.keys(grade).length ? { color: grade } : {}), ...(portrait ? { portrait } : {}), ...(effects ? { effects } : {}) };
}

function soundView(properties: Record<string, unknown>, fps: number): Record<string, unknown> {
  const { audioMuted, muted, audioFadeInSec, fadeInSec, audioFadeOutSec, fadeOutSec, filter, ...rest } = properties;
  const out: Record<string, unknown> = rest;
  if (filter && typeof filter === 'object') {
    Object.assign(out, filterView(filter as Record<string, unknown>));
  }
  if (audioMuted === true || muted === true) out.mute = true;
  const inSec = Number(audioFadeInSec ?? fadeInSec ?? 0);
  const outSec = Number(audioFadeOutSec ?? fadeOutSec ?? 0);
  if (inSec > 0 || outSec > 0) out.fades = { in: Math.round(inSec * fps), out: Math.round(outSec * fps) };
  return out;
}

function cutoutView(cutout: ShotCutout | undefined): V3ClipView['cutout'] {
  if (!cutout || (!cutout.people && !cutout.objects)) return undefined;
  if (!cutout.objects) return true;
  return { people: cutout.people, objects: cutout.objects.objects.map((object) => ({ prompts: object.prompts.length })), tracked: [round3(cutout.objects.from), round3(cutout.objects.to)] };
}

export function renderV3Clip(clip: TimelineClip, trackId: string, trackRole?: string, fps = 30, look?: DocumentLook): V3ClipView {
  const view: V3ClipView = { id: clip.id, kind: clip.kind, trackId, frames: [clip.startFrame, clip.startFrame + clip.durationFrames] };
  if (!clip.enabled) view.enabled = false;
  if (clip.linkGroupId) view.linkGroupId = clip.linkGroupId;
  switch (clip.kind) {
    case 'narrative': {
      view.assetId = clip.assetId;
      view.source = [round3(clip.sourceInSec), round3(clip.sourceOutSec)];
      placementView(view, clip);
      const { transIn: _legacyTransition, ...rest } = (clip.properties ?? {}) as Record<string, unknown>;
      assignOwn(view, soundView(stripDefaults(rest, NARRATIVE_DEFAULTS), fps));
      const placement = placementKeysView(clip.keyframes?.placement);
      if (placement) view.keyframes = { placement };
      break;
    }
    case 'media': {
      view.assetId = clip.assetId;
      view.source = [round3(clip.sourceInSec), round3(clip.sourceOutSec)];
      placementView(view, clip);
      assignOwn(view, stripDefaults({ opacity: clip.opacity }, MEDIA_DEFAULTS));
      if (clip.video) {
        const { personMatte, objectMatte, ...video } = clip.video as Record<string, unknown>;
        assignOwn(view, soundView(stripDefaults(video, MEDIA_DEFAULTS), fps));
        const keep = cutoutView(personMatte || objectMatte ? { people: !!personMatte, ...(objectMatte ? { objects: objectMatte as ObjectMatte } : {}) } : undefined);
        if (keep) view.cutout = keep;
      }
      if (clip.filter) Object.assign(view, filterView(clip.filter as Record<string, unknown>));
      if (clip.keyframes && (clip.keyframes.placement?.length || clip.keyframes.opacity?.length || clip.keyframes.follow)) {
        const { follow, placement, ...rows } = clip.keyframes;
        const keys = placementKeysView(placement);
        view.keyframes = { ...(keys ? { placement: keys } : {}), ...rows, ...(follow ? { follow: { assetId: follow.assetId, ...(follow.point ? { point: follow.point } : {}), from: follow.track[0], to: follow.track[follow.track.length - 3], rows: follow.track.length / 3, ...(follow.offset ? { offset: follow.offset } : {}) } } : {}) };
      }
      break;
    }
    case 'graphic': {
      if (clip.assetId) view.assetId = clip.assetId;
      view.anchor = clip.anchor;
      const block = clip.block as unknown as { templateId?: string; box?: unknown; slots?: { innerHtml?: unknown; props?: unknown } };
      view.component = { ...(block.templateId ? { componentId: block.templateId } : {}), ...(block.box ? { box: block.box } : {}) };
      const editable = block.templateId ? componentSchemaOf({ templateId: block.templateId, slots: (block.slots ?? {}) as Record<string, unknown> }, look) : null;
      if (editable) view.component.props = componentValuesView(editable);
      const texts = block.templateId === 'custom' && typeof block.slots?.innerHtml === 'string' ? dataEditFields(block.slots.innerHtml) : [];
      const motion = (block as { motion?: { speed?: number; delaySec?: number; off?: true } }).motion;
      if (motion && (motion.speed || motion.delaySec || motion.off)) view.component.motion = motion;
      if (texts.length) view.component.texts = texts.slice(0, 24).map((field) => ({ key: field.key, text: field.text.length > 120 ? `${field.text.slice(0, 120)}…` : field.text }));
      const moving = timelineClipMotion(clip).map((item) => item.kind);
      if (moving.length) view.motion = moving;
      break;
    }
    case 'caption': {
      view.anchor = clip.anchor;
      if (clip.managed) view.managed = true;
      break;
    }
    case 'audio': {
      view.assetId = clip.assetId;
      if (clip.sourceOutSec !== undefined) view.source = [round3(clip.sourceInSec), round3(clip.sourceOutSec)];
      else if (clip.sourceInSec) view.sourceInSec = round3(clip.sourceInSec);
      view.anchor = clip.anchor;
      const effective = effectiveAudioClipProperties((clip.properties ?? {}) as Record<string, unknown>, trackRole);
      assignOwn(view, soundView(stripDefaults(effective.properties, AUDIO_DEFAULTS), fps));
      break;
    }
  }
  return view;
}

function gapsOf(track: EditorTrack): Array<[number, number]> {
  const sorted = [...track.clips].filter((clip) => clip.enabled !== false).sort((left, right) => left.startFrame - right.startFrame);
  const gaps: Array<[number, number]> = [];
  let cursor = 0;
  for (const clip of sorted) {
    if (clip.startFrame > cursor) gaps.push([cursor, clip.startFrame]);
    cursor = Math.max(cursor, clip.startFrame + clip.durationFrames);
  }
  return gaps;
}

function captionsView(document: EditorDocumentV2, track: EditorTrack): V3CaptionsView {
  const cues = track.clips.filter((clip) => clip.kind === 'caption');
  const preview = cues
    .slice(0, 3)
    .map((clip) => {
      const slots = (clip as { block?: { slots?: Record<string, unknown> } }).block?.slots;
      const text = slots && typeof slots === 'object' ? Object.values(slots).find((value) => typeof value === 'string') : undefined;
      return typeof text === 'string' ? text : '';
    })
    .filter(Boolean)
    .join(' … ');
  const style = documentCaptionStyle(document);
  const template = captionTemplateView(document.appearance.captionStyle);
  return {
    on: cues.length > 0,
    cueCount: cues.length,
    ...(document.semantics.managedCaptionSource ? { source: document.semantics.managedCaptionSource } : {}),
    ...(preview ? { preview: preview.slice(0, 120) } : {}),
    style: {
      preset: style.preset,
      animation: captionAnimationId(style),
      ...(style.emphasis ? { highlightColor: style.emphasis } : {}),
      yPct: Math.round(style.yPct * 10) / 10,
      scale: style.scale,
      ...(style.font ? { font: style.font } : {}),
    },
    ...(template ? { template } : {}),
  };
}

export function documentDurationFrames(document: EditorDocumentV2): number {
  let end = 0;
  for (const track of document.timeline.tracks) for (const clip of track.clips) end = Math.max(end, clip.startFrame + clip.durationFrames);
  return end;
}

export function renderV3State(
  document: EditorDocumentV2,
  options: { window?: { tracks?: string[]; fromFrame?: number; toFrame?: number }; tools?: ReadonlySet<string> } = {},
): V3StateView {
  const window = options.window;
  const wanted = window?.tracks?.length ? new Set(window.tracks) : null;
  const inWindow = (clip: TimelineClip) => {
    if (window?.fromFrame !== undefined && clip.startFrame + clip.durationFrames <= window.fromFrame) return false;
    if (window?.toFrame !== undefined && clip.startFrame >= window.toFrame) return false;
    return true;
  };
  const audioByGroup = new Map<string, TimelineClip[]>();
  const visualCountByGroup = new Map<string, number>();
  for (const track of document.timeline.tracks) {
    if (track.type === 'audio') {
      for (const clip of track.clips) {
        if (!clip.linkGroupId) continue;
        const list = audioByGroup.get(clip.linkGroupId);
        if (list) list.push(clip);
        else audioByGroup.set(clip.linkGroupId, [clip]);
      }
    } else {
      for (const clip of track.clips) {
        if (!clip.linkGroupId) continue;
        visualCountByGroup.set(clip.linkGroupId, (visualCountByGroup.get(clip.linkGroupId) ?? 0) + 1);
      }
    }
  }
  const folded = new Set<string>();
  const tracks: V3TrackView[] = [];
  for (const track of document.timeline.tracks) {
    if (wanted && !wanted.has(track.id)) continue;
    const view: V3TrackView = { id: track.id, type: track.type, order: track.stackOrder };
    if (track.role) view.role = track.role;
    if (track.name) view.name = track.name;
    if (isUnderTalk(document, track)) view.underTalk = true;
    if (track.muted) view.muted = true;
    if (track.hidden) view.hidden = true;
    if (track.locked) view.locked = true;
    if (!track.syncLocked) view.syncLocked = false;
    if (isManagedCaptionTrack(document, track)) {
      view.captions = captionsView(document, track);
      tracks.push(view);
      continue;
    }
    const gaps = gapsOf(track);
    if (gaps.length) view.gaps = gaps;
    const clips: V3ClipView[] = [];
    for (const clip of track.clips) {
      if (track.type === 'audio' && clip.linkGroupId) {
        const partners = audioByGroup.get(clip.linkGroupId);
        const visualCount = visualCountByGroup.get(clip.linkGroupId) ?? 0;
        if (partners?.length === 1 && visualCount === 1) { folded.add(clip.id); continue; }
      }
      if (!inWindow(clip)) continue;
      const rendered = withLayout(renderV3Clip(clip, track.id, track.role, document.canvas.fps, document.appearance.look), document, clip);
      if (clip.kind !== 'audio' && clip.linkGroupId) {
        const partner = (audioByGroup.get(clip.linkGroupId) ?? [])[0];
        if (partner && partner.kind === 'audio') {
          const props = (partner.properties ?? {}) as Record<string, unknown>;
          rendered.audio = {
            clipId: partner.id,
            ...(typeof props.volumeDb === 'number' && props.volumeDb !== 0 ? { volumeDb: props.volumeDb } : {}),
            ...(props.muted === true ? { mute: true } : {}),
          };
        }
      }
      clips.push(rendered);
    }
    if (track.type === 'audio') {
      const foldedHere = track.clips.filter((clip) => folded.has(clip.id)).length;
      if (foldedHere) view.linkedClips = foldedHere;
    }
    view.clips = clips;
    if (window && clips.length !== track.clips.length) view.totalClips = track.clips.length;
    tracks.push(view);
  }
  const placedAssetIds = new Set<string>();
  for (const track of document.timeline.tracks) for (const clip of track.clips) if ('assetId' in clip && clip.assetId) placedAssetIds.add(clip.assetId);
  return {
    canvas: { width: document.canvas.width, height: document.canvas.height, fps: document.canvas.fps },
    durationFrames: documentDurationFrames(document),
    ...(document.processing?.loudness ? { loudness: { targetLufs: document.processing.loudness.targetLufs, gainDb: document.processing.loudness.gainDb } } : {}),
    tracks,
    ...(document.timeline.transitions?.length ? { transitions: transitionsView(document) } : {}),
    assets: Object.values(document.assets).map((asset) => ({
      id: asset.id,
      kind: asset.kind,
      ...(asset.label ? { label: asset.label } : {}),
      ...(asset.metadata.durationSec !== undefined ? { durationSec: round3(asset.metadata.durationSec) } : {}),
      ...(asset.metadata.hasAudio !== undefined ? { hasAudio: asset.metadata.hasAudio } : {}),
      ...(!placedAssetIds.has(asset.id) ? { library: true as const } : {}),
    })),
    ...(Object.keys(document.luts ?? {}).length ? { luts: Object.values(document.luts!).map((lut) => ({ ref: `lut:${lut.id}`, label: lut.label, size: lut.size })) } : {}),
    semantics: { primaryTrackId: document.semantics.primaryNarrativeTrackId, sceneIds: document.semantics.scenes.map((scene) => scene.id) },
    ...(document.semantics.handoff?.length ? { confirmList: document.semantics.handoff.map(({ id, kind, text, status, answer }) => ({ id, kind, text, status, ...(answer ? { answer } : {}) })) } : {}),
    ...(document.semantics.editingSkills?.length ? { editingSkills: editingSkillsOf(document.semantics.editingSkills, options.tools) } : {}),
    fonts: [...userFonts().map((font) => ({ id: userFontFontId(font.id), zh: font.label, en: font.label })), ...webFontCatalog()],
  };
}

export function documentDelta(before: EditorDocumentV2, after: EditorDocumentV2): V3Delta | null {
  if (before === after) return null;
  const delta: V3Delta = {};
  const notes: string[] = [];

  if (before.canvas.width !== after.canvas.width || before.canvas.height !== after.canvas.height) {
    delta.canvas = { from: [before.canvas.width, before.canvas.height], to: [after.canvas.width, after.canvas.height] };
  }
  const dur0 = documentDurationFrames(before);
  const dur1 = documentDurationFrames(after);
  if (dur0 !== dur1) delta.durationFrames = [dur0, dur1];

  const beforeTracks = new Map(before.timeline.tracks.map((track) => [track.id, track]));
  const afterTracks = new Map(after.timeline.tracks.map((track) => [track.id, track]));
  const createdTracks = after.timeline.tracks.filter((track) => !beforeTracks.has(track.id));
  if (createdTracks.length) delta.createdTracks = createdTracks.map((track) => ({ id: track.id, type: track.type, ...(track.role ? { role: track.role } : {}), order: track.stackOrder }));
  const removedTracks = before.timeline.tracks.filter((track) => !afterTracks.has(track.id));
  if (removedTracks.length) delta.removedTrackIds = removedTracks.map((track) => track.id);

  const beforeClips = new Map<string, { clip: TimelineClip; trackId: string; trackRole?: string; caption: boolean }>();
  const afterClips = new Map<string, { clip: TimelineClip; trackId: string; trackRole?: string; caption: boolean }>();
  for (const track of before.timeline.tracks) for (const clip of track.clips) beforeClips.set(clip.id, { clip, trackId: track.id, trackRole: track.role, caption: isManagedCaptionTrack(before, track) });
  for (const track of after.timeline.tracks) for (const clip of track.clips) afterClips.set(clip.id, { clip, trackId: track.id, trackRole: track.role, caption: isManagedCaptionTrack(after, track) });

  const caps0 = [...beforeClips.values()].filter((entry) => entry.caption).map((entry) => entry.clip);
  const caps1 = [...afterClips.values()].filter((entry) => entry.caption).map((entry) => entry.clip);
  if (caps0.length && !caps1.length) delta.captions = { cueCount: 0, change: 'removed' };
  else if (caps0.length || caps1.length) {
    const sameIds = caps0.length === caps1.length && caps0.every((clip, index) => caps1[index]!.id === clip.id);
    if (!sameIds) delta.captions = { cueCount: caps1.length, change: 'relaid' };
    else if (caps0.some((clip, index) => caps1[index]!.startFrame !== clip.startFrame || caps1[index]!.durationFrames !== clip.durationFrames)) delta.captions = { cueCount: caps1.length, change: 'shifted' };
    else if (caps0.some((clip, index) => !structuralEqual((clip as { block?: unknown }).block, (caps1[index] as { block?: unknown }).block))) delta.captions = { cueCount: caps1.length, change: 'restyled' };
  }

  const touched: V3ClipView[] = [];
  const shiftGroups = new Map<string, { trackId: string; byFrames: number; fromFrame: number; count: number; ids: string[] }>();
  const removedClipIds: string[] = [];
  const removedSource: NonNullable<V3Delta['removedSource']> = [];
  const sourceOf = (clip: TimelineClip): [string, number, number] | null => {
    if (clip.kind !== 'narrative' && clip.kind !== 'media' && clip.kind !== 'audio') return null;
    const outSec = clip.sourceOutSec ?? clip.sourceInSec + clip.durationFrames / Math.max(1, before.canvas.fps);
    return [clip.assetId, round3(clip.sourceInSec), round3(outSec)];
  };
  for (const [id, entry] of beforeClips) {
    if (entry.caption) continue;
    const next = afterClips.get(id);
    if (!next) {
      removedClipIds.push(id);
      const src = sourceOf(entry.clip);
      if (src) removedSource.push({ clipId: id, assetId: src[0], source: [src[1], src[2]], fromFrame: entry.clip.startFrame });
      continue;
    }
    if (entry.trackId === next.trackId && entry.clip === next.clip) continue;
    const contentChanged = entry.trackId !== next.trackId || !structuralEqualExcept(entry.clip, next.clip, 'startFrame');
    if (contentChanged) {
      touched.push(withLayout(renderV3Clip(next.clip, next.trackId, next.trackRole, after.canvas.fps, after.appearance.look), after, next.clip));
      const was = sourceOf(entry.clip);
      const now = sourceOf(next.clip);
      if (was && now && (now[1] > was[1] || now[2] < was[2])) {
        if (now[1] > was[1]) removedSource.push({ clipId: id, assetId: was[0], source: [was[1], now[1]], fromFrame: entry.clip.startFrame });
        if (now[2] < was[2]) removedSource.push({ clipId: id, assetId: was[0], source: [now[2], was[2]], fromFrame: next.clip.startFrame + next.clip.durationFrames });
      }
      continue;
    }
    const by = next.clip.startFrame - entry.clip.startFrame;
    if (by !== 0) {
      const key = `${next.trackId}:${by}`;
      const group = shiftGroups.get(key) ?? { trackId: next.trackId, byFrames: by, fromFrame: Number.POSITIVE_INFINITY, count: 0, ids: [] };
      group.count += 1;
      group.fromFrame = Math.min(group.fromFrame, entry.clip.startFrame);
      group.ids.push(id);
      shiftGroups.set(key, group);
    }
  }
  for (const [id, entry] of afterClips) {
    if (entry.caption || beforeClips.has(id)) continue;
    touched.push(withLayout(renderV3Clip(entry.clip, entry.trackId, entry.trackRole, after.canvas.fps, after.appearance.look), after, entry.clip));
  }
  const shifted: V3Delta['shifted'] = [];
  for (const group of shiftGroups.values()) {
    if (group.count >= V3_SHIFT_RULE_MIN) shifted.push({ trackId: group.trackId, fromFrame: group.fromFrame, byFrames: group.byFrames, count: group.count });
    else for (const id of group.ids) { const entry = afterClips.get(id)!; touched.push(withLayout(renderV3Clip(entry.clip, entry.trackId, entry.trackRole, after.canvas.fps, after.appearance.look), after, entry.clip)); }
  }
  touched.sort((left, right) => left.frames[0] - right.frames[0]);
  if (touched.length) {
    delta.clips = touched.slice(0, V3_DELTA_CLIP_LIMIT);
    if (touched.length > V3_DELTA_CLIP_LIMIT) notes.push(`Showing ${V3_DELTA_CLIP_LIMIT} of ${touched.length} changed clips — re-read get_state for the rest.`);
  }
  if (shifted.length) delta.shifted = shifted.sort((left, right) => left.fromFrame - right.fromFrame);
  if (removedClipIds.length) delta.removedClipIds = removedClipIds;
  let addedByTrackAsset: Map<string, Array<{ in: number; out: number; from: number; to: number }>> | null = null;
  if (removedSource.length) {
    addedByTrackAsset = new Map();
    for (const [otherId, other] of afterClips) {
      if (beforeClips.has(otherId)) continue;
      const src = sourceOf(other.clip);
      if (!src) continue;
      const bucketKey = `${other.trackId}\0${src[0]}`;
      const piece = { in: src[1], out: src[2], from: other.clip.startFrame, to: other.clip.startFrame + other.clip.durationFrames };
      const list = addedByTrackAsset.get(bucketKey);
      if (list) list.push(piece);
      else addedByTrackAsset.set(bucketKey, [piece]);
    }
  }
  const leftTimeline = removedSource.flatMap((entry) => {
    const trackId = beforeClips.get(entry.clipId)?.trackId;
    const kept: Array<{ in: number; out: number; from: number; to: number }> = [
      ...(addedByTrackAsset?.get(`${trackId}\0${entry.assetId}`) ?? []),
    ];
    const selfAfter = afterClips.get(entry.clipId);
    if (selfAfter && selfAfter.trackId === trackId) {
      const selfSrc = sourceOf(selfAfter.clip);
      if (selfSrc && selfSrc[0] === entry.assetId) {
        kept.push({ in: selfSrc[1], out: selfSrc[2], from: selfAfter.clip.startFrame, to: selfAfter.clip.startFrame + selfAfter.clip.durationFrames });
      }
    }
    kept.sort((a, b) => a.in - b.in);
    let pieces: Array<[number, number]> = [entry.source];
    for (const { in: keptIn, out: keptOut } of kept) {
      pieces = pieces.flatMap(([a, b]) => keptOut <= a || keptIn >= b ? [[a, b] as [number, number]] : [
        ...(keptIn > a ? [[a, keptIn] as [number, number]] : []),
        ...(keptOut < b ? [[keptOut, b] as [number, number]] : []),
      ]);
    }
    const near = (x: number, y: number) => Math.abs(x - y) < 0.002;
    return pieces.filter(([a, b]) => (b - a) * before.canvas.fps >= 1).map((source) => ({
      ...entry,
      source: [round3(source[0]), round3(source[1])] as [number, number],
      fromFrame: kept.find((piece) => near(piece.out, source[0]))?.to ?? kept.find((piece) => near(piece.in, source[1]))?.from ?? entry.fromFrame,
    }));
  });
  if (leftTimeline.length) delta.removedSource = leftTimeline;
  if (removedTracks.length || createdTracks.length) notes.push('Track set changed — track order values may have moved; re-read get_state only before a manage_tracks order call, not for clip edits.');
  if (delta.captions && delta.captions.change !== 'restyled') notes.push('Caption cues were re-derived; never address individual cues.');
  if (notes.length) delta.notes = notes;
  if ((before.timeline.transitions?.length || after.timeline.transitions?.length) && before.timeline.transitions !== after.timeline.transitions) {
    const lane0 = transitionsView(before);
    const lane1 = transitionsView(after);
    if (!structuralEqual(lane0, lane1)) delta.transitions = lane1;
  }
  return Object.keys(delta).length ? delta : null;
}
