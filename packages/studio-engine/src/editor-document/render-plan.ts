import { editorTimelineTotalFrames } from './validation';
import type {
  EditorDocumentV2,
  EditorMediaAsset,
  EditorTrackRole,
  EditorTrackType,
  NarrativeTimelineClip,
  TimelineClip,
} from './types';

export interface EditorRenderClip<Clip extends TimelineClip = TimelineClip> {
  clip: Clip;
  clipId: string;
  trackId: string;
  trackType: EditorTrackType;
  trackRole?: EditorTrackRole;
  stackOrder: number;
  startFrame: number;
  endFrame: number;
  startSec: number;
  endSec: number;
  durationSec: number;
  asset?: EditorMediaAsset;
  resolvedSource?: string;
}

export interface EditorRenderTrack {
  id: string;
  type: EditorTrackType;
  role?: EditorTrackRole;
  muted: boolean;
  hidden: boolean;
  stackOrder: number;
  clips: EditorRenderClip[];
}

export interface EditorRenderPlan {
  fps: number;
  canvas?: { width: number; height: number };
  durationFrames: number;
  durationSec: number;
  primaryNarrativeTrackId: string;
  tracks: EditorRenderTrack[];
  narrative: EditorRenderClip<NarrativeTimelineClip>[];
}

export interface EditorRenderPlanOptions {
  resolveAssetUrl?: (asset: EditorMediaAsset) => string | null | undefined;
}

export function editorDocumentRenderPlan(
  document: EditorDocumentV2,
  options: EditorRenderPlanOptions = {},
): EditorRenderPlan {
  const fps = document.canvas.fps;
  const durationFrames = editorTimelineTotalFrames(document);
  const sourcePrimary = document.timeline.tracks.find(
    (track) => track.id === document.semantics.primaryNarrativeTrackId,
  );
  const primaryOwnsDuration = (sourcePrimary?.clips.length ?? 0) > 0;
  const tracks = document.timeline.tracks.map((track, documentIndex): EditorRenderTrack & { documentIndex: number } => ({
    id: track.id,
    type: track.type,
    ...(track.role ? { role: track.role } : {}),
    muted: track.muted,
    hidden: track.hidden,
    stackOrder: track.stackOrder,
    documentIndex,
    clips: track.clips.flatMap((clip): EditorRenderClip[] => {
      if (primaryOwnsDuration && track.id !== document.semantics.primaryNarrativeTrackId && clip.startFrame >= durationFrames) {
        return [];
      }
      const assetId = 'assetId' in clip ? clip.assetId : undefined;
      const asset = assetId ? document.assets[assetId] : undefined;
      const resolvedSource = asset ? options.resolveAssetUrl?.(asset) ?? undefined : undefined;
      const endFrame = primaryOwnsDuration && track.id !== document.semantics.primaryNarrativeTrackId
        ? Math.min(clip.startFrame + clip.durationFrames, durationFrames)
        : clip.startFrame + clip.durationFrames;
      return [{
        clip,
        clipId: clip.id,
        trackId: track.id,
        trackType: track.type,
        ...(track.role ? { trackRole: track.role } : {}),
        stackOrder: track.stackOrder,
        startFrame: clip.startFrame,
        endFrame,
        startSec: clip.startFrame / fps,
        endSec: endFrame / fps,
        durationSec: (endFrame - clip.startFrame) / fps,
        ...(asset ? { asset } : {}),
        ...(resolvedSource ? { resolvedSource } : {}),
      }];
    }).sort((left, right) => left.startFrame - right.startFrame),
  })).sort((left, right) => left.stackOrder - right.stackOrder
    || Number(right.id === document.semantics.primaryNarrativeTrackId) - Number(left.id === document.semantics.primaryNarrativeTrackId)
    || left.documentIndex - right.documentIndex)
    .map(({ documentIndex: _documentIndex, ...track }) => track);

  const primary = tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId);
  const narrative = (primary?.clips ?? []).filter(
    (entry): entry is EditorRenderClip<NarrativeTimelineClip> => entry.clip.kind === 'narrative',
  );
  return {
    fps,
    canvas: { width: document.canvas.width, height: document.canvas.height },
    durationFrames,
    durationSec: durationFrames / fps,
    primaryNarrativeTrackId: document.semantics.primaryNarrativeTrackId,
    tracks,
    narrative,
  };
}
