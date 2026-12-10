
import type { ThemeId } from './theme';
import type { DocumentLook } from './look';
import type { HandoffItem } from './editor-document/types';
import { type Clip, editedDuration, spans } from './trim';
import { BASE_CAPTION_FONT_PX, DEFAULT_CAPTION_PRESET, DEFAULT_SUB_CAPTION_PRESET, getCaptionPreset } from './caption-presets';
import { mintIdSuffix } from './deterministic-ids';
import { PLACEMENT_AT_FUNCTION, vacancyBox, type PlacementEase } from './placement';

export type BlockKind = 'caption' | 'title' | 'stat' | 'list' | 'transition' | 'custom' | 'media';

export type Slots = Record<string, unknown>;

export interface NormBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface MediaRef {
  type: 'image' | 'video';
  url: string;
}

export interface Block {
  id: string;
  templateId: string;
  slots: Slots;
  startSec: number;
  durationSec: number;
  trackIndex: number;
  box?: NormBox;
  contentBox?: NormBox;
  fitScale?: number;
  autoFit?: false;
  bg?: string;
  border?: string;
  opacity?: number;
  radius?: number;
  rotation?: number;
  motion?: { speed?: number; delaySec?: number; off?: true };
  scale?: number;
  vars?: Record<string, string>;
  label?: string;
}

export interface StudioVideo {
  url: string;
  durationSec: number;
  sourceWidth?: number;
  sourceHeight?: number;
}

export interface VideoShot extends Clip {
  id: string;
  srcStart: number;
  srcEnd: number;
  src?: string;
  srcSig?: string;
  box?: NormBox;
  crop?: NormBox;
  radius?: number;
  partnerBlockId?: string;
  objectMatte?: import('./object-matte').ObjectMatte;
  filter?: ShotFilter;
  transIn?: CutTransition;
  volumeDb?: number;
  audioMuted?: boolean;
  audioFadeInSec?: number;
  audioFadeOutSec?: number;
  placementKeys?: TimedPlacementKey[];
}

export interface TimedPlacementKey {
  atSec: number;
  box?: NormBox;
  crop?: NormBox;
  ease?: PlacementEase;
}

export type GalleryTransitionEffect =
  | 'slide'
  | 'whippan'
  | 'whipspin'
  | 'zoominout'
  | 'camerashake'
  | 'stretchslide'
  | 'flash'
  | 'blur'
  | 'bloom'
  | 'lightleak'
  | 'grayscale'
  | 'pixelize'
  | 'squares'
  | 'clockwipe'
  | 'heart'
  | 'eyeblink'
  | 'cube'
  | 'doorway'
  | 'pageflip'
  | 'popin'
  | 'swirl'
  | 'ripple'
  | 'vhs'
  | 'tvoff';
export type CutTransitionEffect =
  | 'fade'
  | 'fadeblack'
  | 'directional'
  | 'directionalwipe'
  | 'circleopen'
  | 'windowslice'
  | 'crosszoom'
  | 'rotatescale'
  | 'glitch'
  | 'dreamy'
  | GalleryTransitionEffect;
export type TransitionDirection = 'up' | 'down' | 'left' | 'right';
export interface CutTransition {
  prevId: string;
  effect: CutTransitionEffect;
  durationSec: number;
  direction?: TransitionDirection;
}
export interface CompositionTransition {
  id: string;
  startSec: number;
  durationSec: number;
  effect: CutTransitionEffect;
  direction?: TransitionDirection;
}
export const MAX_TRANSITION_SEC = 4;
export const CUT_TRANSITION_EFFECTS: { id: CutTransitionEffect; name: string }[] = [
  { id: 'fade', name: 'common.dissolve' },
  { id: 'fadeblack', name: 'common.dipBlack' },
  { id: 'flash', name: 'common.flash' },
  { id: 'blur', name: 'common.defocus' },
  { id: 'directional', name: 'common.push' },
  { id: 'slide', name: 'common.slideOver' },
  { id: 'whippan', name: 'common.whipPan' },
  { id: 'directionalwipe', name: 'common.wipe' },
  { id: 'zoominout', name: 'common.zoomThrough' },
  { id: 'crosszoom', name: 'common.crossZoom' },
  { id: 'camerashake', name: 'common.shake' },
  { id: 'whipspin', name: 'common.whipSpin' },
  { id: 'rotatescale', name: 'common.rotate' },
  { id: 'stretchslide', name: 'common.stretchSlide' },
  { id: 'circleopen', name: 'common.circle' },
  { id: 'clockwipe', name: 'common.clockWipe' },
  { id: 'heart', name: 'common.heartWipe' },
  { id: 'eyeblink', name: 'common.blink' },
  { id: 'windowslice', name: 'common.blinds' },
  { id: 'squares', name: 'common.squares' },
  { id: 'pixelize', name: 'common.pixelate' },
  { id: 'cube', name: 'common.cube' },
  { id: 'doorway', name: 'common.doorway' },
  { id: 'pageflip', name: 'common.pageTurn' },
  { id: 'popin', name: 'common.popIn' },
  { id: 'bloom', name: 'common.bloom' },
  { id: 'lightleak', name: 'common.lightLeak' },
  { id: 'grayscale', name: 'common.fadeToGray' },
  { id: 'glitch', name: 'common.glitch' },
  { id: 'vhs', name: 'common.vhs' },
  { id: 'tvoff', name: 'common.tvOff' },
  { id: 'swirl', name: 'common.swirl' },
  { id: 'ripple', name: 'common.ripple' },
  { id: 'dreamy', name: 'common.wave' },
];
export const DIRECTIONAL_TRANSITIONS: ReadonlySet<CutTransitionEffect> = new Set(['directional', 'directionalwipe', 'slide', 'whippan', 'stretchslide']);

