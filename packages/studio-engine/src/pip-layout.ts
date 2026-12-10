import type { ClipPipLayout, EditorDocumentV2, EditorTrack, MediaTimelineClip, NarrativeTimelineClip, SemanticScene, TimelineClip } from './editor-document';
import { t } from './i18n';
import { cutoutCopy, cutoutCopyId } from './clip-cutout';
import { splitClipAtFrame } from './editor-document/commands/clip-geometry';
import { withPlacements } from './editor-document/placements';
import { fittedPlacement, isFullBox, normalizePlacement, type PictureRect } from './placement';
import { isUnderTalk, laneBeside, moveClipBeside, pictureOverTalk, pictureUnderTalk } from './track-stack';

export const PIP_TEMPLATES = [
  { id: 'smart' },
  { id: 'inset' },
  { id: 'dim' },
  { id: 'split' },
  { id: 'split-bottom' },
  { id: 'presenter' },
  { id: 'full', shotOnly: true },
  { id: 'backdrop', shotOnly: true },
  { id: 'cutout', retired: true },
  { id: 'cutout-small', retired: true },
] as const;
export const pipTemplateKey = (id: string) => `engine.pipTemplate.${id.replace(/-(\w)/g, (_, c: string) => c.toUpperCase())}`;
export type PipTemplate = typeof PIP_TEMPLATES[number]['id'];
export const PIP_PICKER_TEMPLATES = PIP_TEMPLATES.filter(template => !('retired' in template) && !('shotOnly' in template));
export type PipCorner = 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
export type PipSize = 'small' | 'medium' | 'large';
export interface PipOptions {
  template: PipTemplate;
  position?: PipCorner;
  size?: PipSize;
  mediaFit?: 'contain' | 'cover';
  speakerFit?: 'contain' | 'cover';
  speakerFocus?: { x: number; y: number };
}
export const DEFAULT_PIP_OPTIONS: PipOptions = { template: 'smart' };
export function validPipOptions(value: unknown): value is PipOptions {
  const row = value as PipOptions | null;
  return !!row && PIP_TEMPLATES.some(item => item.id === row.template)
    && (row.position === undefined || ['bottom-right', 'bottom-left', 'top-right', 'top-left'].includes(row.position))
    && (row.size === undefined || ['small', 'medium', 'large'].includes(row.size))
    && (row.mediaFit === undefined || ['contain', 'cover'].includes(row.mediaFit))
    && (row.speakerFit === undefined || ['contain', 'cover'].includes(row.speakerFit))
    && (row.speakerFocus === undefined || [row.speakerFocus?.x, row.speakerFocus?.y].every(value => typeof value === 'number' && value >= 0 && value <= 1));
}
export interface PipBox { x: number; y: number; w: number; h: number }
export interface PipGeometry {
  resolvedTemplate: Exclude<PipTemplate, 'smart'>;
  media: PipBox; speaker?: PipBox;
  mediaFit: 'contain' | 'cover'; speakerFit: 'contain' | 'cover'; speakerAnchorX: number; speakerAnchorY: number; speakerCutout?: boolean;
}
type Dimensions = { width: number; height: number };
const aspect = (value: Dimensions) => Math.max(1, value.width) / Math.max(1, value.height);
function fittedBox(canvas: Dimensions, asset: Dimensions, region: PipBox): PipBox {
  const ratio = aspect(canvas) / aspect(asset);
  const w = Math.min(region.w, region.h / ratio); const h = w * ratio;
  return { x: region.x + (region.w - w) / 2, y: region.y + (region.h - h) / 2, w, h };
}
export interface CaptionBand { top: number; bottom: number }
export function captionBandFor(style: { on?: boolean; yPct?: number; scale?: number; sub?: unknown } | undefined): CaptionBand | undefined {
  if (!style?.on || typeof style.yPct !== 'number') return undefined;
  const bottom = style.yPct / 100;
  return { top: bottom - (style.sub ? .14 : .08) * (style.scale ?? 1), bottom };
}
export function pipGeometry(template: PipTemplate, canvas: Dimensions, asset: Dimensions, options: Partial<PipOptions> = {}, source: Dimensions = canvas, captions?: CaptionBand): PipGeometry {
  const portrait = canvas.height > canvas.width;
  const selected = template === 'smart'
    ? portrait && aspect(asset) >= 1.2 ? 'split' : !portrait && aspect(asset) < .8 ? 'inset' : 'presenter'
    : template;
  const size = options.size ?? 'medium'; const factor = { small: .82, medium: 1, large: 1.18 }[size];
  const inset = (dimensions: Dimensions, presenter = false): PipBox => {
    const maxW = (portrait ? presenter ? .38 : .46 : .3) * factor;
    const maxH = (portrait ? .34 : .4) * factor;
    const fitted = fittedBox(canvas, dimensions, { x: 0, y: 0, w: maxW, h: maxH });
    const corner = options.position ?? 'bottom-right';
    const floor = captions && captions.bottom > .4 ? Math.min(.79, captions.top - .02) : .79;
    return { ...fitted, x: corner.endsWith('left') ? .04 : .96 - fitted.w, y: corner.startsWith('top') ? .06 : Math.max(.06, floor - fitted.h) };
  };
  const common = { resolvedTemplate: selected, mediaFit: options.mediaFit ?? (['full', 'presenter', 'cutout-small', 'split', 'split-bottom'].includes(selected) ? 'cover' : 'contain'), speakerFit: options.speakerFit ?? 'contain', speakerAnchorX: options.speakerFocus?.x ?? .5, speakerAnchorY: options.speakerFocus?.y ?? .5 } as const;
  if (selected === 'cutout-small') return { ...common, media: { x: 0, y: 0, w: 1, h: 1 }, speaker: inset(source, true), speakerCutout: true, speakerFit: 'contain' };
  if (selected === 'cutout') {
    const speaker = portrait ? { x: 0, y: .15, w: 1, h: .85 } : { x: .62, y: .1, w: .38, h: .9 };
    return { ...common, media: portrait ? { x: .04, y: .04, w: .92, h: .66 } : { x: .04, y: .06, w: .76, h: .86 }, speaker, speakerCutout: true, speakerFit: 'cover' };
  }
  if (selected === 'full') return { ...common, media: { x: 0, y: 0, w: 1, h: 1 } };
  if (selected === 'backdrop') return { ...common, media: { x: 0, y: 0, w: 1, h: 1 }, mediaFit: options.mediaFit ?? 'cover', speaker: { x: 0, y: 0, w: 1, h: 1 }, speakerFit: options.speakerFit ?? 'cover', speakerCutout: true };
  if (selected === 'presenter') return { ...common, media: { x: 0, y: 0, w: 1, h: 1 }, speaker: inset(source, true) };
  if (selected === 'split' || selected === 'split-bottom') {
    const after = selected === 'split-bottom';
    return { ...common,
      media: portrait ? { x: 0, y: after ? .5 : 0, w: 1, h: .5 } : { x: after ? .5 : 0, y: 0, w: .5, h: 1 },
      speaker: portrait ? { x: 0, y: after ? 0 : .5, w: 1, h: .5 } : { x: after ? 0 : .5, y: 0, w: .5, h: 1 },
      speakerFit: options.speakerFit ?? 'cover', speakerAnchorY: options.speakerFocus?.y ?? (source.height > source.width ? .4 : .5),
    };
  }
  if (selected === 'dim') return { ...common, media: fittedBox(canvas, asset, { x: .06, y: .06, w: .88, h: .72 }) };
  return { ...common, media: inset(asset) };
}
export const pipSpeakerCropped = (geometry: PipGeometry) => !!geometry.speaker && geometry.speakerFit === 'cover' && !geometry.speakerCutout;
export function resolvePipGeometry(options: PipOptions, canvas: Dimensions, asset: Dimensions, source: Dimensions = canvas, captions?: CaptionBand): PipGeometry {
  if (!validPipOptions(options)) throw new Error(t('engine.pip.invalid'));
  return pipGeometry(options.template, canvas, asset, options, source, captions);
}

