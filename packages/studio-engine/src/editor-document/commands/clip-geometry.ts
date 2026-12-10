import type {
  AudioTimelineClip,
  MediaTimelineClip,
  NarrativeTimelineClip,
  TimelineClip,
} from '../types';
import { seedTranscriptSection } from '../../transcript-sections';
import { placementKeysInSpan } from '../../placement';

function withMotionOfPart<C extends TimelineClip>(clip: C, original: TimelineClip, fromFrame: number, toFrame: number): C {
  if (clip.kind !== 'narrative' && clip.kind !== 'media') return clip;
  const placement = placementKeysInSpan(original as NarrativeTimelineClip | MediaTimelineClip, fromFrame, toFrame);
  if (clip.kind === 'narrative') {
    const { keyframes: _old, ...rest } = clip as NarrativeTimelineClip;
    return (placement ? { ...rest, keyframes: { placement } } : rest) as C;
  }
  const media = clip as MediaTimelineClip;
  const { keyframes: _old, ...rest } = media;
  if (!media.keyframes) return clip;
  const opacity = media.keyframes.opacity?.filter((row) => row.frame >= fromFrame && row.frame <= toFrame).map((row) => ({ ...row, frame: row.frame - fromFrame }));
  const follow = media.keyframes.follow;
  const keyframes = { ...(placement ? { placement } : {}), ...(opacity?.length ? { opacity } : {}), ...(follow ? { follow } : {}) };
  return (Object.keys(keyframes).length ? { ...rest, keyframes } : rest) as C;
}

export interface ClipRangeEdit {
  clips: TimelineClip[];
  removedClipIds: string[];
  createdClipIds: string[];
  splitPairs: [originalId: string, rightId: string][];
}

export function clipEndFrame(clip: TimelineClip): number {
  return clip.startFrame + clip.durationFrames;
}

export function clipOverlapsRange(clip: TimelineClip, startFrame: number, endFrame: number): boolean {
  return clip.startFrame < endFrame && clipEndFrame(clip) > startFrame;
}

export function derivedSplitId(baseId: string, splitFrame: number, usedIds: Set<string>): string {
  const stem = `${baseId}~split-${splitFrame}`;
  let candidate = stem;
  let suffix = 2;
  while (usedIds.has(candidate)) candidate = `${stem}-${suffix++}`;
  usedIds.add(candidate);
  return candidate;
}

function sourceAtFrame(
  clip: NarrativeTimelineClip | MediaTimelineClip | AudioTimelineClip,
  offsetFrames: number,
  fps: number,
): number {
  if (clip.kind === 'audio') {
    if (clip.sourceOutSec == null) {
      return clip.sourceInSec + offsetFrames / fps * (clip.properties.speed ?? 1);
    }
    return clip.sourceInSec + (clip.sourceOutSec - clip.sourceInSec) * (offsetFrames / clip.durationFrames);
  }
  const sourceSpan = clip.sourceOutSec - clip.sourceInSec;
  return clip.sourceInSec + sourceSpan * (offsetFrames / clip.durationFrames);
}

function withoutIncomingTransition(clip: NarrativeTimelineClip): NarrativeTimelineClip {
  const { transIn: _removed, ...properties } = clip.properties;
  return { ...clip, properties };
}

function withTrimmedTail(clip: TimelineClip, durationFrames: number, fps: number): TimelineClip {
  if (clip.kind === 'narrative' || clip.kind === 'media') {
    return withMotionOfPart({ ...clip, durationFrames, sourceOutSec: sourceAtFrame(clip, durationFrames, fps) }, clip, 0, durationFrames);
  }
  if (clip.kind === 'audio') {
    return { ...clip, durationFrames, sourceOutSec: sourceAtFrame(clip, durationFrames, fps) };
  }
  return { ...clip, durationFrames };
}