export interface VideoShotTimelinePlacement {
  shotId: string;
  startSec: number;
  endSec: number;
  box?: NormBox;
}

function placedShotSpans(shots: VideoShot[], placements?: readonly VideoShotTimelinePlacement[]) {
  if (placements === undefined) return spans(shots).map((span) => ({ ...span, placement: undefined }));
  const byId = new Map(placements.map((placement) => [placement.shotId, placement]));
  return shots.flatMap((clip, index) => {
    const placement = byId.get(clip.id);
    if (!placement) return [];
    return [{ clip, index, editedStart: placement.startSec, editedEnd: placement.endSec, placement }];
  }).sort((left, right) => left.editedStart - right.editedStart || left.index - right.index);
}

export function videoShotTimelineSpans(shots: VideoShot[], placements?: readonly VideoShotTimelinePlacement[]) {
  return placedShotSpans(shots, placements);
}

export interface TransitionWindow {
  id: string;
  start: number;
  end: number;
  cut: number | null;
  effect: CutTransitionEffect;
  dir: TransitionDirection;
}

export function transitionWindows(
  transitions: readonly CompositionTransition[] | undefined,
  shots: VideoShot[],
  placements?: readonly VideoShotTimelinePlacement[],
): TransitionWindow[] {
  if (!transitions?.length) return [];
  const spans = placedShotSpans(shots, placements);
  const cuts: number[] = [];
  for (let i = 1; i < spans.length; i++) {
    if (Math.abs(spans[i]!.editedStart - spans[i - 1]!.editedEnd) <= 1e-3) cuts.push(spans[i]!.editedStart);
  }
  return transitions
    .filter((transition) => transition.durationSec > 0)
    .map((transition) => {
      const start = Math.max(0, transition.startSec);
      const end = start + Math.min(MAX_TRANSITION_SEC, transition.durationSec);
      const middle = (start + end) / 2;
      const inside = cuts.filter((at) => at > start + 1e-3 && at < end - 1e-3);
      const cut = inside.length ? inside.reduce((best, at) => (Math.abs(at - middle) < Math.abs(best - middle) ? at : best)) : null;
      return { id: transition.id, start, end, cut, effect: transition.effect, dir: transition.direction ?? 'left' };
    })
    .sort((left, right) => left.start - right.start);
}

const SPLIT_TOLERANCE_SEC = 0.02;

export function isSourceSplit(a: { srcEnd: number }, b: { srcStart: number }, sameSource: boolean): boolean {
  return sameSource && Math.abs(a.srcEnd - b.srcStart) <= SPLIT_TOLERANCE_SEC;
}

export function transitionHandleTime(side: 'pre' | 'post', seg: { srcStart: number; srcEnd: number }, over: number, rate: number, split: boolean): number {
  if (side === 'pre') return split ? seg.srcStart : Math.max(0, seg.srcStart - over * rate);
  return split ? Math.max(seg.srcStart, seg.srcEnd - HELD_FRAME_SEC) : seg.srcEnd + over * rate;
}
const HELD_FRAME_SEC = 0.001;

export type ColorTriple = [number, number, number];