export const DIM_BRIGHTNESS = .38;

export const CLIP_PIP_LAYOUTS = ['inset', 'presenter', 'split', 'split-bottom', 'dim', 'backdrop'] as const satisfies readonly ClipPipLayout['layout'][];
export const isClipPipLayout = (value: unknown): value is ClipPipLayout => {
  const row = value as ClipPipLayout | null;
  return !!row && typeof row === 'object' && (CLIP_PIP_LAYOUTS as readonly string[]).includes(row.layout)
    && (row.position === undefined || ['bottom-right', 'bottom-left', 'top-right', 'top-left'].includes(row.position))
    && (row.size === undefined || ['small', 'medium', 'large'].includes(row.size));
};

const ends = (clip: TimelineClip) => clip.startFrame + clip.durationFrames;
const overlaps = (clip: TimelineClip, from: number, to: number) => clip.startFrame < to && ends(clip) > from;
const spineOf = (document: EditorDocumentV2) => document.timeline.tracks.find(track => track.id === document.semantics.primaryNarrativeTrackId);
const assetDimensions = (document: EditorDocumentV2, assetId: string) => { const asset = document.assets[assetId]; return { width: asset?.metadata?.width ?? document.canvas.width, height: asset?.metadata?.height ?? document.canvas.height }; };
const captionBandOf = (document: EditorDocumentV2) => document.timeline.tracks.some(track => track.type === 'caption' && track.clips.length > 0) ? captionBandFor(document.appearance.captionStyle) : undefined;
const round2 = (value: number) => Math.round(value * 100) / 100;
const LAYOUT_TOLERANCE = .01;
const DIMMED = DIM_BRIGHTNESS * 1.05;
const SIZES: readonly PipSize[] = ['small', 'medium', 'large'];
const near = (a: number, b: number) => Math.abs(a - b) <= LAYOUT_TOLERANCE;
const sameBox = (a: PictureRect | undefined, b: PictureRect | undefined) => isFullBox(a) ? isFullBox(b) : !isFullBox(b) && near(a!.x, b!.x) && near(a!.y, b!.y) && near(a!.w, b!.w) && near(a!.h, b!.h);
const dimmed = (piece: NarrativeTimelineClip) => (piece.properties.filter?.brightness ?? 1) <= DIMMED;

