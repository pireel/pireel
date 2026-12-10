import type { AudioClipRole } from '@pireel/studio-engine/audio-tracks';
import type { EditorDocumentV2, TimelineClip } from '@pireel/studio-engine/editor-document/types';

export type DocumentClipKind = TimelineClip['kind'];
export type ClipPropertyKey =
  | 'source' | 'durationFrames' | 'speed' | 'ripple' | 'volumeDb' | 'mute' | 'fades' | 'filter'
  | 'opacity' | 'cutout' | 'portrait' | 'enabled' | 'box' | 'props' | 'texts' | 'motion';

export interface ClipPropertySpec {
  key: ClipPropertyKey;
  kinds: readonly DocumentClipKind[];
  needsVideo?: boolean;
  summary: string;
  elsewhere?: Partial<Record<DocumentClipKind, string>>;
}

const SPINE_FRAMING = 'A story-spine clip is framed with set_clip_framing / box; its level and fades are set here with volumeDb / fades.';
const CAPTIONS = 'Captions are one layer edited with set_captions (style, yPct, scale, corrections, translations); cue clips take only enabled here.';
const MEDIA_LENGTH = "a media clip's length follows its source span — pass source [inSec, outSec] instead";

export const CLIP_PROPERTIES: readonly ClipPropertySpec[] = [
  { key: 'source', kinds: ['narrative', 'media', 'audio'], needsVideo: true, summary: 'source [inSec,outSec] retrims (length follows the span)',
    elsewhere: { graphic: 'a graphic clip has no source; resize it with durationFrames', caption: CAPTIONS } },
  { key: 'durationFrames', kinds: ['graphic'], summary: 'durationFrames resizes graphic and text clips',
    elsewhere: { narrative: MEDIA_LENGTH, media: MEDIA_LENGTH, audio: MEDIA_LENGTH, caption: CAPTIONS } },
  { key: 'speed', kinds: ['narrative', 'media', 'audio'], needsVideo: true, summary: 'speed 0.25–4 (the spine ripples by default)',
    elsewhere: { graphic: 'a graphic clip has no playback speed; retime it with durationFrames or animate through apply_component', caption: CAPTIONS } },
  { key: 'ripple', kinds: ['narrative'], summary: 'ripple modifies speed on the spine',
    elsewhere: { media: 'ripple applies to speed on the story spine only; other lanes never ripple', audio: 'ripple applies to speed on the story spine only; other lanes never ripple', graphic: 'ripple applies to speed on the story spine only', caption: CAPTIONS } },
  { key: 'volumeDb', kinds: ['narrative', 'media', 'audio'], needsVideo: true, summary: 'volumeDb −60…+20 (0 = source level)',
    elsewhere: { graphic: 'a graphic clip has no sound', caption: CAPTIONS } },
  { key: 'mute', kinds: ['narrative', 'media', 'audio'], needsVideo: true, summary: 'mute',
    elsewhere: { graphic: 'a graphic clip has no sound', caption: CAPTIONS } },
  { key: 'fades', kinds: ['narrative', 'media', 'audio'], needsVideo: true, summary: 'fades {in,out}: audio fades in frames (picture: set_keyframes opacity / transitions)',
    elsewhere: { graphic: 'a graphic clip has no audio fades; its entrance and exit are part of the component (apply_component)', caption: CAPTIONS } },
  { key: 'filter', kinds: ['narrative', 'media'], needsVideo: true, summary: 'filter {brightness,contrast,saturate} grades video (1 = untouched)',
    elsewhere: { audio: 'an audio clip has no picture to grade', graphic: 'a graphic clip is not graded; change its colours through apply_component', caption: CAPTIONS } },
  { key: 'opacity', kinds: ['media'], summary: 'opacity 0–1 on B-roll and image clips',
    elsewhere: { narrative: `opacity applies to B-roll, image and graphic clips. ${SPINE_FRAMING}`, graphic: 'a graphic clip has no opacity property; change the component through apply_component or move it with box', audio: 'an audio clip has no picture', caption: CAPTIONS } },
  { key: 'cutout', kinds: ['narrative', 'media'], needsVideo: true, summary: 'cutout true keeps only the people of a B-roll video clip (chosen objects stay too), false shows its whole picture again; on a story-spine clip true makes a cut-out copy of it on a lane over the talk, an ordinary clip from then on (the reply names it): what lies on the lanes between the talk and that copy shows behind the people',
    elsewhere: { graphic: 'a graphic clip has no footage to cut out', audio: 'an audio clip has no picture', caption: CAPTIONS } },
  { key: 'portrait', kinds: ['narrative', 'media'], needsVideo: true, summary: 'portrait {blur, smooth, blemish} 0–1: background blur by depth behind the people, skin smoothing that keeps texture, blemish removal (desktop app; 0 turns one off)',
    elsewhere: { graphic: 'a graphic clip has no footage', audio: 'an audio clip has no picture', caption: CAPTIONS } },
  { key: 'enabled', kinds: ['narrative', 'media', 'graphic', 'audio', 'caption'], summary: 'enabled' },
  { key: 'box', kinds: ['narrative', 'media', 'graphic'], summary: 'box {x,y,w,h} in canvas units',
    elsewhere: { audio: 'an audio clip has no picture', caption: 'Position the caption layer with set_captions yPct / scale' } },
  { key: 'props', kinds: ['graphic'], summary: 'props [{key,value}] sets a graphic clip’s declared editable properties (keys from component.props in get_state)',
    elsewhere: { narrative: 'props belong to graphic components; a story-spine clip has none', media: 'props belong to graphic components; a media clip has none', audio: 'props belong to graphic components; an audio clip has none', caption: CAPTIONS } },
  { key: 'motion', kinds: ['graphic'], summary: 'motion {speed 0.25–4, delaySec, off} retimes a graphic clip’s own animation (1 and 0 restore it); off true holds it settled, false animates it again',
    elsewhere: { narrative: 'motion belongs to graphic components; retime footage with speed', media: 'motion belongs to graphic components; retime footage with speed', audio: 'motion belongs to graphic components; an audio clip has none', caption: CAPTIONS } },
  { key: 'texts', kinds: ['graphic'], summary: 'texts [{key,value}] rewrites a graphic clip’s on-screen wording by key (keys and current text under component.texts in get_state)',
    elsewhere: { narrative: 'texts belong to graphic components; a story-spine clip has none', media: 'texts belong to graphic components; a media clip has none', audio: 'texts belong to graphic components; an audio clip has none', caption: CAPTIONS } },
];