export interface ShotFilter {
  brightness?: number;
  contrast?: number;
  saturate?: number;
  exposure?: number;
  temperature?: number;
  tint?: number;
  lift?: ColorTriple;
  gamma?: ColorTriple;
  gain?: ColorTriple;
  input?: string;
  lut?: string;
  lutMix?: number;
  portrait?: import('./portrait').PortraitLook;
  effects?: import('./picture-effects').PictureEffect[];
}

export function shotFilterCss(f?: ShotFilter): string {
  if (!f) return 'none';
  const clamp = (x: number, lo: number) => Math.min(3, Math.max(lo, Math.round(x * 100) / 100));
  const parts: string[] = [];
  if (f.brightness != null && f.brightness !== 1) parts.push(`brightness(${clamp(f.brightness, 0.2)})`);
  if (f.contrast != null && f.contrast !== 1) parts.push(`contrast(${clamp(f.contrast, 0.2)})`);
  if (f.saturate != null && f.saturate !== 1) parts.push(`saturate(${clamp(f.saturate, 0)})`);
  return parts.length ? parts.join(' ') : 'none';
}

export const VOLUME_DB_MIN = -60;
export const VOLUME_DB_MAX = 20;
export const SHOT_FADE_MAX_SEC = 10;

export function dbToGain(db: number): number {
  if (db <= VOLUME_DB_MIN) return 0;
  return Math.pow(10, db / 20);
}

export function shotGain(s: Pick<VideoShot, 'volumeDb' | 'audioMuted'>): number {
  if (s.audioMuted) return 0;
  return s.volumeDb == null ? 1 : dbToGain(s.volumeDb);
}