function splitLayout(picture: PictureRect, speaker: PictureRect): 'split' | 'split-bottom' | null {
  const across = (start: 'x' | 'y', span: 'w' | 'h', other: 'x' | 'y', otherSpan: 'w' | 'h') => {
    if (![picture, speaker].every(box => near(box[other], 0) && near(box[otherSpan], 1)) || !near(picture[span] + speaker[span], 1)) return null;
    if (near(picture[start], 0) && near(speaker[start], picture[span])) return 'split' as const;
    if (near(speaker[start], 0) && near(picture[start], speaker[span])) return 'split-bottom' as const;
    return null;
  };
  return across('x', 'w', 'y', 'h') ?? across('y', 'h', 'x', 'w');
}

function windowLayout(document: EditorDocumentV2, clip: MediaTimelineClip, layout: 'inset' | 'presenter', box: PictureRect): ClipPipLayout {
  const position: PipCorner = `${box.y + box.h / 2 < .5 ? 'top' : 'bottom'}-${box.x + box.w / 2 < .5 ? 'left' : 'right'}`;
  const width = (size: PipSize) => {
    const geometry = cutawayGeometry(document, clip, { layout, position, size });
    return (layout === 'inset' ? geometry.media : geometry.speaker ?? geometry.media).w;
  };
  const size = [...SIZES].sort((left, right) => Math.abs(width(left) - box.w) - Math.abs(width(right) - box.w))[0]!;
  return { layout, position, size };
}

