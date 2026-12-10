import type { AudioClip } from '../audio-tracks';
import type { Block, CaptionStyle, CutTransitionEffect, ShotFilter, SourceBackdrop, TransitionDirection, VideoShot } from '../composition-core';
import type { TranscriptSegment } from '@pireel/studio-engine/project-types';
import type { ThemeId } from '../theme';
import type { NarrativeRole, SceneFamily, ViewerTask } from '../director-plan';
import type { DocumentLook } from '../look';
import type { PictureRect, PlacementKey } from '../placement';
import type { PlaybookSnapshot } from '@pireel/studio-engine/project-brand-metadata';

export const EDITOR_DOCUMENT_VERSION = 2 as const;

export type AssetId = string;
export type TrackId = string;
export type TimelineClipId = string;
export type EditorAssetKind = 'video' | 'image' | 'audio';

export interface EditorAssetLocator {
  localSig?: string;
  cloudKey?: string;
  remoteUrl?: string;
}

export interface EditorMediaAsset {
  id: AssetId;
  kind: EditorAssetKind;
  label?: string;
  locator: EditorAssetLocator;
  metadata: {
    durationSec?: number;
    width?: number;
    height?: number;
    hasAudio?: boolean;
    description?: string;
    tags?: string[];
    collection?: string;
    transcriptText?: string;
    bpm?: number;
    beatOffsetSec?: number;
  };
  library?: {
    createdAt: number;
    folder?: {
      id: string;
      name: string;
      path: string;
    };
  };
}

export interface EditorLut {
  id: string;
  label: string;
  size: number;
  file?: string;
  locator: EditorAssetLocator;
}

export interface EditorCanvasSettings {
  width: number;
  height: number;
  fps: number;
  configured: boolean;
}

export interface EditorAppearance {
  theme: ThemeId;
  palette?: Record<string, string>;
  captionStyle?: Partial<CaptionStyle>;
  look?: DocumentLook;
  backdrop?: SourceBackdrop;
}

export type EditorTrackType = 'visual' | 'graphics' | 'audio' | 'caption';
export type EditorTrackRole = 'primaryNarrative' | 'broll' | 'graphics' | 'narration' | 'music' | 'sfx' | 'managedCaptions';

export interface EditorTrack {
  id: TrackId;
  type: EditorTrackType;
  role?: EditorTrackRole;
  name?: string;
  muted: boolean;
  hidden: boolean;
  locked: boolean;
  syncLocked: boolean;
  stackOrder: number;
  keepEmpty?: boolean;
  clips: TimelineClip[];
}

export interface TimelineTransition {
  id: string;
  startFrame: number;
  durationFrames: number;
  effect: CutTransitionEffect;
  direction?: TransitionDirection;
}

export type TimelineAnchor =
  | { type: 'timeline' }
  | { type: 'clip'; clipId: TimelineClipId; offsetFrames: number }
  | { type: 'word'; assetId: AssetId; segmentIndex: number; wordIndex: number; offsetFrames: number };

export interface TimelineClipBase {
  id: TimelineClipId;
  kind: 'narrative' | 'media' | 'graphic' | 'audio' | 'caption';
  startFrame: number;
  durationFrames: number;
  enabled: boolean;
  linkGroupId?: string;
  transcriptSectionId?: string;
}

export type NarrativeProperties = Omit<VideoShot, 'id' | 'src' | 'srcSig' | 'srcStart' | 'srcEnd' | 'box' | 'crop' | 'radius' | 'placementKeys'>;

export interface NarrativeTimelineClip extends TimelineClipBase {
  kind: 'narrative';
  assetId: AssetId;
  sourceInSec: number;
  sourceOutSec: number;
  box?: PictureRect;
  crop?: PictureRect;
  radius?: number;
  keyframes?: { placement?: PlacementKey[] };
  properties: NarrativeProperties;
}

export type MediaVideoProperties = Partial<Pick<VideoShot,
  'filter' | 'objectMatte'
  | 'volumeDb' | 'audioMuted' | 'audioFadeInSec' | 'audioFadeOutSec'
>> & { personMatte?: boolean };

export interface ClipPipLayout {
  layout: 'inset' | 'presenter' | 'split' | 'split-bottom' | 'dim' | 'backdrop';
  position?: 'bottom-right' | 'bottom-left' | 'top-right' | 'top-left';
  size?: 'small' | 'medium' | 'large';
}