export function fadeShape(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

export function shotFadeAt(s: Pick<VideoShot, 'audioFadeInSec' | 'audioFadeOutSec'>, tLocal: number, lenSec: number): number {
  let f = 1;
  if (s.audioFadeInSec) f *= fadeShape(tLocal / s.audioFadeInSec);
  if (s.audioFadeOutSec) f *= fadeShape((lenSec - tLocal) / s.audioFadeOutSec);
  return f;
}

export const SPLICE_FADE_SEC = 0.03;

export function shotsContiguous(a: Pick<VideoShot, 'src' | 'srcEnd'>, b: Pick<VideoShot, 'src' | 'srcStart'>): boolean {
  return (a.src ?? null) === (b.src ?? null) && Math.abs(a.srcEnd - b.srcStart) < 1e-3;
}

export function spliceFadeAt(tLocal: number, lenSec: number, headSpliced: boolean, tailSpliced: boolean): number {
  const d = Math.min(SPLICE_FADE_SEC, lenSec / 2);
  let f = 1;
  if (headSpliced && d > 0) f *= fadeShape(tLocal / d);
  if (tailSpliced && d > 0) f *= fadeShape((lenSec - tLocal) / d);
  return f;
}

export function segmentFadeFn(
  s: Pick<VideoShot, 'audioFadeInSec' | 'audioFadeOutSec'>,
  lenSec: number,
  headSpliced: boolean,
  tailSpliced: boolean,
): ((tLocal: number) => number) | null {
  const own = !!(s.audioFadeInSec || s.audioFadeOutSec);
  if (!own && !headSpliced && !tailSpliced) return null;
  return (tLocal: number) => (own ? shotFadeAt(s, tLocal, lenSec) : 1) * spliceFadeAt(tLocal, lenSec, headSpliced, tailSpliced);
}

export function shotGainAt(s: Pick<VideoShot, 'volumeDb' | 'audioMuted' | 'audioFadeInSec' | 'audioFadeOutSec'>, tLocal: number, lenSec: number): number {
  const g = shotGain(s);
  return g <= 0 ? 0 : g * shotFadeAt(s, tLocal, lenSec);
}

export function patchShotAudio<T extends VideoShot>(s: T, patch: { volumeDb?: number; mute?: boolean; fadeInSec?: number; fadeOutSec?: number }): T {
  const { volumeDb: _v, audioMuted: _m, audioFadeInSec: _fi, audioFadeOutSec: _fo, ...rest } = s;
  const db = patch.volumeDb != null ? Math.max(VOLUME_DB_MIN, Math.min(VOLUME_DB_MAX, patch.volumeDb)) : s.volumeDb;
  const muted = patch.mute != null ? patch.mute : s.audioMuted;
  const fade = (v: number | undefined) => (v == null ? undefined : Math.round(Math.max(0, Math.min(SHOT_FADE_MAX_SEC, v)) * 1000) / 1000);
  const fi = patch.fadeInSec != null ? fade(patch.fadeInSec) : s.audioFadeInSec;
  const fo = patch.fadeOutSec != null ? fade(patch.fadeOutSec) : s.audioFadeOutSec;
  return {
    ...(rest as T),
    ...(db != null && db !== 0 ? { volumeDb: Math.round(db * 10) / 10 } : {}),
    ...(muted ? { audioMuted: true } : {}),
    ...(fi ? { audioFadeInSec: fi } : {}),
    ...(fo ? { audioFadeOutSec: fo } : {}),
  };
}

export interface CaptionStyle {
  on?: boolean;
  preset: string;
  animation?: import('./caption-animations').CaptionAnimationId;
  yPct: number;
  xPct?: number;
  wPct?: number;
  scale: number;
  hPct?: number;
  color?: string;
  accentColor?: string;
  strokeColor?: string;
  strokeWidth?: number;
  emphasis?: string;
  bold?: boolean;
  font?: string;
  bg?: string | null;
  sub?: { animation?: import('./caption-animations').CaptionAnimationId; preset?: string; color?: string; bg?: string | null; bold?: boolean; font?: string; yPct?: number; xPct?: number; wPct?: number; scale?: number; hPct?: number; lang?: string };
  template?: import('./caption-template').CaptionTemplate;
  templateProps?: import('./caption-template').CaptionTemplateProps;
}

export interface Composition {
  width: number;
  height: number;
  theme: ThemeId;
  video: StudioVideo | null;
  blocks: Block[];
  shots?: VideoShot[];
  palette?: Record<string, string>;
  captionStyle?: Partial<CaptionStyle>;
  look?: DocumentLook;
  handoff?: HandoffItem[];
  editingSkills?: string[];
  brand?: import('@pireel/studio-engine/project-brand-metadata').PlaybookSnapshot | null;
  skillId?: string;
  audioTracks?: import('./audio-tracks').AudioClip[];
  audioDenoise?: { strength: number };
  audioLoudness?: { targetLufs: number; gainDb: number };
  transitions?: CompositionTransition[];
  backdrop?: SourceBackdrop;
  spineStackOrder?: number;
}

export type SourceBackdrop = 'blur';

export function emptyComposition(): Composition {
  return { width: 1920, height: 1080, theme: 'general', video: null, blocks: [], shots: [] };
}

export function videoTrackShots(comp: Composition): VideoShot[] {
  if (comp.shots !== undefined) return comp.shots;
  return comp.video
    ? [{ id: 'legacy-main', srcStart: 0, srcEnd: comp.video.durationSec }]
    : [];
}

export function hasVideoTrackContent(comp: Composition): boolean {
  return videoTrackShots(comp).length > 0;
}

let _shotUid = 0;
export function shotId(): string {
  return `shot${mintIdSuffix(() => ({ ordinal: ++_shotUid, suffix: String(Math.floor(performance.now())) }))}`;
}

export function shotsFromSentences(sentences: { start: number }[], videoDurationSec: number): VideoShot[] {
  const cuts = [...new Set(sentences.map((s) => Math.min(videoDurationSec, Math.max(0, Math.round(s.start * 10) / 10))))].sort((a, b) => a - b);
  if (!cuts.length || cuts[0]! > 0) cuts.unshift(0);
  const shots: VideoShot[] = [];
  for (let i = 0; i < cuts.length; i++) {
    const srcStart = cuts[i]!;
    const srcEnd = i + 1 < cuts.length ? cuts[i + 1]! : videoDurationSec;
    if (srcEnd - srcStart < 0.05) continue;
    shots.push({ id: shotId(), srcStart, srcEnd });
  }
  return shots;
}

const r4 = (value: number) => Math.round(value * 10000) / 10000;

export interface SpineKeyframe {
  at: number;
  box?: NormBox;
  crop?: NormBox;
  radius?: number;
}

const sameRect = (left: NormBox | undefined, right: NormBox | undefined, fallback?: NormBox) => {
  const a = left ?? fallback;
  const b = right ?? fallback;
  if (!a || !b) return !a && !b;
  return a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;
};
const FULL_BOX: NormBox = { x: 0, y: 0, w: 1, h: 1 };

export function videoFrameKeyframes(shots: VideoShot[], placements?: readonly VideoShotTimelinePlacement[]): SpineKeyframe[] {
  const final: SpineKeyframe[] = [];
  for (const { clip, editedStart, placement } of placedShotSpans(shots, placements)) {
    const box = placement ? placement.box : clip.box;
    const key: SpineKeyframe = {
      at: editedStart,
      ...(box ? { box } : {}),
      ...(clip.crop ? { crop: clip.crop } : {}),
      ...(clip.radius ? { radius: clip.radius } : {}),
    };
    const prev = final[final.length - 1];
    if (prev && sameRect(prev.box, key.box, FULL_BOX) && sameRect(prev.crop, key.crop) && (prev.radius ?? 0) === (key.radius ?? 0)) continue;
    final.push(key);
  }
  return final;
}

const num4 = (value: number) => String(r4(value));
const boxVars = (key: SpineKeyframe) => {
  const box = key.box ?? FULL_BOX;
  return `bx: ${num4(box.x)}, by: ${num4(box.y)}, bw: ${num4(box.w)}, bh: ${num4(box.h)}, r: ${num4(key.radius ?? 0)}`;
};
const cropVars = (key: SpineKeyframe) => (key.crop
  ? `c: 1, cx: ${num4(key.crop.x)}, cy: ${num4(key.crop.y)}, cw: ${num4(key.crop.w)}, ch: ${num4(key.crop.h)}`
  : 'c: 0');

export function videoFrameTimelineBody(
  shots: VideoShot[],
  placements?: readonly VideoShotTimelinePlacement[],
  transitions?: readonly TransitionWindow[],
): string {
  const sp = placedShotSpans(shots, placements);
  if (sp.length === 0) return '';
  const total = sp[sp.length - 1]!.editedEnd;
  const final = videoFrameKeyframes(shots, placements);
  if (!final.length) return '';
  const keyed = sp.flatMap(({ clip }) => (clip.placementKeys?.length
    ? [{ clip, keys: clip.placementKeys.map(({ atSec, ...key }) => ({ frame: atSec, ...key })) }]
    : []));
  const windowAt = (at: number) => transitions?.find((window) => window.cut != null && Math.abs(window.cut - at) < 1e-3);
  const lines: string[] = [
    `var F = { ${boxVars(final[0]!)}, ${cropVars(final[0]!)}, k: -1, s: 0 };`,
    `if (!('cx' in F)) { F.cx = 0; F.cy = 0; F.cw = 1; F.ch = 1; }`,
    `var S = window.__hfSpine = {};`,
    ...(keyed.length ? [`var KEYS = ${JSON.stringify(keyed.map((entry) => entry.keys))};`, `var placementAt = (${PLACEMENT_AT_FUNCTION});`] : ['var KEYS = [], placementAt = null;']),
    `var sync = function () { ` +
      `var base = { box: { x: F.bx, y: F.by, w: F.bw, h: F.bh }, crop: F.c > 0.5 ? { x: F.cx, y: F.cy, w: F.cw, h: F.ch } : null, radius: F.r }; ` +
      `var keys = placementAt && F.k >= 0 ? KEYS[Math.round(F.k)] : null; ` +
      `var p = keys ? placementAt(base, keys, tl.time() - F.s) : base; ` +
      `S.box = p.box || { x: 0, y: 0, w: 1, h: 1 }; S.crop = p.crop || null; S.radius = F.r; ` +
      `if (window.__hfSpineApply) window.__hfSpineApply(S); };`,
    `tl.eventCallback('onUpdate', sync);`,
    `tl.set(F, { ${boxVars(final[0]!)}, ${cropVars(final[0]!)} }, 0);`,
  ];
  for (let i = 1; i < final.length; i++) {
    const key = final[i]!;
    const previous = final[i - 1]!;
    const window = windowAt(key.at);
    if (!window) {
      lines.push(`tl.set(F, { ${boxVars(key)}, ${cropVars(key)} }, ${cutAt(key.at)});`);
      continue;
    }
    const dur = Math.max(1e-3, window.end - window.start);
    const from = window.start;
    const tweenCrop = !!previous.crop && !!key.crop;
    if (!tweenCrop && !sameRect(previous.crop, key.crop)) lines.push(`tl.set(F, { ${cropVars(key)} }, ${cutAt(from)});`);
    lines.push(`tl.to(F, { duration: ${n(dur)}, ease: 'power2.inOut', ${boxVars(key)}${tweenCrop ? `, ${cropVars(key)}` : ''} }, ${n(from)});`);
  }
  for (const { clip, editedStart } of keyed.length ? sp : []) {
    const index = keyed.findIndex((entry) => entry.clip === clip);
    lines.push(`tl.set(F, { k: ${index}, s: ${n(editedStart)} }, ${cutAt(editedStart)});`);
  }
  lines.push(`tl.set(F, {}, ${n(total)});`, 'sync();');
  return lines.join('\n');
}

export function editedVideoDuration(comp: Composition): number {
  return editedDuration(videoTrackShots(comp));
}

export function audioClipTimelineEnd(c: import('./audio-tracks').AudioClip): number | null {
  const start = Math.max(0, c.startSec ?? 0);
  const inSec = Math.max(0, c.inSec ?? 0);
  const cap = c.durationSec;
  const outSec = c.outSec ?? cap;
  if (outSec == null || !Number.isFinite(outSec)) return null;
  const speed = Math.max(0.5, Math.min(2, c.speed ?? 1));
  return start + Math.max(0, Math.min(cap ?? outSec, outSec) - inSec) / speed;
}

export function totalDuration(comp: Composition): number {
  let max = editedVideoDuration(comp);
  for (const b of comp.blocks) if (b.startSec + b.durationSec > max) max = b.startSec + b.durationSec;
  for (const a of comp.audioTracks ?? []) {
    const end = audioClipTimelineEnd(a);
    if (end != null && end > max) max = end;
  }
  return Math.max(0.1, max);
}

export function hasTimelineContent(comp: Composition): boolean {
  return hasVideoTrackContent(comp) || comp.blocks.length > 0 || (comp.audioTracks?.length ?? 0) > 0;
}

export function trackCount(comp: Composition): number {
  let max = 0;
  for (const b of comp.blocks) if (b.trackIndex > max) max = b.trackIndex;
  return max + 1;
}

export function freeTrack(blocks: Block[], startSec: number, durationSec: number, preferred = 2): number {
  const end = startSec + durationSec;
  for (let t = Math.max(1, preferred); ; t++) {
    const clash = blocks.some((b) => b.trackIndex === t && b.startSec < end - 1e-3 && b.startSec + b.durationSec > startSec + 1e-3);
    if (!clash) return t;
  }
}

export const n = (x: number) => (Math.round(x * 1000) / 1000).toString();
const cutAt = (x: number) => (Math.floor(Math.max(0, x) * 1000 + 1e-6) / 1000).toString();
export const pct = (v: number) => `${n(v * 100)}%`;


export interface SlotSpec {
  type: 'text' | 'text[]' | 'words' | 'image' | 'enum' | 'json';
  label: string;
  required?: boolean;
  options?: string[];
}

export interface Rendered {
  innerHtml: string;
  timelineBody: string;
}

export interface Template {
  id: string;
  name: string;
  kind: BlockKind;
  defaultTrackIndex: number;
  slots: Record<string, SlotSpec>;
  render(slots: Slots, blockId: string, startSec?: number, durationSec?: number): Rendered;
}

const REGISTRY = new Map<string, Template>();
const BUILT_IN_TEMPLATE_KINDS: Readonly<Record<string, BlockKind>> = {
  custom: 'custom',
  title: 'title',
  stat: 'stat',
  list: 'list',
  transition: 'transition',
  caption: 'caption',
  media: 'media',
};

const fallbackTemplate = (id: string): Template => ({
  id,
  name: id,
  kind: BUILT_IN_TEMPLATE_KINDS[id] ?? 'custom',
  defaultTrackIndex: 2,
  slots: {},
  render: (slots) => ({
    innerHtml: typeof slots.innerHtml === 'string' ? slots.innerHtml : '<div></div>',
    timelineBody: typeof slots.timelineBody === 'string' ? slots.timelineBody : '',
  }),
});

export function registerTemplate(t: Template): void {
  REGISTRY.set(t.id, t);
}
export function getTemplate(id: string): Template {
  if (id.startsWith('look:')) return REGISTRY.get('look') ?? fallbackTemplate(id);
  return REGISTRY.get(id) ?? REGISTRY.get('custom') ?? fallbackTemplate(id);
}
export function renderBlock(block: Block): Rendered {
  return getTemplate(block.templateId).render(block.slots, block.id, block.startSec, block.durationSec);
}

export function blockKind(block: Block): BlockKind {
  return getTemplate(block.templateId).kind;
}

export function isSentenceCaption(block: Block): boolean {
  return blockKind(block) === 'caption' && !block.box;
}

export const PLACE_ANCHORS = ['top-left', 'top', 'top-right', 'left', 'center', 'right', 'bottom-left', 'bottom', 'bottom-right'] as const;
export type PlaceAnchor = (typeof PLACE_ANCHORS)[number];

export interface PlaceBlockInput {
  anchor?: PlaceAnchor;
  xPct?: number;
  yPct?: number;
  dxPct?: number;
  dyPct?: number;
  scale?: number;
  widthPct?: number;
  heightPct?: number;
}

export function zoneOf(box: NormBox): string {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const col = cx < 1 / 3 ? 'left' : cx > 2 / 3 ? 'right' : '';
  const row = cy < 1 / 3 ? 'top' : cy > 2 / 3 ? 'bottom' : '';
  return row && col ? `${row}-${col}` : row || col || 'center';
}

const PLACE_MARGIN = 0.03;
const round4 = (v: number) => Math.round(v * 10000) / 10000;

export function placementFramingNotes(shots: VideoShot[], startSec: number, durationSec: number): string[] {
  const from = startSec;
  const to = startSec + Math.max(0, durationSec);
  const r1 = (v: number) => Math.round(v * 10) / 10;
  const notes: string[] = [];
  for (const sp of spans(shots)) {
    if (sp.editedEnd <= from || sp.editedStart >= to) continue;
    const box = sp.clip.box;
    if (!box || (box.w >= 0.999 && box.h >= 0.999)) continue;
    const free = vacancyBox(box);
    notes.push(`${r1(sp.editedStart)}–${r1(sp.editedEnd)}s the video sits in the ${zoneOf(box)} area (box ${r1(box.x * 100)}%,${r1(box.y * 100)}% ${r1(box.w * 100)}×${r1(box.h * 100)}%)${free ? `; the free area is the ${zoneOf(free)} (box ${r1(free.x * 100)}%,${r1(free.y * 100)}% ${r1(free.w * 100)}×${r1(free.h * 100)}%)` : ''}`);
  }
  return notes;
}

export function applyBlockPlacement(block: Block, input: PlaceBlockInput): Block | null {
  const box0 = block.box;
  if (!box0) return null;
  let { x, y, w, h } = box0;
  let scaled = false;
  if (typeof input.scale === 'number' && Number.isFinite(input.scale) && input.scale !== 1) {
    const k = Math.min(2, Math.max(0.4, input.scale));
    const nw = Math.min(1, Math.max(0.04, w * k));
    const nh = Math.min(1, Math.max(0.03, h * k));
    x += (w - nw) / 2;
    y += (h - nh) / 2;
    w = nw;
    h = nh;
    scaled = true;
  }
  if (typeof input.widthPct === 'number' && Number.isFinite(input.widthPct)) {
    const nextWidth = Math.min(1, Math.max(0.04, input.widthPct / 100));
    if (nextWidth !== w) {
      x += (w - nextWidth) / 2;
      w = nextWidth;
      scaled = true;
    }
  }
  if (typeof input.heightPct === 'number' && Number.isFinite(input.heightPct)) {
    const nextHeight = Math.min(1, Math.max(0.03, input.heightPct / 100));
    if (nextHeight !== h) {
      y += (h - nextHeight) / 2;
      h = nextHeight;
      scaled = true;
    }
  }
  let placed = false;
  if (input.anchor && (PLACE_ANCHORS as readonly string[]).includes(input.anchor)) {
    x = input.anchor.includes('left') ? PLACE_MARGIN : input.anchor.includes('right') ? 1 - w - PLACE_MARGIN : (1 - w) / 2;
    y = input.anchor.includes('top') ? PLACE_MARGIN : input.anchor.includes('bottom') ? 1 - h - PLACE_MARGIN : (1 - h) / 2;
    placed = true;
  } else if (typeof input.xPct === 'number' || typeof input.yPct === 'number') {
    if (typeof input.xPct === 'number' && Number.isFinite(input.xPct)) {
      x = input.xPct / 100;
      placed = true;
    }
    if (typeof input.yPct === 'number' && Number.isFinite(input.yPct)) {
      y = input.yPct / 100;
      placed = true;
    }
  } else if (typeof input.dxPct === 'number' || typeof input.dyPct === 'number') {
    const ndx = Number(input.dxPct) || 0;
    const ndy = Number(input.dyPct) || 0;
    if (ndx || ndy) {
      x += ndx / 100;
      y += ndy / 100;
      placed = true;
    }
  }
  if (!placed && !scaled) return null;
  x = round4(Math.min(Math.max(x, 0), Math.max(0, 1 - w)));
  y = round4(Math.min(Math.max(y, 0), Math.max(0, 1 - h)));
  const dx = x - box0.x;
  const dy = y - box0.y;
  const next: Block = { ...block, box: { x, y, w: round4(w), h: round4(h) } };
  if (scaled) next.contentBox = undefined;
  else if (block.contentBox) next.contentBox = { ...block.contentBox, x: block.contentBox.x + dx, y: block.contentBox.y + dy };
  return next;
}

export const DEFAULT_CAPTION_WIDTH_PCT = 56;

export function resolveCaptionStyle(comp: Pick<Composition, 'captionStyle' | 'blocks'>): CaptionStyle {
  if (comp.captionStyle) return { preset: DEFAULT_CAPTION_PRESET, yPct: 88, scale: 1, xPct: 50, wPct: DEFAULT_CAPTION_WIDTH_PCT, ...comp.captionStyle };
  const first = comp.blocks.find(isSentenceCaption);
  const preset = typeof first?.slots.preset === 'string' ? (first.slots.preset as string) : DEFAULT_CAPTION_PRESET;
  const yPct = typeof first?.slots.yPct === 'number' ? (first.slots.yPct as number) : 88;
  return { preset, yPct, xPct: 50, wPct: DEFAULT_CAPTION_WIDTH_PCT, scale: 1 };
}

export function isCaptionsOn(comp: Pick<Composition, 'captionStyle' | 'blocks'>): boolean {
  return comp.captionStyle?.on ?? comp.blocks.some(isSentenceCaption);
}

export function resolveSubCaptionStyle(comp: Composition): CaptionStyle {
  const m = resolveCaptionStyle(comp);
  const sub = m.sub ?? {};
  const scale = sub.scale ?? m.scale * 0.7;
  const mainFs = Math.max(10, Math.round(BASE_CAPTION_FONT_PX * m.scale));
  const subP = getCaptionPreset(sub.preset ?? DEFAULT_SUB_CAPTION_PRESET);
  const subFs = Math.max(9, Math.round(BASE_CAPTION_FONT_PX * scale));
  const subPlate = sub.bg !== undefined ? sub.bg != null : !!subP.bg;
  const padY = subPlate ? Math.round(subFs * 0.18) * 2 : 0;
  const derivedY = m.yPct + ((mainFs * 0.2 + subFs * 1.35 + padY) / (comp.height || 1920)) * 100;
  return {
    preset: sub.preset ?? DEFAULT_SUB_CAPTION_PRESET,
    ...(sub.animation != null ? { animation: sub.animation } : {}),
    yPct: Math.min(99, sub.yPct ?? Math.round(derivedY * 10) / 10),
    xPct: sub.xPct ?? m.xPct ?? 50,
    wPct: sub.wPct ?? m.wPct ?? DEFAULT_CAPTION_WIDTH_PCT,
    scale,
    ...(sub.hPct ? { hPct: sub.hPct } : {}),
    ...(sub.color != null ? { color: sub.color } : {}),
    ...(sub.bg !== undefined ? { bg: sub.bg } : {}),
    ...(sub.bold != null ? { bold: sub.bold } : {}),
    ...(sub.font != null ? { font: sub.font } : {}),
  };
}


export interface FxWord {
  text: string;
  start: number;
  end: number;
  emphasis?: boolean;
  timing?: 'estimated';
  decoration?: import('./build-blocks').WordDecoration;
}

let _uid = 0;
export function blockId(prefix = 'b'): string {
  const safe = prefix.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${safe}${mintIdSuffix(() => ({ ordinal: ++_uid, suffix: String(Math.floor(performance.now())) }))}`;
}

export function span2(words: FxWord[]): { start: number; end: number; dur: number } {
  const start = words[0]?.start ?? 0;
  let end = 0;
  for (const w of words) if (w.end > end) end = w.end;
  end += 0.3;
  return { start, end, dur: Math.max(0.3, end - start) };
}

export const str = (v: unknown, d = '') => (typeof v === 'string' ? v : d);
export const strArr = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);
export const wordsOf = (v: unknown): FxWord[] => (Array.isArray(v) ? (v as FxWord[]) : []);


export function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
export function escapeAttr(s: string): string {
  return escapeHtml(s);
}