function coveringCopies(document: EditorDocumentV2, clipId: string): MediaTimelineClip[] | null {
  const spine = spineOf(document);
  const track = document.timeline.tracks.find(candidate => candidate.clips.some(clip => clip.id === clipId));
  const clip = track?.clips.find(candidate => candidate.id === clipId);
  if (!spine || !track || !clip) return null;
  const from = clip.startFrame; const to = ends(clip);
  const pieces = spine.clips.filter((piece): piece is NarrativeTimelineClip => piece.kind === 'narrative' && piece.enabled && overlaps(piece, from, to));
  const copies = document.timeline.tracks
    .filter(row => row.type === 'visual' && row !== spine && !row.hidden && row.stackOrder > track.stackOrder)
    .flatMap(row => row.clips.filter((copy): copy is MediaTimelineClip => copy.kind === 'media' && copy.enabled && !!copy.video?.personMatte && overlaps(copy, from, to)));
  const covered = (piece: NarrativeTimelineClip) => copies.some(copy => copy.assetId === piece.assetId && copy.startFrame <= Math.max(piece.startFrame, from) && ends(copy) >= Math.min(ends(piece), to));
  return pieces.length && pieces.every(covered) ? copies : null;
}

export function cutawayLayout(document: EditorDocumentV2, clipId: string): ClipPipLayout | null {
  const spine = spineOf(document);
  const track = document.timeline.tracks.find(candidate => candidate.clips.some(clip => clip.id === clipId));
  const clip = track?.clips.find(candidate => candidate.id === clipId);
  if (!spine || !track || clip?.kind !== 'media' || track === spine || track.type !== 'visual') return null;
  const pieces = spine.clips.filter((piece): piece is NarrativeTimelineClip => piece.kind === 'narrative' && piece.enabled && overlaps(piece, clip.startFrame, ends(clip)));
  if (!pieces.length) return null;
  const pictureFull = isFullBox(clip.box);
  if (pictureFull && !isUnderTalk(document, track) && coveringCopies(document, clipId)) return { layout: 'backdrop' };
  const speaker = pieces[0]!.box;
  if (!pieces.every(piece => sameBox(piece.box, speaker))) return null;
  if (!isFullBox(speaker) && !pictureFull) {
    const split = splitLayout(clip.box!, speaker!);
    if (split) return { layout: split };
  }
  if (isUnderTalk(document, track)) return isFullBox(speaker) ? null : windowLayout(document, clip, 'presenter', speaker!);
  if (!isFullBox(speaker)) return null;
  if (pieces.every(dimmed)) return { layout: 'dim' };
  return pictureFull ? null : windowLayout(document, clip, 'inset', clip.box!);
}

function withSpineCuts(document: EditorDocumentV2, frames: readonly number[]): EditorDocumentV2 {
  const spine = spineOf(document);
  if (!spine) return document;
  const usedIds = new Set(document.timeline.tracks.flatMap(track => track.clips.map(clip => clip.id)));
  const created = new Map<string, string[]>();
  let clips = spine.clips;
  for (const frame of frames) {
    const hit = clips.find(clip => clip.kind === 'narrative' && clip.startFrame < frame && ends(clip) > frame);
    if (!hit) continue;
    const split = splitClipAtFrame(hit, frame, document.canvas.fps, usedIds);
    for (const [left, right] of split.splitPairs) created.set(left, [...(created.get(left) ?? []), right]);
    clips = clips.flatMap(clip => clip === hit ? split.clips : [clip]);
  }
  if (!created.size) return document;
  const scenes: SemanticScene[] = document.semantics.scenes.map(scene => scene.clipIds.some(id => created.has(id))
    ? { ...scene, clipIds: scene.clipIds.flatMap(id => [id, ...(created.get(id) ?? [])]) }
    : scene);
  return {
    ...document,
    timeline: { ...document.timeline, tracks: document.timeline.tracks.map(track => track === spine ? { ...track, clips } : track) },
    semantics: { ...document.semantics, scenes },
  };
}

function laidSpine(document: EditorDocumentV2, segment: NarrativeTimelineClip, geometry: PipGeometry): NarrativeTimelineClip {
  let next: NarrativeTimelineClip = { ...segment };
  const layout = geometry.resolvedTemplate;
  if ((layout === 'presenter' || layout === 'split' || layout === 'split-bottom') && geometry.speaker) {
    const { box: _box, crop: _crop, radius: _radius, ...rest } = next;
    const placement = fittedPlacement(assetDimensions(document, segment.assetId), document.canvas, {
      fit: geometry.speakerFit,
      area: geometry.speaker,
      anchorX: geometry.speakerAnchorX,
      anchorY: geometry.speakerAnchorY,
    });
    next = { ...rest, ...placement, ...(segment.radius ? { radius: segment.radius } : {}) };
  }
  if (layout === 'dim') {
    const filter = segment.properties.filter ?? {};
    next.properties = { ...next.properties, filter: { ...filter, brightness: round2((filter.brightness ?? 1) * DIM_BRIGHTNESS) } };
  }
  return next;
}

