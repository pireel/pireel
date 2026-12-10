
import { audioClipDefaults } from '../audio-tracks';
import type { AudioClip } from '../audio-tracks';
import { editorDocumentRenderPlan, type EditorRenderClip } from '../editor-document/render-plan';
import type { EditorDocumentV2, EditorMediaAsset, TimelineClip } from '../editor-document/types';
import { isFullBox, pictureDraw } from '../placement';

export interface NleMedia {
  key: string;
  path: string;
  name: string;
  kind: 'video' | 'image' | 'audio';
  durationSec: number;
  width?: number;
  height?: number;
  hasVideo: boolean;
  hasAudio: boolean;
  alpha?: boolean;
}

export interface NlePlacement {
  scale: number;
  offsetX: number;
  offsetY: number;
}

export interface NleClip {
  id: string;
  name: string;
  media: string;
  startFrame: number;
  durationFrames: number;
  sourceInSec: number;
  speed: number;
  enabled: boolean;
  volumeDb?: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  opacity?: number;
  placement?: NlePlacement;
  linkedTo?: string;
}

export interface NleTrack {
  name: string;
  clips: NleClip[];
}

export interface NleTransition {
  cutFrame: number;
  durationFrames: number;
  leftClipId: string;
  rightClipId: string;
}

export interface NleTimeline {
  name: string;
  width: number;
  height: number;
  fps: number;
  durationFrames: number;
  media: NleMedia[];
  videoTracks: NleTrack[];
  mainVideoTrack: number;
  audioTracks: NleTrack[];
  transitions: NleTransition[];
  notes: NleNote[];
}

export type NleNoteCode =
  | 'unknown-size' | 'crop' | 'window-crop' | 'missing-media' | 'graphic-missing' | 'filter' | 'zoom'
  | 'keyframes' | 'transition-off-cut' | 'transition-no-handles' | 'transition-look' | 'effects' | 'denoise';

export interface NleNote {
  code: NleNoteCode;
  items?: string[];
}

export interface NleMediaFile {
  path: string;
  durationSec?: number;
  width?: number;
  height?: number;
  hasAudio?: boolean;
}

