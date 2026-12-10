import { CAMERA_MOVES, cameraMoveKeys, type CameraMovePreset } from '../camera-move';
import { normalizePlacementKeys, type ClipPlacement, type PlacementKey } from '../placement';
import type { EditorDocumentV2, MediaTimelineClip, NarrativeTimelineClip, TimelineClip } from './types';

interface LegacyZoom {
  preset: string;
  atSec?: number;
  durationSec?: number;
  scale?: number;
  fromScale?: number;
  anchorX?: number;
  anchorY?: number;
}

type LegacyBoxRow = { frame: number; x: number; y: number; w: number; h: number };

type LegacyMedia = MediaTimelineClip & {
  zoom?: LegacyZoom;
  video?: MediaTimelineClip['video'] & { zoom?: LegacyZoom };
  keyframes?: MediaTimelineClip['keyframes'] & { box?: LegacyBoxRow[] };
};

type LegacyNarrative = NarrativeTimelineClip & { properties: NarrativeTimelineClip['properties'] & { zoom?: LegacyZoom } };

function hasLegacyMotion(clip: TimelineClip): boolean {
  if (clip.kind === 'narrative') return 'zoom' in clip.properties;
  if (clip.kind !== 'media') return false;
  const media = clip as LegacyMedia;
  return 'zoom' in media || (!!media.video && 'zoom' in media.video) || (!!media.keyframes && 'box' in media.keyframes);
}

function sourceSize(document: EditorDocumentV2, assetId: string): { width: number; height: number } {
  const metadata = document.assets[assetId]?.metadata;
  return metadata?.width && metadata.height ? { width: metadata.width, height: metadata.height } : { width: document.canvas.width, height: document.canvas.height };
}

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

function zoomKeys(document: EditorDocumentV2, clip: NarrativeTimelineClip | MediaTimelineClip, zoom: LegacyZoom | undefined): PlacementKey[] {
  if (!zoom || !CAMERA_MOVES.some((entry) => entry.id === zoom.preset)) return [];
  const fps = document.canvas.fps;
  const placement: ClipPlacement = { ...(clip.box ? { box: clip.box } : {}), ...(clip.crop ? { crop: clip.crop } : {}) };
  return cameraMoveKeys(placement, sourceSize(document, clip.assetId), document.canvas, fps, clip.durationFrames, {
    preset: zoom.preset as CameraMovePreset,
    atFrame: (finite(zoom.atSec) ? zoom.atSec : 0) * fps,
    ...(finite(zoom.durationSec) && zoom.durationSec > 0 ? { durationFrames: zoom.durationSec * fps } : {}),
    scale: finite(zoom.scale) ? zoom.scale : 1,
    ...(finite(zoom.fromScale) ? { fromScale: zoom.fromScale } : {}),
    ...(finite(zoom.anchorX) ? { anchorX: zoom.anchorX } : {}),
    ...(finite(zoom.anchorY) ? { anchorY: zoom.anchorY } : {}),
  });
}

function boxKeys(clip: MediaTimelineClip, rows: readonly LegacyBoxRow[] | undefined): PlacementKey[] {
  if (!rows?.length) return [];
  const keys: PlacementKey[] = rows.map((row) => ({ frame: row.frame, box: { x: row.x, y: row.y, w: row.w, h: row.h } }));
  if (!rows.some((row) => row.frame <= 0)) keys.unshift({ frame: 0, box: clip.box ?? { x: 0, y: 0, w: 1, h: 1 } });
  return keys;
}

function merged(clip: NarrativeTimelineClip | MediaTimelineClip, existing: readonly PlacementKey[] | undefined, added: readonly PlacementKey[]): PlacementKey[] | undefined {
  const keys = normalizePlacementKeys([...(existing ?? []), ...added], clip.durationFrames);
  return keys.length ? keys : undefined;
}

function migratedNarrative(document: EditorDocumentV2, clip: LegacyNarrative): NarrativeTimelineClip {
  const { zoom, ...properties } = clip.properties;
  const keys = merged(clip, clip.keyframes?.placement, zoomKeys(document, clip, zoom));
  const { keyframes: _keyframes, ...rest } = clip;
  return { ...rest, properties, ...(keys ? { keyframes: { placement: keys } } : {}) };
}

function migratedMedia(document: EditorDocumentV2, clip: LegacyMedia): MediaTimelineClip {
  const zoom = clip.zoom ?? clip.video?.zoom;
  const { zoom: _zoom, video, keyframes, ...rest } = clip;
  const next: MediaTimelineClip = { ...rest };
  if (video) {
    const { zoom: _nested, ...kept } = video;
    if (Object.keys(kept).length) next.video = kept;
  }
  const { box: rows, ...otherKeyframes } = keyframes ?? {};
  const keys = merged(clip, otherKeyframes.placement, [...boxKeys(clip, rows), ...zoomKeys(document, clip, zoom)]);
  const { placement: _placement, ...kept } = otherKeyframes;
  const all = { ...kept, ...(keys ? { placement: keys } : {}) };
  if (Object.keys(all).length) next.keyframes = all;
  return next;
}

export function withPlacementKeys(document: EditorDocumentV2): EditorDocumentV2 {
  if (!document.timeline.tracks.some((track) => track.clips.some(hasLegacyMotion))) return document;
  return {
    ...document,
    timeline: {
      ...document.timeline,
      tracks: document.timeline.tracks.map((track) => (track.clips.some(hasLegacyMotion)
        ? {
            ...track,
            clips: track.clips.map((clip) => {
              if (!hasLegacyMotion(clip)) return clip;
              return clip.kind === 'narrative' ? migratedNarrative(document, clip as LegacyNarrative) : migratedMedia(document, clip as LegacyMedia);
            }),
          }
        : track)),
    },
  };
}
