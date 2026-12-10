import { legacyPlacement, type ClipPlacement, type PictureRect } from '../placement';
import type { AtomicMediaFraming, ShotPreciseFraming, ShotTreatment } from '../legacy-framing';
import type { EditorDocumentV2, MediaTimelineClip, NarrativeTimelineClip, TimelineClip } from './types';

interface LegacyNarrativeFields {
  mediaFraming?: AtomicMediaFraming;
  properties: NarrativeTimelineClip['properties'] & { treatment?: ShotTreatment; treatSize?: number; treatCrop?: number; preciseFraming?: ShotPreciseFraming };
}

interface LegacyMediaFields {
  fit?: 'contain' | 'cover';
  anchorX?: number;
  anchorY?: number;
  mediaFraming?: AtomicMediaFraming;
  video?: NonNullable<MediaTimelineClip['video']> & { treatment?: unknown; treatSize?: unknown; treatCrop?: unknown; preciseFraming?: unknown };
}

const NARRATIVE_PROPERTIES = ['treatment', 'treatSize', 'treatCrop', 'preciseFraming'] as const;
const MEDIA_FIELDS = ['fit', 'anchorX', 'anchorY', 'mediaFraming'] as const;
const VIDEO_FIELDS = ['treatment', 'treatSize', 'treatCrop', 'preciseFraming'] as const;

function hasLegacyFields(clip: TimelineClip): boolean {
  if (clip.kind === 'narrative') return 'mediaFraming' in clip || NARRATIVE_PROPERTIES.some((key) => key in clip.properties);
  if (clip.kind === 'media') return MEDIA_FIELDS.some((key) => key in clip) || (!!clip.video && VIDEO_FIELDS.some((key) => key in clip.video!));
  return false;
}

function withPlacement<T extends NarrativeTimelineClip | MediaTimelineClip>(clip: T, placement: ClipPlacement): T {
  const { box: _box, crop: _crop, radius: _radius, ...rest } = clip;
  return { ...rest, ...placement } as T;
}

function placedNarrative(clip: NarrativeTimelineClip, document: EditorDocumentV2): NarrativeTimelineClip {
  const legacy = clip as NarrativeTimelineClip & LegacyNarrativeFields;
  const { treatment, treatSize, treatCrop, preciseFraming, ...properties } = legacy.properties;
  const { mediaFraming, ...rest } = legacy;
  const placement = legacyPlacement({
    kind: 'narrative',
    source: sourceSize(document, clip.assetId),
    canvas: document.canvas,
    ...(clip.box ? { box: clip.box as PictureRect } : {}),
    ...(mediaFraming ? { mediaFraming } : {}),
    ...(treatment ? { treatment } : {}),
    ...(treatSize != null ? { treatSize } : {}),
    ...(treatCrop != null ? { treatCrop } : {}),
    ...(preciseFraming ? { preciseFraming } : {}),
  });
  return withPlacement({ ...rest, properties } as NarrativeTimelineClip, placement);
}

function placedMedia(clip: MediaTimelineClip, document: EditorDocumentV2): MediaTimelineClip {
  const legacy = clip as MediaTimelineClip & LegacyMediaFields;
  const { fit, anchorX, anchorY, mediaFraming, video, ...rest } = legacy;
  const placement = legacyPlacement({
    kind: 'media',
    source: sourceSize(document, clip.assetId),
    canvas: document.canvas,
    ...(clip.box ? { box: clip.box as PictureRect } : {}),
    ...(fit ? { fit } : {}),
    ...(anchorX != null ? { anchorX } : {}),
    ...(anchorY != null ? { anchorY } : {}),
    ...(mediaFraming ? { mediaFraming } : {}),
  });
  const next = { ...rest } as MediaTimelineClip;
  if (video) {
    const { treatment: _treatment, treatSize: _size, treatCrop: _crop, preciseFraming: _precise, ...kept } = video;
    next.video = kept;
  }
  return withPlacement(next, placement);
}

function sourceSize(document: EditorDocumentV2, assetId: string): { width: number; height: number } {
  const metadata = document.assets[assetId]?.metadata;
  return metadata?.width && metadata.height ? { width: metadata.width, height: metadata.height } : { width: document.canvas.width, height: document.canvas.height };
}

export function withPlacements(document: EditorDocumentV2): EditorDocumentV2 {
  if (!document.timeline.tracks.some((track) => track.clips.some(hasLegacyFields))) return document;
  return {
    ...document,
    timeline: {
      ...document.timeline,
      tracks: document.timeline.tracks.map((track) => (track.clips.some(hasLegacyFields)
        ? {
            ...track,
            clips: track.clips.map((clip) => {
              if (!hasLegacyFields(clip)) return clip;
              return clip.kind === 'narrative' ? placedNarrative(clip, document) : placedMedia(clip as MediaTimelineClip, document);
            }),
          }
        : track)),
    },
  };
}