export interface BuildNleTimelineOptions {
  name: string;
  mediaFile: (asset: EditorMediaAsset) => NleMediaFile | null;
  graphicFile: (clipId: string) => string | null;
  audioReplacement?: (asset: EditorMediaAsset) => NleMediaFile | null;
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;

const isFingerprint = (label: string) => /^[a-z0-9]+:[0-9a-f]{16,}:\d+$/i.test(label) || /^[0-9a-f]{24,}$/i.test(label);

export function nleAssetName(asset: EditorMediaAsset, fallback: string): string {
  const label = asset.label?.trim();
  return label && !isFingerprint(label) ? label : fallback;
}

export function buildNleTimeline(document: EditorDocumentV2, options: BuildNleTimelineOptions): NleTimeline {
  const plan = editorDocumentRenderPlan(document);
  const { width: W, height: H, fps } = document.canvas;
  const media = new Map<string, NleMedia>();
  const notes = new Map<NleNoteCode, Set<string>>();
  const note = (code: NleNoteCode, item?: string) => {
    const items = notes.get(code) ?? new Set<string>();
    if (item) items.add(item);
    notes.set(code, items);
  };
  const videoTracks: NleTrack[] = [];
  let mainTrack: NleTrack | undefined;
  const laneAudio: NleTrack[] = [];
  const audioTracks: NleTrack[] = [];

  const assetMedia = (asset: EditorMediaAsset): NleMedia | null => {
    const key = `asset:${asset.id}`;
    const known = media.get(key);
    if (known) return known;
    const file = options.mediaFile(asset);
    if (!file) return null;
    const entry: NleMedia = {
      key,
      path: file.path,
      name: nleAssetName(asset, file.path.split('/').pop() || asset.id),
      kind: asset.kind,
      durationSec: asset.kind === 'image' ? 0 : file.durationSec ?? asset.metadata.durationSec ?? 0,
      ...(file.width ?? asset.metadata.width ? { width: file.width ?? asset.metadata.width } : {}),
      ...(file.height ?? asset.metadata.height ? { height: file.height ?? asset.metadata.height } : {}),
      hasVideo: asset.kind !== 'audio',
      hasAudio: asset.kind !== 'image' && (file.hasAudio ?? asset.metadata.hasAudio ?? asset.kind === 'audio'),
    };
    media.set(key, entry);
    return entry;
  };

  const replacementMedia = (asset: EditorMediaAsset): NleMedia | null => {
    const file = options.audioReplacement?.(asset);
    if (!file) return null;
    const key = `audio-replacement:${asset.id}`;
    const entry: NleMedia = media.get(key) ?? {
      key,
      path: file.path,
      name: file.path.split('/').pop() || `${asset.id}-audio`,
      kind: 'audio',
      durationSec: file.durationSec ?? asset.metadata.durationSec ?? 0,
      hasVideo: false,
      hasAudio: true,
    };
    media.set(key, entry);
    return entry;
  };

  const placementOf = (
    clip: Extract<TimelineClip, { kind: 'narrative' | 'media' }>,
    entry: NleMedia,
  ): NlePlacement | undefined => {
    const mw = entry.width;
    const mh = entry.height;
    if (!mw || !mh) {
      note('unknown-size');
      return undefined;
    }
    const { window: win, region } = pictureDraw({ width: mw, height: mh }, { width: W, height: H }, {
      ...(clip.box ? { box: clip.box } : {}),
      ...(clip.crop ? { crop: clip.crop } : {}),
    });
    const scale = win.w / region.w;
    const wholeSource = region.x < 0.5 && region.y < 0.5 && region.x + region.w > mw - 0.5 && region.y + region.h > mh - 0.5;
    if (!wholeSource && !isFullBox(clip.box)) note(clip.crop ? 'crop' : 'window-crop');
    const offsetX = win.x + (mw / 2 - region.x) * scale - W / 2;
    const offsetY = win.y + (mh / 2 - region.y) * scale - H / 2;
    return { scale: round3(scale), offsetX: round3(offsetX), offsetY: round3(offsetY) };
  };

  const speedOf = (entry: EditorRenderClip, sourceInSec: number, sourceOutSec: number | undefined) =>
    sourceOutSec === undefined || entry.durationSec <= 0 ? 1 : round3((sourceOutSec - sourceInSec) / entry.durationSec);

  for (const track of plan.tracks) {
    if (track.type === 'caption') continue;
    if (track.type === 'audio') {
      const clips: NleClip[] = [];
      for (const entry of track.clips) {
        const clip = entry.clip;
        if (clip.kind !== 'audio' || !entry.asset) continue;
        const file = assetMedia(entry.asset);
        if (!file) { note('missing-media', nleAssetName(entry.asset, entry.asset.id)); continue; }
        const resolved = audioClipDefaults({
          ...(clip.properties as Partial<AudioClip>),
          id: clip.id,
          src: '',
          ...(track.role === 'music' || track.role === 'narration' || track.role === 'sfx' ? { role: track.role } : {}),
          inSec: clip.sourceInSec,
          ...(clip.sourceOutSec !== undefined ? { outSec: clip.sourceOutSec } : {}),
          ...(file.durationSec ? { durationSec: file.durationSec } : {}),
        } as AudioClip);
        clips.push({
          id: clip.id,
          name: file.name,
          media: file.key,
          startFrame: entry.startFrame,
          durationFrames: entry.endFrame - entry.startFrame,
          sourceInSec: clip.sourceInSec,
          speed: resolved.speed,
          enabled: clip.enabled && !track.muted && !clip.properties.muted,
          volumeDb: resolved.volumeDb,
          ...(resolved.fadeInSec > 0 ? { fadeInSec: round3(resolved.fadeInSec) } : {}),
          ...(resolved.fadeOutSec > 0 ? { fadeOutSec: round3(resolved.fadeOutSec) } : {}),
        });
      }
      audioTracks.push({ name: track.role === 'music' ? 'Music' : track.role === 'narration' ? 'Narration' : track.role === 'sfx' ? 'Sound effects' : 'Audio', clips });
      continue;
    }

    const clips: NleClip[] = [];
    const sound: NleClip[] = [];
    for (const entry of track.clips) {
      const clip = entry.clip;
      const durationFrames = entry.endFrame - entry.startFrame;
      if (durationFrames <= 0) continue;
      const enabled = clip.enabled && !track.hidden;
      if (clip.kind === 'graphic') {
        const path = options.graphicFile(clip.id);
        if (!path) { note('graphic-missing', clip.block.label ?? clip.id); continue; }
        const key = `graphic:${clip.id}`;
        media.set(key, {
          key,
          path,
          name: path.split('/').pop() ?? clip.id,
          kind: 'video',
          durationSec: durationFrames / fps,
          width: W,
          height: H,
          hasVideo: true,
          hasAudio: false,
          alpha: true,
        });
        clips.push({
          id: clip.id,
          name: clip.block.label || 'Graphic',
          media: key,
          startFrame: entry.startFrame,
          durationFrames,
          sourceInSec: 0,
          speed: 1,
          enabled,
          placement: { scale: 1, offsetX: 0, offsetY: 0 },
        });
        continue;
      }
      if ((clip.kind !== 'narrative' && clip.kind !== 'media') || !entry.asset) continue;
      const file = assetMedia(entry.asset);
      if (!file) { note('missing-media', nleAssetName(entry.asset, entry.asset.id)); continue; }
      const isImage = file.kind === 'image';
      const speed = isImage ? 1 : speedOf(entry, clip.sourceInSec, clip.sourceOutSec);
      const props = clip.kind === 'narrative' ? clip.properties : clip.video;
      const { effects, ...grade } = props?.filter ?? {};
      if (Object.keys(grade).length) note('filter');
      if (effects?.length || (clip.kind === 'media' && clip.filter?.effects?.length)) note('effects');
      const keys = clip.keyframes?.placement ?? [];
      if (keys.some((key) => key.crop)) note('zoom');
      if (keys.some((key) => key.box) || (clip.kind === 'media' && clip.keyframes && (clip.keyframes.opacity?.length || clip.keyframes.follow))) note('keyframes');
      const placement = placementOf(clip, file);
      const opacity = clip.kind === 'media' && clip.opacity !== undefined && clip.opacity < 1 ? round3(clip.opacity) : undefined;
      const video: NleClip = {
        id: clip.id,
        name: file.name,
        media: file.key,
        startFrame: entry.startFrame,
        durationFrames,
        sourceInSec: isImage ? 0 : clip.sourceInSec,
        speed,
        enabled,
        ...(opacity !== undefined ? { opacity } : {}),
        ...(placement ? { placement } : {}),
      };
      clips.push(video);
      if (!isImage && file.hasAudio) {
        const replacement = replacementMedia(entry.asset);
        const audioId = `${clip.id}-audio`;
        video.linkedTo = audioId;
        sound.push({
          id: audioId,
          name: file.name,
          media: replacement?.key ?? file.key,
          startFrame: entry.startFrame,
          durationFrames,
          sourceInSec: clip.sourceInSec,
          speed,
          enabled: clip.enabled && !track.muted && !props?.audioMuted,
          volumeDb: props?.volumeDb ?? 0,
          ...(props?.audioFadeInSec ? { fadeInSec: props.audioFadeInSec } : {}),
          ...(props?.audioFadeOutSec ? { fadeOutSec: props.audioFadeOutSec } : {}),
          linkedTo: clip.id,
        });
      }
    }
    const isPrimary = track.id === plan.primaryNarrativeTrackId;
    const name = isPrimary ? 'Main' : track.type === 'graphics' ? 'Graphics' : 'B-roll';
    const lane = { name, clips };
    if (isPrimary) mainTrack = lane;
    videoTracks.push(lane);
    if (sound.length) {
      if (isPrimary) laneAudio.unshift({ name: `${name} audio`, clips: sound });
      else laneAudio.push({ name: `${name} audio`, clips: sound });
    }
  }
  if (!videoTracks.length) videoTracks.push({ name: 'Main', clips: [] });

  const transitions: NleTransition[] = [];
  const main = (mainTrack ?? videoTracks[0]!).clips;
  for (const transition of document.timeline.transitions ?? []) {
    const from = transition.startFrame;
    const to = transition.startFrame + transition.durationFrames;
    const cutIndex = main.findIndex((clip, index) => {
      const next = main[index + 1];
      const cut = clip.startFrame + clip.durationFrames;
      return !!next && next.startFrame === cut && cut > from && cut < to;
    });
    if (cutIndex < 0) { note('transition-off-cut'); continue; }
    const left = main[cutIndex]!;
    const right = main[cutIndex + 1]!;
    const cutFrame = left.startFrame + left.durationFrames;
    const half = Math.min(cutFrame - from, to - cutFrame);
    const leftMedia = media.get(left.media);
    const leftTail = leftMedia && leftMedia.kind !== 'image'
      ? leftMedia.durationSec - (left.sourceInSec + (left.durationFrames / fps) * left.speed)
      : Infinity;
    const rightHead = media.get(right.media)?.kind === 'image' ? Infinity : right.sourceInSec;
    const handleFrames = Math.floor(Math.min(leftTail / left.speed, rightHead / right.speed) * fps);
    const halfFrames = Math.min(half, handleFrames);
    if (halfFrames < 1) { note('transition-no-handles'); continue; }
    if (transition.effect !== 'fade') note('transition-look');
    transitions.push({ cutFrame, durationFrames: halfFrames * 2, leftClipId: left.id, rightClipId: right.id });
  }

  if (document.processing?.audioDenoise && !options.audioReplacement) note('denoise');

  return {
    name: options.name,
    width: W,
    height: H,
    fps,
    durationFrames: plan.durationFrames,
    media: [...media.values()],
    videoTracks,
    mainVideoTrack: mainTrack ? videoTracks.indexOf(mainTrack) : 0,
    audioTracks: [...laneAudio, ...audioTracks],
    transitions,
    notes: [...notes].map(([code, items]) => (items.size ? { code, items: [...items] } : { code })),
  };
}