const BOXED_LAYOUTS: ReadonlySet<string> = new Set(['presenter', 'split', 'split-bottom']);

function clearedSpine(segment: NarrativeTimelineClip, found: ClipPipLayout['layout'] | undefined): NarrativeTimelineClip {
  let next = segment;
  if (found && BOXED_LAYOUTS.has(found) && !isFullBox(next.box)) {
    const { box: _box, crop: _crop, radius: _radius, ...rest } = next;
    next = rest;
  }
  const filter = next.properties.filter;
  if (filter?.brightness != null && filter.brightness <= DIMMED) {
    const { brightness, ...others } = filter;
    const restored = round2(brightness / DIM_BRIGHTNESS);
    const kept = Math.abs(restored - 1) > .005 ? { ...others, brightness: restored } : others;
    const { filter: _filter, ...properties } = next.properties;
    next = { ...next, properties: Object.keys(kept).length ? { ...properties, filter: kept } : properties };
  }
  return next;
}

export type DroppedKeyframes = Array<'box' | 'follow'>;

function laidCutaway(clip: MediaTimelineClip, geometry: PipGeometry): { clip: MediaTimelineClip; dropped: DroppedKeyframes } {
  const reset = resetCutaway(clip, geometry.media);
  return { clip: { ...reset.clip, ...normalizePlacement({ box: geometry.media }) }, dropped: reset.dropped };
}

function resetCutaway(clip: MediaTimelineClip, box?: PictureRect): { clip: MediaTimelineClip; dropped: DroppedKeyframes } {
  const { pipLayout: _legacy, keyframes, box: _box, crop: _crop, radius: _radius, ...rest } = clip as MediaTimelineClip & { pipLayout?: unknown };
  const next: MediaTimelineClip = { ...rest };
  if (next.linkGroupId === clip.id + '-pip') delete next.linkGroupId;
  if (!keyframes) return { clip: next, dropped: [] };
  if (isFullBox(clip.box) && isFullBox(box)) return { clip: { ...next, keyframes }, dropped: [] };
  const { placement, follow, ...kept } = keyframes;
  const moves = placement?.some((key) => key.box);
  const crops = (placement ?? []).flatMap(({ box: _box, ...key }) => (key.crop ? [key] : []));
  const dropped: DroppedKeyframes = [...(moves ? ['box' as const] : []), ...(follow ? ['follow' as const] : [])];
  const remaining: NonNullable<MediaTimelineClip['keyframes']> = { ...kept, ...(crops.length ? { placement: crops } : {}) };
  return { clip: Object.keys(remaining).length ? { ...next, keyframes: remaining } : next, dropped };
}

function cutawayGeometry(document: EditorDocumentV2, clip: MediaTimelineClip, label: ClipPipLayout): PipGeometry {
  const spine = spineOf(document)?.clips.find((candidate): candidate is NarrativeTimelineClip => candidate.kind === 'narrative' && candidate.enabled && overlaps(candidate, clip.startFrame, ends(clip)));
  const source = spine ? assetDimensions(document, spine.assetId) : document.canvas;
  const options: PipOptions = { template: label.layout, ...(label.position ? { position: label.position } : {}), ...(label.size ? { size: label.size } : {}) };
  return resolvePipGeometry(options, document.canvas, assetDimensions(document, clip.assetId), source, captionBandOf(document));
}