const FRAMING_REDIRECT = 'Where a clip sits in the picture and which part of it shows is set_clip_framing (preset, fit, box, crop, radius).';

export const CLIP_PROPERTY_REDIRECTS: Readonly<Record<string, string>> = {
  assetId: "Replacing a clip's media is swap_clip_media {clipId, assetId}.",
  keyframes: 'Framing that moves (box, crop) and opacity over time is set_keyframes {clipId, property: placement | opacity, keyframes}.',
  startFrame: 'Timing moves are move_clips {items: [{clipId, startFrame, trackId?}]}.',
  trackId: 'Moving a clip between lanes is move_clips {items: [{clipId, startFrame, trackId}]}.',
  crop: FRAMING_REDIRECT,
  radius: FRAMING_REDIRECT,
  fit: FRAMING_REDIRECT,
  preset: 'Framing presets are set_clip_framing preset; title presets are set_texts; caption presets are set_captions.',
  anchor: FRAMING_REDIRECT,
  scale: FRAMING_REDIRECT,
  text: 'Title text and its look are set_texts.',
  muted: 'The field is mute.',
  volume: 'The field is volumeDb (−60…+20, 0 = source level).',
  fadeIn: 'Fades are fades {in, out} in frames.',
  fadeOut: 'Fades are fades {in, out} in frames.',
};