function withTrimmedHead(
  clip: TimelineClip,
  id: string,
  startFrame: number,
  durationFrames: number,
  removedHeadFrames: number,
  fps: number,
  rightLinkGroupId?: string,
): TimelineClip {
  const placement = {
    id,
    startFrame,
    durationFrames,
    ...(rightLinkGroupId ? { linkGroupId: rightLinkGroupId } : {}),
  };
  if (clip.kind === 'narrative') {
    return withMotionOfPart(withoutIncomingTransition({
      ...clip,
      ...placement,
      sourceInSec: sourceAtFrame(clip, removedHeadFrames, fps),
    }), clip, removedHeadFrames, removedHeadFrames + durationFrames);
  }
  if (clip.kind === 'media') {
    return withMotionOfPart({ ...clip, ...placement, sourceInSec: sourceAtFrame(clip, removedHeadFrames, fps) }, clip, removedHeadFrames, removedHeadFrames + durationFrames);
  }
  if (clip.kind === 'audio') {
    return { ...clip, ...placement, sourceInSec: sourceAtFrame(clip, removedHeadFrames, fps) };
  }
  return { ...clip, ...placement };
}

export function clearRangeFromClip(
  clip: TimelineClip,
  startFrame: number,
  endFrame: number,
  fps: number,
  usedIds: Set<string>,
): ClipRangeEdit {
  if (!clipOverlapsRange(clip, startFrame, endFrame)) {
    return { clips: [clip], removedClipIds: [], createdClipIds: [], splitPairs: [] };
  }

  clip = seedTranscriptSection(clip);

  const clipEnd = clipEndFrame(clip);
  const keepLeftFrames = Math.max(0, startFrame - clip.startFrame);
  const keepRightFrames = Math.max(0, clipEnd - endFrame);
  if (keepLeftFrames === 0 && keepRightFrames === 0) {
    return { clips: [], removedClipIds: [clip.id], createdClipIds: [], splitPairs: [] };
  }
  if (keepRightFrames === 0) {
    return {
      clips: [withTrimmedTail(clip, keepLeftFrames, fps)],
      removedClipIds: [],
      createdClipIds: [],
      splitPairs: [],
    };
  }
  if (keepLeftFrames === 0) {
    return {
      clips: [withTrimmedHead(
        clip,
        clip.id,
        endFrame,
        keepRightFrames,
        endFrame - clip.startFrame,
        fps,
      )],
      removedClipIds: [],
      createdClipIds: [],
      splitPairs: [],
    };
  }

  const rightId = derivedSplitId(clip.id, endFrame, usedIds);
  const rightLinkGroupId = clip.linkGroupId ? `${clip.linkGroupId}~split-${endFrame}` : undefined;
  return {
    clips: [
      withTrimmedTail(clip, keepLeftFrames, fps),
      withTrimmedHead(
        clip,
        rightId,
        endFrame,
        keepRightFrames,
        endFrame - clip.startFrame,
        fps,
        rightLinkGroupId,
      ),
    ],
    removedClipIds: [],
    createdClipIds: [rightId],
    splitPairs: [[clip.id, rightId]],
  };
}

export function splitClipAtFrame(
  clip: TimelineClip,
  atFrame: number,
  fps: number,
  usedIds: Set<string>,
): ClipRangeEdit {
  const endFrame = clipEndFrame(clip);
  if (atFrame <= clip.startFrame || atFrame >= endFrame) {
    return { clips: [clip], removedClipIds: [], createdClipIds: [], splitPairs: [] };
  }
  clip = seedTranscriptSection(clip);
  const leftFrames = atFrame - clip.startFrame;
  const rightFrames = endFrame - atFrame;
  const rightId = derivedSplitId(clip.id, atFrame, usedIds);
  const rightLinkGroupId = clip.linkGroupId ? `${clip.linkGroupId}~split-${atFrame}` : undefined;
  return {
    clips: [
      withTrimmedTail(clip, leftFrames, fps),
      withTrimmedHead(clip, rightId, atFrame, rightFrames, leftFrames, fps, rightLinkGroupId),
    ],
    removedClipIds: [],
    createdClipIds: [rightId],
    splitPairs: [[clip.id, rightId]],
  };
}