function withSpineLayout(document: EditorDocumentV2, from: number, to: number, write: (segment: NarrativeTimelineClip) => NarrativeTimelineClip): EditorDocumentV2 {
  const spine = spineOf(document);
  if (!spine) return document;
  let changed = false;
  const clips = spine.clips.map(clip => {
    if (clip.kind !== 'narrative' || !overlaps(clip, from, to)) return clip;
    const next = write(clip);
    if (next !== clip) changed = true;
    return next;
  });
  return changed ? { ...document, timeline: { ...document.timeline, tracks: document.timeline.tracks.map(track => track === spine ? { ...track, clips } : track) } } : document;
}

const replaceClip = (document: EditorDocumentV2, clip: TimelineClip): EditorDocumentV2 => ({
  ...document,
  timeline: { ...document.timeline, tracks: document.timeline.tracks.map(track => track.clips.some(candidate => candidate.id === clip.id) ? { ...track, clips: track.clips.map(candidate => candidate.id === clip.id ? clip : candidate) } : track) },
});

export type SetCutawayLayoutResult = { ok: true; document: EditorDocumentV2; spineClipIds: string[]; droppedKeyframes: DroppedKeyframes } | { ok: false; code: 'clip-not-found' | 'invalid-command' | 'track-locked'; error: string };
export function setCutawayLayout(document: EditorDocumentV2, input: { clipId: string; layout: ClipPipLayout | null }): SetCutawayLayoutResult {
  const track = document.timeline.tracks.find(candidate => candidate.clips.some(clip => clip.id === input.clipId));
  const clip = track?.clips.find(candidate => candidate.id === input.clipId);
  if (!track || !clip) return { ok: false, code: 'clip-not-found', error: `Clip does not exist: ${input.clipId}` };
  if (clip.kind !== 'media' || track.type !== 'visual' || track.id === document.semantics.primaryNarrativeTrackId) {
    return { ok: false, code: 'invalid-command', error: 'A layout applies to a video or image clip laid over the story spine, not to the spine itself or a graphic.' };
  }
  if (input.layout !== null && !isClipPipLayout(input.layout)) {
    return { ok: false, code: 'invalid-command', error: `layout must be one of ${CLIP_PIP_LAYOUTS.join(', ')}, with optional position (corner) and size (small, medium, large).` };
  }
  const from = clip.startFrame; const to = ends(clip);
  const spine = spineOf(document);
  const found = cutawayLayout(document, clip.id)?.layout;
  const clear = (segment: NarrativeTimelineClip) => clearedSpine(segment, found);
  const behind = input.layout?.layout === 'backdrop';
  const touchesSpine = !!spine?.clips.some(segment => segment.kind === 'narrative' && overlaps(segment, from, to) && ((input.layout && !behind) || clear(segment) !== segment));
  if (spine?.locked && touchesSpine) return { ok: false, code: 'track-locked', error: `The story spine is locked: ${spine.id}. Unlock it to lay out a picture with the speaker.` };
  let next = withSpineLayout(document, from, to, clear);
  if (found === 'backdrop' && !behind) {
    const copies = coveringCopies(document, clip.id) ?? [];
    const own = new Set(copies.filter(copy => copy.startFrame >= from && ends(copy) <= to).map(copy => copy.id));
    const kept = document.timeline.tracks.filter(row => row.clips.some(copy => copies.includes(copy as MediaTimelineClip) && !own.has(copy.id))).sort((a, b) => b.stackOrder - a.stackOrder)[0];
    next = { ...next, timeline: { ...next.timeline, tracks: next.timeline.tracks.flatMap(row => {
      if (!row.clips.some(copy => own.has(copy.id))) return [row];
      const left = row.clips.filter(copy => !own.has(copy.id));
      return left.length || row.keepEmpty ? [{ ...row, clips: left }] : [];
    }) } };
    if (kept) next = moveClipBeside(next, clip.id, kept.id, 'above');
  }
  if (!input.layout) {
    const reset = resetCutaway(clip);
    next = pictureOverTalk(replaceClip(next, reset.clip), clip.id);
    return { ok: true, document: next, spineClipIds: [], droppedKeyframes: reset.dropped };
  }
  const geometry = cutawayGeometry(next, clip, input.layout);
  const picture = laidCutaway(clip, geometry);
  if (behind && spine) {
    next = moveClipBeside(replaceClip(next, picture.clip), clip.id, spine.id, 'above');
    if (!coveringCopies(next, clip.id)) {
      const lane = laneBeside(next, 'visual', next.timeline.tracks.find(row => row.clips.some(candidate => candidate.id === clip.id))!.id, 'above', from, to);
      const pieces = (spineOf(next)?.clips ?? []).filter((piece): piece is NarrativeTimelineClip => piece.kind === 'narrative' && piece.enabled && overlaps(piece, from, to));
      if (lane) {
        let laid = lane.document;
        for (const piece of pieces) {
          const copy = cutoutCopy(cutoutCopyId(laid, piece.id), piece, Math.max(piece.startFrame, from), Math.min(ends(piece), to), { people: true });
          laid = { ...laid, timeline: { ...laid.timeline, tracks: laid.timeline.tracks.map(row => row.id === lane.trackId ? { ...row, clips: [...row.clips, copy] } : row) } };
        }
        next = laid;
      }
    }
    return { ok: true, document: next, spineClipIds: [], droppedKeyframes: picture.dropped };
  }
  next = withSpineCuts(next, [from, to]);
  next = withSpineLayout(next, from, to, segment => laidSpine(next, segment, geometry));
  next = replaceClip(next, picture.clip);
  next = geometry.resolvedTemplate === 'presenter' ? pictureUnderTalk(next, clip.id) : pictureOverTalk(next, clip.id);
  const spineClipIds = (spineOf(next)?.clips ?? []).filter(segment => segment.kind === 'narrative' && overlaps(segment, from, to)).map(segment => segment.id);
  return { ok: true, document: next, spineClipIds, droppedKeyframes: picture.dropped };
}