export const CLIP_PROPERTY_KEYS: readonly ClipPropertyKey[] = CLIP_PROPERTIES.map((spec) => spec.key);

const KIND_LABEL: Record<DocumentClipKind, string> = {
  narrative: 'story-spine (narrative) clips',
  media: 'B-roll and image (media) clips',
  graphic: 'graphic and text clips',
  audio: 'audio clips',
  caption: 'caption cue clips',
};

export interface ClipCapabilityContext {
  kind: DocumentClipKind;
  assetKind?: 'video' | 'image' | 'audio';
}

export function clipCapabilityContext(document: EditorDocumentV2, clip: TimelineClip): ClipCapabilityContext {
  const assetId = 'assetId' in clip ? clip.assetId : undefined;
  const asset = assetId ? document.assets[assetId] : undefined;
  return { kind: clip.kind, ...(asset ? { assetKind: asset.kind } : {}) };
}

export interface ClipFieldRefusal {
  fix: string;
}

export function clipFieldRefusal(ctx: ClipCapabilityContext, key: string): ClipFieldRefusal | null {
  const redirect = CLIP_PROPERTY_REDIRECTS[key];
  if (redirect) return { fix: redirect };
  const spec = CLIP_PROPERTIES.find((candidate) => candidate.key === key);
  if (!spec) return null;
  if (!spec.kinds.includes(ctx.kind)) {
    const takers = spec.kinds.map((kind) => KIND_LABEL[kind]).join(', ');
    return { fix: spec.elsewhere?.[ctx.kind] ?? `${key} applies to ${takers}.` };
  }
  if (spec.needsVideo && ctx.kind === 'media' && ctx.assetKind !== 'video') {
    return { fix: `${key} applies to video and audio; this media clip shows a${ctx.assetKind === 'image' ? 'n image' : ` ${ctx.assetKind ?? 'non-video asset'}`}. Images take opacity, box, enabled and set_clip_framing.` };
  }
  return null;
}

export function clipPropertiesFor(kind: DocumentClipKind): ClipPropertyKey[] {
  return CLIP_PROPERTIES.filter((spec) => spec.kinds.includes(kind)).map((spec) => spec.key);
}

export function clipPropertySummary(): string {
  const kinds: DocumentClipKind[] = ['narrative', 'media', 'graphic', 'audio', 'caption'];
  return kinds.map((kind) => {
    const keys = clipPropertiesFor(kind);
    const note = kind === 'media' ? ' (image clips: opacity, box, enabled only)' : '';
    return `${KIND_LABEL[kind]} take ${keys.join(', ')}${note}`;
  }).join('; ') + '.';
}


export function clipPropertyDefaults(kind: DocumentClipKind, _role?: AudioClipRole): Record<string, unknown> {
  switch (kind) {
    case 'narrative':
      return { speed: 1, volumeDb: 0, audioMuted: false };
    case 'media':
      return { speed: 1, volumeDb: 0, audioMuted: false, opacity: 1 };
    case 'audio':
      return { speed: 1, muted: false, fadeInSec: 0, fadeOutSec: 0 };
    default:
      return {};
  }
}

export function effectiveAudioClipProperties(properties: Record<string, unknown>, trackRole: string | undefined): { role: AudioClipRole | undefined; properties: Record<string, unknown> } {
  const role: AudioClipRole | undefined = typeof properties.role === 'string'
    ? properties.role as AudioClipRole
    : trackRole === 'narration' || trackRole === 'sfx' ? trackRole : trackRole === 'music' ? undefined : 'audio';
  const { role: _role, ...rest } = properties;
  return { role, properties: { ...rest, fadeInSec: properties.fadeInSec ?? 0, fadeOutSec: properties.fadeOutSec ?? 0 } };
}