export interface MediaTimelineClip extends TimelineClipBase {
  kind: 'media';
  assetId: AssetId;
  sourceInSec: number;
  sourceOutSec: number;
  box?: PictureRect;
  crop?: PictureRect;
  radius?: number;
  video?: MediaVideoProperties;
  filter?: ShotFilter;
  opacity?: number;
  keyframes?: {
    placement?: PlacementKey[];
    opacity?: Array<{ frame: number; value: number }>;
    follow?: MediaFollow;
  };
}

export interface MediaFollow {
  assetId: AssetId;
  point?: string;
  track: number[];
  offset?: { x: number; y: number };
}

export type GraphicBlockPayload = Omit<Block, 'id' | 'startSec' | 'durationSec' | 'trackIndex'>;

export interface GraphicTimelineClip extends TimelineClipBase {
  kind: 'graphic';
  block: GraphicBlockPayload;
  assetId?: AssetId;
  anchor: TimelineAnchor;
}

export interface CaptionSourceRef {
  assetId: AssetId;
  segmentIndex: number;
  wordStart: number;
  wordEnd: number;
}

export interface CaptionTimelineClip extends TimelineClipBase {
  kind: 'caption';
  block: GraphicBlockPayload;
  managed: boolean;
  sourceRef?: CaptionSourceRef;
  timingOverride?: {
    startOffsetFrames: number;
    endOffsetFrames: number;
  };
  anchor: TimelineAnchor;
}

export type AudioClipProperties = Omit<AudioClip, 'id' | 'src' | 'sig' | 'durationSec' | 'startSec' | 'inSec' | 'outSec' | 'role'>;

export interface AudioTimelineClip extends TimelineClipBase {
  kind: 'audio';
  assetId: AssetId;
  sourceInSec: number;
  sourceOutSec?: number;
  properties: AudioClipProperties;
  anchor: TimelineAnchor;
}

export type TimelineClip = NarrativeTimelineClip | MediaTimelineClip | GraphicTimelineClip | CaptionTimelineClip | AudioTimelineClip;

export interface SemanticScene {
  id: string;
  clipIds: TimelineClipId[];
  label?: string;
  intent?: string;
  viewerTask?: ViewerTask;
  narrativeRole?: NarrativeRole;
  sceneFamily?: SceneFamily;
  customFamily?: string;
  purpose?: string;
}

export interface EditorSemanticState {
  primaryNarrativeTrackId: TrackId;
  managedCaptionTrackId?: TrackId;
  managedCaptionSource?:
    | { mode: 'auto' }
    | { mode: 'track'; trackId: TrackId }
    | { mode: 'clip'; clipId: TimelineClipId };
  transcripts: Record<AssetId, TranscriptSegment[]>;
  scenes: SemanticScene[];
  artifacts?: unknown;
  plan?: unknown;
  handoff?: HandoffItem[];
  editingSkills?: string[];
  brand?: PlaybookSnapshot | null;
  skillId?: string;
  agentModel?: 'auto' | 'deepseek' | 'opus' | 'sonnet' | 'gpt-sol';
}

export interface HandoffItem {
  id: string;
  kind: 'fact' | 'music' | 'voice';
  text: string;
  ref?: string;
  status: 'open' | 'confirmed' | 'changed';
  answer?: string;
}

export interface EditorDocumentV2 {
  version: typeof EDITOR_DOCUMENT_VERSION;
  canvas: EditorCanvasSettings;
  appearance: EditorAppearance;
  assets: Record<AssetId, EditorMediaAsset>;
  timeline: { tracks: EditorTrack[]; transitions?: TimelineTransition[] };
  semantics: EditorSemanticState;
  luts?: Record<string, EditorLut>;
  processing?: {
    audioDenoise?: { strength: number };
    loudness?: { targetLufs: number; gainDb: number };
  };
}

export interface EditorDocumentIssue {
  severity: 'error' | 'warning';
  code: string;
  path: string;
  message: string;
}

export interface EditorDocumentMigrationResult {
  document: EditorDocumentV2;
  issues: EditorDocumentIssue[];
}

export interface LegacyProjectionOptions {
  resolveAssetUrl?: (asset: EditorMediaAsset) => string | null | undefined;
}
