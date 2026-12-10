import type { PlaybookSnapshot } from '@pireel/studio-engine/project-brand-metadata';
import type { TimelineTransition } from '../types';
import type { TransitionPatch } from './transitions';
import type {
  EditorDocumentV2,
  EditorMediaAsset,
  EditorTrack,
  EditorTrackRole,
  EditorTrackType,
  GraphicBlockPayload,
  AudioClipProperties,
  AudioTimelineClip,
  GraphicTimelineClip,
  MediaTimelineClip,
  NarrativeTimelineClip,
  NarrativeProperties,
  MediaVideoProperties,
  TimelineClip,
  TimelineClipId,
  TrackId,
} from '../types';
import type { CaptionStyle, ShotFilter } from '../../composition-core';
import type { ClipPlacement, PictureRect, PlacementKey } from '../../placement';

export interface ShotAudioPatch {
  volumeDb?: number;
  mute?: boolean;
  fadeInSec?: number;
  fadeOutSec?: number;
}

export interface NarrativeClipPatch {
  properties?: Partial<NarrativeProperties>;
  placement?: ClipPlacement;
  placementKeys?: PlacementKey[] | null;
  partnerBlockId?: TimelineClipId | null;
  filter?: ShotFilter | null;
  audio?: ShotAudioPatch;
}

export interface NarrativeClipPatchUpdate {
  clipId: TimelineClipId;
  patch: NarrativeClipPatch;
}

export interface InsertTrackInput {
  id: TrackId;
  type: EditorTrackType;
  role?: EditorTrackRole;
  name?: string;
  muted?: boolean;
  hidden?: boolean;
  locked?: boolean;
  syncLocked?: boolean;
  stackOrder?: number;
  clips?: TimelineClip[];
  keepEmpty?: boolean;
}

export type TrackPatch = Partial<Pick<EditorTrack,
  'name' | 'muted' | 'hidden' | 'locked' | 'syncLocked' | 'stackOrder'
>>;

export interface ClipPatch {
  enabled?: boolean;
  sourceInSec?: number;
  sourceOutSec?: number;
  box?: PictureRect;
  crop?: PictureRect | null;
  radius?: number | null;
  video?: MediaVideoProperties | null;
  filter?: ShotFilter | null;
  opacity?: number;
  keyframes?: MediaTimelineClip['keyframes'] | null;
  placementKeys?: PlacementKey[] | null;
}

export type CanvasPatch = Pick<EditorDocumentV2['canvas'], 'width' | 'height'>;

export interface OverlayClipPatch {
  startFrame?: number;
  durationFrames?: number;
  block?: Partial<GraphicBlockPayload>;
}

export interface OverlayClipPatchUpdate {
  clipId: TimelineClipId;
  patch: OverlayClipPatch;
}

export interface AudioTimelineClipPatch {
  startFrame: number;
  durationFrames: number;
  sourceInSec: number;
  sourceOutSec: number | null;
  properties: AudioClipProperties;
}

export interface AudioTimelineClipPatchUpdate {
  clipId: TimelineClipId;
  patch: AudioTimelineClipPatch;
}

export type CaptionStylePatch = Partial<CaptionStyle>;
export type AppearancePatch = Partial<EditorDocumentV2['appearance']>;
export type ProcessingPatch = Partial<NonNullable<EditorDocumentV2['processing']>>;

type RelativeClipPlacement<Clip extends TimelineClip = TimelineClip> = Clip extends TimelineClip
  ? Omit<Clip, 'startFrame'> & { offsetFrames: number }
  : never;

export type TimelineClipPlacement = RelativeClipPlacement;

