import { colorIsNeutral } from '@pireel/studio-engine/color-grade';
import { type MaskedAudioRange, maskedAudioAt } from '@pireel/studio-engine/word-masks';
import type {
  EditorRenderPlan,
  MediaTimelineClip,
  SupplementalVisualMediaClip,
} from '@pireel/studio-engine/composition';
import { mediaTimelineClipAsVideoShot, segmentFadeFn, shotGain } from '@pireel/studio-engine/composition';
import { followRows } from '@pireel/studio-engine/follow-track';
import type { EngineAudioClip, EngineLayer } from './video-track-engine';

export interface SupplementalVisualAudioMixSegment {
  clipId: string;
  sourceInSec: number;
  sourceOutSec: number;
  timelineStart: number;
  timelineEnd: number;
  gain: number;
  fadeAt?: (tLocal: number) => number;
}

function visualKeyframes(
  plan: EditorRenderPlan,
  entry: { startSec: number; endSec: number },
  stackOrder: number,
  clip: MediaTimelineClip,
): NonNullable<SupplementalVisualMediaClip['keyframes']> {
  const keyframes = clip.keyframes!;
  const timed = (keys: NonNullable<typeof keyframes.placement>) => keys.map(({ frame, ...key }) => ({ atSec: frame / plan.fps, ...key }));
  if (keyframes.follow && plan.canvas && clip.box) {
    const rows = followRows(plan, { startSec: entry.startSec, endSec: entry.endSec, stackOrder, box: clip.box, opacity: clip.opacity ?? 1, follow: keyframes.follow }, plan.canvas);
    const crops = timed((keyframes.placement ?? []).flatMap(({ box: _box, ...key }) => (key.crop ? [key] : [])));
    return { placement: [...rows.placement, ...crops].sort((left, right) => left.atSec - right.atSec), opacity: rows.opacity };
  }
  return {
    ...(keyframes.placement?.length ? { placement: timed(keyframes.placement) } : {}),
    ...(keyframes.opacity?.length ? { opacity: keyframes.opacity.map((row) => ({ ...row, atSec: row.frame / plan.fps })) } : {}),
  };
}

export function supplementalVisualMedia(plan: EditorRenderPlan): SupplementalVisualMediaClip[] {
  const result: SupplementalVisualMediaClip[] = [];
  for (const track of plan.tracks) {
    if (track.type === 'audio' || track.id === plan.primaryNarrativeTrackId || track.hidden) continue;
    for (const entry of track.clips) {
      if (entry.clip.kind !== 'media' || !entry.clip.enabled || !entry.asset || !entry.resolvedSource) continue;
      if (entry.asset.kind !== 'image' && entry.asset.kind !== 'video') continue;
      const clip = entry.clip as MediaTimelineClip;
      const video = entry.asset.kind === 'video' ? mediaTimelineClipAsVideoShot(clip) : null;
      result.push({
        clipId: entry.clipId,
        trackId: track.id,
        stackOrder: track.stackOrder,
        kind: entry.asset.kind,
        source: entry.resolvedSource,
        ...(entry.asset.metadata.width && entry.asset.metadata.height
          ? { sourceWidth: entry.asset.metadata.width, sourceHeight: entry.asset.metadata.height }
          : {}),
        startSec: entry.startSec,
        endSec: entry.endSec,
        sourceInSec: clip.sourceInSec,
        sourceOutSec: clip.sourceOutSec,
        muted: track.muted,
        ...(video?.volumeDb != null ? { volumeDb: video.volumeDb } : {}),
        ...(video?.audioMuted ? { audioMuted: true } : {}),
        ...(video?.personMatte ? { personMatte: true } : {}),
        ...(video?.objectMatte ? { objectMatte: video.objectMatte } : {}),
        ...(video?.audioFadeInSec ? { audioFadeInSec: video.audioFadeInSec } : {}),
        ...(video?.audioFadeOutSec ? { audioFadeOutSec: video.audioFadeOutSec } : {}),
        ...(video?.filter ? { filter: video.filter } : !video && clip.filter ? { filter: clip.filter } : {}),
        ...(clip.box ? { box: clip.box } : {}),
        ...(clip.crop ? { crop: clip.crop } : {}),
        ...(clip.radius ? { radius: clip.radius } : {}),
        ...(clip.opacity != null ? { opacity: clip.opacity } : {}),
        ...(clip.keyframes ? { keyframes: visualKeyframes(plan, entry, track.stackOrder, clip) } : {}),
      });
    }
  }
  return result.sort((left, right) => (
    left.stackOrder - right.stackOrder || left.startSec - right.startSec || left.clipId.localeCompare(right.clipId)
  ));
}

export function supplementalVisualAudioMixSegments(
  visuals: readonly SupplementalVisualMediaClip[],
): SupplementalVisualAudioMixSegment[] {
  return visuals.filter((visual) => visual.kind === 'video').map((visual) => {
    const duration = Math.max(1e-9, visual.endSec - visual.startSec);
    const fadeAt = segmentFadeFn(visual, duration, false, false);
    return {
      clipId: visual.clipId,
      sourceInSec: visual.sourceInSec,
      sourceOutSec: visual.sourceOutSec,
      timelineStart: visual.startSec,
      timelineEnd: visual.endSec,
      gain: visual.muted ? 0 : shotGain(visual),
      ...(fadeAt ? { fadeAt } : {}),
    };
  });
}

export function supplementalVisualAudioSpecs(
  visuals: readonly SupplementalVisualMediaClip[],
  clipMasks?: ReadonlyMap<string, readonly MaskedAudioRange[]>,
): EngineAudioClip[] {
  const segments = new Map(supplementalVisualAudioMixSegments(visuals).map((segment) => [segment.clipId, segment]));
  return visuals.filter((visual) => visual.kind === 'video').map((visual) => {
    const segment = segments.get(visual.clipId)!;
    const masks = clipMasks?.get(visual.clipId);
    const timelineDuration = Math.max(1e-9, visual.endSec - visual.startSec);
    const sourceDuration = Math.max(0, visual.sourceOutSec - visual.sourceInSec);
    const rate = sourceDuration / timelineDuration;
    const activeAt = (time: number) => time >= visual.startSec && time < visual.endSec;
    return {
      id: `visual-audio:${visual.clipId}`,
      url: visual.source,
      speed: Math.min(16, Math.max(0.0625, rate || 1)),
      gainAt: (time) => (!activeAt(time)
        ? 0
        : segment.gain * (segment.fadeAt ? segment.fadeAt(time - visual.startSec) : 1)),
      srcTimeAt: (time) => {
        if (!activeAt(time)) return null;
        return Math.min(visual.sourceOutSec, Math.max(visual.sourceInSec, visual.sourceInSec + (time - visual.startSec) * rate));
      },
      ...(masks?.length ? { maskAt: (srcT: number) => maskedAudioAt(masks, srcT) } : {}),
    };
  });
}

export function supplementalVisualLayers(visuals: readonly SupplementalVisualMediaClip[]): EngineLayer[] {
  return visuals.filter((visual) => visual.kind === 'video').map((visual) => ({
    id: visual.clipId,
    elKey: `hf-visual-${visual.clipId}`,
    ...(visual.personMatte ? { personMatte: true } : {}),
    ...(visual.objectMatte ? { objectMatte: visual.objectMatte } : {}),
    ...(visual.filter && !colorIsNeutral(visual.filter) ? { color: visual.filter } : {}),
    key: visual.source,
    srcStart: visual.sourceInSec,
    srcEnd: visual.sourceOutSec,
    timelineStart: visual.startSec,
    timelineEnd: visual.endSec,
  }));
}