const LEGACY_LAYOUT_LANE = /-layout-(backdrop|speaker)$/;
export function withSpineLayouts(document: EditorDocumentV2): EditorDocumentV2 {
  const legacy = (clip: TimelineClip): clip is MediaTimelineClip & { pipLayout: ClipPipLayout } => clip.kind === 'media' && !!(clip as { pipLayout?: unknown }).pipLayout;
  const lane = (track: EditorTrack) => LEGACY_LAYOUT_LANE.test(track.id);
  if (!document.timeline.tracks.some(track => lane(track) || track.clips.some(legacy))) return document;
  const laid = document.timeline.tracks.flatMap(track => track.id === document.semantics.primaryNarrativeTrackId || track.type !== 'visual' || track.hidden || lane(track) ? [] : track.clips.filter(legacy).filter(clip => clip.enabled && isClipPipLayout(clip.pipLayout)));
  const placed = withPlacements(document);
  let next: EditorDocumentV2 = {
    ...placed,
    timeline: { ...placed.timeline, tracks: placed.timeline.tracks.filter(track => !lane(track)).map(track => track.clips.some(legacy) ? { ...track, clips: track.clips.map(clip => legacy(clip) ? (({ pipLayout: _legacy, keyframes: _motion, ...rest }) => rest)(clip) : clip) } : track) },
  };
  for (const clip of [...laid].sort((a, b) => a.startFrame - b.startFrame)) {
    const from = clip.startFrame; const to = ends(clip);
    const geometry = cutawayGeometry(next, clip, clip.pipLayout);
    next = withSpineCuts(next, [from, to]);
    next = withSpineLayout(next, from, to, segment => laidSpine(next, clearedSpine(segment, undefined), geometry));
    if (geometry.resolvedTemplate === 'presenter') next = pictureUnderTalk(next, clip.id);
  }
  return next;
}

const labelled = (clip: TimelineClip) => clip.kind === 'narrative' && 'layout' in clip;
export function withoutLayoutLabels(document: EditorDocumentV2): EditorDocumentV2 {
  if (!document.timeline.tracks.some(track => track.clips.some(labelled))) return document;
  return {
    ...document,
    timeline: { ...document.timeline, tracks: document.timeline.tracks.map(track => track.clips.some(labelled) ? { ...track, clips: track.clips.map(clip => labelled(clip) ? (({ layout: _layout, ...rest }) => rest)(clip as TimelineClip & { layout?: unknown }) as TimelineClip : clip) } : track) },
  };
}