export type EditorCommand =
  | { type: 'canvas.patch'; patch: CanvasPatch }
  | { type: 'appearance.patch'; patch: AppearancePatch }
  | { type: 'processing.patch'; patch: ProcessingPatch }
  | { type: 'handoff.patch'; id: string; status: 'open' | 'confirmed' | 'changed'; answer?: string }
  | { type: 'editingSkills.set'; ids: string[] }
  | { type: 'brand.set'; brand: PlaybookSnapshot | null }
  | { type: 'skill.set'; skillId: string }
  | { type: 'track.insert'; track: InsertTrackInput; index?: number }
  | { type: 'track.remove'; trackId: TrackId }
  | { type: 'track.patch'; trackId: TrackId; patch: TrackPatch }
  | { type: 'track.move'; trackId: TrackId; toIndex: number }
  | { type: 'clip.patch'; trackId: TrackId; clipId: TimelineClipId; patch: ClipPatch }
  | { type: 'clip.retime'; trackId: TrackId; clipId: TimelineClipId; durationFrames: number; ripple?: boolean }
  | { type: 'clip.move'; trackId: TrackId; clipId: TimelineClipId; startFrame: number; toTrackId?: TrackId; includeLinked?: boolean }
  | { type: 'clip.swapAsset'; trackId: TrackId; clipId: TimelineClipId; assetId: string }
  | { type: 'clips.link'; clipIds: TimelineClipId[]; groupId?: string }
  | { type: 'clips.unlink'; clipIds: TimelineClipId[] }
  | { type: 'overlay.patch'; updates: OverlayClipPatchUpdate[] }
  | { type: 'overlay.insert'; trackId: TrackId; clip: GraphicTimelineClip; asset?: EditorMediaAsset }
  | { type: 'overlay.move'; clipId: TimelineClipId; toTrackId: TrackId }
  | { type: 'overlay.duplicate'; clipId: TimelineClipId; newClipId: TimelineClipId; startFrame: number; toTrackId?: TrackId }
  | { type: 'audio.insert'; trackId: TrackId; clip: AudioTimelineClip; asset?: EditorMediaAsset }
  | { type: 'audio.patch'; updates: AudioTimelineClipPatchUpdate[] }
  | { type: 'captions.style'; patch: CaptionStylePatch }
  | {
    type: 'captions.relay';
    source?:
      | { mode: 'auto' }
      | { mode: 'track'; trackId: TrackId }
      | { mode: 'clip'; clipId: TimelineClipId };
  }
  | {
    type: 'narrative.insert';
    atFrame: number;
    clip: Omit<NarrativeTimelineClip, 'startFrame'>;
    asset?: EditorMediaAsset;
    mode?: 'ripple' | 'overwrite';
    sceneId?: string;
  }
  | { type: 'narrative.reorder'; clipIds: TimelineClipId[] }
  | { type: 'clips.remove'; trackId: TrackId; clipIds: TimelineClipId[]; includeLinked?: boolean }
  | { type: 'transitions.insert'; transition: TimelineTransition }
  | { type: 'transitions.patch'; id: string; patch: TransitionPatch }
  | { type: 'transitions.remove'; ids: string[] }
  | {
    type: 'clips.insert';
    trackId: TrackId;
    atFrame: number;
    clips: TimelineClipPlacement[];
    mode: 'overwrite' | 'ripple';
    includeLinked?: boolean;
    sceneId?: string;
  }
  | {
    type: 'range.remove';
    trackId: TrackId;
    startFrame: number;
    endFrame: number;
    mode: 'lift' | 'ripple';
    includeLinked?: boolean;
    pruneEmptyTracks?: boolean;
  }
  | {
    type: 'clip.split';
    trackId: TrackId;
    clipId: TimelineClipId;
    atFrame: number;
    includeLinked?: boolean;
  }
  | { type: 'narrative.patch'; updates: NarrativeClipPatchUpdate[] };

export type EditorCommandErrorCode =
  | 'invalid-command'
  | 'invalid-range'
  | 'invalid-document'
  | 'track-not-found'
  | 'clip-not-found'
  | 'duplicate-track-id'
  | 'duplicate-clip-id'
  | 'invalid-track-role'
  | 'primary-track-required'
  | 'track-locked'
  | 'stale-base';

export interface EditorCommandError {
  code: EditorCommandErrorCode;
  message: string;
  path?: string;
  trackIds?: TrackId[];
  details?: unknown;
}

export interface EditorCommandReceipt {
  commandType: EditorCommand['type'];
  affectedTrackIds: TrackId[];
  removedTrackIds: TrackId[];
  removedClipIds: TimelineClipId[];
  createdClipIds: TimelineClipId[];
  shiftedClipIds: TimelineClipId[];
  removedFrames?: number;
}

export type EditorCommandResult =
  | { ok: true; document: EditorDocumentV2; receipt: EditorCommandReceipt }
  | { ok: false; document: EditorDocumentV2; error: EditorCommandError };

export function commandFailure(
  document: EditorDocumentV2,
  code: EditorCommandErrorCode,
  message: string,
  details: Pick<EditorCommandError, 'path' | 'trackIds'> = {},
): EditorCommandResult {
  return { ok: false, document, error: { code, message, ...details } };
}

export function emptyCommandReceipt(commandType: EditorCommand['type']): EditorCommandReceipt {
  return {
    commandType,
    affectedTrackIds: [],
    removedTrackIds: [],
    removedClipIds: [],
    createdClipIds: [],
    shiftedClipIds: [],
  };
}
