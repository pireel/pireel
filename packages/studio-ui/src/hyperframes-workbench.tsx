"use client";
import { editorRequest } from '@pireel/studio-ui/host-request';
import { colorIsNeutral, normalizeColor } from '@pireel/studio-engine/color-grade';
import { ColorPanel } from './color-panel';
import { loadLutsFor, onLutsLoaded, rememberLut, setLutProject } from './color-lut-store';
import { gradedImageBlob } from './export-visual-media';
import { undoFromCheckpoints } from './undo-seed';
import { parseCube, type LutData } from '@pireel/studio-engine/color-lut';
import { documentLuts, lutIdFor } from '@pireel/studio-engine/editor-document/luts';
import { mediaAccept, mediaKindOfName } from './media-formats';
import { runLocalTaskTool, serveLocalEditingTasks } from './local-editing-task';
import { openEditorLifetime } from './editor-lifetime';
import { brandGraphicsStyle, brandStartingSkills } from '@pireel/studio-engine/project-brand-metadata';
import { resolveEditingRunConfig } from '@pireel/studio-engine/editing-run-config';
import { loadCoverBrandReferences } from '@pireel/studio-ui/cover-brand-references';
import { pickImageModel } from '@pireel/studio-engine/image-generation-settings';

import { coverFrameRanges, coverFrameAtTime, overviewOrder, retainedCoverFrame, type CoverSourceFrame, type CoverFrameStripData } from '@pireel/studio-ui/cover-frame-selection';
import { CoverSceneController, coverSceneFromDocument, withCoverScene, type CoverGenerateOptions, type CoverDraftPatch } from '@pireel/studio-ui/cover-scene';
import { CoverSceneDialog, TimelineCoverButton, coverSceneStatus } from '@pireel/studio-ui/cover-scene-dialog';
import { sendToAccount } from '@pireel/studio-ui/cloud-media';
import { extractThumbnails, extractThumbnailsFromUrl } from '@pireel/studio-engine/video-edit/thumbnails';
import { cutawayLayout } from '@pireel/studio-engine/pip-layout';
import { documentIndexAtTimelineSlot, timelineTrackOrder } from '@pireel/studio-engine/track-stack';
import { stackBetween } from './timeline-canvas/targets';
import { clipCutout } from '@pireel/studio-engine/clip-cutout';
import { SCENE_TARGET_LUFS, loudnessGainDb } from '@pireel/studio-engine/loudness-lufs';
import { clipMotion, clipsWithMotion } from '@pireel/studio-engine/clip-motion';
import { ClipMotionList } from './clip-motion-list';
import { applyProjectCover, persistProjectCover, projectCoverFromDocument, projectCoverThumbnail, ProjectCoverWriteQueue, type ProjectCover } from '@pireel/studio-ui/project-cover';


import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type ComponentType } from "react";
import type { EditorCommand } from "@pireel/studio-engine/editor-document/commands/types";
import { spineCuts, transitionAtNearestCut, transitionCut } from "@pireel/studio-engine/editor-document/transitions";
import { useLocale } from "use-intl";
import {
  Play,
  Pause,
  FileVideo,
  FolderOpen,
  FolderOutput,
  Code2,
  Loader2,
  Wand2,
  Sparkles,
  WandSparkles,
  Upload,
  FlaskConical,
  ScanFace,
  Image as ImageIcon,
  Minus,
  Plus,
  SkipBack,
  SkipForward,
  Download,
  X,
  GripVertical,
  Trash2,
  Palette,
  SlidersHorizontal,
  RefreshCw,
  Save,
  ChevronUp,
  ChevronDown,
  Layers,
  MoreHorizontal,
  AudioLines,
  Frame,
  PictureInPicture2,
  Music,
  Undo2,
  Redo2,
  LayoutGrid,
  Captions,
  Power,
  Magnet,
  Rows3,
  ArrowLeftRight,
} from "lucide-react";
import { CutoutPicker, cutoutPickerAvailable } from "@pireel/studio-ui/cutout-picker";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@pireel/ui/tooltip";

import { toast } from "@pireel/ui/toast";
import { t, tEnglish } from "@pireel/studio-ui/i18n";
import { editorErrorMessage } from "@pireel/studio-ui/editor-error";
import {
  type Block,
  type Composition,
  type EditorDocumentV2,
  type EditorMediaAsset,
  type MediaRef,
  type CutTransitionEffect,
  type TransitionDirection,
  type ShotFilter,
  type ClipPlacement,
  type NarrativeClipPatchUpdate,
  type OverlayDocumentPatch,
  type PictureSize,
  type VideoShot,
  STUDIO_FONTS_HREF,
  applyEditorCommand,
  applyMediaVideoSettingsPatch,
  reorderOverlayDocumentTracks,
  assembleHtml,
  blockBgCss,
  captionLineSegments,
  captionStackRows,
  captionStackScale,
  customHasSurface,
  blockId,
  blockKind,
  videoFrameTimelineBody,
  BASE_CAPTION_FONT_PX,
  emptyComposition,
  emptyEditorDocumentV2,
  editorDocumentRenderPlan,
  freeTrack,
  getCaptionPreset,
  isCaptionsOn,
  isSentenceCaption,
  mediaBlock,
  mediaTimelineClipAsVideoShot,
  narrativeClipTimelineRange,
  narrativeTrimRangeAtTimelineSecond,
  newBlock,
  firstNarrativeAsset,
  firstNarrativeAssetId,
  primaryNarrativeClips,
  projectDocumentToComposition,
  renderBlock,
  localImageLocator,
  localImageLocatorSigs,
  assembleBlockHtml,
  resolveCaptionStyle,
  resolveSubCaptionStyle,
  audioClipWindow,
  audioClipDefaults,
  audioTrimPatch,
  segmentFadeFn,
  shotsContiguous,
  shotGain,
  type AudioClip,
  shotId,
  isFullBox,
  supplementalVisualStateAt,
  DIRECTIONAL_TRANSITIONS,
  MAX_TRANSITION_SEC,
  CUT_TRANSITION_EFFECTS,
  transitionWindows,
  isSourceSplit,
  totalDuration,
  hasTimelineContent,
  hasVideoTrackContent,
  videoTrackShots,
  videoShotTimelineSpans,
  type MediaTimelineClip,
  canvasSizeFollowingFirstVideo,
  type DisplayTextAnimationId,
  type DisplayTextPresetId,
  displayTextPreset,
  titleBlock,
} from "@pireel/studio-engine/composition";
import { canonicalEqual } from '@pireel/studio-engine/stable-json';
import { runtimeTranscriptsFollowingDocument } from '@pireel/studio-ui/runtime-transcripts';
import { transcriptInputsFor, type DocumentOp } from '@pireel/studio-engine/document-transaction';
import { applyEditorDocumentPersistenceMetadata } from '@pireel/studio-engine/project-document';
import { DocumentCommitter, fieldCoalesce, type CommitUndo } from '@pireel/studio-ui/document-commit';
import type { PlaybookSnapshot } from "@pireel/studio-engine/project-brand-metadata";
import { ProjectSync, localPendingTransactionStore, type ProjectSyncDeps, type ProjectSyncSections } from '@pireel/studio-ui/project-sync';

function clipSpeedInDocument(document: EditorDocumentV2, clipId: string): number {
  for (const track of document.timeline.tracks) {
    for (const clip of track.clips) {
      if (clip.id !== clipId || (clip.kind !== "narrative" && clip.kind !== "media")) continue;
      const timelineSec = clip.durationFrames / document.canvas.fps;
      const sourceSec = clip.sourceOutSec - clip.sourceInSec;
      return timelineSec > 1e-9 && sourceSec > 0 ? Math.round((sourceSec / timelineSec) * 100) / 100 : 1;
    }
  }
  return 1;
}
import { effectiveThemeVars, getTheme, themeVarsCss } from "@pireel/studio-engine/theme";
import {
  spans as clipSpans,
} from "@pireel/studio-engine/trim";
import {
  parseKitResponse,
} from "@pireel/studio-engine/compose";
import {
  type ComposeMode,
  type ComposedBlock,
} from "@pireel/studio-ui/compose-result";
import { imageThumb } from "@pireel/ui/image-url";
import { acceptGeneratedComponent } from "@pireel/studio-ui/compose-validation";
import { injectPreviewRuntime, spinePlacementMessage, visualPlacementMessage } from "@pireel/studio-ui/sample-composition";
import { placementAt, placementAtKeys, withPlacementKey, type PlacementKey } from "@pireel/studio-engine/placement";
import { monotonicPlaybackSecond, playhead } from "@pireel/studio-ui/playhead";
import {
  type AsrSegment,
  desegmentCues,
} from "@pireel/studio-engine/build-blocks";
import { beatsForWindow } from "@pireel/studio-engine/captions-relay";
import {
  type FilmstripFrame,
  durableFileSig,
  fileSig,
  probeVideoFile,
  uploadVideoFile,
} from "@pireel/studio-ui/media-ai";
import {
  loadLocalVideo,
  fileOrigin,
  markFileOrigin,
  resolveAssetBytes,
  saveLocalVideo,
} from "@pireel/studio-ui/local-media";
import { LocalAssetRuntime } from "@pireel/studio-ui/local-asset-runtime";
import { materializeRemoteMedia } from "@pireel/studio-ui/remote-media";
import {
  shouldReconnectNarrativeSource,
  sourceRuntimeIsLive,
} from "@pireel/studio-ui/local-source-runtime";
import {
  importLocalSource,
  localAssetIndexEntry,
  localAssetKindOf,
} from "@pireel/studio-ui/local-import-session";
import { VideoTrackEngine } from "@pireel/studio-ui/video-track-engine";
import { PreviewStageHost, type PreviewContentWindow, type PreviewMessageEvent } from "@pireel/studio-ui/preview-stage-host";
import { clipAudioMasks, previewAudioMasks } from "@pireel/studio-ui/export-word-masks";
import { segmentSourceRate } from "@pireel/studio-ui/video-segment-time";
import { compositionRenderView } from "@pireel/studio-ui/composition-render-view";
import { primaryNarrativeRenderPlan } from "@pireel/studio-ui/primary-render-plan";
import {
  supplementalVisualLayers,
  supplementalVisualMedia,
} from "@pireel/studio-ui/visual-render-plan";
import {
  type BakeSpec,
  type BakedWindow,
  bakeTransitionWindow,
  decodeBake,
} from "@pireel/studio-ui/transition-bake";
import { studioProviders } from "@pireel/studio-engine/providers";
import { ensureTemplatesRegistered } from "@pireel/studio-engine/templates";
import { DeferredEffectDisposer } from "@pireel/studio-ui/cloud-project-save";
import { DeferredActivation } from "@pireel/studio-ui/deferred-activation";
import { loadCurrentUser, offerMembership, useExportResolutionCap } from "@pireel/studio-ui/current-user";
import {
  StudioTimeline,
  DEFAULT_PPS,
  MIN_PPS,
  MAX_PPS,
  fitPps,
  type TimelineTrackState,
  type TimelineTransitionItem,
} from "@pireel/studio-ui/studio-timeline";
import {
  TimelineClipContextMenu,
  type TimelineClipContextTarget,
} from "@pireel/studio-ui/timeline-clip-menu";
import {
  isTimelineDensity,
  quantizeTimelineFrameSecond,
  TIMELINE_DENSITY_STORAGE_KEY,
  TIMELINE_COLLAPSED_STORAGE_KEY,
  type TimelineDensity,
} from "@pireel/studio-ui/timeline-utils";
import { timelineDirectorScenesFromDocument } from "@pireel/studio-ui/director-scene-strip";
import type {
  TimelineInsertMode,
  TimelineMediaDropTarget,
} from "@pireel/studio-ui/timeline-asset-drop";
import {
  StudioChat,
  type ProjectFileAdded,
  type StudioChatHandle,
  type StudioElementRef,
} from "@pireel/studio-ui/studio-chat";
import { buildChatMentionElements, localAssetMentionRef } from "@pireel/studio-ui/chat-local-asset-mention";
import { useProjectDocuments } from "@pireel/studio-ui/use-project-documents";
import { resolveLocalAssetReference } from "@pireel/studio-ui/studio-tool-input-references";
import { shouldCollapseChatForTimelineFramePick } from "@pireel/studio-ui/chat-timeline-frame-picker";
import { ElementSourceEditor, type SourceDraft } from "@pireel/studio-ui/element-source-editor";
import { useStableCallbacks } from "@pireel/studio-ui/use-stable-callbacks";
import { ProjectTopBar, type ProjectBar } from "@pireel/studio-ui/project-top-bar";
import { RIGHT_DOCK_TABS, WorkbenchDockPanel, useWorkbenchColumns, type DockTab, type RightDockTab } from "@pireel/studio-ui/workbench-dock";
import { WorkSurfaceTabs, WorkSurfaceViews, useWorkSurfaceShell } from "@pireel/studio-ui/work-surface-shell";
import { documentSigs, type WorkSurfaceTimeline } from "@pireel/studio-ui/work-surface-timeline";
import { type StudioDraft, draftFromProject } from "@pireel/studio-ui/use-draft-persist";
import {
  STUDIO_PROJECT_CONTEXT_SCHEMA_VERSION,
  type LocalAssetIndexEntry,
  type StudioProjectDto,
} from "@pireel/studio-engine/project-dto";

import { useGenerationLock } from "@pireel/studio-ui/use-generation-lock";
import { useMediaAnalysis } from "@pireel/studio-ui/use-media-analysis";
import { canChooseExportFile, downloadBlob, useStudioExport, type ExportClipRange } from "@pireel/studio-ui/use-export";
import { cutRenderer } from "@pireel/studio-ui/cut-render";
import { buildNlePackage, NleExportCanceled } from "@pireel/studio-ui/nle-export-package";
import { toSrt } from "@pireel/studio-engine/nle-export/index";
import { NleExportDialog, type NleExportState } from "@pireel/studio-ui/nle-export-dialog";
import {
  DEFAULT_RENDER_OPTS,
  EMPTY_VIDEO_GROUND,
  type ExportRenderOpts,
  captureCompositionFrame,
} from "@pireel/studio-ui/client-export";
import { DisplayTextPanel, type DisplayTextPatch } from "@pireel/studio-ui/display-text-panel";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@pireel/ui/dialog";
import { generatedAssetIndexEntry, generatedRecordsFromJobs, listStudioGens, startGeneration, pollCreation, type GeneratedAssetRecord } from "@pireel/studio-ui/gen-api";
import { adoptableStockAssets, localFileAssetIndexEntry } from "@pireel/studio-engine/generated-assets";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@pireel/ui/dropdown-menu";
import { BatchExportDialog, type OutputBatchState } from "@pireel/studio-ui/batch-export-dialog";
import { KIT_INSERT_DURATION, kitSampleProps } from "@pireel/studio-ui/kit-ui";
import { wordsFromText } from "@pireel/studio-engine/caption-fx";
import { AssetsPanel, type GenType, type PanelDragAsset } from "@pireel/studio-ui/assets-panel";
import type { PanelMediaAsset } from "@pireel/studio-ui/asset-card";
import { useStudioShell } from "@pireel/studio-ui/shell-context";
import { quoteCaptionRange, TranscriptEditor } from "@pireel/studio-ui/transcript-editor";
import { brollTargetForRange } from "@pireel/studio-ui/timeline-asset-drop";
import { setTimelineFrameSource } from "@pireel/studio-ui/timeline-frame-source";
import { setDraggedPanelAsset } from "@pireel/studio-ui/panel-drag";
import { TranscriptAddPopover, type TranscriptAddTarget } from "@pireel/studio-ui/transcript-add-popover";
import { MyAssetsPanel } from "@pireel/studio-ui/my-assets-panel";
import type { TranscriptAddKind } from "@pireel/studio-ui/script-panel";
import { CaptionsPanel } from "@pireel/studio-ui/captions-panel";
import { CaptionStylePanel, type CaptionSection } from "@pireel/studio-ui/caption-style-panel";
import { ClipPlacementPanel, ShotTreatmentPanel, pictureClipPlacement, type PlacementMotion } from "@pireel/studio-ui/shot-treatment-panel";
import { PipLayoutPanel } from "@pireel/studio-ui/pip-layout-panel";
import { MusicPanel } from "@pireel/studio-ui/music-panel";
import { VideoQualityRow, type VideoQualityAction } from "@pireel/studio-ui/video-quality-row";
import { newLocalAssetId } from "@pireel/studio-ui/local-import-session";
import { useAudioTracks } from "@pireel/studio-ui/use-audio-tracks";
import { useDenoise } from "@pireel/studio-ui/use-denoise";
import { TransitionPanel } from "@pireel/studio-ui/transition-panel";
import { AppliedEffects, PictureEffectsPanel, effectTargets, patchEffectOn, type EffectUpdate } from "@pireel/studio-ui/picture-effects-panel";
import { clipColorOf } from "@pireel/studio-engine/agent-surface-v3/clip-color";
import { normalizePictureEffectRegion, type PictureEffectId, type PictureEffectRegion } from "@pireel/studio-engine/picture-effects";
import { MediaAnimPanel } from "@pireel/studio-ui/media-anim-panel";
import { notePortraitSource } from "@pireel/studio-ui/portrait-frame";
import { cachedFrameIndex, indexImage, indexProgress, indexSource, LIBRARY_STEP_SEC, LIBRARY_VIDEO_FRAMES, libraryPictureKey } from "@pireel/studio-ui/frame-search";
import { loadLocalAssetFile } from "@pireel/studio-ui/local-media";
import { acknowledgeAgentStartPrompt, takeAgentStartPrompt } from "@pireel/studio-ui/editor-start-prompt";
import { documentIsEdited, fineCutClipIds } from "@pireel/studio-ui/first-pass";
import type { WorkflowUsage } from '@pireel/studio-engine/usage';
import { StudioBootOverlay } from "@pireel/studio-ui/studio-boot";
import { confirm } from "@pireel/ui/confirm";
import type { StudioToolResult } from "@pireel/studio-engine/prompts";
import { agentMediaClipRefs } from "@pireel/studio-ui/agent-element-roster";
import { withInlineToolFrames } from "@pireel/studio-ui/agent-frame-upload";
import {
  type VisualPrep,
  type VisualTimeline,
  analyzeVisual,
  clearVisualCache,
} from "@pireel/studio-ui/visual";
import { type SafeZone, detectFrameAt, geomNote } from "@pireel/studio-ui/geometry";
import {
  normalizeDims,
  shotSpan,
} from "@pireel/studio-ui/workbench-utils";
import {
  shotCountChange,
  canvasSizeOnlyChange,
  blockPatchableChange,
  canApplyBlockPatchInPlace,
  capPosOnlyChange,
  nativePlacementOnlyChange,
  previewDataEqual,
  sameExceptCapStyle,
  shiftBox,
  shotFramingOnlyChange,
  themeMountOnlyChange,
} from "@pireel/studio-ui/comp-diff";
import {
  BoxEditOverlay,
  CaptionEditOverlay,
  boxSelectionRect,
} from "@pireel/studio-ui/edit-overlays";
import {
  FULL_MEDIA_CANVAS_BOX,
  canvasBoxPictureRegion,
  canvasBoxPlacement,
  pictureCanvasGeometry,
  pictureRegionCanvasBox,
  pictureWindowBox,
  resolveBufferedMediaSelection,
  type MediaCanvasBox,
  type PictureCanvasGeometry,
} from "@pireel/studio-ui/media-box";
import { blockDisplayTitle } from "@pireel/studio-ui/block-display-title";
import { SceneSwitch } from "@pireel/studio-ui/scene-form-controls";
import {
  AtPlayhead,
  BracketCutIcon,
  CardShapeControls,
  ExportOptRow,
  FitWidthIcon,
  SourceDownloadNotice,
  TimeReadout,
  TrimButtons,
} from "@pireel/studio-ui/workbench-controls";
import {
  type AgentToolCtx,
  textOnScreenNow,
  runStudioTool as runAgentStudioTool,
  runExternalTool as runAgentExternalTool,
} from "@pireel/studio-ui/agent-tool-runner";
import { registerStudioDevCacheTools } from "@pireel/studio-ui/dev-cache-tools";
import { SlipTwoUpOverlay } from "@pireel/studio-ui/slip-two-up-overlay";

registerStudioDevCacheTools();
import { useCaptionsOps } from "@pireel/studio-ui/use-captions-ops";
import { playableAssetFile, useClipInsert } from "@pireel/studio-ui/use-clip-insert";
import { referencedLocalMedia as referencedLocalMediaOf } from "@pireel/studio-ui/export-parts";
import { useElementOps } from "@pireel/studio-ui/use-element-ops";
import { isBlockContentSyncable } from "@pireel/studio-ui/component-content-sync";
import { useBoxDrag } from "@pireel/studio-ui/use-box-drag";
import { useAgentContext } from "@pireel/studio-ui/use-agent-context";
import { useScriptCut } from "@pireel/studio-ui/use-script-cut";
import { useLiveProjectDocument } from "@pireel/studio-ui/use-live-project-document";
import type { LiveProjectPersistenceMetadata } from "@pireel/studio-ui/live-project-document";
import {
  nativeProjectSessionMetadata,
  nativeProjectSharedLocalAssets,
} from "@pireel/studio-ui/native-project-session";
import { ProjectOutputSwitcher } from "@pireel/studio-ui/project-output-switcher";
import { previewStageGeometry } from "@pireel/studio-ui/preview-stage-geometry";
import { useProjectOutputs } from "@pireel/studio-ui/use-project-outputs";
import { useProjectOutputRuntime } from "@pireel/studio-ui/use-project-output-runtime";
import {
  videoPickSuccessNotices,
  type VideoPickOptions,
} from "@pireel/studio-ui/video-pick-feedback";
import {
  defaultKitElementBox,
  fitEditableBoxIntoSafeArea,
  withEditableBlockGeometry,
} from "@pireel/studio-ui/editable-block-geometry";
import { userFontIdOf, webFontStylesheetUrls } from '@pireel/studio-engine/font-library';
import { refreshUserFonts } from '@pireel/studio-ui/user-fonts';
import { googleFontsUrl } from '@pireel/studio-engine/google-fonts';
import { blockPropsSchema, componentPropsCarry, componentPropsFontIds, componentPropsLiveMessage, parseComponentProps, resolveComponentProps } from '@pireel/studio-engine/component-props';
import { nextPropsSlots } from '@pireel/studio-ui/component-props-ui';
import { ComponentPropsPanel } from '@pireel/studio-ui/component-props-panel';
import { ensureWebFontStylesheets, loadFont } from '@pireel/studio-ui/web-fonts';

ensureTemplatesRegistered();

const RAIL_NAV_W = 48;
const UNDO_CAP = 20;

const firstNarrativeDurationSec = (
  document: EditorDocumentV2,
): number | null => {
  const assetId = firstNarrativeAssetId(document);
  return assetId
    ? (document.assets[assetId]?.metadata.durationSec ?? null)
    : null;
};

type FloatKind =
  | "script"
  | "shot"
  | "color"
  | "layout"
  | "code"
  | "props"
  | "text"
  | "anim"
  | "captions";

const CAPTION_DERIVE_MAX_CHAIN = 8;

const OUTPUT_ANCHOR_TOOLS = new Set(["get_state", "manage_project"]);

const TIMELINE_EDIT_EVENTS = ['pointerdown', 'mousedown', 'click', 'dblclick', 'contextmenu', 'keydown', 'dragstart', 'dragover', 'drop'] as const;

function useScrollOnlyWhile(locked: boolean) {
  const [element, setElement] = useState<HTMLElement | null>(null);
  useEffect(() => {
    if (!locked || !element) return;
    const stop = (event: Event) => {
      event.stopPropagation();
      if (event.type === 'dragover' || event.type === 'drop') event.preventDefault();
    };
    for (const type of TIMELINE_EDIT_EVENTS) element.addEventListener(type, stop, true);
    return () => { for (const type of TIMELINE_EDIT_EVENTS) element.removeEventListener(type, stop, true); };
  }, [locked, element]);
  return setElement;
}

function readCoverPushedSig(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function HyperframesWorkbench({
  projectId,
  agentView = false,
  toolHost = false,
  backHref,
  project,
  accountMenu,
  themeToggle,
  CreditsBalance,
  AccountControls,
}: {
  projectId: string;
  agentView?: boolean;
  toolHost?: boolean;
  backHref?: string;
  project?: ProjectBar | null;
  accountMenu?: ReactNode;
  themeToggle?: ReactNode;
  CreditsBalance?: ComponentType<{ busy: boolean }>;
  AccountControls?: ComponentType<{ busy: boolean }>;
}) {
  const shell = useStudioShell();
  useLayoutEffect(() => openEditorLifetime(), [projectId]);
  const SoundPicker = shell.curatedAssets?.SoundPicker;
  const locale = useLocale();
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const starter = useMemo(() => emptyComposition(), []);
  const livePersistenceMetadataRef = useRef<LiveProjectPersistenceMetadata>({});
  const {
    composition: comp,
    compositionRef: compRef,
    document: editorDocument,
    documentRef: editorDocumentRef,
    setDocument: setEditorDocument,
    resolveAssetUrl,
    rememberAssetUrl,
    clearRuntimeAssetUrls,
    persistableDocument,
  } = useLiveProjectDocument({
    projectId,
    initialComposition: starter,
    persistenceMetadataRef: livePersistenceMetadataRef,
  });
  const undoStackRef = useRef<EditorDocumentV2[]>([]);
  const redoStackRef = useRef<EditorDocumentV2[]>([]);
  const [, setUndoSeeded] = useState(0);
  const projectSyncRef = useRef<ProjectSync | null>(null);
  const committerRef = useRef<DocumentCommitter | null>(null);
  if (!committerRef.current || committerRef.current.projectId !== projectId) {
    committerRef.current = new DocumentCommitter({
      projectId,
      getDocument: () => editorDocumentRef.current,
      publish: (document, runtimeComposition) => setEditorDocument(document, runtimeComposition),
      undoStack: undoStackRef,
      redoStack: redoStackRef,
      undoCap: UNDO_CAP,
      onTransaction: (transaction) => projectSyncRef.current?.record(transaction),
    });
  }
  const committer = committerRef.current;
  const commit = committer.commit.bind(committer) as DocumentCommitter['commit'];
  const pushUndoSnapshot = () => committer.pushUndoSnapshot();
  const [localImagePreviewUrls, setLocalImagePreviewUrls] = useState<
    ReadonlyMap<string, string>
  >(new Map());
  const localImagePreviewUrlsRef = useRef<Map<string, string>>(new Map());
  const patchOverlays = useCallback(
    (updates: readonly OverlayDocumentPatch[], undo: CommitUndo = "none"): boolean => {
      if (!updates.length) return false;
      const edit = commit({ op: "overlay.patch", input: { updates } }, { undo });
      if (!edit.ok) {
        toast.error(editorErrorMessage(edit.error));
        return false;
      }
      return true;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [committer],
  );
  const renderPlan = useMemo(
    () => editorDocumentRenderPlan(editorDocument, { resolveAssetUrl }),
    [editorDocument, resolveAssetUrl],
  );
  const primaryNarrative = useMemo(
    () => primaryNarrativeRenderPlan(renderPlan),
    [renderPlan],
  );
  const videoPlacements = primaryNarrative.placements;
  const renderVideoPlacements = primaryNarrative.activePlacements;
  const renderComposition = useMemo(
    () => compositionRenderView(comp, renderPlan),
    [comp, renderPlan],
  );
  const supplementalVisuals = useMemo(
    () => supplementalVisualMedia(renderPlan),
    [renderPlan],
  );
  const supplementalVisualsRef = useRef(supplementalVisuals);
  supplementalVisualsRef.current = supplementalVisuals;
  const firstAsset = firstNarrativeAsset(editorDocument);
  const firstAssetDurationSec = firstAsset?.metadata.durationSec ?? null;
  const disabledClipIds = useMemo(
    () =>
      new Set(
        renderPlan.tracks.flatMap((track) =>
          track.clips
            .filter((entry) => !entry.clip.enabled)
            .map((entry) => entry.clipId),
        ),
      ),
    [renderPlan],
  );
  const motionClipIds = useMemo(() => clipsWithMotion(editorDocument), [editorDocument]);
  const probedSourceDurationsRef = useRef(new Map<string, number>());
  const [probedSourceDurationsRev, setProbedSourceDurationsRev] = useState(0);
  useEffect(() => {
    const primaryId = editorDocument.semantics.primaryNarrativeTrackId;
    const track = renderPlan.tracks.find((candidate) => candidate.id === primaryId);
    for (const entry of track?.clips ?? []) {
      if (entry.clip.kind !== "narrative" || !entry.resolvedSource) continue;
      const assetId = entry.clip.assetId;
      if (editorDocument.assets[assetId]?.metadata.durationSec != null) continue;
      if (probedSourceDurationsRef.current.has(assetId)) continue;
      probedSourceDurationsRef.current.set(assetId, 0);
      const probe = document.createElement("video");
      probe.preload = "metadata";
      probe.onloadedmetadata = () => {
        if (Number.isFinite(probe.duration) && probe.duration > 0) {
          probedSourceDurationsRef.current.set(assetId, probe.duration);
          setProbedSourceDurationsRev((value) => value + 1);
        } else {
          probedSourceDurationsRef.current.delete(assetId);
        }
        probe.removeAttribute("src");
        probe.load();
      };
      probe.onerror = () => probedSourceDurationsRef.current.delete(assetId);
      probe.src = entry.resolvedSource;
    }
  }, [renderPlan, editorDocument]);

  const shotSourceDurations = useMemo(() => {
    const out = new Map<string, number>();
    const primary = editorDocument.timeline.tracks.find(
      (track) => track.id === editorDocument.semantics.primaryNarrativeTrackId,
    );
    for (const clip of primary?.clips ?? []) {
      if (clip.kind !== "narrative") continue;
      const durationSec = editorDocument.assets[clip.assetId]?.metadata.durationSec
        ?? probedSourceDurationsRef.current.get(clip.assetId);
      if (durationSec != null && durationSec > 0) out.set(clip.id, durationSec);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorDocument, probedSourceDurationsRev]);

  const timelineOrder = useMemo(
    () => timelineTrackOrder(editorDocument).map((track) => track.id),
    [editorDocument],
  );
  const timelineTrackStates = useMemo<TimelineTrackState[]>(
    () =>
      renderPlan.tracks.map((track) => ({
        trackId: track.id,
        timelineIndex: timelineOrder.indexOf(track.id),
        type: track.type,
        ...(track.role ? { role: track.role } : {}),
        stackOrder: track.stackOrder,
        hidden: track.hidden,
        muted: track.muted,
        ranges: track.clips.map((entry) => ({
          clipId: entry.clipId,
          startSec: entry.startSec,
          endSec: entry.endSec,
        })),
        ...(track.type !== "audio"
          ? {
              clips: track.clips.flatMap((entry) =>
                entry.clip.kind === "media" &&
                (entry.asset?.kind === "image" ||
                  entry.asset?.kind === "video")
                  ? [
                      {
                        clipId: entry.clipId,
                        startSec: entry.startSec,
                        endSec: entry.endSec,
                        kind: entry.asset.kind,
                        ...(entry.asset.label
                          ? { label: entry.asset.label }
                          : {}),
                        ...(() => {
                          const source =
                            entry.asset.kind === "image" &&
                            entry.asset.locator.localSig
                              ? localImagePreviewUrls.get(
                                  entry.asset.locator.localSig,
                                )
                              : entry.resolvedSource;
                          return source ? { source } : {};
                        })(),
                        sourceInSec: entry.clip.sourceInSec,
                        sourceOutSec: entry.clip.sourceOutSec,
                        ...(entry.asset.metadata.durationSec != null
                          ? { sourceDurationSec: entry.asset.metadata.durationSec }
                          : {}),
                        enabled: entry.clip.enabled,
                        ...(clipColorOf(entry.clip)?.effects?.length ? { effects: true } : {}),
                      },
                    ]
                  : [],
              ),
            }
          : {}),
      })),
    [
      timelineOrder,
      localImagePreviewUrls,
      renderPlan,
    ],
  );
  const videoPlacementsRef = useRef(videoPlacements);
  videoPlacementsRef.current = videoPlacements;
  const renderPlanRef = useRef(renderPlan);
  renderPlanRef.current = renderPlan;
  const primaryHiddenRef = useRef(primaryNarrative.hidden);
  primaryHiddenRef.current = primaryNarrative.hidden;
  const [selectedVisualClipId, setSelectedVisualClipId] = useState<
    string | null
  >(null);
  const selectedVisualClipIdRef = useRef<string | null>(null);
  selectedVisualClipIdRef.current = selectedVisualClipId;
  const [selectedId, setSelectedIdRaw] = useState<string | null>(null);
  const [selectedBlockIds, setSelectedBlockIds] = useState<Set<string>>(
    () => new Set(),
  );
  const setSelectedId = useCallback(
    (id: string | null) => {
      if (id) setSelectedVisualClipId(null);
      if (id) {
        const block = compRef.current.blocks.find(
          (candidate) => candidate.id === id,
        );
        if (block) {
          const editable = withEditableBlockGeometry(
            block,
            compRef.current.width,
            compRef.current.height,
          );
          if (editable !== block) {
            patchOverlays([
              {
                clipId: block.id,
                block: {
                  templateId: editable.templateId,
                  slots: editable.slots,
                  box: editable.box,
                },
              },
            ]);
          }
        }
      }
      setSelectedIdRaw(id);
      setSelectedBlockIds(id ? new Set([id]) : new Set());
    },
    [compRef, patchOverlays],
  );
  const selectedBlockIdsRef = useRef<Set<string>>(selectedBlockIds);
  selectedBlockIdsRef.current = selectedBlockIds;
  const [selectedShotId, setSelectedShotIdRaw] = useState<string | null>(null);
  const [selectedShotIds, setSelectedShotIds] = useState<Set<string>>(
    () => new Set(),
  );
  const setSelectedShotId = useCallback((id: string | null) => {
    if (id) setSelectedVisualClipId(null);
    setSelectedShotIdRaw(id);
    setSelectedShotIds(id ? new Set([id]) : new Set());
  }, []);
  const selectedShotIdsRef = useRef<Set<string>>(selectedShotIds);
  selectedShotIdsRef.current = selectedShotIds;
  const [selectedAudioId, setSelectedAudioId] = useState<string | null>(null);
  const [replacingSound, setReplacingSound] = useState<AudioClip | null>(null);
  const selectedAudioIdRef = useRef<string | null>(null);
  selectedAudioIdRef.current = selectedAudioId;
  useEffect(() => {
    if (selectedId || selectedShotIds.size) setSelectedAudioId(null);
  }, [selectedId, selectedShotIds]);
  const toggleShotSelect = useCallback((id: string) => {
    setSelectedVisualClipId(null);
    setSelectedId(null);
    setSelectedShotIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      setSelectedShotIdRaw(
        next.has(id) ? id : (next.values().next().value ?? null),
      );
      return next;
    });
  }, []);
  const selectShotsBox = useCallback((ids: string[]) => {
    setSelectedVisualClipId(null);
    setSelectedId(null);
    setSelectedShotIds(new Set(ids));
    setSelectedShotIdRaw(ids[0] ?? null);
  }, []);
  const toggleBlockSelect = useCallback(
    (id: string) => {
      setSelectedVisualClipId(null);
      setSelectedShotId(null);
      setSelectedIdRaw((cur) => {
        if (cur && cur !== id)
          setSelectedBlockIds((prev) => new Set(prev).add(cur));
        return null;
      });
      setSelectedBlockIds((prev) => {
        const next = new Set(prev);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        return next;
      });
    },
    [setSelectedShotId],
  );
  const selectBlocksBox = useCallback(
    (ids: string[]) => {
      setSelectedVisualClipId(null);
      setSelectedShotId(null);
      setSelectedIdRaw(null);
      setSelectedBlockIds(new Set(ids));
    },
    [setSelectedShotId],
  );
  const [scrubHideSel, setScrubHideSel] = useState(false);
  const [scrubActive, setScrubActive] = useState(false);
  const [scrubPreviewSec, setScrubPreviewSec] = useState<number | null>(null);
  const guideVRef = useRef<HTMLDivElement | null>(null);
  const guideHRef = useRef<HTMLDivElement | null>(null);
  const setGuideVis = useCallback((cx: boolean, cy: boolean) => {
    if (guideVRef.current)
      guideVRef.current.style.display = cx ? "block" : "none";
    if (guideHRef.current)
      guideHRef.current.style.display = cy ? "block" : "none";
  }, []);
  const [bodyDragging, setBodyDragging] = useState(false);
  const iframeEditEchoRef = useRef<Set<string>>(new Set());
  const mediaTimelineEchoRef = useRef<Map<string, string>>(new Map());
  const pendingSwitchRef = useRef(false);
  const previewFramePrimeRef = useRef<{
    idx: 0 | 1;
    doc: string;
    attempts: number;
    timer: ReturnType<typeof setTimeout> | null;
    onDelivered: () => void;
  } | null>(null);
  const [rebuilding, setRebuilding] = useState(false);
  const [pendingInsert, setPendingInsert] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  const ghostRef = useRef<HTMLDivElement | null>(null);
  const setGhostRect = useCallback(
    (g: { x: number; y: number; w: number; h: number } | null) => {
      const el = ghostRef.current;
      if (!el) return;
      const sr = stageBoxRef.current?.getBoundingClientRect();
      if (!g || !sr) {
        el.style.display = "none";
        return;
      }
      el.style.display = "block";
      const rect = boxSelectionRect(g, sr.width, sr.height);
      el.style.left = `${rect.left}px`;
      el.style.top = `${rect.top}px`;
      el.style.width = `${rect.width}px`;
      el.style.height = `${rect.height}px`;
    },
    [],
  );
  const dragCursorRef = useRef("default");
  const [bgOpen, setBgOpen] = useState(false);
  const [imgSel, setImgSel] = useState<{
    blockId: string;
    index: number;
    rect: { x: number; y: number; w: number; h: number };
  } | null>(null);
  const [mediaBusy, setMediaBusy] = useState<Record<string, "upload" | "swap">>(
    {},
  );
  const setMediaBusyPhase = useCallback(
    (id: string, phase: "upload" | "swap" | null) => {
      setMediaBusy((m) => {
        const next = { ...m };
        if (phase) next[id] = phase;
        else delete next[id];
        return next;
      });
      if (phase === "swap") {
        setTimeout(
          () =>
            setMediaBusy((m) =>
              m[id] === "swap"
                ? Object.fromEntries(
                    Object.entries(m).filter(([k]) => k !== id),
                  )
                : m,
            ),
          20000,
        );
      }
    },
    [],
  );
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const rotateOverlayRef = useRef<HTMLDivElement | null>(null);
  const rotateLabelRef = useRef<HTMLSpanElement | null>(null);
  const [tSec, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [timelineFramePickActive, setTimelineFramePickActive] = useState(false);
  const [timelineFramePickBusy, setTimelineFramePickBusy] = useState(false);
  const timelineFramePickAutoClosedChatRef = useRef(false);
  const [showCode, setShowCode] = useState(false);
  const [showDebug, setShowDebug] = useState(false);
  const directorTimelineScenes = useMemo(
    () => timelineDirectorScenesFromDocument(editorDocument),
    [editorDocument],
  );
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    let alive = true;
    loadCurrentUser()
      .then((value) => {
        if (alive) setIsAdmin(value?.role === "admin");
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const [codeBlockId, setCodeBlockId] = useState<string | null>(null);
  const [codeLoop, setCodeLoop] = useState(false);
  const loopRangeRef = useRef<{ start: number; end: number } | null>(null);
  const codeOrigRef = useRef<{
    id: string;
    templateId: string;
    slots: Block["slots"];
  } | null>(null);
  const codeDraftRef = useRef<SourceDraft | null>(null);
  const { genIds, genIdsRef, markGenerating, genLockToast } =
    useGenerationLock();
  const [visual, setVisual] = useState<VisualTimeline | null>(null);
  const [videoFile, setVideoFile] = useState<File | null>(null);
  const pendingRestoreRef = useRef<StudioDraft | null>(null);
  const migrationWriteBlockedRef = useRef(false);
  const blockForDocumentMigration = () => {
    if (migrationWriteBlockedRef.current) return;
    migrationWriteBlockedRef.current = true;
    toast.error(t("workbench.projectMigrationSaveBlocked"));
  };
  const folderGoneNoticeRef = useRef<string | null>(null);
  const saveFailingNoticeRef = useRef<string | null>(null);
  const cloudSaveQueueRef = useRef<ProjectSync | null>(null);
  const cloudSaveQueueProjectRef = useRef(projectId);
  const cloudAutosaveActivationRef = useRef<{
    projectId: string;
    activation: DeferredActivation;
  } | null>(null);
  if (
    !cloudAutosaveActivationRef.current ||
    cloudAutosaveActivationRef.current.projectId !== projectId
  ) {
    cloudAutosaveActivationRef.current = {
      projectId,
      activation: new DeferredActivation(),
    };
  }
  const cloudSaveQueueDisposerRef = useRef<DeferredEffectDisposer | null>(null);
  if (!cloudSaveQueueDisposerRef.current)
    cloudSaveQueueDisposerRef.current = new DeferredEffectDisposer();
  const [busyImport, setBusyImport] = useState(false);
  const [asrSentences, setAsrSentences] = useState<AsrSegment[] | null>(null);
  const [clipAsr, setClipAsr] = useState<Record<string, AsrSegment[]>>({});
  const [filmstrip, setFilmstrip] = useState<FilmstripFrame[]>([]);
  const [pps, setPps] = useState(DEFAULT_PPS);
  const [timelineSnapEnabled, setTimelineSnapEnabled] = useState(true);
  const [timelineDensity, setTimelineDensityState] = useState<TimelineDensity>(() => {
    try {
      const stored = typeof localStorage !== "undefined" ? localStorage.getItem(TIMELINE_DENSITY_STORAGE_KEY) : null;
      if (isTimelineDensity(stored)) return stored;
    } catch {
    }
    return "compact";
  });
  const [timelineCollapsed, setTimelineCollapsed] = useState(() => {
    try {
      return typeof localStorage !== "undefined" && localStorage.getItem(TIMELINE_COLLAPSED_STORAGE_KEY) === "1";
    } catch {
      return false;
    }
  });
  const toggleTimelineCollapsed = useCallback(() => {
    setTimelineCollapsed((current) => {
      try {
        localStorage.setItem(TIMELINE_COLLAPSED_STORAGE_KEY, current ? "0" : "1");
      } catch {
      }
      return !current;
    });
  }, []);
  const toggleTimelineDensity = useCallback(() => {
    setTimelineDensityState((current) => {
      const next: TimelineDensity = current === "compact" ? "comfortable" : "compact";
      try {
        localStorage.setItem(TIMELINE_DENSITY_STORAGE_KEY, next);
      } catch {
      }
      return next;
    });
  }, []);
  const [locateSignal, setLocateSignal] = useState(0);
  const [locateNear, setLocateNear] = useState(false);
  const locateTimeline = (near = false) => {
    setLocateNear(near);
    setLocateSignal((n) => n + 1);
  };
  const [libTab, setLibTab] = useState<RightDockTab>(agentView ? "caption-style" : "assets");
  const [libCollapsed, setLibCollapsed] = useState(false);
  const [captionSection, setCaptionSection] = useState<CaptionSection>("script");
  const leftPanelVisible = !(timelineFramePickActive && timelineFramePickAutoClosedChatRef.current);
  const { rowRef: workspaceRowRef, widths: columnWidths, resize: resizeColumn } = useWorkbenchColumns(leftPanelVisible, !libCollapsed);
  const setLibCollapsedManual = setLibCollapsed;
  const surfaces = useWorkSurfaceShell(projectId);
  const surfaceAway = surfaces.away;
  const selectedDisplayTextBlock = useMemo(
    () => selectedId
      ? comp.blocks.find((block) => block.id === selectedId && block.templateId === "title") ?? null
      : null,
    [comp.blocks, selectedId],
  );
  const selectedDisplayTextBlockId = selectedDisplayTextBlock?.id ?? null;
  const selectedCustomBlock = useMemo(
    () => selectedId
      ? comp.blocks.find((block) => block.id === selectedId && (block.templateId === "custom" || block.templateId.startsWith("kit:") || block.templateId.startsWith("look:"))) ?? null
      : null,
    [comp.blocks, selectedId],
  );
  const selectedCustomBlockId = selectedCustomBlock?.id ?? null;
  const [floatWin, setFloatWinRaw] = useState<FloatKind | null>(null);
  const [cutoutPick, setCutoutPick] = useState<{ clipId: string; frame: number } | null>(null);
  const floatWinRef = useRef<FloatKind | null>(null);
  const contextDockVisible = !libCollapsed && !!floatWin;
  const transcriptOpen = !libCollapsed && !floatWin && libTab === "caption-style" && captionSection === "script";
  const effectsListOpen = !libCollapsed && (floatWin ? floatWin === "shot" || floatWin === "color" : libTab === "effects");
  const effectSelection = selectedVisualClipId ? [selectedVisualClipId] : [...selectedShotIds];
  const effectSelectionKey = effectSelection.join("|");
  const [effectEdit, setEffectEdit] = useState<PictureEffectId | null>(null);
  const [effectArea, setEffectArea] = useState(0);
  const editEffect = (id: PictureEffectId | null, area = 0) => {
    setEffectEdit(id);
    setEffectArea(area);
  };
  useEffect(() => setEffectEdit(null), [effectSelectionKey, effectsListOpen]);

  const [genRefreshTick, setGenRefreshTick] = useState(0);
  const libAutoExpandedRef = useRef(false);
  const [area, setArea] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const [showGeom, setShowGeom] = useState(false);
  const [liveGeom, setLiveGeom] = useState<SafeZone | null>(null);

  const duration = renderPlan.durationSec;
  const hasVideoTrack = renderPlan.narrative.length > 0;
  const hasContent = renderPlan.durationFrames > 0;
  const [timelineHost, setTimelineHost] = useState<HTMLElement | null>(null);
  const [timelineViewPx, setTimelineViewPx] = useState(0);
  useEffect(() => {
    if (!timelineHost) return;
    const read = () => setTimelineViewPx(timelineHost.clientWidth);
    read();
    const observer = new ResizeObserver(read);
    observer.observe(timelineHost);
    return () => observer.disconnect();
  }, [timelineHost]);
  const timelineFitPps = fitPps(duration, timelineViewPx);
  const minPps = timelineFitPps == null ? MIN_PPS : Math.min(timelineFitPps, MAX_PPS / 2);
  const zoomFittedRef = useRef(false);
  useEffect(() => {
    if (timelineFitPps == null) return;
    if (zoomFittedRef.current ? pps !== minPps : pps < minPps) setPps(minPps);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when the left end itself moves
  }, [minPps]);
  useEffect(() => {
    if (timelineFitPps != null) zoomFittedRef.current = pps <= minPps * 1.001;
  }, [pps, minPps, timelineFitPps]);
  const [fitSignal, setFitSignal] = useState(0);
  const fitTimeline = () => {
    if (timelineFitPps == null) return;
    setPps(Math.max(minPps, timelineFitPps));
    setFitSignal((n) => n + 1);
  };
  const hasSplitSelection =
    !!selectedAudioId ||
    !!selectedVisualClipId ||
    selectedBlockIds.size > 0 ||
    selectedShotIds.size > 0;
  const CANVAS_RATIOS = [
    { id: "9:16", w: 1080, h: 1920 },
    { id: "16:9", w: 1920, h: 1080 },
    { id: "1:1", w: 1080, h: 1080 },
    { id: "3:4", w: 1080, h: 1440 },
    { id: "4:3", w: 1440, h: 1080 },
  ] as const;
  const currentRatioId = CANVAS_RATIOS.find(
    (r) => Math.abs(r.w / r.h - comp.width / comp.height) < 0.02,
  )?.id;
  const sourceCanvasSize = canvasSizeFollowingFirstVideo(editorDocument);
  const followsFirstSource = !!sourceCanvasSize
    && Math.abs(sourceCanvasSize.width / sourceCanvasSize.height - comp.width / comp.height) < 0.02;
  const [ratioOpen, setRatioOpen] = useState(false);
  const applyCanvasRatio = (w: number, h: number) => {
    setRatioOpen(false);
    if (
      Math.abs(w / h - comp.width / comp.height) < 0.02 &&
      editorDocumentRef.current.canvas.configured
    )
      return;
    const edit = commit({ op: "canvas.resize", input: {
      width: w,
      height: h,
      ...transcriptInputsFor(editorDocumentRef.current, asrRef.current, clipAsrRef.current),
    } });
    if (!edit.ok) {
      toast.error(editorErrorMessage(edit.error));
      return;
    }
  };
  const applySourceCanvasRatio = () => {
    if (!sourceCanvasSize) {
      toast.info(t("workbench.followSourceUnavailable"));
      return;
    }
    applyCanvasRatio(sourceCanvasSize.width, sourceCanvasSize.height);
  };
  const activeStageSizeRef = useRef({ width: 0, height: 0 });
  const toolbarXY = useCallback(
    (box?: { x: number; y: number; w: number; h: number } | null) => {
      const { width: W, height: H } = activeStageSizeRef.current;
      return {
        left: box ? (box.x + box.w / 2) * W : W / 2,
        top: box ? box.y * H - 40 : 8,
      };
    },
    [],
  );
  const geomSeg =
    showGeom && visual
      ? (visual.segments.find(
          (s) => tSec >= s.start - 0.01 && tSec < s.end + 0.01,
        ) ??
        visual.segments.at(-1) ??
        null)
      : null;
  const dbgGeom = showGeom ? (liveGeom ?? geomSeg?.geom ?? null) : null;
  const previewCompOf = (c: Composition): Composition => ({
    ...c,
    blocks: c.blocks.map((b) => {
      const m = b.slots?.media as MediaRef | undefined;
      const previewUrl =
        m?.type === "image" && m.url ? imageThumb(m.url, "canvas") : null;
      if (!previewUrl && b.fitScale === undefined) return b;
      return {
        ...b,
        ...(b.fitScale !== undefined ? { fitScale: undefined } : {}),
        ...(previewUrl
          ? { slots: { ...b.slots, media: { ...m, url: previewUrl } } }
          : {}),
      };
    }),
  });
  const assembled = useMemo(
    () =>
      showCode
        ? assembleHtml(
            previewCompOf(renderComposition),
            undefined,
            renderVideoPlacements,
            supplementalVisuals,
          )
        : "",
    [renderComposition, showCode, renderVideoPlacements, supplementalVisuals],
  );

  const debugText = useMemo(() => {
    const out: string[] = [`# transcript (${asrSentences?.length ?? 0} lines)`];
    (asrSentences ?? []).forEach((s, i) =>
      out.push(`${i}. [${s.start.toFixed(1)}–${s.end.toFixed(1)}] ${s.text}`),
    );
    out.push(
      "",
      `# visual analysis (${visual?.segments.length ?? 0} segments · ${visual?.cuts.length ?? 0} source cuts)`,
    );
    out.push(`geometry pass (last run): ${geomNote()}`);
    if (visual) out.push(`geometry pass: ${visual.geomNote ?? "—"}`);
    const pct = (n: number) => Math.round(n * 100);
    const fmtRect = (r: { x: number; y: number; w: number; h: number }) =>
      `(${pct(r.x)},${pct(r.y)} ${pct(r.w)}×${pct(r.h)})`;
    (visual?.segments ?? []).forEach((sg) => {
      out.push(
        `[${sg.start.toFixed(1)}–${sg.end.toFixed(1)}] ${sg.label.content} · person:${sg.label.person} · safe:${sg.label.safe} · ${sg.label.hasText ? "burned-in text" : "no burned-in text"}${sg.label.desc ? ` · ${sg.label.desc}` : ""}`,
      );
      if (sg.geom) {
        out.push(
          `      safe-zones%: ${sg.geom.rects.map(fmtRect).join(" ") || "(none)"}` +
            `${sg.geom.face ? ` · face${fmtRect(sg.geom.face)}` : ""}${sg.geom.subject ? ` · subject${fmtRect(sg.geom.subject)}` : ""}`,
        );
      }
    });
    return out.join("\n");
  }, [asrSentences, visual]);
  useEffect(() => {
    (window as unknown as { __studio?: unknown }).__studio = {
      asr: asrSentences,
      visual,
    };
  }, [asrSentences, visual]);
  const [bufs, setBufs] = useState<{
    docs: [string, string];
    dims: [{ w: number; h: number }, { w: number; h: number }];
    active: 0 | 1;
    revs: [number, number];
  }>(() => ({
    docs: [injectPreviewRuntime(assembleHtml(starter)), ""],
    revs: [0, 0],
    dims: [
      { w: starter.width, h: starter.height },
      { w: starter.width, h: starter.height },
    ],
    active: 0,
  }));
  const bufsRef = useRef(bufs);
  bufsRef.current = bufs;
  useEffect(() => {
    for (const idx of [0, 1] as const) {
      const host = stageHostsRef.current[idx];
      if (host && host.srcdoc !== bufs.docs[idx]) host.srcdoc = bufs.docs[idx];
    }
  }, [bufs.docs, bufs.revs]);
  const stageHostsRef = useRef<(PreviewStageHost | null)[]>([null, null]);
  const previewMessageRef = useRef<((event: PreviewMessageEvent) => void) | null>(null);
  const switchDoneDocRef = useRef<string>("");
  const onBufLoadRef = useRef<((idx: 0 | 1) => void) | null>(null);
  const attachStageHost = useCallback((idx: 0 | 1, el: HTMLDivElement | null) => {
    if (!el) return;
    const previous = stageHostsRef.current[idx];
    if (previous?.element === el) return;
    previous?.dispose();
    const host = new PreviewStageHost(el);
    host.onMessage = (event) => previewMessageRef.current?.(event);
    host.addEventListener("load", () => onBufLoadRef.current?.(idx));
    stageHostsRef.current[idx] = host;
    host.srcdoc = bufsRef.current.docs[idx];
  }, []);
  useEffect(() => () => {
    for (const host of stageHostsRef.current) host?.dispose();
  }, []);
  const activeDims = bufs.dims[bufs.active];
  const stageGeometry = previewStageGeometry({
    areaW: area.w,
    areaH: area.h,
    canvasW: activeDims.w,
    canvasH: activeDims.h,
  });
  const fit = stageGeometry.fit;
  const fitRef = useRef(fit);
  fitRef.current = fit;
  const boxW = stageGeometry.width;
  const boxH = stageGeometry.height;
  activeStageSizeRef.current = { width: boxW, height: boxH };
  const previewAreaRef = useRef<HTMLDivElement | null>(null);
  const tRef = useRef(0);
  const selectedIdRef = useRef<string | null>(null);
  selectedIdRef.current = selectedId;
  const selectedShotIdRef = useRef<string | null>(null);
  selectedShotIdRef.current = selectedShotId;
  const playingRef = useRef(false);
  playingRef.current = playing;
  const timelineFramePickActiveRef = useRef(false);
  timelineFramePickActiveRef.current = timelineFramePickActive;
  const videoFileRef = useRef<File | null>(null);
  videoFileRef.current = videoFile;
  const asrRef = useRef<AsrSegment[] | null>(null);
  asrRef.current = asrSentences;
  const clipAsrRef = useRef<Record<string, AsrSegment[]>>({});
  clipAsrRef.current = clipAsr;
  const localTranscriptCacheRef = useRef<Map<string, AsrSegment[]>>(new Map());
  useEffect(() => {
    localTranscriptCacheRef.current.clear();
  }, [projectId]);
  const visualRef = useRef<VisualTimeline | null>(null);
  visualRef.current = visual;
  const visualBriefRef = useRef<VisualPrep | null>(null);
  const applyVisualResult = (vis: VisualTimeline) => {
    visualRef.current = vis;
    setVisual(vis);
    if (vis.palette) {
      commit({ op: "command", input: { command: { type: "appearance.patch", patch: { palette: vis.palette } } } }, { origin: "system", undo: "none" });
    }
  };
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  useEffect(() => {
    if (
      videoSigRef.current &&
      !videoFile &&
      !firstNarrativeAsset(editorDocument)
    )
      videoSigRef.current = null;
  }, [editorDocument, videoFile]);
  const objectUrlRef = useRef<string | null>(null);
  const videoEngineRef = useRef<VideoTrackEngine | null>(null);
  useEffect(() => {
    const eng = new VideoTrackEngine();
    videoEngineRef.current = eng;
    (window as unknown as { __studioVideoEngine?: VideoTrackEngine }).__studioVideoEngine = eng;
    eng.onFrame = (frame, info, frame2) => {
      const pendingPrime = previewFramePrimeRef.current;
      const prime = pendingPrime
        && bufsRef.current.docs[pendingPrime.idx] === pendingPrime.doc
        && bufsRef.current.active !== pendingPrime.idx
        ? pendingPrime
        : null;
      if (pendingPrime && !prime) {
        if (pendingPrime.timer) clearTimeout(pendingPrime.timer);
        previewFramePrimeRef.current = null;
      }
      const targetIdx = prime?.idx ?? bufsRef.current.active;
      const w = stageHostsRef.current[targetIdx]?.contentWindow;
      if (!w) {
        frame.close();
        frame2?.close();
        return;
      }
      if (primaryHiddenRef.current) {
        frame.close();
        frame2?.close();
        w.postMessage({ type: "hf:clearFrame", t: info.t }, "*");
        if (prime && previewFramePrimeRef.current === prime) {
          if (prime.timer) clearTimeout(prime.timer);
          previewFramePrimeRef.current = null;
          queueMicrotask(prime.onDelivered);
        }
        return;
      }
      try {
        w.postMessage(
          {
            type: "hf:frame",
            frame,
            ...(frame2 ? { frame2 } : {}),
            ...(info.baked ? { baked: true } : {}),
            ...(info.sourceWidth ? { sourceWidth: info.sourceWidth } : {}),
            ...(info.sourceHeight ? { sourceHeight: info.sourceHeight } : {}),
            ...(info.sourceWidth2 ? { sourceWidth2: info.sourceWidth2 } : {}),
            ...(info.sourceHeight2
              ? { sourceHeight2: info.sourceHeight2 }
              : {}),
            t: info.t,
            elKey: info.elKey,
            srcT: info.srcT,
          },
          "*",
          frame2 ? [frame, frame2] : [frame],
        );
        if (prime && previewFramePrimeRef.current === prime) {
          if (prime.timer) clearTimeout(prime.timer);
          previewFramePrimeRef.current = null;
          queueMicrotask(prime.onDelivered);
        }
      } catch {
        try {
          frame.close();
          frame2?.close();
        } catch {
        }
      }
    };
    eng.onBlank = (t) => {
      const covering = renderPlanRef.current.narrative.find(
        (entry) => entry.clip.enabled && t >= entry.startSec - 1e-6 && t < entry.endSec - 1e-6,
      );
      const preparing = covering && !covering.resolvedSource
        && !localRuntimeReadyAssetIdsRef.current.has(covering.clip.assetId);
      if (covering && !preparing) {
        const src = compRef.current.shots?.find((shot) => shot.id === covering.clipId)?.src;
        console.warn("[studio] video engine has no playable source inside a placed clip", {
          t: Math.round(t * 1000) / 1000,
          clipId: covering.clipId,
          assetId: covering.clip.assetId,
          resolved: !!covering.resolvedSource,
          ...(src ? { source: eng.sourceState(src) } : { source: "no shot src" }),
        });
      }
      const pendingPrime = previewFramePrimeRef.current;
      const prime = pendingPrime
        && bufsRef.current.docs[pendingPrime.idx] === pendingPrime.doc
        && bufsRef.current.active !== pendingPrime.idx
        ? pendingPrime
        : null;
      const w = stageHostsRef.current[prime?.idx ?? bufsRef.current.active]?.contentWindow;
      w?.postMessage({ type: "hf:clearFrame", t }, "*");
      if (w && prime && previewFramePrimeRef.current === prime) {
        if (prime.timer) clearTimeout(prime.timer);
        previewFramePrimeRef.current = null;
        queueMicrotask(prime.onDelivered);
      }
    };
    eng.onLayerFrame = (layer, frame) => {
      const w = stageHostsRef.current[bufsRef.current.active]?.contentWindow;
      if (!w) {
        frame.close();
        return;
      }
      try {
        w.postMessage({ type: "hf:layerFrame", id: layer.elKey, frame }, "*", [frame]);
      } catch {
        try {
          frame.close();
        } catch {
        }
      }
    };
    eng.onLayerBlank = (layer) => {
      stageHostsRef.current[bufsRef.current.active]?.contentWindow?.postMessage({ type: "hf:layerClear", id: layer.elKey }, "*");
    };
    const sourceRecoveries = new Map<string, number>();
    eng.onSourceError = (key, error) => {
      const attempts = sourceRecoveries.get(key) ?? 0;
      const shot = compRef.current.shots?.find((candidate) => candidate.src === key);
      const document = editorDocumentRef.current;
      const primary = document.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId);
      const clip = shot ? primary?.clips.find((candidate) => candidate.id === shot.id) : undefined;
      const asset = clip && clip.kind === "narrative" ? document.assets[clip.assetId] : undefined;
      const stale = clipFilesRef.current.get(key);
      const source = eng.sourceState(key);
      const pictureUnaffected = source.decoder === "ready";
      const report = (readable: string) => (pictureUnaffected ? console.info : console.warn)(
        pictureUnaffected ? "[studio] sound element failed to load; picture unaffected (decoder ready)" : "[studio] video source failed to load", {
        key: key.slice(0, 48),
        code: error?.code ?? null,
        message: error?.message ?? null,
        assetId: asset?.id ?? null,
        file: stale ? { name: stale.name, size: stale.size, lastModified: stale.lastModified, origin: fileOrigin(stale) } : null,
        readable,
        attempts,
        source,
      });
      if (attempts === 0 && eng.reloadSource(key)) {
        sourceRecoveries.set(key, 1);
        eng.refresh();
        report("reloaded in place");
        return;
      }
      if (stale) stale.slice(0, 64).arrayBuffer().then(() => report("yes"), (e: unknown) => report(`no: ${e instanceof Error ? `${e.name}: ${e.message}` : String(e)}`));
      else report("no file in registry");
      if (!asset?.locator.localSig || attempts >= 3) return;
      sourceRecoveries.set(key, attempts + 1);
      void loadLocalVideo(asset.locator.localSig).then((file) => {
        if (!file || videoEngineRef.current !== eng) return;
        clipFilesRef.current.set(key, file);
        localRuntimeFilesRef.current.set(asset.id, file);
        if (asset.id === firstNarrativeAssetId(editorDocumentRef.current)) videoFileRef.current = file;
        eng.setSource(key, file);
        eng.refresh();
        console.warn("[studio] video source re-seated from the device cache", { key: key.slice(0, 48), assetId: asset.id });
      });
    };
    eng.onTick = (t) => {
      if (!playingRef.current) return;
      tRef.current = t;
      playhead.set(t);
      postPreview({ type: "hf:seekTimelines", t });
    };
    eng.bakeProvider = (cut) => {
      for (const e of bakesRef.current.values()) {
        if (Math.abs(e.cut - cut) < 0.05 && e.bitmaps && e.baked)
          return { fps: e.baked.fps, start: e.baked.start, frames: e.bitmaps };
      }
      return null;
    };
    eng.onEnded = () => {
      const D = eng.durationSec || totalDuration(compRef.current);
      tRef.current = D;
      playhead.set(D);
      setT(D);
      setPlaying(false);
    };
    return () => {
      const pendingPrime = previewFramePrimeRef.current;
      if (pendingPrime?.timer) clearTimeout(pendingPrime.timer);
      previewFramePrimeRef.current = null;
      eng.dispose();
      videoEngineRef.current = null;
      delete (window as unknown as { __studioVideoEngine?: VideoTrackEngine }).__studioVideoEngine;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chatRef = useRef<StudioChatHandle | null>(null);
  const [coverApplying, setCoverApplying] = useState(false);
  const [coverSceneOpen, setCoverSceneOpen] = useState(false);
  const [coverSceneBusy, setCoverSceneBusy] = useState(false);
  const coverApplyingRef = useRef(false);
  const applyingCoverUrlRef = useRef<string | null>(null);
  const [bridgeToolsInFlight, setBridgeToolsInFlight] = useState(0);
  const manualEditingLocked = coverSceneBusy || coverApplying || bridgeToolsInFlight > 0;
  const manualEditingLockedRef = useRef(manualEditingLocked);
  manualEditingLockedRef.current = manualEditingLocked;
  const timelineGuardRef = useScrollOnlyWhile(manualEditingLocked);
  const timelineHostRef = useCallback((node: HTMLElement | null) => {
    timelineGuardRef(node);
    setTimelineHost(node);
  }, [timelineGuardRef]);
  const bridgeOutputAnchorRef = useRef<{ id: string; title: string } | null>(null);
  const clipFilesRef = useRef<Map<string, File>>(new Map());
  const videoSigRef = useRef<string | null>(null);
  const localAssetIndexRef = useRef<LocalAssetIndexEntry[]>([]);
  const localAssetIndexKnownRef = useRef(false);
  const localAssetIndexMutationRevRef = useRef(0);
  const [localAssetIndexRev, setLocalAssetIndexRev] = useState(0);
  const setLocalAssetIndex = useCallback((entries: LocalAssetIndexEntry[]) => {
    const next = [
      ...new Map(entries.map((entry) => [entry.assetId, entry])).values(),
    ].sort((a, b) => b.createdAt - a.createdAt);
    if (
      JSON.stringify(next) === JSON.stringify(localAssetIndexRef.current) &&
      localAssetIndexKnownRef.current
    )
      return;
    localAssetIndexRef.current = next;
    localAssetIndexKnownRef.current = true;
    setLocalAssetIndexRev((value) => value + 1);
  }, []);
  const persistedLocalAssets = (): LocalAssetIndexEntry[] => localAssetIndexRef.current;
  const changeLocalAssetIndex = useCallback(
    (entries: LocalAssetIndexEntry[]) => {
      localAssetIndexMutationRevRef.current += 1;
      setLocalAssetIndex(entries);
    },
    [setLocalAssetIndex],
  );

  const resolveLocalImageFile = useCallback(
    async (sig: string): Promise<File | null> => {
      const direct = await loadLocalVideo(sig);
      if (direct) return direct;
      const entry = localAssetIndexRef.current.find(
        (item) => item.contentSig === sig && item.kind === "image",
      );
      const asset = Object.values(editorDocumentRef.current.assets).find(
        (item) => item.kind === "image" && item.locator.localSig === sig,
      );
      const cloudKey = entry?.cloudKey ?? asset?.locator.cloudKey;
      if (!entry && !cloudKey) return null;
      return resolveAssetBytes({
        ...entry,
        assetId: entry?.assetId ?? asset!.id,
        contentSig: sig,
        cloudKey,
        label: entry?.label ?? asset?.label ?? sig,
      }, { projectId });
    },
    [projectId, editorDocumentRef],
  );
  const [localRuntimeRev, setLocalRuntimeRev] = useState(0);
  const localAssetRuntime = useMemo(() => new LocalAssetRuntime({
    load: async (asset) => {
      const sig = asset.locator.localSig!;
      const byLogicalId = resolveLocalAssetReference(asset.id, localAssetIndexRef.current);
      const sameContent = localAssetIndexRef.current.filter(
        (item) => item.contentSig === sig && (item.kind ?? "video") === asset.kind,
      );
      const entry = byLogicalId && (byLogicalId.kind ?? "video") === asset.kind
        ? byLogicalId : sameContent.length === 1 ? sameContent[0] : undefined;
      const file = await resolveAssetBytes({
        ...entry,
        assetId: asset.id,
        contentSig: sig,
        cloudKey: asset.locator.cloudKey ?? entry?.cloudKey,
        label: asset.label ?? entry?.label ?? sig,
      }, { projectId });
      if (file) void saveLocalVideo(file, sig).catch(() => {});
      return playableAssetFile(asset, file);
    },
    remoteIsLive: (asset) => {
      const source = resolveAssetUrl(asset);
      return Boolean(source && !source.startsWith("blob:"));
    },
    install: (asset, file) => {
      if (asset.kind === "image") return;
      const url = URL.createObjectURL(file);
      clipFilesRef.current.set(url, file);
      if (asset.locator.localSig) notePortraitSource(url, asset.locator.localSig);
      rememberAssetUrl(asset.id, url);
    },
    changed: (_assetId, status) => {
      if (status === 'ready') {
        committer.republish();
        localAssetIndexRef.current = [...localAssetIndexRef.current];
        setLocalAssetIndexRev((value) => value + 1);
      }
      setLocalRuntimeRev((value) => value + 1);
    },
  }), [projectId, rememberAssetUrl, resolveAssetUrl, committer]);
  const localRuntimeReadyAssetIdsRef = useRef(localAssetRuntime.ready);
  localRuntimeReadyAssetIdsRef.current = localAssetRuntime.ready;
  const localRuntimeFilesRef = useRef(localAssetRuntime.files);
  localRuntimeFilesRef.current = localAssetRuntime.files;
  useEffect(() => () => localAssetRuntime.reset(), [localAssetRuntime]);
  const prepareLocalAssetRuntime = useCallback(
    (asset: EditorMediaAsset, _options?: { asPrimary?: boolean }) => localAssetRuntime.prepare(asset),
    [localAssetRuntime],
  );
  const referencedLocalMedia = useCallback((document: EditorDocumentV2) => referencedLocalMediaOf(document), []);
  useEffect(() => {
    void localAssetRuntime.prepareAll(referencedLocalMedia(editorDocument));
  }, [editorDocument, localAssetIndexRev, localAssetRuntime, referencedLocalMedia]);
  const prepareExportAssets = useCallback(
    (document: EditorDocumentV2) => localAssetRuntime.prepareAll(referencedLocalMedia(document), true),
    [localAssetRuntime, referencedLocalMedia],
  );
  const loadingSourceClipIds = useMemo(() => new Set(editorDocument.timeline.tracks.flatMap((track) =>
    track.clips.flatMap((clip) => {
      const asset = "assetId" in clip && clip.assetId ? editorDocument.assets[clip.assetId] : undefined;
      return asset?.locator.localSig && asset.kind !== "image" && localAssetRuntime.status(asset) === 'loading'
        ? [clip.id] : [];
    }),
  )), [editorDocument, localAssetRuntime, localRuntimeRev]);
  const loadingSourceSigs = useMemo(() => new Set(referencedLocalMedia(editorDocument).flatMap((asset) =>
    localAssetRuntime.status(asset) === 'loading' ? [asset.locator.localSig!] : [],
  )), [editorDocument, localAssetRuntime, localRuntimeRev, referencedLocalMedia]);
  livePersistenceMetadataRef.current = {
    ...(localAssetIndexKnownRef.current
      ? { localAssets: persistedLocalAssets() }
      : {}),
    videoSig: videoSigRef.current,
    videoDurationSec: firstNarrativeDurationSec(editorDocumentRef.current),
  };
  const audioExportRef = useRef<
    (() => Promise<{ clip: AudioClip; file: File }[] | null>) | null
  >(null);
  const denoiseExportRef = useRef<(() => Map<string, File> | null) | null>(
    null,
  );
  const {
    exporting,
    exportPct,
    exportStage,
    exportVideo,
    measureMixLoudness,
    cancelExport,
    resetExport,
  } = useStudioExport({
    compRef,
    documentRef: editorDocumentRef,
    resolveAssetUrl,
    videoFileRef,
    clipFilesRef,
    audioExportRef,
    denoiseExportRef,
    prepareExportAssets,
    exportCover: async (document) => {
      const cover = projectCoverFromDocument(document);
      return cover ? (await materializeRemoteMedia(cover.url, { name: 'cover.png', type: 'image/png' })).file : null;
    },
    outputTitle: () => projectOutputs.outputsRef.current.active.title,
    projectId,
  });
  const exportPctRef = useRef(0);
  exportPctRef.current = exportPct;
  const [exportOpen, setExportOpen] = useState(false);
  const [exportRange, setExportRange] = useState<ExportClipRange | null>(null);
  const [clipContextMenu, setClipContextMenu] = useState<TimelineClipContextTarget | null>(null);
  const [exportOpts, setExportOpts] =
    useState<ExportRenderOpts>(DEFAULT_RENDER_OPTS);
  const exportCap = useExportResolutionCap();

  useEffect(() => {
    videoEngineRef.current?.setTimelineDuration(duration);
  }, [duration]);
  useEffect(() => {
    const eng = videoEngineRef.current;
    if (!eng) return;
    const shotsById = new Map(
      videoTrackShots(comp).map((shot) => [shot.id, shot]),
    );
    const entries = primaryNarrative.activeEntries.flatMap((entry) => {
      const shot = shotsById.get(entry.clipId);
      return shot ? [{ entry, shot }] : [];
    });
    const shots = entries.map(({ shot }) => shot);
    for (const { shot: s, entry } of entries) {
      if (!s.src) continue;
      let f = clipFilesRef.current.get(s.src);
      if (!f && s.src.startsWith("blob:")) {
        const assetId = entry.clip.assetId;
        const held =
          localRuntimeFilesRef.current.get(assetId) ??
          (assetId === firstNarrativeAssetId(editorDocumentRef.current)
            ? (videoFileRef.current ?? undefined)
            : undefined);
        if (held) {
          clipFilesRef.current.set(s.src, held);
          f = held;
        } else if (!s.src.startsWith("blob:pireel-offline/")) {
          console.warn("[studio] narrative source has no readable bytes; the canvas blanks on this clip", {
            clipId: s.id,
            assetId,
            src: s.src.slice(0, 48),
          });
        }
      }
      eng.setSource(s.src, f ?? (s.src.startsWith("blob:") ? null : s.src));
    }
    const shapeChanged = eng.setSegments(
      entries.map(({ shot: s, entry }, i) => {
        const prev = shots[i - 1];
        const next = shots[i + 1];
        const fade = segmentFadeFn(
          s,
          Math.max(0.01, entry.durationSec),
          !!prev &&
            (!shotsContiguous(prev, s) ||
              Math.abs(entries[i - 1]!.entry.endSec - entry.startSec) > 1e-3),
          !!next &&
            (!shotsContiguous(s, next) ||
              Math.abs(entry.endSec - entries[i + 1]!.entry.startSec) > 1e-3),
        );
        return {
          key: s.src!,
          elKey: `clip_${s.id}`,
          srcStart: s.srcStart,
          srcEnd: s.srcEnd,
          timelineStart: entry.startSec,
          timelineEnd: entry.endSec,
          gain: primaryNarrative.muted ? 0 : shotGain(s),
          ...(fade ? { fadeAt: fade } : {}),
          ...(s.filter && !colorIsNeutral(s.filter) ? { color: s.filter } : {}),
        };
      }),
    );
    eng.setTransitions(
      primaryNarrative.hidden
        ? []
        : transitionWindows(comp.transitions, shots, renderVideoPlacements).flatMap((tr) =>
            tr.cut == null ? [] : [{ start: tr.start, cut: tr.cut, end: tr.end }],
          ),
    );
    const primaryFile = videoFileRef.current;
    const primaryAssetId = firstNarrativeAssetId(editorDocumentRef.current);
    const primaryAsset = primaryAssetId ? editorDocumentRef.current.assets[primaryAssetId] : undefined;
    const primarySource = primaryAsset ? resolveAssetUrl(primaryAsset) : objectUrlRef.current;
    const layers = supplementalVisualLayers(supplementalVisuals);
    for (const layer of layers) {
      const file = clipFilesRef.current.get(layer.key)
        ?? ((layer.key === primarySource || layer.key === objectUrlRef.current) && primaryFile ? primaryFile : undefined);
      eng.setSource(layer.key, file ?? (layer.key.startsWith("blob:") ? null : layer.key), "layer");
    }
    eng.setLayers(layers);
    if (shapeChanged && !playingRef.current) eng.refresh();
  }, [comp, primaryNarrative, renderVideoPlacements, supplementalVisuals, resolveAssetUrl]);
  useEffect(() => onLutsLoaded(() => videoEngineRef.current?.regrade()), []);
  useEffect(() => setLutProject(projectId ?? null), [projectId]);
  useEffect(() => {
    void loadLutsFor(
      [...videoTrackShots(comp).map((shot) => shot.filter), ...supplementalVisuals.map((visual) => visual.filter)],
      editorDocumentRef.current,
    );
  }, [comp, supplementalVisuals]);
  const bakesRef = useRef<
    Map<
      string,
      {
        sig: string;
        cut: number;
        start: number;
        end: number;
        baked: BakedWindow | null;
        bitmaps: ImageBitmap[] | null;
        decoding?: boolean;
      }
    >
  >(new Map());
  const bakeGenRef = useRef(0);
  useEffect(() => {
    const gen = ++bakeGenRef.current;
    const c = comp;
    const shots = ensureShots(c);
    if (primaryNarrative.hidden) return;
    const spans = videoShotTimelineSpans(shots, renderVideoPlacements);
    const specs: (BakeSpec & { sig: string })[] = [];
    for (const tr of transitionWindows(c.transitions, shots, renderVideoPlacements)) {
      if (tr.cut == null) continue;
      const iB = spans.findIndex(
        (sp, i) => i >= 1 && Math.abs(sp.editedStart - tr.cut!) < 0.05,
      );
      if (iB < 1) continue;
      const A = spans[iB - 1]!.clip;
      const B = spans[iB]!.clip;
      const boxA = renderVideoPlacements.find(
        (placement) => placement.shotId === A.id,
      )?.box;
      const boxB = renderVideoPlacements.find(
        (placement) => placement.shotId === B.id,
      )?.box;
      if (!isFullBox(boxA) || !isFullBox(boxB)) continue;
      if (A.placementKeys?.length || B.placementKeys?.length || !previewDataEqual(A.crop ?? null, B.crop ?? null)) continue;
      const rateA = segmentSourceRate(
        A,
        spans[iB - 1]!.editedStart,
        spans[iB - 1]!.editedEnd,
      );
      const rateB = segmentSourceRate(
        B,
        spans[iB]!.editedStart,
        spans[iB]!.editedEnd,
      );
      const fileA = A.src ? clipFilesRef.current.get(A.src) : videoFile;
      const fileB = B.src ? clipFilesRef.current.get(B.src) : videoFile;
      if (!fileA || !fileB) continue;
      const sig = [
        tr.cut.toFixed(2),
        tr.start.toFixed(2),
        tr.end.toFixed(2),
        tr.effect,
        tr.dir,
        A.srcEnd.toFixed(3),
        B.srcStart.toFixed(3),
        rateA.toFixed(6),
        rateB.toFixed(6),
        fileSig(fileA),
        fileSig(fileB),
        c.width,
        c.height,
        JSON.stringify(A.crop ?? null),
        JSON.stringify(A.filter ?? null),
        JSON.stringify(B.filter ?? null),
      ].join("|");
      specs.push({
        sig,
        cut: tr.cut,
        pre: tr.cut - tr.start,
        post: tr.end - tr.cut,
        effect: tr.effect,
        dir: tr.dir,
        fileA,
        aEnd: A.srcEnd,
        rateA,
        fileB,
        bStart: B.srcStart,
        rateB,
        ...(A.crop ? { crop: A.crop } : {}),
        ...(A.filter ? { colorA: A.filter } : {}),
        ...(B.filter ? { colorB: B.filter } : {}),
        startA: spans[iB - 1]!.editedStart,
        startB: spans[iB]!.editedStart,
        split: isSourceSplit(A, B, fileA === fileB),
        compW: c.width,
        compH: c.height,
      });
    }
    const want = new Set(specs.map((sp) => sp.sig));
    for (const [sig, e] of bakesRef.current) {
      if (!want.has(sig)) {
        e.bitmaps?.forEach((b) => b.close());
        bakesRef.current.delete(sig);
      }
    }
    const timer = window.setTimeout(() => {
      void (async () => {
        for (const sp of specs) {
          if (bakeGenRef.current !== gen) return;
          if (bakesRef.current.get(sp.sig)?.baked) continue;
          const entry = {
            sig: sp.sig,
            cut: sp.cut,
            start: sp.cut - sp.pre,
            end: sp.cut + sp.post,
            baked: null as BakedWindow | null,
            bitmaps: null as ImageBitmap[] | null,
          };
          bakesRef.current.set(sp.sig, entry);
          const baked = await bakeTransitionWindow(
            sp,
            () => bakeGenRef.current !== gen,
          );
          if (bakeGenRef.current !== gen) return;
          if (baked && bakesRef.current.get(sp.sig) === entry)
            entry.baked = baked;
          else if (bakesRef.current.get(sp.sig) === entry)
            bakesRef.current.delete(sp.sig);
        }
      })();
    }, 600);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    comp.shots,
    comp.transitions,
    videoFile,
    comp.width,
    comp.height,
    primaryNarrative.hidden,
    renderVideoPlacements,
  ]);
  useEffect(() => {
    const tick = () => {
      const t = playhead.get();
      for (const e of bakesRef.current.values()) {
        if (!e.baked) continue;
        const near = t >= e.start - 1.5 && t <= e.end + 0.5;
        if (near && !e.bitmaps && !e.decoding) {
          e.decoding = true;
          void decodeBake(e.baked).then((bs) => {
            e.decoding = false;
            if (bakesRef.current.get(e.sig) === e && e.baked) e.bitmaps = bs;
            else bs.forEach((b) => b.close());
          });
        } else if (
          e.bitmaps &&
          (t < e.start - 3 || t > e.end + 3)
        ) {
          e.bitmaps.forEach((b) => b.close());
          e.bitmaps = null;
        }
      }
    };
    const unsub = playhead.subscribe(tick);
    return () => unsub();
  }, []);

  const filmstripGenRef = useRef(0);
  const filmstripRef = useRef<FilmstripFrame[]>([]);
  filmstripRef.current = filmstrip;
  const boxDragRef = useRef<{
    id: string;
    box: { x: number; y: number; w: number; h: number };
  } | null>(null);


  useEffect(
    () => () => {
      filmstripGenRef.current += 1;
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current);
      filmstripRef.current.forEach((f) => URL.revokeObjectURL(f.url));
      for (const url of clipFilesRef.current.keys()) {
        if (url.startsWith("blob:")) URL.revokeObjectURL(url);
      }
      clipFilesRef.current.clear();
      for (const url of localImagePreviewUrlsRef.current.values())
        URL.revokeObjectURL(url);
      localImagePreviewUrlsRef.current.clear();
    },
    [],
  );

  const postLocalImages = useCallback(
    (win: PreviewContentWindow | null | undefined, markup: string) => {
      for (const sig of localImageLocatorSigs(markup)) {
        void resolveLocalImageFile(sig).then((file) => {
          if (!file) return;
          try {
            win?.postMessage({ type: "hf:imageFile", sig, file }, "*");
          } catch {
          }
        });
      }
    },
    [resolveLocalImageFile],
  );
  const acceptLocalAssetFile = useCallback(
    (asset: {
      sig: string;
      kind: "video" | "image" | "audio";
      file: File;
    }) => {
      if (asset.kind !== "image") return;
      void saveLocalVideo(asset.file, asset.sig);
      if (!localImagePreviewUrlsRef.current.has(asset.sig)) {
        localImagePreviewUrlsRef.current.set(
          asset.sig,
          URL.createObjectURL(asset.file),
        );
        setLocalImagePreviewUrls(new Map(localImagePreviewUrlsRef.current));
      }
      for (const frame of stageHostsRef.current) {
        try {
          frame?.contentWindow?.postMessage(
            { type: "hf:imageFile", sig: asset.sig, file: asset.file },
            "*",
          );
        } catch {
        }
      }
    },
    [],
  );
  const postPreview = useCallback(
    (msg: Record<string, unknown>) => {
      try {
        const win = stageHostsRef.current[bufsRef.current.active]?.contentWindow;
        win?.postMessage(msg, "*");
        const markup =
          typeof msg.html === "string"
            ? msg.html
            : typeof msg.innerHtml === "string"
              ? msg.innerHtml
              : "";
        if (markup) postLocalImages(win, markup);
      } catch {
      }
    },
    [postLocalImages],
  );
  useEffect(() => {
    postPreview({
      type: "hf:primaryVisibility",
      hidden: primaryNarrative.hidden,
    });
    if (primaryNarrative.hidden)
      postPreview({ type: "hf:clearFrame", t: tRef.current });
    else videoEngineRef.current?.refresh();
  }, [postPreview, primaryNarrative.hidden]);
  const applyT = useCallback(
    (v: number) => {
      tRef.current = v;
      playhead.set(v);
      setT(v);
      postPreview({ type: "hf:seek", t: v });
      videoEngineRef.current?.seek(v);
    },
    [postPreview],
  );

  useEffect(() => {
    const el = previewAreaRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const r = entries[0]?.contentRect;
      if (r) setArea({ w: r.width, h: r.height });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const lastBuiltCompRef = useRef<Composition | null>(null);
  const postWebFonts = (pcomp: Composition) => {
    const fontIds = [
      pcomp.captionStyle?.font,
      pcomp.captionStyle?.sub?.font,
      ...pcomp.blocks.map((block) => block.slots?.fontFamily),
      ...pcomp.blocks.flatMap((block) => componentPropsFontIds(block)),
    ];
    for (const id of fontIds) if (userFontIdOf(id)) void loadFont(id as string);
    const hrefs = webFontStylesheetUrls(fontIds);
    if (hrefs.length) postPreview({ type: "hf:fonts", hrefs });
  };
  const lastBuiltRenderInputsRef = useRef<{
    videoPlacements: typeof renderVideoPlacements;
    supplementalVisuals: typeof supplementalVisuals;
  } | null>(null);
  const [fontsTick, setFontsTick] = useState(0);
  useEffect(() => {
    if (typeof document === "undefined") return;
    if (!document.querySelector("link[data-studio-fonts]")) {
      const l = document.createElement("link");
      l.rel = "stylesheet";
      l.href = googleFontsUrl(STUDIO_FONTS_HREF);
      l.setAttribute("data-studio-fonts", "1");
      document.head.appendChild(l);
    }
    ensureWebFontStylesheets();
    void refreshUserFonts();
    let alive = true;
    void Promise.all([
      document.fonts.load("700 40px 'Noto Sans SC'"),
      document.fonts.load("700 40px 'Noto Serif SC'"),
      document.fonts.load("600 40px 'IBM Plex Mono'"),
    ])
      .then(() => {
        if (alive) setFontsTick((t) => t + 1);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);
  const builtFontsTickRef = useRef(0);
  useEffect(() => {
    const fontsChanged = builtFontsTickRef.current !== fontsTick;
    const previousRenderInputs = lastBuiltRenderInputsRef.current;
    const renderInputsChanged =
      !previousRenderInputs ||
      !previewDataEqual(
        previousRenderInputs.videoPlacements,
        renderVideoPlacements,
      ) ||
      !previewDataEqual(
        previousRenderInputs.supplementalVisuals,
        supplementalVisuals,
      );
    const sizeOnly = canvasSizeOnlyChange(
      lastBuiltCompRef.current,
      renderComposition,
    );
    const canvasChanged =
      !!lastBuiltCompRef.current &&
      (lastBuiltCompRef.current.width !== renderComposition.width ||
        lastBuiltCompRef.current.height !== renderComposition.height);
    const cutOnly = shotCountChange(
      lastBuiltCompRef.current,
      renderComposition,
    );
    const capOnly = sameExceptCapStyle(
      lastBuiltCompRef.current,
      renderComposition,
    );
    const framingOnly = shotFramingOnlyChange(
      lastBuiltCompRef.current,
      renderComposition,
    );
    const patchable = blockPatchableChange(
      lastBuiltCompRef.current,
      renderComposition,
    );
    const id = setTimeout(
      () => {
        builtFontsTickRef.current = fontsTick;
        const markBuilt = () => {
          lastBuiltCompRef.current = renderComposition;
          lastBuiltRenderInputsRef.current = {
            videoPlacements: renderVideoPlacements,
            supplementalVisuals,
          };
        };
        if (
          !fontsChanged &&
          nativePlacementOnlyChange(
            lastBuiltCompRef.current,
            renderComposition,
            previousRenderInputs,
            { videoPlacements: renderVideoPlacements, supplementalVisuals },
          )
        ) {
          if (
            !previewDataEqual(
              previousRenderInputs?.videoPlacements,
              renderVideoPlacements,
            ) ||
            !previewDataEqual(lastBuiltCompRef.current?.shots, renderComposition.shots)
          ) {
            postPreview({
              type: "hf:vidTimeline",
              body: videoFrameTimelineBody(
                renderComposition.shots ?? [],
                renderVideoPlacements,
                transitionWindows(renderComposition.transitions, renderComposition.shots ?? [], renderVideoPlacements),
              ),
            });
          }
          for (let index = 0; index < supplementalVisuals.length; index++) {
            const visual = supplementalVisuals[index]!;
            const before = previousRenderInputs?.supplementalVisuals[index];
            if (
              previewDataEqual(before?.box, visual.box) &&
              previewDataEqual(before?.crop, visual.crop) &&
              previewDataEqual(before?.radius, visual.radius)
            )
              continue;
            postPreview(visualPlacementMessage(visual.clipId, visual, !visual.keyframes?.placement?.some((key) => key.box)));
          }
          markBuilt();
          return;
        }
        if (
          !fontsChanged &&
          !renderInputsChanged &&
          themeMountOnlyChange(lastBuiltCompRef.current, renderComposition)
        ) {
          postPreview({
            type: "hf:setVars",
            css: themeVarsCss(getTheme(comp.theme), comp.palette),
            bg: comp.palette?.paper ?? getTheme(comp.theme).background,
          });
          markBuilt();
          return;
        }
        if (
          !fontsChanged &&
          !renderInputsChanged &&
          capPosOnlyChange(lastBuiltCompRef.current, renderComposition)
        ) {
          markBuilt();
          return;
        }
        if (
          !fontsChanged &&
          !renderInputsChanged &&
          capOnly &&
          !pendingSwitchRef.current
        ) {
          const pcomp = previewCompOf(renderComposition);
          postWebFonts(pcomp);
          for (const cb of pcomp.blocks) {
            if (!isSentenceCaption(cb)) continue;
            const r = assembleBlockHtml(cb, pcomp);
            postPreview({
              type: "hf:blockAdd",
              blockId: cb.id,
              html: r.html,
              timelineBody: r.timelineBody,
            });
          }
          markBuilt();
          return;
        }
        if (
          !fontsChanged &&
          !renderInputsChanged &&
          patchable &&
          !pendingSwitchRef.current &&
          stageHostsRef.current[bufsRef.current.active]?.mounted
        ) {
          const echo = iframeEditEchoRef.current;
          if (
            canApplyBlockPatchInPlace(patchable, {
              hasSupplementalVisuals: supplementalVisuals.length > 0,
            })
          ) {
            const pcomp = previewCompOf(renderComposition);
            const pblockOf = (id: string) =>
              pcomp.blocks.find((x) => x.id === id);
            const sorted = [...pcomp.blocks].sort(
              (x, y) => x.trackIndex - y.trackIndex,
            );
            const domIndexOf = (id: string) =>
              sorted.findIndex((x) => x.id === id);
            postWebFonts(pcomp);
            const sendNode = (id: string, withIndex: boolean) => {
              const pb = pblockOf(id);
              if (!pb) return;
              const r = assembleBlockHtml(pb, pcomp);
              postPreview({
                type: "hf:blockAdd",
                blockId: id,
                html: r.html,
                timelineBody: r.timelineBody,
                ...(withIndex ? { index: domIndexOf(id) } : {}),
              });
            };
            for (const r of patchable.removed)
              postPreview({ type: "hf:remove", id: r.id });
            for (const p of patchable.pairs) {
              if (p.mediaTimeline) {
                const pb = pblockOf(p.b.id);
                if (pb) {
                  const timelineBody = renderBlock(pb).timelineBody;
                  if (mediaTimelineEchoRef.current.get(p.b.id) === timelineBody)
                    mediaTimelineEchoRef.current.delete(p.b.id);
                  else {
                    mediaTimelineEchoRef.current.delete(p.b.id);
                    postPreview({
                      type: "hf:blockTimeline",
                      blockId: pb.id,
                      timelineBody,
                    });
                  }
                }
              } else if (p.replace || (p.slots && !echo.has(p.b.id)))
                sendNode(p.b.id, false);
              else if (p.slots) echo.delete(p.b.id);
              if (p.geom) {
                const box = p.b.box!;
                const cb = p.b.contentBox ?? box;
                postPreview({
                  type: "hf:boxSize",
                  blockId: p.b.id,
                  x: box.x,
                  y: box.y,
                  w: box.w,
                  h: box.h,
                  cx: (cb.x - box.x) / box.w,
                  cy: (cb.y - box.y) / box.h,
                  cw: cb.w / box.w,
                  ch: cb.h / box.h,
                  s: p.b.scale ?? 1,
                });
                if (!Object.is(p.a.rotation, p.b.rotation))
                  postPreview({
                    type: "hf:rotate",
                    blockId: p.b.id,
                    deg: p.b.rotation ?? 0,
                  });
              }
              if (p.timing)
                postPreview({
                  type: "hf:blockTiming",
                  blockId: p.b.id,
                  start: p.b.startSec,
                  duration: p.b.durationSec,
                });
              if (p.kitProps) {
                const kb = p.b;
                const kslots = {
                  ...kb.slots,
                  boxW: Math.round((kb.box?.w ?? 0.86) * comp.width),
                  boxH: Math.round((kb.box?.h ?? 0.3) * comp.height),
                  canvasW: comp.width,
                  canvasH: comp.height,
                };
                const kr = renderBlock({ ...kb, slots: kslots });
                postPreview({
                  type: "hf:blockHtml",
                  blockId: kb.id,
                  innerHtml: kr.innerHtml,
                  timelineBody: kr.timelineBody,
                });
              }
              if (p.props) {
                const pb = p.b;
                const specs = parseComponentProps(blockPropsSchema(pb)).specs;
                if (specs.length) {
                  postPreview({
                    type: "hf:blockProps",
                    blockId: pb.id,
                    ...componentPropsLiveMessage(specs, resolveComponentProps(specs, pb.slots.props)),
                  });
                }
              }
              if (p.style) {
                const nb = p.b;
                const inner = String(
                  (nb.slots as { innerHtml?: unknown }).innerHtml ?? "",
                );
                postPreview({
                  type: "hf:blockStyle",
                  blockId: nb.id,
                  bgCss: nb.bg
                    ? blockBgCss(nb.bg, customHasSurface(nb.templateId, inner))
                    : "",
                  border: nb.border ? `3px solid ${nb.border}` : null,
                  radius:
                    typeof nb.radius === "number" && nb.radius > 0
                      ? `${nb.radius}px`
                      : (nb.bg || nb.border) && nb.box
                        ? "var(--radius,24px)"
                        : null,
                  opacity:
                    typeof nb.opacity === "number" && nb.opacity < 0.995
                      ? Math.max(0.05, nb.opacity)
                      : null,
                });
              }
            }
            for (const nb of [...patchable.added].sort(
              (x, y) => domIndexOf(x.id) - domIndexOf(y.id),
            ))
              sendNode(nb.id, true);
            const refit = [
              ...patchable.added.map((block) => block.id),
              ...patchable.pairs
                .filter((p) => p.geom || p.style || p.replace || p.slots || p.kitProps || p.props)
                .map((p) => p.b.id),
            ];
            if (refit.length) postPreview({ type: "hf:measureFit", ids: refit });
            markBuilt();
            return;
          }
        }
        if (!fontsChanged && !renderInputsChanged && framingOnly) {
          postPreview({
            type: "hf:vidTimeline",
            body: videoFrameTimelineBody(
              comp.shots ?? [],
              renderVideoPlacements,
              transitionWindows(comp.transitions, comp.shots ?? [], renderVideoPlacements),
            ),
          });
          markBuilt();
          return;
        }
        markBuilt();
        const doc = injectPreviewRuntime(
          assembleHtml(
            previewCompOf(renderComposition),
            undefined,
            renderVideoPlacements,
            supplementalVisuals,
          ),
        );
        if (doc !== bufsRef.current.docs[bufsRef.current.active]) {
          pendingSwitchRef.current = true;
          setRebuilding(true);
        }
        setBufs((s) => {
          if (s.docs[s.active] === doc) return s;
          const back = s.active === 0 ? 1 : 0;
          const docs = [...s.docs] as [string, string];
          docs[back] = doc;
          const dims = [...s.dims] as [
            { w: number; h: number },
            { w: number; h: number },
          ];
          dims[back] = { w: comp.width, h: comp.height };
          const revs = [...s.revs] as [number, number];
          revs[back] += 1;
          return { docs, dims, active: s.active, revs };
        });
      },
      fontsChanged ||
        sizeOnly ||
        canvasChanged ||
        cutOnly ||
        capOnly ||
        framingOnly ||
        patchable
        ? 0
        : 300,
    );
    return () => clearTimeout(id);
  }, [
    comp,
    renderComposition,
    fontsTick,
    renderVideoPlacements,
    supplementalVisuals,
  ]);

  const switchPingRef = useRef<{
    idx: 0 | 1;
    doc: string;
    nonce: string;
    timer: ReturnType<typeof setTimeout> | null;
    tries: number;
  } | null>(null);
  const startSwitchPing = useCallback((idx: 0 | 1, doc: string) => {
    const stalePrime = previewFramePrimeRef.current;
    if (stalePrime?.timer) clearTimeout(stalePrime.timer);
    previewFramePrimeRef.current = null;
    const prev = switchPingRef.current;
    if (prev?.timer) clearTimeout(prev.timer);
    const st = {
      idx,
      doc,
      nonce: `switch-${idx}-${Date.now()}-${Math.random().toString(36).slice(2)}`,
      timer: null as ReturnType<typeof setTimeout> | null,
      tries: 0,
    };
    switchPingRef.current = st;
    const ping = () => {
      if (switchPingRef.current !== st) return;
      if (bufsRef.current.docs[idx] !== doc || bufsRef.current.active === idx) {
        switchPingRef.current = null;
        return;
      }
      st.tries++;
      if (st.tries > 1)
        console.warn(
          "[studio] background buffer not responding, retrying ping",
          { idx, tries: st.tries },
        );
      try {
        stageHostsRef.current[idx]?.contentWindow?.postMessage(
          { type: "hf:ping", nonce: st.nonce },
          "*",
        );
      } catch {
      }
      if (st.tries < 10) st.timer = setTimeout(ping, 1200);
      else {
        console.warn(
          "[studio] background buffer unresponsive after 10 tries, giving up the swap (stay on old frame, rebuild next time)",
          { idx },
        );
        switchPingRef.current = null;
        setRebuilding(false);
        setPendingInsert(null);
      }
    };
    ping();
  }, []);

  const postGradedImages = useCallback(
    (w: PreviewContentWindow | null | undefined) => {
      for (const visual of supplementalVisualsRef.current) {
        if (visual.kind !== "image" || !visual.filter || colorIsNeutral(visual.filter)) continue;
        void loadLutsFor([visual.filter], editorDocumentRef.current)
          .then(() => gradedImageBlob(visual))
          .then((blob) => {
            const current = supplementalVisualsRef.current.find((candidate) => candidate.clipId === visual.clipId);
            if (!blob || current?.filter !== visual.filter) return;
            try {
              w?.postMessage({ type: "hf:imageGraded", id: `hf-visual-${visual.clipId}`, blob }, "*");
            } catch {
            }
          });
      }
    },
    [editorDocumentRef],
  );

  const alignBackground = useCallback(
    (idx: 0 | 1) => {
      const w = stageHostsRef.current[idx]?.contentWindow;
      const post = (msg: Record<string, unknown>) => {
        try {
          w?.postMessage(msg, "*");
        } catch {
        }
      };
      postLocalImages(
        w,
        bufsRef.current.docs[idx],
      );
      postGradedImages(w);
      post({ type: "hf:seek", t: tRef.current });
      post({ type: "hf:primaryVisibility", hidden: primaryHiddenRef.current });
      post({ type: "hf:selectBlock", blockId: selectedIdRef.current });
      const fits: Record<string, number> = {};
      for (const b of compRef.current.blocks)
        if (b.fitScale && b.fitScale < 0.999) fits[b.id] = b.fitScale;
      if (Object.keys(fits).length) post({ type: "hf:fit", fits });
    },
    [postLocalImages, postGradedImages],
  );

  const onBufLoad = useCallback(
    (idx: 0 | 1) => {
      if (!bufsRef.current.docs[idx]) return;
      if (idx !== bufsRef.current.active) {
        const doc = bufsRef.current.docs[idx];
        if (switchPingRef.current?.doc === doc || switchDoneDocRef.current === doc) return;
        alignBackground(idx);
        startSwitchPing(idx, doc);
        return;
      }
      alignBackground(idx);
      if (playingRef.current) {
        try {
          stageHostsRef.current[idx]?.contentWindow?.postMessage(
            { type: "hf:play", t: tRef.current },
            "*",
          );
        } catch {
        }
      }
    },
    [startSwitchPing, alignBackground],
  );
  onBufLoadRef.current = onBufLoad;

  const setSlot = useCallback(
    (blockId: string, key: string, value: string) => {
      if (genIdsRef.current.has(blockId)) {
        toast.info(t("workbench.elementGeneratingEditWould"));
        return;
      }
      const block = compRef.current.blocks.find(
        (candidate) => candidate.id === blockId,
      );
      if (!block) return;
      let slots = block.slots;
      if (block.templateId === "custom") {
        const inner = String(
          (block.slots as { innerHtml?: unknown }).innerHtml ?? "",
        );
        try {
          const doc = new DOMParser().parseFromString(
            `<div id="__hfw">${inner}</div>`,
            "text/html",
          );
          const host = doc.getElementById("__hfw");
          const target = host?.querySelector(
            `[data-edit="${CSS.escape(key)}"]`,
          );
          if (!host || !target || (target.textContent ?? "") === value) return;
          target.textContent = value;
          slots = { ...block.slots, innerHtml: host.innerHTML };
        } catch {
          return;
        }
      } else if (key.includes(".")) {
        const [slotKey, idxStr] = key.split(".");
        const idx = Number(idxStr);
        const arr = Array.isArray(block.slots[slotKey!])
          ? [...(block.slots[slotKey!] as unknown[])]
          : [];
        if (arr[idx] === value) return;
        arr[idx] = value;
        slots = { ...block.slots, [slotKey!]: arr };
      } else {
        if (block.slots[key] === value) return;
        slots = { ...block.slots, [key]: value };
      }
      patchOverlays([{ clipId: blockId, block: { slots } }], { coalesce: `slot:${blockId}:${key}` });
    },
    [patchOverlays, genIdsRef],
  );

  const coverThumbRef = useRef<string | null>(null);
  const coverCloudTimerRef = useRef<number | null>(null);
  const coverPushedStorageKey = `studio:cover-pushed:${projectId}`;
  const coverCloudPushedSigRef = useRef<string | null>(readCoverPushedSig(coverPushedStorageKey));
  const projectCover = projectCoverFromDocument(editorDocument);
  const coverWriteQueue = useMemo(() => new ProjectCoverWriteQueue(async (cover, sig) => {
    const selected = projectCoverFromDocument(editorDocumentRef.current);
    if (selected && sig !== selected.url && sig !== applyingCoverUrlRef.current) return;
    if (coverApplyingRef.current && sig !== applyingCoverUrlRef.current) return;
    await studioProviders().projects.saveCover?.(projectId, cover);
    coverCloudPushedSigRef.current = sig;
    try {
      if (sig) localStorage.setItem(coverPushedStorageKey, sig);
      else localStorage.removeItem(coverPushedStorageKey);
    } catch {}
  }), [projectId, coverPushedStorageKey, editorDocumentRef]);
  const scheduleCoverCloudPush = useCallback((cover: Blob | null, sig: string | null) => {
    if (!studioProviders().projects.saveCover || sig === coverCloudPushedSigRef.current || coverApplyingRef.current) return;
    if (coverCloudTimerRef.current) window.clearTimeout(coverCloudTimerRef.current);
    const selectedKey = projectCoverFromDocument(editorDocumentRef.current)?.key;
    coverCloudTimerRef.current = window.setTimeout(() => {
      coverCloudTimerRef.current = null;
      if (coverApplyingRef.current || selectedKey !== projectCoverFromDocument(editorDocumentRef.current)?.key) return;
      void coverWriteQueue.write(cover, sig).catch(() => {});
    }, 2_500);
  }, [coverWriteQueue, editorDocumentRef]);
  const [bootDataReady, setBootDataReady] = useState(false);
  const coverVisual = useMemo(() => renderPlan.tracks
    .filter((track) => !track.hidden && track.type === "visual")
    .flatMap((track) => track.clips.flatMap((entry) => {
      if (!entry.clip.enabled || !entry.asset || !entry.resolvedSource) return [];
      if (entry.asset.kind !== "video" && entry.asset.kind !== "image") return [];
      const source = entry.asset.kind === "image" && entry.asset.locator.localSig
        ? localImagePreviewUrls.get(entry.asset.locator.localSig) ?? entry.resolvedSource
        : entry.resolvedSource;
      return [{
        clipId: entry.clipId,
        kind: entry.asset.kind,
        source,
        sourceInSec: entry.clip.kind === "narrative" || entry.clip.kind === "media"
          ? entry.clip.sourceInSec
          : 0,
        startSec: entry.startSec,
        primary: track.id === renderPlan.primaryNarrativeTrackId,
      }];
    }))
    .sort((left, right) => left.startSec - right.startSec || Number(right.primary) - Number(left.primary) || left.clipId.localeCompare(right.clipId))[0] ?? null,
  [localImagePreviewUrls, renderPlan]);
  const hasCoverVisual = !!projectCover || editorDocument.timeline.tracks.some((track) => !track.hidden && track.clips.some((clip) => {
    if (!clip.enabled || !("assetId" in clip) || typeof clip.assetId !== "string") return false;
    const kind = editorDocument.assets[clip.assetId]?.kind;
    return kind === "video" || kind === "image";
  }));
  const currentCoverThumb = useCallback(() =>
    projectCoverFromDocument(editorDocumentRef.current)?.url ?? (editorDocumentRef.current.timeline.tracks.some((track) => !track.hidden && track.clips.some((clip) => {
      if (!clip.enabled || !("assetId" in clip) || typeof clip.assetId !== "string") return false;
      const kind = editorDocumentRef.current.assets[clip.assetId]?.kind;
      return kind === "video" || kind === "image";
    }))
      ? coverThumbRef.current
      : null), [editorDocumentRef]);
  const activateOutputDocumentRef = useRef<
    (document: EditorDocumentV2, composition: Composition) => void
  >(() => {});
  const getActiveOutputState = useCallback(
    () => ({
      document: persistableDocument(false),
      videoSig:
        videoSigRef.current ??
        (videoFileRef.current ? fileSig(videoFileRef.current) : null),
      videoDurationSec: firstNarrativeDurationSec(editorDocumentRef.current),
      coverThumb: currentCoverThumb(),
    }),
    [persistableDocument, currentCoverThumb, editorDocumentRef],
  );
  const projectOutputs = useProjectOutputs(getActiveOutputState);
  const coverScene = coverSceneFromDocument(editorDocument);
  const coverOutputId = projectOutputs.outputs.active.id;
  const coverFrames = useCallback(async (assetId: string, times: number[], options: Parameters<typeof extractThumbnails>[2]) => {
    const asset = editorDocumentRef.current.assets[assetId];
    if (!asset || asset.kind !== 'video') throw new Error('cover_source_unavailable');
    const onDevice = (asset.locator.localSig ? await loadLocalVideo(asset.locator.localSig) : null)
      ?? (assetId === firstNarrativeAssetId(editorDocumentRef.current) ? videoFileRef.current : null);
    if (onDevice) return extractThumbnails(onDevice, times, options);
    const url = resolveAssetUrl(asset);
    if (!url) throw new Error('cover_source_unavailable');
    const held = url.startsWith('blob:') ? clipFilesRef.current.get(url) : undefined;
    if (held) return extractThumbnails(held, times, options);
    if (url.startsWith('blob:')) throw new Error('cover_source_unavailable');
    return extractThumbnailsFromUrl(studioProviders().mediaProxyUrl?.(url) ?? `/api/media/fetch?url=${encodeURIComponent(url)}`, times, options);
  }, [editorDocumentRef, resolveAssetUrl]);
  const coverController = useMemo(() => new CoverSceneController({
    document: () => {
      if (projectOutputs.outputsRef.current.active.id !== coverOutputId) throw new Error('cover_output_changed');
      return editorDocumentRef.current;
    },
    context: () => ({ locale: localeRef.current }),
    save: async (scene) => {
      if (projectOutputs.outputsRef.current.active.id !== coverOutputId) throw new Error('cover_output_changed');
      const result = committer.commit({ op: 'document.replace', input: { document: withCoverScene(editorDocumentRef.current, scene) } }, { origin: 'system', undo: 'none' });
      if (!result.ok) throw new Error('cover_save_failed');
      await projectSyncRef.current?.flush();
    },
    candidates: async (assetId, times, signal) => {
      const wanted = [...times].sort((a, b) => a - b);
      const several = wanted.length > 1;
      const ranges = coverFrameRanges(editorDocumentRef.current).filter(range => range.assetId === assetId);
      const kept = wanted.map((sec): readonly [number, number] => {
        const range = ranges.find(candidate => sec >= candidate.sourceInSec && sec < candidate.sourceOutSec);
        return range ? [range.sourceInSec, range.sourceOutSec] : [sec, sec];
      });
      const frames = await coverFrames(assetId, wanted, { width: 360, quality: 0.8, ...(several ? { keyframes: true, within: kept } : {}) });
      try {
        const candidates = []; const remaining = [...wanted];
        for (const frame of frames) {
          signal?.throwIfAborted();
          const bytes = new Uint8Array(await frame.blob.arrayBuffer());
          let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte);
          const at = remaining.reduce((best, sec, i) => Math.abs(sec - frame.timestamp) < Math.abs(remaining[best]! - frame.timestamp) ? i : best, 0);
          const asked = remaining.splice(at, 1)[0];
          if (asked !== undefined) candidates.push({ sourceSec: several ? frame.timestamp : asked, base64: btoa(binary) });
        }
        return candidates;
      } finally { frames.forEach(frame => URL.revokeObjectURL(frame.url)); }
    },
    analyze: async (body, signal) => {
      const response = await editorRequest('/api/studio/brand-analyze', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
      const data = await response.json().catch(() => ({})) as { text?: string };
      if (!response.ok || !data.text) throw new Error(response.status === 402 ? 'cover_insufficient_credits' : 'cover_generation_failed');
      return data.text;
    },
    reference: async (assetId, sec, signal) => {
      const frames = await coverFrames(assetId, [sec], { width: 1440, quality: 0.92 });
      try {
        if (!frames[0]) throw new Error('cover_source_unavailable');
        signal?.throwIfAborted();
        const frame = new File([frames[0].blob], 'cover-source.jpg', { type: 'image/jpeg' });
        const stored = await sendToAccount(frame, await durableFileSig(frame), { signal });
        if (!stored) throw new Error('cover_source_unavailable');
        const response = await editorRequest('/api/studio/media', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ action: 'get', key: stored.key }), signal });
        const data = await response.json().catch(() => ({})) as { url?: string };
        if (!response.ok || !data.url) throw new Error('cover_source_unavailable');
        return data.url;
      } finally { frames.forEach(frame => URL.revokeObjectURL(frame.url)); }
    },
    brandReferences: loadCoverBrandReferences,
    start: params => startGeneration(projectId, 'image-gen', params),
    poll: pollCreation,
    recover: async runId => (await listStudioGens(projectId, 'image', 30)).find(job => job.coverRunId === runId) ?? null,
    defaultModel: async () => {
      const response = await editorRequest('/api/models?kind=image');
      const data = await response.json() as { models?: { id: string }[] };
      return pickImageModel(data.models ?? []);
    },
  }), [committer, coverOutputId, editorDocumentRef, coverFrames, projectId, projectOutputs.outputsRef]);
  const generateCoverScene = useCallback(async (options: CoverGenerateOptions = {}, signal?: AbortSignal) => {
    setCoverSceneBusy(true);
    try { return await coverController.generate(options, signal); }
    finally { setCoverSceneBusy(false); }
  }, [coverController]);
  useEffect(() => {
    if (coverScene?.phase !== 'generating' && coverScene?.phase !== 'starting') return;
    let alive = true; let timer: number;
    const poll = async () => {
      try { await coverController.refresh(); } catch {}
      if (alive && ['generating', 'starting'].includes(coverSceneFromDocument(editorDocumentRef.current)?.phase ?? '')) timer = window.setTimeout(() => void poll(), 4000);
    };
    timer = window.setTimeout(() => void poll(), 4000);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [coverController, coverScene?.phase, coverScene?.jobId, editorDocumentRef]);
  const prepareCoverScene = useCallback(async (rewrite = false) => {
    setCoverSceneBusy(true);
    try {
      if (rewrite) return await coverController.prepare({ rewrite: true });
      const document = editorDocumentRef.current;
      const looking = tRef.current > 0.2 ? coverFrameAtTime(coverFrameRanges(document), tRef.current, document.canvas.fps) : null;
      return await coverController.open(looking);
    }
    finally { setCoverSceneBusy(false); }
  }, [coverController, editorDocumentRef]);
  const saveCoverDraft = useCallback((patch: CoverDraftPatch) => coverController.updateDraft(patch), [coverController]);
  const previewCoverFrame = useCallback(async (frame: CoverSourceFrame): Promise<Blob> => {
    if (!retainedCoverFrame(editorDocumentRef.current, frame)) throw new Error('cover_frame_not_retained');
    const frames = await coverFrames(frame.assetId, [frame.sourceSec], { width: 1440, quality: 0.92 });
    try { if (!frames[0]) throw new Error('cover_source_unavailable'); return frames[0].blob; }
    finally { frames.forEach(frame => URL.revokeObjectURL(frame.url)); }
  }, [editorDocumentRef, coverFrames]);
  const loadCoverFrames = useCallback(async (onUpdate?: (data: CoverFrameStripData) => void, signal?: AbortSignal): Promise<CoverFrameStripData> => {
    const document = editorDocumentRef.current; const ranges = coverFrameRanges(document); const fps = document.canvas.fps;
    const durationSec = Math.max(0, ...ranges.map(range => range.endSec));
    const count = Math.min(24, Math.max(8, Math.ceil(durationSec / 5)));
    const anchors = overviewOrder(count).map(i => coverFrameAtTime(ranges, Math.max(0, durationSec - 1 / fps) * i / Math.max(1, count - 1), fps)).filter((frame): frame is CoverSourceFrame => !!frame);
    const grouped = new Map<string, CoverSourceFrame[]>();
    for (const frame of anchors) grouped.set(frame.assetId, [...(grouped.get(frame.assetId) ?? []), frame]);
    const frames: CoverFrameStripData['frames'] = [];
    const strip = (loading: boolean): CoverFrameStripData => ({ frames: [...frames].sort((a, b) => a.timelineSec - b.timelineSec), ranges, durationSec, fps, count, loading });
    onUpdate?.(strip(true));
    for (const [assetId, group] of grouped) {
      if (signal?.aborted) break;
      const kept = group.map((frame): readonly [number, number] => {
        const range = ranges.find(candidate => candidate.assetId === assetId && frame.sourceSec >= candidate.sourceInSec && frame.sourceSec < candidate.sourceOutSec);
        return range ? [range.sourceInSec, range.sourceOutSec] : [frame.sourceSec, frame.sourceSec];
      });
      const unmatched = [...group];
      let placing = Promise.resolve();
      const thumbnails = await coverFrames(assetId, group.map(frame => frame.sourceSec), {
        width: 240, quality: 0.72, keyframes: true, within: kept, signal,
        onThumb: (thumbnail) => {
          placing = placing.then(async () => {
            const bytes = new Uint8Array(await thumbnail.blob.arrayBuffer()); let binary = ''; for (const byte of bytes) binary += String.fromCharCode(byte);
            const closest = unmatched.reduce((best, frame, index) => Math.abs(frame.sourceSec - thumbnail.timestamp) < Math.abs(unmatched[best]!.sourceSec - thumbnail.timestamp) ? index : best, 0);
            const anchor = unmatched.splice(closest, 1)[0];
            if (!anchor) return;
            frames.push({ ...anchor, timelineSec: anchor.timelineSec ?? 0, url: `data:image/jpeg;base64,${btoa(binary)}` });
            onUpdate?.(strip(true));
          });
        },
      });
      try { await placing; } finally { thumbnails.forEach(thumbnail => URL.revokeObjectURL(thumbnail.url)); }
    }
    return strip(false);
  }, [editorDocumentRef, coverFrames]);
  const openCoverScene = useCallback(() => setCoverSceneOpen(true), []);
  const onApplyCover = useCallback(async (cover: ProjectCover) => {
    if (coverApplyingRef.current) throw new Error('cover_apply_failed');
    const outputId = projectOutputs.outputsRef.current.active.id;
    let coverTransactionId: string | undefined;
    coverApplyingRef.current = true;
    applyingCoverUrlRef.current = cover.url;
    setCoverApplying(true);
    if (coverCloudTimerRef.current) { window.clearTimeout(coverCloudTimerRef.current); coverCloudTimerRef.current = null; }
    try {
      await applyProjectCover(cover, {
        load: async (url) => projectCoverThumbnail((await materializeRemoteMedia(url, { name: 'cover.png', type: 'image/png' })).file),
        save: (blob, sig) => coverWriteQueue.write(blob, sig),
        current: () => projectOutputs.outputsRef.current.active.id === outputId,
        document: () => editorDocumentRef.current,
        commit: (document) => {
          const result = committer.commit({ op: 'document.replace', input: { document } }, { origin: 'user' });
          if (result.ok) { coverTransactionId = projectSyncRef.current?.pendingTransactions.at(-1)?.id; coverThumbRef.current = cover.url; }
          return result.ok;
        },
        persist: () => persistProjectCover(projectSyncRef.current, coverTransactionId, cover, () => editorDocumentRef.current),
      });
    } finally {
      applyingCoverUrlRef.current = null;
      coverApplyingRef.current = false;
      setCoverApplying(false);
    }
  }, [committer, coverWriteQueue, projectId, projectOutputs.outputsRef, editorDocumentRef]);
  const applyCoverFrame = useCallback(async (frame: CoverSourceFrame): Promise<ProjectCover> => {
    if (!retainedCoverFrame(editorDocumentRef.current, frame)) throw new Error('cover_image_unavailable');
    const frames = await coverFrames(frame.assetId, [frame.sourceSec], { width: 1920, quality: 0.92 }).catch((cause) => { throw new Error('cover_image_unavailable', { cause }); });
    try {
      if (!frames[0]) throw new Error('cover_image_unavailable');
      let stored: { url: string; key: string };
      try { stored = await studioProviders().uploads.upload(frames[0].blob, { contentType: 'image/jpeg', filename: 'cover-frame.jpg' }); }
      catch (cause) { throw new Error('cover_upload_failed', { cause }); }
      const cover: ProjectCover = { url: stored.url, key: stored.key, label: t('ui.coverSceneDialog.videoFrame') };
      await onApplyCover(cover);
      return cover;
    } finally { frames.forEach(taken => URL.revokeObjectURL(taken.url)); }
  }, [coverFrames, editorDocumentRef, onApplyCover]);
  useEffect(() => {
    const chosen = projectCover;
    if (chosen) {
      coverThumbRef.current = chosen.url;
      let alive = true;
      if (chosen.url !== coverCloudPushedSigRef.current && !coverApplyingRef.current) {
        void materializeRemoteMedia(chosen.url, { name: 'cover.png', type: 'image/png' }).then(async ({ file }) => {
          const thumbnail = await projectCoverThumbnail(file);
          if (alive) scheduleCoverCloudPush(thumbnail, chosen.url);
        }).catch(() => {});
      }
      return () => { alive = false; };
    }
    if (!hasCoverVisual) {
      if (!bootDataReady) return;
      coverThumbRef.current = null;
      scheduleCoverCloudPush(null, null);
      return;
    }
    if (!coverVisual) return;
    let alive = true;
    const boundFile = coverVisual.primary
      ? videoFile
      : clipFilesRef.current.get(coverVisual.source) ?? null;
    const objectUrl = boundFile ? URL.createObjectURL(boundFile) : null;
    const url = objectUrl ?? coverVisual.source;
    const drawCover = (media: CanvasImageSource, mediaWidth: number, mediaHeight: number) => {
      if (!alive || coverApplyingRef.current || projectCoverFromDocument(editorDocumentRef.current) || !mediaWidth || !mediaHeight) return;
      const w = 960;
      const h = Math.max(2, Math.round((editorDocument.canvas.height / editorDocument.canvas.width) * w));
      const cv = document.createElement("canvas");
      cv.width = w;
      cv.height = h;
      const scale = Math.max(w / mediaWidth, h / mediaHeight);
      const drawW = mediaWidth * scale;
      const drawH = mediaHeight * scale;
      cv.getContext("2d")!.drawImage(media, (w - drawW) / 2, (h - drawH) / 2, drawW, drawH);
      coverThumbRef.current = cv.toDataURL("image/jpeg", 0.8);
      const sig = coverThumbRef.current;
      cv.toBlob((blob) => {
        if (blob) scheduleCoverCloudPush(blob, sig);
      }, "image/jpeg", 0.8);
    };
    void (async () => {
      try {
        if (coverVisual.kind === "image") {
          const image = new Image();
          if (/^https?:/.test(url)) image.crossOrigin = "anonymous";
          image.src = url;
          await new Promise<void>((resolve, reject) => {
            image.onload = () => resolve();
            image.onerror = () => reject(new Error("load failed"));
            setTimeout(() => reject(new Error("load timeout")), 8000);
          });
          drawCover(image, image.naturalWidth, image.naturalHeight);
          return;
        }
        const video = document.createElement("video");
        video.muted = true;
        video.preload = "auto";
        if (/^https?:/.test(url)) video.crossOrigin = "anonymous";
        video.src = url;
        await new Promise<void>((resolve, reject) => {
          video.onloadeddata = () => resolve();
          video.onerror = () => reject(new Error("load failed"));
          setTimeout(() => reject(new Error("load timeout")), 8000);
        });
        video.currentTime = Math.max(0, coverVisual.sourceInSec + 0.1);
        await new Promise<void>((resolve) => {
          video.onseeked = () => resolve();
          setTimeout(resolve, 1500);
        });
        drawCover(video, video.videoWidth, video.videoHeight);
        video.removeAttribute("src");
      } catch {
      } finally {
        if (objectUrl) URL.revokeObjectURL(objectUrl);
      }
    })();
    return () => {
      alive = false;
    };
  }, [bootDataReady, coverVisual, editorDocument.canvas.height, editorDocument.canvas.width, hasCoverVisual, projectId, videoFile, projectCover, scheduleCoverCloudPush, editorDocumentRef]);
  const applyFits = useCallback(
    (fits: Record<string, number>) => {
      const updates = compRef.current.blocks.flatMap(
        (block): OverlayDocumentPatch[] => {
          const k = fits[block.id];
          if (typeof k !== "number") return [];
          const next = k < 0.999 ? k : undefined;
          if (Math.abs((block.fitScale ?? 1) - (next ?? 1)) < 0.02) return [];
          return [{ clipId: block.id, block: { fitScale: next } }];
        },
      );
      if (updates.length) patchOverlays(updates);
      postPreview({ type: "hf:fit", fits });
    },
    [patchOverlays, postPreview],
  );

  const stopCodeLoop = () => {
    loopRangeRef.current = null;
    setCodeLoop(false);
  };
  const revertCodeDraft = () => {
    const orig = codeOrigRef.current;
    const last = codeDraftRef.current;
    codeOrigRef.current = null;
    codeDraftRef.current = null;
    if (!orig || !last) return;
    const b = compRef.current.blocks.find((x) => x.id === orig.id);
    const s = b?.slots as
      | { innerHtml?: unknown; timelineBody?: unknown }
      | undefined;
    if (
      !b ||
      !s ||
      s.innerHtml !== last.innerHtml ||
      s.timelineBody !== last.timelineBody
    )
      return;
    patchOverlays([
      {
        clipId: orig.id,
        block: { templateId: orig.templateId, slots: orig.slots },
      },
    ]);
  };
  const setFloatWin = (requested: FloatKind | null) => {
    const transcript = requested === "script" || requested === "captions";
    if (transcript) {
      setCaptionSection("script");
      setLibTab("caption-style");
      setLibCollapsed(false);
    }
    const next = transcript ? null : requested;
    const prev = floatWinRef.current;
    if (prev === next) return;
    if (prev === "code") {
      revertCodeDraft();
      stopCodeLoop();
    }
    if (next && !prev && libCollapsed) {
      libAutoExpandedRef.current = true;
      setLibCollapsed(false);
    } else if (!next && libAutoExpandedRef.current) {
      libAutoExpandedRef.current = false;
      setLibCollapsed(true);
    }
    floatWinRef.current = next;
    setFloatWinRaw(next);
  };
  useEffect(() => {
    if (selectedCustomBlockId) {
      setFloatWin("props");
      setLibCollapsed(false);
    } else if (selectedDisplayTextBlockId) {
      setFloatWin("text");
      setLibCollapsed(false);
    } else if (floatWinRef.current === "props" || floatWinRef.current === "text") {
      setFloatWin(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedCustomBlockId, selectedDisplayTextBlockId]);
  const { openChat, restoreChatAfterTimelineFramePick } = useStableCallbacks({
    openChat: () => {
      timelineFramePickAutoClosedChatRef.current = false;
      setTimelineFramePickActive(false);
    },
    restoreChatAfterTimelineFramePick: () => {
      setTimelineFramePickActive(false);
      if (!timelineFramePickAutoClosedChatRef.current) return;
      timelineFramePickAutoClosedChatRef.current = false;
      openChat();
    },
  });
  const openFloatAt = (kind: FloatKind, _anchor?: DOMRect | null) => {
    setFloatWin(kind);
  };
  const openGeneration = (type: GenType = "image", prompt?: string) => {
    openChat();
    chatRef.current?.beginGeneration(type, prompt);
  };
  useEffect(() => {
    if (!selectedShotId && !selectedVisualClipId && floatWin === "shot")
      setFloatWin(null);
    if (!selectedVisualClipId && (floatWin === "layout" || floatWin === "color")) setFloatWin(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedShotId, selectedVisualClipId, floatWin]);
  const openShotSettings = (sid: string) => {
    const media = editorDocumentRef.current.timeline.tracks.some(
      (track) =>
        track.id !==
          editorDocumentRef.current.semantics.primaryNarrativeTrackId &&
        track.clips.some((clip) => clip.id === sid && clip.kind === "media"),
    );
    if (media) selectVisualClip(sid);
    else selectShot(sid);
    setFloatWin("shot");
  };
  const [selectedTransitionId, setSelectedTransitionId] = useState<string | null>(null);
  const selectedTransitionIdRef = useRef(selectedTransitionId);
  selectedTransitionIdRef.current = selectedTransitionId;
  const selectedTransition = selectedTransitionId
    ? (editorDocument.timeline.transitions ?? []).find((transition) => transition.id === selectedTransitionId) ?? null
    : null;
  useEffect(() => {
    if (selectedTransitionId && !selectedTransition) setSelectedTransitionId(null);
  }, [selectedTransitionId, selectedTransition]);
  const selectTransition = (id: string | null) => {
    setSelectedTransitionId(id);
    if (!id) return;
    setSelectedId(null);
    setSelectedShotId(null);
    setSelectedAudioId(null);
    const picked = (editorDocumentRef.current.timeline.transitions ?? []).find((transition) => transition.id === id);
    if (picked && !playing) applyT(picked.startFrame / editorDocumentRef.current.canvas.fps);
  };
  const commitTransition = (command: Extract<EditorCommand, { type: `transitions.${string}` }>) => {
    const result = commit({ op: "command", input: { command } });
    if (!result.ok) toast.error(editorErrorMessage(result.error));
    return result.ok;
  };
  const pickTransition = (effect: CutTransitionEffect, direction?: TransitionDirection) => {
    const document = editorDocumentRef.current;
    const fps = document.canvas.fps;
    const placed = transitionAtNearestCut(document, Math.round(tRef.current * fps));
    if (placed.kind === "none") {
      toast.error(t(placed.reason === "no-cut" ? "workbench.noCutForTransition" : "workbench.noRoomForTransition"));
      return;
    }
    const id = placed.kind === "replace" ? placed.id : `transition_${shotId()}`;
    const ok = placed.kind === "replace"
      ? commitTransition({ type: "transitions.patch", id, patch: { effect, direction, ...placed.timing } })
      : commitTransition({ type: "transitions.insert", transition: { id, startFrame: placed.startFrame, durationFrames: placed.durationFrames, effect, ...(direction ? { direction } : {}) } });
    if (!ok) return;
    setSelectedTransitionId(id);
    setSelectedId(null);
    setSelectedShotId(null);
    const startFrame = placed.kind === "insert"
      ? placed.startFrame
      : placed.timing?.startFrame ?? document.timeline.transitions?.find((transition) => transition.id === id)?.startFrame;
    if (startFrame === undefined) return;
    setPlaying(false);
    applyT(startFrame / fps);
    locateTimeline(true);
  };
  const timelineTransitions = useMemo((): TimelineTransitionItem[] => {
    const fps = editorDocument.canvas.fps;
    const cuts = spineCuts(editorDocument);
    return (editorDocument.timeline.transitions ?? []).map((transition) => {
      const cut = transitionCut(cuts, transition);
      return {
        id: transition.id,
        startSec: transition.startFrame / fps,
        endSec: (transition.startFrame + transition.durationFrames) / fps,
        label: t(CUT_TRANSITION_EFFECTS.find((effect) => effect.id === transition.effect)?.name ?? "tools.add_transition.label"),
        effect: transition.effect,
        ...(cut ? { cut: { atSec: cut.frame / fps, minSec: cut.from / fps, maxSec: cut.to / fps } } : {}),
      };
    });
  }, [editorDocument]);
  const changeTransitionTiming = (id: string, next: { startSec: number; durationSec: number }) => {
    const fps = editorDocumentRef.current.canvas.fps;
    const startFrame = Math.max(0, Math.round(next.startSec * fps));
    const endFrame = Math.round((next.startSec + next.durationSec) * fps);
    commitTransition({ type: "transitions.patch", id, patch: { startFrame, durationFrames: Math.max(1, endFrame - startFrame) } });
  };
  const removeSelectedTransition = () => {
    const id = selectedTransitionIdRef.current;
    if (!id) return false;
    if (commitTransition({ type: "transitions.remove", ids: [id] })) setSelectedTransitionId(null);
    return true;
  };
  useEffect(() => {
    if (floatWin !== "anim") return;
    const b = selectedId
      ? compRef.current.blocks.find((x) => x.id === selectedId)
      : null;
    const ok =
      b &&
      blockKind(b) === "media" &&
      !!(b.slots.media as { url?: string } | undefined)?.url;
    if (!ok) setFloatWin(null);
  }, [floatWin, selectedId]);
  const setBlockAnim = (
    bid: string,
    patch: Partial<{ enter: string; exit: string; dur: number }>,
  ) => {
    const block = compRef.current.blocks.find(
      (candidate) => candidate.id === bid,
    );
    if (!block) return null;
    const anim = {
      ...((block.slots.anim ?? {}) as object),
      ...patch,
    } as { enter?: string; exit?: string; dur?: number };
    const nextBlock = {
      ...block,
      slots: { ...block.slots, anim },
    };
    if (
      !patchOverlays([
        {
          clipId: bid,
          block: {
            slots: nextBlock.slots,
          },
        },
      ], { coalesce: `anim:${bid}:${Object.keys(patch).join(",")}` })
    )
      return null;
    const timelineBody = renderBlock(nextBlock).timelineBody;
    postPreview({
      type: "hf:blockTimeline",
      blockId: bid,
      timelineBody,
    });
    mediaTimelineEchoRef.current.set(bid, timelineBody);
    return anim;
  };
  const handleCodeDraft = (id: string, draft: SourceDraft) => {
    if (genIdsRef.current.has(id)) return;
    codeDraftRef.current = draft;
    patchOverlays([
      {
        clipId: id,
        block: {
          templateId: "custom",
          slots: sourceDraftSlots(id, draft),
        },
      },
    ]);
  };
  const sourceDraftSlots = (id: string, draft: SourceDraft): Record<string, unknown> => {
    const block = compRef.current.blocks.find((x) => x.id === id);
    const { props, ...rest } = block?.slots ?? {};
    return { ...rest, innerHtml: draft.innerHtml, timelineBody: draft.timelineBody, ...componentPropsCarry(block ? blockPropsSchema(block) : undefined, props) };
  };
  const handleCodeApply = (id: string, draft: SourceDraft) => {
    if (genIdsRef.current.has(id)) {
      toast.info(t("workbench.elementGeneratingApplyAfter"));
      return;
    }
    handleCodeDraft(id, draft);
    codeOrigRef.current = {
      id,
      templateId: "custom",
      slots: sourceDraftSlots(id, draft),
    };
    codeDraftRef.current = null;
  };
  const runCodeAi = async (
    b: Block,
    instruction: string,
    draft: SourceDraft,
    onNote: (n: string) => void,
  ): Promise<SourceDraft | null> => {
    markGenerating([b.id], true);
    try {
      const boxPx = b.box
        ? {
            w: Math.round(b.box.w * compRef.current.width),
            h: Math.round(b.box.h * compRef.current.height),
          }
        : undefined;
      const seed = {
        id: b.id,
        kind: "custom",
        innerHtml: draft.innerHtml,
        timelineBody: draft.timelineBody,
        propsSchema: blockPropsSchema(b),
        label: b.label,
        durationSec: b.durationSec,
        beats: beatsForWindow(
          compRef.current.shots ?? [],
          asrRef.current,
          clipAsrRef.current,
          b.startSec,
          b.durationSec,
        ),
        ...(boxPx ? { boxPx } : {}),
      };
      const parsed = await composeBlockChecked(seed, instruction, (acc) =>
        onNote(noteOf(acc)),
      );
      return { innerHtml: parsed.innerHtml, timelineBody: parsed.timelineBody };
    } catch (e) {
      console.warn("[studio] AI edit failed", e);
      toast.error(t("workbench.aiEditFailed"));
      return null;
    } finally {
      markGenerating([b.id], false);
    }
  };
  const toggleCodeLoop = (on: boolean) => {
    const b = codeBlockId
      ? compRef.current.blocks.find((x) => x.id === codeBlockId)
      : null;
    if (!on || !b) {
      stopCodeLoop();
      return;
    }
    const start = Math.max(0, b.startSec);
    const end = Math.min(
      totalDuration(compRef.current),
      b.startSec + b.durationSec,
    );
    if (end - start < 0.2) return;
    loopRangeRef.current = { start, end };
    setCodeLoop(true);
    tRef.current = start;
    playhead.set(start);
    setT(start);
    if (playingRef.current) postPreview({ type: "hf:play", t: start });
    else setPlaying(true);
  };

  useEffect(() => {
    function onMsg(e: PreviewMessageEvent) {
      const fromActive =
        e.source === stageHostsRef.current[bufsRef.current.active]?.contentWindow;
      const fromBack =
        e.source ===
        stageHostsRef.current[bufsRef.current.active === 0 ? 1 : 0]?.contentWindow;
      if (!fromActive && !fromBack) return;
      const d = e.data as {
        source?: string;
        type?: string;
        blockId?: string;
        clipId?: string;
        key?: string;
        value?: string;
        fits?: Record<string, number>;
        t?: number;
        src?: string;
        dx?: number;
        dy?: number;
        snapX?: boolean;
        snapY?: boolean;
        shiftKey?: boolean;
        metaKey?: boolean;
        ctrlKey?: boolean;
        altKey?: boolean;
        nonce?: string;
        index?: number;
        el?: string;
        sub?: boolean;
        part?: string;
        rect?: { x: number; y: number; w: number; h: number };
      } | null;
      if (!d || d.source !== "hf") return;
      if (d.type === "fit" && d.fits) {
        applyFits(d.fits);
        return;
      }
      if (d.type === "hf:mediaReady" && d.blockId) {
        setMediaBusyPhase(String(d.blockId), null);
        return;
      }
      if (d.type === "measure" && fromActive && d.rect) {
        if (d.sub)
          setCapSubMeasure({
            w: d.rect.w,
            h: d.rect.h,
            scale: resolveSubCaptionStyle(compRef.current).scale,
          });
        else
          setCapMeasure({
            w: d.rect.w,
            h: d.rect.h,
            scale: resolveCaptionStyle(compRef.current).scale,
          });
        return;
      }
      if (d.type === "pong") {
        const st = switchPingRef.current;
        if (st && d.nonce === st.nonce && fromBack) {
          switchPingRef.current = null;
          if (st.timer) clearTimeout(st.timer);
          const { idx, doc } = st;
          let committed = false;
          const commitSwitch = () => {
            if (
              committed ||
              bufsRef.current.docs[idx] !== doc ||
              bufsRef.current.active === idx
            )
              return;
            committed = true;
            switchDoneDocRef.current = doc;
            try {
              stageHostsRef.current[
                bufsRef.current.active
              ]?.contentWindow?.postMessage({ type: "hf:teardown" }, "*");
            } catch {
            }
            pendingSwitchRef.current = false;
            setRebuilding(false);
            setPendingInsert(null);
            console.info("[studio] buf switch", {
              to: idx,
              from: bufsRef.current.active,
            });
            setBufs((s) => {
              if (s.docs[idx] !== doc) return s;
              const docs = [...s.docs] as [string, string];
              const cleared = s.active === idx ? (idx === 0 ? 1 : 0) : s.active;
              docs[cleared] = "";
              const revs = [...s.revs] as [number, number];
              revs[cleared] += 1;
              return { ...s, docs, active: idx, revs };
            });
            const w = stageHostsRef.current[idx]?.contentWindow;
            try {
              w?.postMessage({ type: "hf:seek", t: tRef.current }, "*");
              if (playingRef.current)
                w?.postMessage({ type: "hf:play", t: tRef.current }, "*");
            } catch {
            }
          };
          const prime = {
            idx,
            doc,
            attempts: 0,
            timer: null as ReturnType<typeof setTimeout> | null,
            onDelivered: commitSwitch,
          };
          previewFramePrimeRef.current = prime;
          const requestPrime = () => {
            if (previewFramePrimeRef.current !== prime) return;
            if (
              bufsRef.current.docs[idx] !== doc ||
              bufsRef.current.active === idx
            ) {
              previewFramePrimeRef.current = null;
              return;
            }
            prime.attempts += 1;
            videoEngineRef.current?.refresh();
            if (prime.attempts < 10) {
              prime.timer = setTimeout(requestPrime, 300);
              return;
            }
            previewFramePrimeRef.current = null;
            pendingSwitchRef.current = false;
            setRebuilding(false);
            setPendingInsert(null);
            console.warn(
              "[studio] background buffer never received a video frame; keeping the previous complete preview",
              { idx },
            );
          };
          requestPrime();
        } else if (d.nonce === "boot" && fromBack) {
          const idx = bufsRef.current.active === 0 ? 1 : 0;
          if (!switchPingRef.current && bufsRef.current.docs[idx]) {
            alignBackground(idx);
            startSwitchPing(idx, bufsRef.current.docs[idx]);
          }
        }
        return;
      }
      if (!fromActive) return;
      if (d.type === "select") {
        if (d.blockId && playingRef.current) setPlaying(false);
        setSelectedAudioId(null);
        setSelectedId(d.blockId ?? null);
        setCapSelPart(d.part === "sub" ? "sub" : "main");
        setImgSel(null);
        if (d.blockId) setSelectedShotId(null);
        else {
          const c = compRef.current;
          const shots = c.shots ?? [];
          let cur: string | null = null;
          if (shots.length) {
            const now = tRef.current;
            for (const s of shots) {
              const sp = shotSpan(c, s.id);
              if (
                sp &&
                now >= sp.editedStart - 1e-3 &&
                now < sp.editedStart + sp.shotLen + 1e-3
              ) {
                cur = s.id;
                break;
              }
            }
            cur ??= shots[shots.length - 1]!.id;
          }
          setSelectedShotId(cur);
        }
      } else if (d.type === "selectVisual" && typeof d.clipId === "string") {
        if (playingRef.current) setPlaying(false);
        setSelectedVisualClipId(d.clipId);
        setSelectedShotIds(new Set());
        setSelectedShotIdRaw(null);
        setSelectedId(null);
        setSelectedAudioId(null);
        setImgSel(null);
      } else if (
        d.type === "imgSel" &&
        d.blockId &&
        typeof d.index === "number" &&
        d.rect
      ) {
        const b = compRef.current.blocks.find((x) => x.id === d.blockId);
        if (b && b.templateId === "custom" && !genIdsRef.current.has(b.id))
          setImgSel({ blockId: d.blockId, index: d.index, rect: d.rect });
      } else if (d.type === "edit" && d.blockId && d.key) {
        iframeEditEchoRef.current.add(d.blockId);
        setSlot(d.blockId, d.key, d.value ?? "");
      } else if (d.type === "boxDragStart" && d.blockId) {
        const b = compRef.current.blocks.find((x) => x.id === d.blockId);
        boxDragRef.current =
          b?.box && !genIdsRef.current.has(b.id)
            ? { id: b.id, box: b.box }
            : null;
        setImgSel(null);
        setGuideVis(false, false);
        dragCursorRef.current = "";
        setBodyDragging(!!boxDragRef.current);
      } else if (d.type === "boxDrag") {
        setGuideVis(!!d.snapX, !!d.snapY);
        if (
          boxDragRef.current &&
          typeof d.dx === "number" &&
          typeof d.dy === "number"
        ) {
          const st = boxDragRef.current;
          const c = compRef.current;
          const gx = st.box.x + d.dx / c.width;
          const gy = st.box.y + d.dy / c.height;
          setGhostRect({ x: gx, y: gy, w: st.box.w, h: st.box.h });
          if (toolbarRef.current) {
            const p = toolbarXY({ ...st.box, x: gx, y: gy });
            toolbarRef.current.style.left = `${p.left}px`;
            toolbarRef.current.style.top = `${p.top}px`;
          }
        }
      } else if (d.type === "boxDragEnd") {
        const st = boxDragRef.current;
        if (
          st &&
          st.id === d.blockId &&
          typeof d.dx === "number" &&
          typeof d.dy === "number"
        ) {
          const c = compRef.current;
          const dxf = d.dx / c.width;
          const dyf = d.dy / c.height;
          const block = compRef.current.blocks.find(
            (candidate) => candidate.id === st.id,
          );
          if (block)
            patchOverlays([
              {
                clipId: st.id,
                block: {
                  box: shiftBox({ ...block, box: st.box }, dxf, dyf).box,
                },
              },
            ], "step");
        }
        boxDragRef.current = null;
        setGuideVis(false, false);
        setGhostRect(null);
        setBodyDragging(false);
      } else if (d.type === "playBlocked") {
        console.warn("[studio] video play() rejected by the browser", d);
      } else if (d.type === "key" && typeof d.key === "string") {
        window.dispatchEvent(
          new KeyboardEvent("keydown", {
            key: d.key,
            shiftKey: !!d.shiftKey,
            metaKey: !!d.metaKey,
            ctrlKey: !!d.ctrlKey,
            altKey: !!d.altKey,
          }),
        );
      } else if (d.type === "clock" && typeof d.t === "number") {
        if (playingRef.current) {
          const lr = loopRangeRef.current;
          if (lr && d.t >= lr.end - 0.03) {
            tRef.current = lr.start;
            playhead.set(lr.start);
            postPreview({ type: "hf:play", t: lr.start });
            return;
          }
          const nextT = monotonicPlaybackSecond(tRef.current, d.t);
          tRef.current = nextT;
          playhead.set(nextT);
        }
      } else if (d.type === "ended") {
        const lr = loopRangeRef.current;
        if (lr && playingRef.current) {
          tRef.current = lr.start;
          playhead.set(lr.start);
          postPreview({ type: "hf:play", t: lr.start });
          return;
        }
        const D =
          typeof d.t === "number" ? d.t : totalDuration(compRef.current);
        tRef.current = D;
        playhead.set(D);
        setT(D);
        setPlaying(false);
      }
    }
    previewMessageRef.current = onMsg;
    return () => {
      if (previewMessageRef.current === onMsg) previewMessageRef.current = null;
    };
  }, [setSlot, applyFits, postPreview, toolbarXY]);

  useEffect(() => {
    if (!showGeom || !videoFile) {
      setLiveGeom(null);
      return;
    }
    let cancelled = false;
    const id = setTimeout(() => {
      void detectFrameAt(videoFile, tSec)
        .then((sz) => {
          if (!cancelled) setLiveGeom(sz);
        })
        .catch(() => {});
    }, 120);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
  }, [showGeom, videoFile, tSec]);

  const focusIdOf = useCallback((id: string | null) => {
    if (!id) return null;
    const b = compRef.current.blocks.find((x) => x.id === id);
    if (!b) return null;
    const k = blockKind(b);
    return k === "caption" || k === "transition" ? null : id;
  }, []);
  useEffect(() => {
    postPreview({ type: "hf:selectBlock", blockId: selectedId });
    if (!selectedId || playingRef.current) return;
    if (!focusIdOf(selectedId)) return;
    const b = compRef.current.blocks.find((x) => x.id === selectedId);
    if (!b) return;
    const settle = Math.min(
      Math.max(0.45, b.durationSec * 0.2),
      Math.max(0.01, b.durationSec - 0.06),
    );
    const t = tRef.current;
    if (t < b.startSec + settle - 1e-3 || t >= b.startSec + b.durationSec)
      applyT(b.startSec + settle);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId, bufs.active, postPreview, focusIdOf]);

  useEffect(() => {
    const act = stageHostsRef.current[bufs.active];
    const other = stageHostsRef.current[bufs.active === 0 ? 1 : 0];
    if (act && other && document.activeElement === other.element) act.focus();
    videoEngineRef.current?.refresh();
  }, [bufs.active]);

  useEffect(() => {
    setMediaBusy((m) => {
      const entries = Object.entries(m).filter(([, p]) => p !== "swap");
      return entries.length === Object.keys(m).length
        ? m
        : Object.fromEntries(entries);
    });
  }, [bufs.active]);

  const keysRef = useRef<{
    deleteSelection: () => boolean;
    closeCode: () => void;
    closeFloat: () => void;
    undo: () => void;
    redo: () => void;
    jumpPlayhead: (to: "start" | "end") => void;
    floatWin: FloatKind | null;
  }>({
    deleteSelection: () => false,
    closeCode: () => {},
    closeFloat: () => {},
    jumpPlayhead: () => {},
    undo: () => {},
    redo: () => {},
    floatWin: null,
  });
  const beginPlayback = useCallback(() => {
    if (tRef.current >= duration - 0.02) {
      tRef.current = 0;
      playhead.set(0);
      setT(0);
    }
    postPreview({ type: "hf:play", t: tRef.current });
    videoEngineRef.current?.play(tRef.current);
  }, [duration, postPreview]);
  const togglePlaybackFromUserGesture = useCallback(() => {
    if (playingRef.current) {
      playingRef.current = false;
      videoEngineRef.current?.pause();
      postPreview({ type: "hf:pause" });
      setPlaying(false);
      return;
    }
    playingRef.current = true;
    beginPlayback();
    setPlaying(true);
  }, [beginPlayback, postPreview]);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (surfaces.awayRef.current) return;
      let el = document.activeElement as HTMLElement | null;
      while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement as HTMLElement;
      const typing =
        !!el &&
        (el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          el.isContentEditable);
      if (manualEditingLockedRef.current && el?.closest('[data-studio-chat-panel]')) return;
      if (!typing && manualEditingLockedRef.current && ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z' || ['Delete', 'Backspace', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key))) {
        e.preventDefault();
        return;
      }
      if (e.key === "Escape") {
        if (timelineFramePickActiveRef.current) {
          restoreChatAfterTimelineFramePick();
          return;
        }
        if (typing) return;
        if (keysRef.current.floatWin === "code") {
          keysRef.current.closeCode();
          return;
        }
        if (keysRef.current.floatWin) {
          keysRef.current.closeFloat();
          return;
        }
        setSelectedId(null);
        setSelectedShotId(null);
        setSelectedVisualClipId(null);
        return;
      }
      if (
        (e.metaKey || e.ctrlKey) &&
        !e.altKey &&
        (e.key === "z" || e.key === "Z")
      ) {
        if (typing) return;
        e.preventDefault();
        if (e.shiftKey) keysRef.current.redo();
        else keysRef.current.undo();
        return;
      }
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === " ") {
        const c = compRef.current;
        if (!hasTimelineContent(c)) return;
        e.preventDefault();
        togglePlaybackFromUserGesture();
        return;
      }
      if (e.key.startsWith("Arrow")) {
        const id = selectedIdRef.current;
        const b = id ? compRef.current.blocks.find((x) => x.id === id) : null;
        if (b?.box && !genIdsRef.current.has(b.id)) {
          e.preventDefault();
          const step = e.shiftKey ? 20 : 5;
          const dx =
            (e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0) *
            (step / compRef.current.width);
          const dy =
            (e.key === "ArrowDown" ? 1 : e.key === "ArrowUp" ? -1 : 0) *
            (step / compRef.current.height);
          if (!dx && !dy) return;
          patchOverlays([
            { clipId: b.id, block: { box: shiftBox(b, dx, dy).box } },
          ], { coalesce: `nudge:${b.id}` });
          return;
        }
        if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
          e.preventDefault();
          if (playingRef.current) setPlaying(false);
          const step =
            (e.shiftKey ? 1 : 0.1) * (e.key === "ArrowLeft" ? -1 : 1);
          const D = totalDuration(compRef.current);
          applyT(Math.max(0, Math.min(D, tRef.current + step)));
        }
        return;
      }
      if (e.key === "Home" || e.key === "End") {
        if (!hasTimelineContent(compRef.current)) return;
        e.preventDefault();
        keysRef.current.jumpPlayhead(e.key === "Home" ? "start" : "end");
        return;
      }
      if (e.key !== "Delete" && e.key !== "Backspace") return;
      if (keysRef.current.deleteSelection()) e.preventDefault();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    applyT,
    restoreChatAfterTimelineFramePick,
    togglePlaybackFromUserGesture,
  ]);
  useEffect(() => {
    if (surfaceAway && playingRef.current) togglePlaybackFromUserGesture();
  }, [surfaceAway, togglePlaybackFromUserGesture]);

  const playStopAtRef = useRef<number | null>(null);
  useEffect(() => {
    if (!playing) {
      playStopAtRef.current = null;
      return;
    }
    return playhead.subscribe(() => {
      const stop = playStopAtRef.current;
      if (stop != null && playhead.get() >= stop - 0.02) {
        playStopAtRef.current = null;
        setPlaying(false);
      }
    });
  }, [playing]);

  useEffect(() => {
    if (!playing) {
      videoEngineRef.current?.pause();
      postPreview({ type: "hf:pause" });
      setT(tRef.current);
      return;
    }
    if (!videoEngineRef.current?.isPlaying) beginPlayback();
  }, [playing, beginPlayback, postPreview]);

  function activateNarrativeSourceRuntime(source: {
    file: File;
    url: string;
    sig: string;
    durationSec: number;
  }) {
    objectUrlRef.current = source.url;
    if (!fileOrigin(source.file)) markFileOrigin(source.file, "pick");
    clipFilesRef.current.set(source.url, source.file);
    videoFileRef.current = source.file;
    setVideoFile(source.file);
    videoSigRef.current = source.sig;
  }

  async function pickVideoFile(file: File, opts?: VideoPickOptions) {
    if (!file.type.startsWith("video/") && mediaKindOfName(file.name) !== "video") {
      toast.error(t("workbench.chooseVideoFile"));
      return;
    }
    const sig = opts?.asSig ?? await durableFileSig(file);
    await studioProviders().localBytes.remember(file);
    setBusyImport(true);
    try {
      const p = await probeVideoFile(file);
      const dims = normalizeDims(p.width, p.height);
      const preserveEmptyTrackEdit =
        !hasVideoTrackContent(compRef.current) &&
        hasTimelineContent(compRef.current);
      const url = URL.createObjectURL(file);
      notePortraitSource(url, sig);
      activateNarrativeSourceRuntime({
        file,
        url,
        sig,
        durationSec: p.durationSec || 30,
      });

      void saveLocalVideo(file, sig).then((stored) => {
        if (!stored) toast.info(t("workbench.localPersistenceUnavailable"));
      });

      const dur = p.durationSec || 30;
      const pr = pendingRestoreRef.current;
      const currentPrimaryId =
        firstNarrativeAssetId(editorDocumentRef.current);
      const currentPrimarySig = currentPrimaryId
        ? editorDocumentRef.current.assets[currentPrimaryId]?.locator.localSig
        : null;
      const sameVideoRestore = shouldReconnectNarrativeSource({
        candidateSig: sig,
        explicitReconnect: opts?.reconnect,
        pendingVideoSig: pr?.videoSig,
        assetLocalSig: currentPrimarySig,
      });
      const successNotices = videoPickSuccessNotices(sameVideoRestore, opts);
      if (!sameVideoRestore) {
        setAsrSentences(null);
        setVisual(null);
        asrRef.current = null;
        visualRef.current = null;
      }
      resetExport();
      if (sameVideoRestore) {
        pendingRestoreRef.current = null;
        const assetId =
          firstNarrativeAssetId(editorDocumentRef.current);
        if (assetId) rememberAssetUrl(assetId, url);
        committer.republish();
        if (successNotices.reconnected)
          toast.success(t("workbench.originalVideoReconnectedDraft"));
      } else {
        if (pr) pendingRestoreRef.current = null;
        const ops: DocumentOp[] = preserveEmptyTrackEdit
          ? []
          : [{ op: "document.replace", input: { document: emptyEditorDocumentV2({
              width: dims.width,
              height: dims.height,
              theme: editorDocumentRef.current.appearance.theme,
            }) } }];
        ops.push({ op: "narrative.add", input: {
          shot: {
            id: shotId(),
            src: url,
            srcSig: sig,
            srcStart: 0,
            srcEnd: dur,
          },
          atSec: 0,
          assetLabel: file.name,
          sourceWidth: p.width,
          sourceHeight: p.height,
          configureCanvas: !preserveEmptyTrackEdit,
          mode: "overwrite",
        } });
        const edit = commit(ops, { undo: "none" });
        const assetId = edit.ok && "assetId" in edit ? edit.assetId : undefined;
        if (!edit.ok || !assetId)
          throw new Error(
            edit.ok
              ? "Narrative source was not registered."
              : editorErrorMessage(edit.error),
          );
        rememberAssetUrl(assetId, url);
        committer.republish();
      }
      setSelectedId(null);
      setSelectedShotId(null);
      setCodeBlockId(null);
      setPlaying(false);
      tRef.current = 0;
      playhead.set(0);
      setT(0);
      if (successNotices.loaded) {
        toast.success(
          t("workbench.loadedSize", { w: dims.width, h: dims.height }) +
            (p.durationSec ? ` · ${p.durationSec.toFixed(1)}s` : "") +
            (p.hasAudio ? "" : t("workbench.noAudioTrack")),
        );
      }
    } catch {
      toast.error(t("workbench.couldNotReadVideo"));
    } finally {
      setBusyImport(false);
    }
  }

  function currentVideo() {
    const c = compRef.current;
    const document = editorDocumentRef.current;
    const asset = firstNarrativeAsset(document);
    const durationSec = asset?.metadata.durationSec;
    const url = asset ? resolveAssetUrl(asset) : null;
    return url && durationSec
      ? { url, durationSec, width: c.width, height: c.height }
      : null;
  }

  const speechFileForAsset = useCallback(
    async (asset: EditorMediaAsset): Promise<File | null> => {
      if (
        asset.id === firstNarrativeAssetId(editorDocumentRef.current) &&
        videoFileRef.current
      ) {
        return videoFileRef.current;
      }
      if (asset.locator.localSig) {
        const direct = await loadLocalVideo(asset.locator.localSig);
        if (direct) return direct;
        const entry = localAssetIndexRef.current.find(
          (item) => item.contentSig === asset.locator.localSig,
        );
        const resolved = entry
          ? await resolveAssetBytes(entry, { projectId })
          : asset.locator.cloudKey
            ? await studioProviders().accountMedia.fetch(asset.locator.localSig, { cloudKey: asset.locator.cloudKey, label: asset.label })
            : null;
        if (resolved) return resolved;
      }
      const source = resolveAssetUrl(asset);
      if (!source) return null;
      const mounted = clipFilesRef.current.get(source);
      if (mounted) return mounted;
      const fallbackType = asset.kind === "audio" ? "audio/mpeg" : "video/mp4";
      const extension = asset.kind === "audio" ? "mp3" : "mp4";
      return (await materializeRemoteMedia(source, {
        name: `${asset.label || asset.id}.${extension}`,
        type: fallbackType,
        sig: asset.locator.localSig,
      })).file;
    },
    [resolveAssetUrl],
  );

  const { stepAsr, refreshAsr, stepVisual } = useMediaAnalysis({
    videoFileRef,
    asrRef,
    visualRef,
    setAsrSentences,
    setVisual,
    documentRef: editorDocumentRef,
    commit,
    speechFileForAsset,
    currentVideo,
  });

  async function rerunVisual() {
    if (!videoFile || !firstAssetDurationSec) {
      toast.error(t("common.uploadVideoFirst"));
      return;
    }
    clearVisualCache(videoSigRef.current ?? fileSig(videoFile));
    setVisual(null);
    toast.success(t("workbench.cacheClearedReanalyzingVideo"));
    const vis = await analyzeVisual(videoFile, firstAssetDurationSec).catch(
      () => null,
    );
    setVisual(vis);
    toast.success(
      vis
        ? t("workbench.visualAnalysisDone")
        : t("workbench.visualAnalysisFoundNothing"),
    );
  }

  const composeBlockRaw = useCallback(
    async (
      seed: {
        id: string;
        kind: string;
        innerHtml: string;
        timelineBody: string;
        propsSchema?: string;
        label?: string;
        boxPx?: { w: number; h: number };
        durationSec?: number;
        beats?: { text: string; start: number; end: number }[];
        neighbors?: string[];
      },
      instruction: string,
      onDelta?: (raw: string) => void,
      opts?: ComposeMode,
    ): Promise<string> => {
      const script = asrSentences?.map((s) => s.text).join("") ?? "";
      const context: {
        script?: string;
        beats?: { text: string; start: number; end: number }[];
        neighbors?: string[];
      } = {};
      if (script) context.script = script;
      if (seed.beats?.length) context.beats = seed.beats;
      if (seed.neighbors?.length) context.neighbors = seed.neighbors;
      return studioProviders().composer.composeStream(
        {
          projectId,
          block: {
            id: seed.id,
            kind: seed.kind,
            innerHtml: seed.innerHtml,
            timelineBody: seed.timelineBody,
            ...(seed.propsSchema ? { propsSchema: seed.propsSchema } : {}),
            label: seed.label ?? t("workbench.newElement"),
            ...(seed.boxPx ? { boxPx: seed.boxPx } : {}),
            ...(seed.durationSec ? { durationSec: seed.durationSec } : {}),
          },
          instruction,
          theme: compRef.current.theme,
          ...(compRef.current.palette
            ? { palette: compRef.current.palette }
            : {}),
          ...(compRef.current.brand !== undefined
            ? { brandGraphics: compRef.current.brand ? brandGraphicsStyle(compRef.current.brand) : null }
            : {}),
          lang: localeRef.current,
          ...(Object.keys(context).length ? { context } : {}),
          ...(opts?.kit
            ? {
                mode: "kit" as const,
                ...(opts.current ? { current: opts.current } : {}),
              }
            : {}),
        },
        onDelta,
      );
    },
    [asrSentences],
  );

  const noteOf = (raw: string): string => {
    const i = raw.indexOf("```");
    return (i === -1 ? raw : raw.slice(0, i)).trim().slice(0, 120);
  };

  const composeBlockChecked = useCallback(
    async (
      seed: {
        id: string;
        kind: string;
        innerHtml: string;
        timelineBody: string;
        propsSchema?: string;
        label?: string;
        boxPx?: { w: number; h: number };
        durationSec?: number;
        beats?: { text: string; start: number; end: number }[];
        neighbors?: string[];
      },
      instruction: string,
      onDelta?: (raw: string) => void,
      opts?: ComposeMode,
    ): Promise<ComposedBlock> => {
      if (opts?.kit) {
        const raw = await composeBlockRaw(seed, instruction, onDelta, opts);
        const { choice, note, declined } = parseKitResponse(raw);
        if (choice)
          return {
            innerHtml: seed.innerHtml,
            timelineBody: seed.timelineBody,
            propsSchema: '',
            note,
            kit: choice,
          };
        if (declined)
          return {
            innerHtml: seed.innerHtml,
            timelineBody: seed.timelineBody,
            propsSchema: '',
            note,
            declined: true,
          };
      }
      const raw = await composeBlockRaw(seed, instruction, onDelta);
      return acceptGeneratedComponent({
        seed,
        raw,
        repair: (parsed, fixInstruction) => composeBlockRaw({ ...seed, ...parsed }, fixInstruction, onDelta),
        failureMessage: (message) => t("workbench.generatedBlockFailedChecks", { message }),
        onWarnings: (issues) => console.warn("[studio] component advisory", seed.id, issues),
      });
    },
    [composeBlockRaw],
  );

  const removeBlock = (id: string) => {
    if (genLockToast(id)) return;
    const block = compRef.current.blocks.find((b) => b.id === id);
    if (block && isSentenceCaption(block)) {
      if (deleteCaptionCue(id)) {
        setSelectedIdRaw((s) => (s === id ? null : s));
        setSelectedBlockIds((cur) => {
          if (!cur.has(id)) return cur;
          const n = new Set(cur);
          n.delete(id);
          return n;
        });
      }
      return;
    }
    postPreview({ type: "hf:remove", id });
    const edit = commit({ op: "overlay.remove", input: { clipIds: [id] } });
    if (!edit.ok) {
      toast.error(editorErrorMessage(edit.error));
      return;
    }
    setSelectedIdRaw((s) => (s === id ? null : s));
    setSelectedBlockIds((cur) => {
      if (!cur.has(id)) return cur;
      const n = new Set(cur);
      n.delete(id);
      return n;
    });
  };

  const commitNarrativePatches = (
    updates: NarrativeClipPatchUpdate[],
    undo: CommitUndo = "step",
  ): boolean => {
    const result = commit({ op: "narrative.patch", input: { updates } }, { undo });
    if (!result.ok) {
      toast.error(editorErrorMessage(result.error));
      return false;
    }
    return true;
  };
  const selectShot = (id: string, additive = false) => {
    if (additive) {
      toggleShotSelect(id);
      return;
    }
    setSelectedShotId(id);
    setSelectedId(null);
  };
  const selectVisualClip = (clipId: string) => {
    setSelectedVisualClipId(clipId);
    setSelectedId(null);
    setSelectedShotIds(new Set());
    setSelectedShotIdRaw(null);
    setSelectedAudioId(null);
  };
  const mediaVideoLocation = (clipId: string) => {
    for (const track of editorDocumentRef.current.timeline.tracks) {
      const clip = track.clips.find(
        (candidate): candidate is MediaTimelineClip =>
          candidate.id === clipId && candidate.kind === "media",
      );
      if (
        clip &&
        editorDocumentRef.current.assets[clip.assetId]?.kind === "video"
      )
        return { trackId: track.id, clip };
    }
    return null;
  };
  const patchMediaVideoSettings = (
    clipId: string,
    patch: Parameters<typeof applyMediaVideoSettingsPatch>[1]["patch"],
    undo: CommitUndo = "step",
  ): VideoShot | null => {
    const media = mediaVideoLocation(clipId);
    if (!media) return null;
    const result = commit({ op: "media.videoSettings", input: { trackId: media.trackId, clipId, patch } }, { undo });
    if (!result.ok) {
      toast.error(result.error.message);
      return null;
    }
    return result.shot;
  };
  const pictureSourceSize = (clipId: string): PictureSize => {
    const doc = editorDocumentRef.current;
    for (const track of doc.timeline.tracks) {
      const clip = track.clips.find((candidate) => candidate.id === clipId);
      if (clip && (clip.kind === "narrative" || clip.kind === "media")) {
        const metadata = doc.assets[clip.assetId]?.metadata;
        if (metadata?.width && metadata.height) return { width: metadata.width, height: metadata.height };
      }
    }
    return { width: doc.canvas.width, height: doc.canvas.height };
  };
  const postShotPlacement = (sid: string, placement: ClipPlacement) => {
    const primary = !!compRef.current.shots?.some((candidate) => candidate.id === sid);
    postPreview(primary ? spinePlacementMessage(placement) : visualPlacementMessage(sid, placement));
  };
  const patchImagePlacement = (clipId: string, placement: ClipPlacement) => {
    const track = editorDocumentRef.current.timeline.tracks.find((candidate) => candidate.clips.some((clip) => clip.id === clipId && clip.kind === "media"));
    if (!track) return false;
    const patch = { box: placement.box ?? FULL_MEDIA_CANVAS_BOX, crop: placement.crop ?? null, radius: placement.radius ?? null };
    const result = commit({ op: "command", input: { command: { type: "clip.patch", trackId: track.id, clipId, patch } } });
    if (!result.ok) toast.error(editorErrorMessage(result.error));
    return result.ok;
  };
  const setShotPlacement = (sid: string, placement: ClipPlacement) => {
    const primary = !!compRef.current.shots?.some((candidate) => candidate.id === sid);
    const ok = primary
      ? commitNarrativePatches([{ clipId: sid, patch: { placement } }])
      : mediaVideoLocation(sid)
        ? !!patchMediaVideoSettings(sid, { placement })
        : patchImagePlacement(sid, placement);
    if (ok) postShotPlacement(sid, placement);
  };
  const pictureClipLocation = (doc: EditorDocumentV2, clipId: string) => {
    for (const track of doc.timeline.tracks) {
      const clip = track.clips.find((candidate) => candidate.id === clipId);
      if (clip && (clip.kind === "narrative" || clip.kind === "media")) return { trackId: track.id, clip };
    }
    return null;
  };
  const setClipPlacementKeys = (clipId: string, keys: PlacementKey[] | null) => {
    const found = pictureClipLocation(editorDocumentRef.current, clipId);
    if (!found) return;
    const result = commit({ op: "command", input: { command: { type: "clip.patch", trackId: found.trackId, clipId, patch: { placementKeys: keys } } } });
    if (!result.ok) toast.error(editorErrorMessage(result.error));
  };
  const seekClipFrame = (clipId: string, frame: number) => {
    const found = pictureClipLocation(editorDocumentRef.current, clipId);
    if (!found) return;
    if (playing) setPlaying(false);
    applyT((found.clip.startFrame + frame) / editorDocumentRef.current.canvas.fps);
  };
  const placementMotion = (clipId: string): PlacementMotion | undefined => {
    const found = pictureClipLocation(editorDocument, clipId);
    if (!found) return undefined;
    const fps = editorDocument.canvas.fps;
    const frame = Math.min(found.clip.durationFrames, Math.max(0, canvasPreviewSec * fps - found.clip.startFrame));
    return {
      keys: found.clip.keyframes?.placement ?? [],
      frame,
      clipFrames: found.clip.durationFrames,
      fps,
      onSetKeys: setClipPlacementKeys,
      onSeekFrame: seekClipFrame,
    };
  };
  const setShotFilter = (sid: string, f: ShotFilter | null) => {
    const primary = !!compRef.current.shots?.some(
      (candidate) => candidate.id === sid,
    );
    const elKey = primary ? `clip_${sid}` : `hf-visual-${sid}`;
    const next = f && !colorIsNeutral(f) ? f : null;
    const ok = primary
      ? commitNarrativePatches([{ clipId: sid, patch: { filter: next } }])
      : patchMediaVideoSettings(sid, { filter: next });
    void loadLutsFor([next], editorDocumentRef.current).then(() => videoEngineRef.current?.previewColor(elKey, undefined));
    if (!ok) videoEngineRef.current?.previewColor(elKey, undefined);
  };
  const previewShotFilter = (sid: string, f: ShotFilter) => {
    const primary = !!compRef.current.shots?.some(
      (candidate) => candidate.id === sid,
    );
    void loadLutsFor([f], editorDocumentRef.current).then(() =>
      videoEngineRef.current?.previewColor(primary ? `clip_${sid}` : `hf-visual-${sid}`, f),
    );
  };
  const imageGradeTokenRef = useRef(0);
  const showImageGrade = (clipId: string, f: ShotFilter | null) => {
    const visual = supplementalVisualsRef.current.find((candidate) => candidate.clipId === clipId && candidate.kind === "image");
    const token = ++imageGradeTokenRef.current;
    if (!visual || !f || colorIsNeutral(f)) return;
    void loadLutsFor([f], editorDocumentRef.current)
      .then(() => gradedImageBlob({ ...visual, filter: f }))
      .then((blob) => {
        if (blob && token === imageGradeTokenRef.current) postPreview({ type: "hf:imageGraded", id: `hf-visual-${clipId}`, blob });
      });
  };
  const setImageFilter = (trackId: string, clipId: string, f: ShotFilter | null) => {
    const filter = normalizeColor(f);
    const result = commit({ op: "command", input: { command: { type: "clip.patch", trackId, clipId, patch: { filter } } } });
    if (!result.ok) toast.error(editorErrorMessage(result.error));
    else showImageGrade(clipId, filter);
  };
  const keepProjectLut = async (fileName: string, text: string): Promise<{ ref: string; label: string; size: number; file?: string } | { error: string }> => {
    let lut: LutData;
    try {
      lut = parseCube(text);
    } catch (error) {
      return { error: error instanceof Error ? error.message : "cube_unreadable" };
    }
    const stored = new File([text], fileName.toLowerCase().endsWith(".cube") ? fileName : `${fileName}.cube`, { type: "application/x-cube" });
    const sig = await durableFileSig(stored);
    const label = fileName.replace(/\.cube$/i, "") || "LUT";
    const projectFile = projectId ? await studioProviders().projectLuts.write(projectId, label, text) : null;
    if (!projectFile) return { error: "lut_not_kept" };
    const known = Object.values(editorDocumentRef.current.luts ?? {}).find((entry) => entry.locator.localSig === sig);
    if (known) {
      rememberLut(`lut:${known.id}`, lut);
      return { ref: `lut:${known.id}`, label: known.label, size: known.size, ...(known.file ? { file: known.file } : {}) };
    }
    const id = lutIdFor(label, new Set(Object.keys(editorDocumentRef.current.luts ?? {})));
    const outcome = commit({ op: "luts.add", input: { lut: { id, label, size: lut.size, ...(projectFile ? { file: projectFile } : {}), locator: { localSig: sig } } } });
    if (!outcome.ok) return { error: outcome.error.message };
    rememberLut(`lut:${id}`, lut);
    return { ref: `lut:${id}`, label, size: lut.size, ...(projectFile ? { file: projectFile } : {}) };
  };
  const addLutRef = useRef(keepProjectLut);
  addLutRef.current = keepProjectLut;
  const addProjectLut = async (file: File): Promise<string | null> => {
    const kept = await keepProjectLut(file.name, await file.text().catch(() => ""));
    if ("error" in kept) {
      toast.error(t("panels.color.lutUnreadable"));
      return null;
    }
    toast.success(t("panels.color.lutAdded", { name: kept.label }));
    return kept.ref;
  };
  const setShotSpeed = (sid: string, speed: number) => {
    const outcome = commit({ op: "agent.timeline", input: { tool: "set_video_speed", input: { shotIds: [sid], speed } } });
    if (!outcome.ok) toast.error(outcome.error.message);
  };
  const setShotAudio = (
    sid: string,
    patch: {
      volumeDb?: number;
      mute?: boolean;
      fadeInSec?: number;
      fadeOutSec?: number;
    },
    undo: CommitUndo = { coalesce: `shot-audio:${sid}` },
  ) => {
    if (compRef.current.shots?.some((candidate) => candidate.id === sid)) {
      commitNarrativePatches([{ clipId: sid, patch: { audio: patch } }], undo);
    } else {
      patchMediaVideoSettings(sid, { audio: patch }, undo);
    }
  };
  const setTimelineClipEnabled = (
    trackId: string,
    clipId: string,
    enabled: boolean,
  ) => {
    const result = commit({ op: "command", input: { command: { type: "clip.patch", trackId, clipId, patch: { enabled } } } });
    if (!result.ok) toast.error(editorErrorMessage(result.error));
  };
  const setMediaCanvasBox = (
    media: { kind: "media" | "narrative"; trackId: string; clipId: string; geometry: PictureCanvasGeometry; placement: ClipPlacement; keyFrame?: number | null },
    box: MediaCanvasBox,
  ) => {
    const placed = canvasBoxPlacement(media.geometry, media.placement, box);
    const keys = pictureClipLocation(editorDocumentRef.current, media.clipId)?.clip.keyframes?.placement;
    const patch = media.keyFrame != null && keys?.length
      ? { placementKeys: withPlacementKey(keys, { frame: media.keyFrame, box: placed.box, ...(placed.crop ? { crop: placed.crop } : {}) }) }
      : placed;
    const result = commit({ op: "command", input: { command: { type: "clip.patch", trackId: media.trackId, clipId: media.clipId, patch } } });
    if (!result.ok) toast.error(editorErrorMessage(result.error));
  };
  const previewMediaCanvasBox = (
    media: { kind: "media" | "narrative"; clipId: string; placement: ClipPlacement },
    box: MediaCanvasBox,
  ) => {
    const placed = { ...media.placement, box };
    postPreview(media.kind === "narrative" ? spinePlacementMessage(placed) : visualPlacementMessage(media.clipId, placed));
  };
  const videoTrackMuted = primaryNarrative.muted;
  const videoTrackHidden = primaryNarrative.hidden;
  const musicTrack =
    renderPlan.tracks.find(
      (track) => track.type === "audio" && track.role === "music",
    ) ?? renderPlan.tracks.find((track) => track.type === "audio");
  const audioTrackMuted = musicTrack?.muted ?? false;
  const selectedTimelineClipId =
    selectedAudioId ?? selectedVisualClipId ?? selectedId ?? selectedShotId;
  const selectedTimelineClip = selectedTimelineClipId
    ? renderPlan.tracks
        .flatMap((track) =>
          track.clips.map((entry) => ({ trackId: track.id, entry })),
        )
        .find((candidate) => candidate.entry.clipId === selectedTimelineClipId)
    : undefined;
  const canToggleSelectedClip =
    !!selectedTimelineClip &&
    selectedShotIds.size <= 1 &&
    selectedBlockIds.size <= 1;
  const canvasPreviewSec = scrubPreviewSec ?? tSec;
  type PlanClipEntry = (typeof renderPlan.tracks)[number]["clips"][number];
  const canvasSize = { width: comp.width, height: comp.height };
  const clipFrameAt = (clip: { startFrame: number }) => canvasPreviewSec * editorDocument.canvas.fps - clip.startFrame;
  const visualCanvasPlacement = (entry: PlanClipEntry, clip: MediaTimelineClip): ClipPlacement => {
    const visualState = supplementalVisuals.find(
      (visual) => visual.clipId === entry.clipId,
    );
    const state = visualState ? supplementalVisualStateAt(visualState, canvasPreviewSec) : null;
    if (state) return state.placement;
    const shown = placementAt(clip, clipFrameAt(clip));
    return { ...shown, box: shown.box ?? FULL_MEDIA_CANVAS_BOX };
  };
  const visualCanvasGeometry = (entry: PlanClipEntry, clip: MediaTimelineClip) =>
    pictureCanvasGeometry(entry.asset?.metadata.width, entry.asset?.metadata.height, canvasSize, visualCanvasPlacement(entry, clip));
  const narrativeCanvasPlacement = (entry: (typeof renderPlan.narrative)[number]): ClipPlacement => {
    const shown = placementAt(entry.clip, clipFrameAt(entry.clip));
    return { ...shown, box: shown.box ?? FULL_MEDIA_CANVAS_BOX };
  };
  const narrativeCanvasGeometry = (entry: (typeof renderPlan.narrative)[number]) =>
    pictureCanvasGeometry(entry.asset?.metadata.width, entry.asset?.metadata.height, canvasSize, narrativeCanvasPlacement(entry));
  const cropAndRadius = (placement: ClipPlacement): ClipPlacement => ({
    ...(placement.crop ? { crop: placement.crop } : {}),
    ...(placement.radius ? { radius: placement.radius } : {}),
  });
  const liveSelectedCanvasMedia = (() => {
    if (selectedVisualClipId) {
      for (const track of renderPlan.tracks) {
        if (
          track.type === "audio" ||
          track.id === renderPlan.primaryNarrativeTrackId ||
          track.hidden
        )
          continue;
        const entry = track.clips.find(
          (candidate) => candidate.clipId === selectedVisualClipId,
        );
        if (!entry || entry.clip.kind !== "media" || !entry.clip.enabled)
          continue;
        const shown = visualCanvasPlacement(entry, entry.clip);
        const geometry = pictureCanvasGeometry(entry.asset?.metadata.width, entry.asset?.metadata.height, canvasSize, shown);
        const box = pictureWindowBox(geometry);
        return {
          kind: "media" as const,
          assetKind: entry.asset?.kind,
          settingsShot:
            entry.asset?.kind === "video"
              ? mediaTimelineClipAsVideoShot(entry.clip)
              : null,
          clipId: entry.clipId,
          trackId: track.id,
          elementId: `hf-visual-${entry.clipId}`,
          box,
          geometry,
          placement: cropAndRadius(shown),
          keyFrame: entry.clip.keyframes?.placement?.length ? Math.round(Math.min(entry.clip.durationFrames, Math.max(0, clipFrameAt(entry.clip)))) : null,
          startSec: entry.startSec,
          endSec: entry.endSec,
        };
      }
    }
    if (
      selectedShotId &&
      selectedShotIds.size === 1 &&
      !primaryNarrative.hidden
    ) {
      const entry = renderPlan.narrative.find(
        (candidate) => candidate.clipId === selectedShotId,
      );
      if (entry?.clip.enabled) {
        const shown = narrativeCanvasPlacement(entry);
        const geometry = pictureCanvasGeometry(entry.asset?.metadata.width, entry.asset?.metadata.height, canvasSize, shown);
        return {
          kind: "narrative" as const,
          assetKind: "video" as const,
          settingsShot:
            comp.shots?.find((candidate) => candidate.id === entry.clipId) ??
            null,
          clipId: entry.clipId,
          trackId: entry.trackId,
          elementId: "vidEl",
          box: shown.box ?? FULL_MEDIA_CANVAS_BOX,
          geometry,
          placement: cropAndRadius(shown),
          keyFrame: entry.clip.keyframes?.placement?.length ? Math.round(Math.min(entry.clip.durationFrames, Math.max(0, clipFrameAt(entry.clip)))) : null,
          startSec: entry.startSec,
          endSec: entry.endSec,
        };
      }
    }
    return null;
  })();
  const displayedCanvasMediaRef = useRef(liveSelectedCanvasMedia);
  const bufferedCanvasMedia = resolveBufferedMediaSelection({
    live: liveSelectedCanvasMedia,
    displayed: displayedCanvasMediaRef.current,
    activeCanvas: { width: activeDims.w, height: activeDims.h },
    liveCanvas: { width: comp.width, height: comp.height },
  });
  if (bufferedCanvasMedia.settled)
    displayedCanvasMediaRef.current = liveSelectedCanvasMedia;
  const selectedCanvasMedia = bufferedCanvasMedia.selection;
  const canvasGeometrySettled = bufferedCanvasMedia.settled;

  const patchTrackFlags = (
    trackId: string,
    patch: { muted?: boolean; hidden?: boolean },
  ) => {
    const result = commit({ op: "command", input: { command: { type: "track.patch", trackId, patch } } });
    if (!result.ok) toast.error(editorErrorMessage(result.error));
  };

  const setBlockMedia = (bid: string, media: MediaRef) => {
    const block = compRef.current.blocks.find(
      (candidate) => candidate.id === bid,
    );
    if (block)
      patchOverlays([
        { clipId: bid, block: { slots: { ...block.slots, media } } },
      ], "step");
  };
  const pickFile = (accept: string): Promise<File | null> =>
    new Promise((res) => {
      const i = document.createElement("input");
      i.type = "file";
      i.accept = accept;
      i.onchange = () => res(i.files?.[0] ?? null);
      i.click();
    });
  const preparePickedLocalImage = async (file: File): Promise<string> => {
    const asset = await importLocalSource({ type: "browser", file });
    if (asset.kind !== "image")
      throw new Error("selected file is not an image");
    let dims: { width?: number; height?: number } = {};
    try {
      const bitmap = await createImageBitmap(file);
      dims = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
    } catch {
    }
    const entry = localAssetIndexEntry(asset, dims);
    const previous = localAssetIndexRef.current.find(
      (item) => item.assetId === entry.assetId,
    );
    changeLocalAssetIndex([
      { ...entry, createdAt: previous?.createdAt ?? entry.createdAt },
      ...localAssetIndexRef.current.filter((item) => item.assetId !== entry.assetId),
    ]);
    return localImageLocator(entry.contentSig);
  };
  const addFilesToProject = async (files: File[]) => {
    const added: ProjectFileAdded[] = [];
    const plain = files.filter((file) => !localAssetKindOf(file));
    if (plain.length) {
      const placed = await studioProviders().projectFolder.add(projectId, plain, "media");
      for (const path of placed?.added ?? []) added.push({ kind: "file", label: path.split("/").pop() ?? path, path });
    }
    for (const file of files) {
      if (!localAssetKindOf(file)) continue;
      const asset = await importLocalSource({ type: "browser", file });
      let dims: { width?: number; height?: number } = {};
      if (asset.kind === "image") {
        try {
          const bitmap = await createImageBitmap(file);
          dims = { width: bitmap.width, height: bitmap.height };
          bitmap.close();
        } catch {
        }
      }
      const entry = localAssetIndexEntry(asset, dims);
      const previous = localAssetIndexRef.current.find((item) => item.assetId === entry.assetId);
      changeLocalAssetIndex([
        { ...entry, createdAt: previous?.createdAt ?? entry.createdAt },
        ...localAssetIndexRef.current.filter((item) => item.assetId !== entry.assetId),
      ]);
      added.push({ assetId: entry.assetId, kind: asset.kind, label: asset.label, ...(asset.durationSec ? { durationSec: asset.durationSec } : {}) });
    }
    return added;
  };
  const addFilesToProjectRef = useRef(addFilesToProject);
  addFilesToProjectRef.current = addFilesToProject;
  const stableAddFilesToProject = useCallback((files: File[]) => addFilesToProjectRef.current(files), []);
  const patchCustomImg = (
    blockId: string,
    index: number,
    fn: (img: Element) => "remove" | void,
  ) =>
    (() => {
      const block = compRef.current.blocks.find(
        (candidate) => candidate.id === blockId,
      );
      if (!block || block.templateId !== "custom") return;
      const inner = String(
        (block.slots as { innerHtml?: unknown }).innerHtml ?? "",
      );
      try {
        const doc = new DOMParser().parseFromString(
          `<div id="__hfw">${inner}</div>`,
          "text/html",
        );
        const host = doc.getElementById("__hfw");
        const img = host?.querySelectorAll("img")[index];
        if (!host || !img) return;
        if (fn(img) === "remove") img.remove();
        patchOverlays([
          {
            clipId: blockId,
            block: { slots: { ...block.slots, innerHtml: host.innerHTML } },
          },
        ], "step");
      } catch {
        return;
      }
    })();
  const replaceCustomImg = async (blockId: string, index: number) => {
    const f = await pickFile("image/*");
    if (!f) return;
    setMediaBusyPhase(blockId, "upload");
    try {
      const url = await preparePickedLocalImage(f);
      patchCustomImg(blockId, index, (img) => {
        img.setAttribute("src", url);
        img.removeAttribute("srcset");
      });
      setMediaBusyPhase(blockId, "swap");
    } catch (e) {
      setMediaBusyPhase(blockId, null);
      console.warn("[studio] replace slot image failed", e);
      toast.error(t("panels.imageUploadFailedTry"));
    }
  };
  const replaceBlockMedia = async (bid: string) => {
    const b = compRef.current.blocks.find((x) => x.id === bid);
    const kind =
      (b?.slots.media as MediaRef | undefined)?.type === "video"
        ? "video"
        : "image";
    const f = await pickFile(kind === "image" ? "image/*" : "video/*");
    if (!f) return;
    setMediaBusyPhase(bid, "upload");
    try {
      const url =
        kind === "image"
          ? await preparePickedLocalImage(f)
          : await uploadVideoFile(f);
      setBlockMedia(bid, { type: kind, url });
      setMediaBusyPhase(bid, "swap");
      seekBlockSettled(bid);
    } catch (e) {
      setMediaBusyPhase(bid, null);
      console.warn("[studio] replace media failed", e);
      toast.error(
        kind === "image"
          ? t("panels.imageUploadFailedTry")
          : t("workbench.videoUploadFailed"),
      );
    }
  };


  const imageDims = (url: string): Promise<{ w: number; h: number } | null> =>
    new Promise((res) => {
      const im = new Image();
      im.onload = () =>
        res(
          im.naturalWidth > 0 && im.naturalHeight > 0
            ? { w: im.naturalWidth, h: im.naturalHeight }
            : null,
        );
      im.onerror = () => res(null);
      im.src = url;
    });
  const videoDims = (url: string): Promise<{ w: number; h: number } | null> =>
    new Promise((res) => {
      const v = document.createElement("video");
      v.preload = "metadata";
      v.muted = true;
      v.onloadedmetadata = () =>
        res(
          v.videoWidth > 0 && v.videoHeight > 0
            ? { w: v.videoWidth, h: v.videoHeight }
            : null,
        );
      v.onerror = () => res(null);
      v.src = url;
    });
  const mediaDims = (
    media: MediaRef,
  ): Promise<{ w: number; h: number } | null> =>
    Promise.race([
      media.type === "video"
        ? videoDims(media.url)
        : imageDims(imageThumb(media.url, "strip")),
      new Promise<null>((res) => setTimeout(() => res(null), 1500)),
    ]);
  const mediaBoxFor = (
    dims: { w: number; h: number } | null,
    center?: { x: number; y: number },
  ) => {
    let w = 0.72;
    let h = 0.4;
    if (dims) {
      const c = compRef.current;
      h = w * (dims.h / dims.w) * (c.width / c.height);
      if (h > 0.62) {
        w = (w * 0.62) / h;
        h = 0.62;
      }
      h = Math.max(0.06, h);
    }
    const cx = center?.x ?? 0.5;
    const cy = center?.y ?? 0.5;
    return fitEditableBoxIntoSafeArea(
      { x: cx - w / 2, y: cy - h / 2, w, h },
      compRef.current.width,
      compRef.current.height,
    );
  };
  const stageMediaOf = async (media: MediaRef & { sig?: string | null }): Promise<MediaRef | null> => {
    if (!media.url.startsWith("blob:")) return media;
    if (media.type === "video") return null;
    if (!media.sig) {
      toast.error(t("workbench.localAssetUnreachable"));
      return null;
    }
    return { type: 'image', url: localImageLocator(media.sig) };
  };
  const isLocalVideo = (media: MediaRef) => media.type === "video" && media.url.startsWith("blob:");
  const placeLocalVideo = async (media: PanelMediaAsset, atSec: number) => {
    const document = editorDocumentRef.current;
    const story = document.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId);
    if (!story?.clips.length) {
      await insertLibraryClipAt(media, atSec);
      return;
    }
    const startSec = Math.max(0, Math.round(atSec * 10) / 10);
    const durationSec = media.range ? media.range[1] - media.range[0] : (await videoDurationOf(media.url)) ?? 5;
    await insertLibraryClipAt(media, startSec, {
      target: brollTargetForRange(editorDocumentRef.current, startSec, startSec + durationSec),
      mode: "overwrite",
    });
  };
  const insertPanelMedia = async (
    mediaIn: MediaRef,
    label?: string,
    atSec?: number,
    knownDims?: { w: number; h: number },
    durationSec?: number,
  ) => {
    if (isLocalVideo(mediaIn)) {
      await placeLocalVideo({ ...mediaIn, ...(label ? { label } : {}), ...(knownDims ? { dims: knownDims } : {}) }, atSec ?? tRef.current);
      return;
    }
    const media = await stageMediaOf(mediaIn);
    if (!media) return;
    const startSec = Math.max(0, Math.round((atSec ?? tRef.current) * 10) / 10);
    const dur = durationSec && durationSec > 0 ? Math.round(durationSec * 100) / 100 : media.type === "video" ? 5 : 3;
    const dims = knownDims ?? (await mediaDims(media));
    const base = mediaBlock({
      startSec,
      durationSec: dur,
      box: mediaBoxFor(dims),
      trackIndex: freeTrack(compRef.current.blocks, startSec, dur),
      label:
        label ||
        (media.type === "video"
          ? t("chatGen.videoClip")
          : t("workbench.graphic")),
    });
    const b: Block = { ...base, slots: { media } };
    const inserted = commit({ op: "overlay.insert", input: { block: b } });
    if (!inserted.ok) {
      toast.error(editorErrorMessage(inserted.error));
      return;
    }
    setMediaBusyPhase(b.id, "swap");
    setSelectedShotId(null);
    setSelectedId(b.id);
    if (!playing)
      applyT(
        Math.max(0, startSec + Math.min(0.45, Math.max(0.01, dur - 0.06))),
      );
    toast.success(t("workbench.mediaInsertedDragReposition"));
  };
  const [dragAsset, setDragAsset] = useState<PanelDragAsset | null>(null);
  const [capMeasure, setCapMeasure] = useState<{
    w: number;
    h: number;
    scale: number;
  } | null>(null);
  const [capSubMeasure, setCapSubMeasure] = useState<{
    w: number;
    h: number;
    scale: number;
  } | null>(null);
  const [capSelPart, setCapSelPart] = useState<"main" | "sub">("main");
  const selCapId = (() => {
    const b = selectedId ? comp.blocks.find((x) => x.id === selectedId) : null;
    return b && isSentenceCaption(b) ? b.id : null;
  })();
  useEffect(() => {
    if (!selCapId) {
      setCapMeasure(null);
      setCapSubMeasure(null);
      return;
    }
    postPreview({ type: "hf:measure", id: selCapId });
    postPreview({ type: "hf:measure", id: selCapId, sub: true });
  }, [selCapId, bufs.active, comp.captionStyle, postPreview]);
  useEffect(() => {
    postPreview({ type: "hf:capEdit", id: null });
  }, [selCapId, playing, postPreview]);
  useEffect(() => {
    if (!selCapId) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest("[data-cap-keep]")) return;
      setSelectedIdRaw(null);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selCapId]);
  useEffect(() => {
    if (!selectedId || selCapId) return;
    const onDoc = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest("[data-block-selection-keep]")) return;
      setSelectedId(null);
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, [selectedId, selCapId, setSelectedId]);
  const handleAssetDrop = async (e: React.DragEvent) => {
    const a = dragAsset;
    setDragAsset(null);
    if (!a) return;
    if (a.type === "audio") {
      void audioOps.mountAudioFromUrl(a.url, a.label);
      return;
    }
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const tNow = tRef.current;
    if (a.type === "video" && isLocalVideo(a)) {
      await placeLocalVideo(a, tNow);
      return;
    }
    const hit = compRef.current.blocks
      .filter(
        (b) =>
          b.box &&
          blockKind(b) === "media" &&
          tNow >= b.startSec - 1e-3 &&
          tNow < b.startSec + b.durationSec + 1e-3,
      )
      .filter(
        (b) =>
          nx >= b.box!.x &&
          nx <= b.box!.x + b.box!.w &&
          ny >= b.box!.y &&
          ny <= b.box!.y + b.box!.h,
      )
      .sort((x, y) => y.trackIndex - x.trackIndex)[0];
    if (a.type === "element") {
      if (hit) {
        if (genLockToast(hit.id)) return;
        elementTargetRef.current = hit.id;
      }
      insertGeneratedElement(a.element, a.prompt);
      return;
    }
    if (hit) {
      if (genLockToast(hit.id)) return;
      const fillMedia = await stageMediaOf({ type: a.type, url: a.url, sig: a.sig });
      if (!fillMedia) return;
      setBlockMedia(hit.id, fillMedia);
      setMediaBusyPhase(hit.id, "swap");
      setSelectedShotId(null);
      setSelectedId(hit.id);
      toast.success(t("workbench.filledIntoElementCard"));
      return;
    }
    const startSec = Math.max(0, Math.round(tNow * 10) / 10);
    const dur = a.type === "video" ? 5 : 3;
    const dims = a.dims ?? (await mediaDims({ type: a.type, url: a.url }));
    const dropMedia = await stageMediaOf({ type: a.type, url: a.url, sig: a.sig });
    if (!dropMedia) return;
    const base = mediaBlock({
      startSec,
      durationSec: dur,
      box: mediaBoxFor(dims, { x: nx, y: ny }),
      trackIndex: freeTrack(compRef.current.blocks, startSec, dur),
      label: a.label,
    });
    const nb: Block = { ...base, slots: { media: dropMedia } };
    const inserted = commit({ op: "overlay.insert", input: { block: nb } });
    if (!inserted.ok) {
      toast.error(editorErrorMessage(inserted.error));
      return;
    }
    setMediaBusyPhase(nb.id, "swap");
    setSelectedShotId(null);
    setSelectedId(nb.id);
    toast.success(t("workbench.createdNewElementCard"));
  };
  const uploadIntoBlock = async (id: string) => {
    const f = await pickFile("image/*,video/*");
    if (!f) return;
    const kind = f.type.startsWith("video/") ? "video" : "image";
    setMediaBusyPhase(id, "upload");
    try {
      const url =
        kind === "image"
          ? await preparePickedLocalImage(f)
          : await uploadVideoFile(f);
      setBlockMedia(id, { type: kind, url });
      setMediaBusyPhase(id, "swap");
      setSelectedId(id);
      seekBlockSettled(id);
    } catch (e) {
      setMediaBusyPhase(id, null);
      console.warn("[studio] upload into block failed", e);
      toast.error(t("panels.uploadFailedTryAgain"));
    }
  };
  const seekBlockSettled = (id: string) => {
    const b = compRef.current.blocks.find((x) => x.id === id);
    if (!b || playingRef.current) return;
    applyT(
      Math.max(
        0,
        b.startSec +
          Math.min(
            Math.max(0.45, b.durationSec * 0.2),
            Math.max(0.01, b.durationSec - 0.06),
          ),
      ),
    );
  };
  const elementTargetRef = useRef<string | null>(null);
  const aiFillBlock = (id: string) => {
    elementTargetRef.current = id;
    openGeneration("element");
    toast.info(t("workbench.afterGeneratingClickInsert"));
  };
  const insertTemplateBlock = (
    templateId: string,
    kitProps?: Record<string, unknown>,
  ) => {
    const startSec = Math.max(0, Math.round(tRef.current * 10) / 10);
    let base = newBlock(templateId, { startSec });
    if (templateId.startsWith("kit:")) {
      base = {
        ...base,
        slots: {
          ...base.slots,
          props: kitProps ?? kitSampleProps(templateId.slice(4)),
        },
        box: { ...defaultKitElementBox(templateId) },
        durationSec: KIT_INSERT_DURATION,
      };
    }
    const b = {
      ...base,
      trackIndex: freeTrack(
        compRef.current.blocks,
        base.startSec,
        base.durationSec,
        base.trackIndex,
      ),
    };
    const inserted = commit({ op: "overlay.insert", input: { block: b } });
    if (!inserted.ok) {
      toast.error(editorErrorMessage(inserted.error));
      return;
    }
    setSelectedShotId(null);
    setSelectedId(b.id);
    if (!playing) applyT(Math.max(0, startSec + 0.01));
    toast.success(
      t("workbench.insertedLabel", { label: t(b.label ?? templateId) }),
    );
  };

  const insertDisplayText = (preset: DisplayTextPresetId = "clean", at?: { text: string; startSec: number; durationSec: number }) => {
    const startSec = Math.max(0, Math.round((at?.startSec ?? tRef.current) * 10) / 10);
    const durationSec = at ? Math.max(0.5, Math.round(at.durationSec * 100) / 100) : 3;
    const presetDefinition = displayTextPreset(preset);
    const block = titleBlock({
      text: at?.text.trim() || t("displayText.defaultText"),
      startSec,
      durationSec,
      preset,
      animation: presetDefinition.defaultAnimation,
      color: "#FFFFFF",
      accentColor: "#FFD24D",
      trackIndex: freeTrack(compRef.current.blocks, startSec, durationSec, 2),
    });
    block.box = { x: 0.1, y: 0.36, w: 0.8, h: 0.22 };
    const inserted = commit({ op: "overlay.insert", input: { block } });
    if (!inserted.ok) {
      toast.error(editorErrorMessage(inserted.error));
      return;
    }
    setSelectedShotId(null);
    setSelectedId(block.id);
    setFloatWin("text");
    setLibCollapsed(false);
    if (!playing) applyT(Math.max(0, startSec + 0.01));
  };

  const patchDisplayText = (patch: DisplayTextPatch) => {
    if (!selectedDisplayTextBlock) return;
    const slots = { ...selectedDisplayTextBlock.slots, ...patch };
    const edit = commit({ op: "overlay.patch", input: {
      updates: [{
        clipId: selectedDisplayTextBlock.id,
        block: {
          slots,
          ...(typeof patch.text === "string"
            ? { label: patch.text.trim() || t("displayText.defaultText") }
            : {}),
        },
      }],
    } });
    if (!edit.ok) {
      toast.error(editorErrorMessage(edit.error));
      return;
    }
  };
  const setEditingSkills = (ids: string[]) => {
    const edit = commit({ op: "command", input: { command: { type: "editingSkills.set", ids } } });
    if (!edit.ok) toast.error(editorErrorMessage(edit.error));
  };
  const chatDocCbsRef = useRef({ setEditingSkills });
  chatDocCbsRef.current = { setEditingSkills };
  const chatDocCbs = useMemo(() => ({
    setEditingSkills: (ids: string[]) => chatDocCbsRef.current.setEditingSkills(ids),
  }), []);
  const patchComponentValues = (id: string, next: Record<string, unknown>) => {
    const block = compRef.current.blocks.find((x) => x.id === id);
    if (!block || genIdsRef.current.has(id)) return;
    const slots = nextPropsSlots(block, next, compRef.current.look);
    const edit = commit({ op: "overlay.patch", input: { updates: [{ clipId: id, block: { slots } }] } }, { undo: fieldCoalesce(`props:${id}`, block.slots, slots) });
    if (!edit.ok) {
      toast.error(editorErrorMessage(edit.error));
      return;
    }
  };
  const patchInspectorBlock = (id: string, patch: { startSec?: number; durationSec?: number; block?: Record<string, unknown> }) => {
    if (genIdsRef.current.has(id)) return;
    const edit = commit({ op: "overlay.patch", input: {
      updates: [{ clipId: id, ...(patch.startSec !== undefined ? { startSec: patch.startSec } : {}), ...(patch.durationSec !== undefined ? { durationSec: patch.durationSec } : {}), ...(patch.block ? { block: patch.block } : {}) }],
    } });
    if (!edit.ok) {
      toast.error(editorErrorMessage(edit.error));
      return;
    }
  };

  const moveBlock = (id: string, startSec: number) => {
    if (genLockToast(id)) return;
    const edit = commit({ op: "overlay.patch", input: {
      updates: [
        { clipId: id, startSec: Math.max(0, Math.round(startSec * 100) / 100) },
      ],
    } });
    if (!edit.ok) toast.error(editorErrorMessage(edit.error));
  };
  const resizeBlock = (id: string, startSec: number, durationSec: number) => {
    if (genLockToast(id)) return;
    const edit = commit({ op: "overlay.patch", input: {
      updates: [
        {
          clipId: id,
          startSec: Math.max(0, Math.round(startSec * 100) / 100),
          durationSec: Math.max(0.3, Math.round(durationSec * 100) / 100),
        },
      ],
    } });
    if (!edit.ok) toast.error(editorErrorMessage(edit.error));
  };
  const resizeCaption = (id: string, edge: "left" | "right", atSec: number) => {
    const edit = commit({ op: "captions.resize", input: { clipId: id, edge, atSec } });
    if (!edit.ok) toast.error(editorErrorMessage(edit.error));
  };
  const ensureShots = (c: Composition): VideoShot[] => videoTrackShots(c);

  const [loudnessBusy, setLoudnessBusy] = useState(false);
  const setMixLoudness = async (on: boolean) => {
    const patch = async () => {
      if (!on) return { loudness: undefined };
      const measured = await measureMixLoudness();
      const gainDb = measured === null ? null : loudnessGainDb(measured, SCENE_TARGET_LUFS);
      return gainDb === null ? null : { loudness: { targetLufs: SCENE_TARGET_LUFS, gainDb } };
    };
    setLoudnessBusy(true);
    try {
      const next = await patch();
      if (!next) return;
      const result = commit({ op: "command", input: { command: { type: "processing.patch", patch: next } } });
      if (!result.ok) toast.error(editorErrorMessage(result.error));
    } catch (reason) {
      toast.error(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setLoudnessBusy(false);
    }
  };
  const audioOps = useAudioTracks({
    measureMixLoudness,
    projectId,
    comp,
    compRef,
    renderAudioTracks: renderComposition.audioTracks,
    visualMediaClips: supplementalVisuals,
    timelineDurationSec: renderPlan.durationSec,
    documentRef: editorDocumentRef,
    commit,
    videoFile,
    videoFileRef,
    videoSigRef,
    videoEngineRef,
    clipFilesRef,
    tRef,
    pickFile,
  });
  audioExportRef.current = audioOps.audioForExport;
  const [voiceSplitProgress, setVoiceSplitProgress] = useState<number | null>(null);
  const [voiceSplitStems, setVoiceSplitStems] = useState(false);
  const voiceSplitStopRef = useRef<AbortController | null>(null);
  const voiceSplitTarget = (shot: VideoShot | null): { sig: string; label: string; startSec: number; inSec: number; outSec?: number; speed?: number; volumeDb: number; fadeInSec: number; fadeOutSec: number; mute: () => void } | null => {
    const audioId = selectedAudioIdRef.current;
    const audio = audioId ? (compRef.current.audioTracks ?? []).find((candidate) => candidate.id === audioId) : undefined;
    if (audio) {
      if (!audio.sig) return null;
      const d = audioClipDefaults(audio);
      return { sig: audio.sig, label: audio.label ?? '', startSec: d.startSec, inSec: d.inSec, ...(Number.isFinite(d.outSec) ? { outSec: d.outSec } : {}), ...(d.speed !== 1 ? { speed: d.speed } : {}), volumeDb: d.volumeDb, fadeInSec: d.fadeInSec, fadeOutSec: d.fadeOutSec, mute: () => audioOps.patchClip(audio.id, { muted: true }) };
    }
    if (!shot) return null;
    const span = videoShotTimelineSpans(ensureShots(compRef.current), renderVideoPlacements).find((candidate) => candidate.clip.id === shot.id);
    const sig = shot.src ? shot.srcSig ?? null : videoSigRef.current;
    if (!span || !sig) return null;
    return { sig, label: '', startSec: span.editedStart, inSec: shot.srcStart, outSec: shot.srcEnd, volumeDb: shot.volumeDb ?? 0, fadeInSec: shot.audioFadeInSec ?? 0, fadeOutSec: shot.audioFadeOutSec ?? 0, mute: () => setShotAudio(shot.id, { mute: true }) };
  };
  const separateVoice = async (keep: 'voice' | 'background' | string[], shot: VideoShot | null) => {
    const providers = studioProviders();
    const target = voiceSplitTarget(shot);
    const stems = Array.isArray(keep);
    const failed = stems ? 'panels.separateStemsFailed' : 'panels.separateVoiceFailed';
    if (!(stems ? providers.separateStems : providers.separateVoice) || !projectId || !target || voiceSplitStopRef.current) return;
    const stop = new AbortController();
    voiceSplitStopRef.current = stop;
    setVoiceSplitStems(stems);
    setVoiceSplitProgress(0);
    try {
      const options = { onProgress: (fraction: number) => setVoiceSplitProgress(fraction), signal: stop.signal };
      const request = { sig: target.sig, projectId, label: target.label };
      const made = stems ? await providers.separateStems!({ ...request, keep }, options) : await providers.separateVoice!(request, options);
      if (stop.signal.aborted) return;
      if (made === 'no-sound') return void toast.info(t('panels.separateNoSound'));
      if (!made) return void toast.error(t(failed));
      const stem = 'url' in made ? made : made[keep as 'voice' | 'background'];
      const id = await audioOps.mountAudioFromUrl(stem.url, stem.name.replace(/\.wav$/i, ''), { sig: stem.sig, startSec: target.startSec });
      if (!id) return;
      audioOps.patchClip(id, { startSec: target.startSec, inSec: target.inSec, ...(target.outSec != null ? { outSec: target.outSec } : {}), ...(target.speed ? { speed: target.speed } : {}), volumeDb: target.volumeDb, fadeInSec: target.fadeInSec, fadeOutSec: target.fadeOutSec });
      target.mute();
      setSelectedAudioId(id);
    } catch {
      if (!stop.signal.aborted) toast.error(t(failed));
    } finally {
      if (voiceSplitStopRef.current === stop) voiceSplitStopRef.current = null;
      setVoiceSplitProgress(null);
    }
  };
  const [qualityRun, setQualityRun] = useState<{ shotId: string; action: VideoQualityAction; progress: number } | null>(null);
  const qualityStopRef = useRef<AbortController | null>(null);
  const qualitySource = (shot: VideoShot | null) => {
    const sig = shot ? (shot.src ? shot.srcSig ?? null : videoSigRef.current) : null;
    if (!shot || !sig) return null;
    const asset = Object.values(editorDocumentRef.current.assets).find((candidate) => candidate.locator.localSig === sig);
    const width = asset?.metadata?.width, height = asset?.metadata?.height;
    return { sig, label: asset?.label ?? '', shortSide: width && height ? Math.min(width, height) : null };
  };
  const improveShot = async (shot: VideoShot, action: VideoQualityAction) => {
    const improve = studioProviders().improveVideo;
    const source = qualitySource(shot);
    if (!improve || !projectId || !source || qualityStopRef.current) return;
    const stop = new AbortController();
    qualityStopRef.current = stop;
    setQualityRun({ shotId: shot.id, action, progress: 0 });
    try {
      const made = await improve.run({ sig: source.sig, projectId, label: source.label, from: shot.srcStart, to: shot.srcEnd, ...action }, { onProgress: (progress) => setQualityRun((run) => (run ? { ...run, progress } : run)), signal: stop.signal });
      if (stop.signal.aborted) return;
      if (!made) return void toast.error(t('panels.quality.failed'));
      const assetId = newLocalAssetId();
      const label = made.name.replace(/\.mp4$/i, '');
      const undo: CommitUndo = { coalesce: `quality:${shot.id}:${assetId}` };
      const outcome = commit([
        { op: 'agent.timeline', input: { tool: 'register_media', input: { assets: [{ id: assetId, kind: 'video', label, localSig: made.sig }] } } },
        { op: 'agent.timeline', input: { tool: 'swap_clip_media', input: { clipId: shot.id, assetId } } },
        { op: 'agent.timeline', input: { tool: 'set_clip_properties', input: { items: [{ clipId: shot.id, source: [0, made.durationSec] }] } } },
      ], { undo });
      if (!outcome.ok) return void toast.error(t('panels.quality.failed'));
      const entry = localFileAssetIndexEntry({ id: assetId, kind: 'video', label, localSig: made.sig }, Date.now());
      if (entry) registerLocalAsset(entry);
      if (!made.sound) setShotAudio(shot.id, { mute: true }, undo);
      toast.success(t('panels.quality.done'));
    } catch {
      if (!stop.signal.aborted) toast.error(t('panels.quality.failed'));
    } finally {
      if (qualityStopRef.current === stop) qualityStopRef.current = null;
      setQualityRun(null);
    }
  };
  const engineMaskKeysRef = useRef<Set<string>>(new Set());
  const engineMaskSigRef = useRef('');
  useEffect(() => {
    const eng = videoEngineRef.current;
    if (!eng) return;
    const masks = previewAudioMasks(editorDocument, comp);
    if ((window as unknown as { __hfMaskDebug?: boolean }).__hfMaskDebug) {
      console.info('[mask:doc]', {
        maskedClips: [...clipAudioMasks(editorDocument).keys()],
        narrationKeys: [...masks.keys()].map((k) => k.slice(0, 60)),
        shots: videoTrackShots(comp).map((shot) => `${shot.id}:${(shot.src ?? 'main').slice(0, 40)}`),
        visuals: supplementalVisuals.map((visual) => `${visual.clipId}:${visual.kind}:${visual.muted ? 'muted' : 'audible'}`),
        audioClips: (comp.audioTracks ?? []).map((clip) => clip.id),
      });
    }
    for (const key of engineMaskKeysRef.current) if (!masks.has(key)) eng.setAudioMasks(key, []);
    for (const [key, ranges] of masks) eng.setAudioMasks(key, ranges);
    engineMaskKeysRef.current = new Set(masks.keys());
    const clipSig = JSON.stringify([...clipAudioMasks(editorDocument)]);
    if (clipSig !== engineMaskSigRef.current) {
      engineMaskSigRef.current = clipSig;
      audioOps.resyncEngineClips();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorDocument, comp]);
  const openAudioTab = () => {
    setFloatWin(null);
    setLibTab("audio");
    setLibCollapsed(false);
  };
  useEffect(() => {
    if (
      selectedAudioId &&
      !(comp.audioTracks ?? []).some((c) => c.id === selectedAudioId)
    )
      setSelectedAudioId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comp.audioTracks]);
  useEffect(() => {
    if (!selectedVisualClipId) return;
    const exists = renderPlan.tracks.some(
      (track) =>
        track.type !== "audio" &&
        track.role !== "primaryNarrative" &&
        track.clips.some(
          (entry) =>
            entry.clipId === selectedVisualClipId && entry.clip.kind === "media",
        ),
    );
    if (!exists) setSelectedVisualClipId(null);
  }, [renderPlan, selectedVisualClipId]);
  const denoiseOps = useDenoise({
    comp,
    compRef,
    documentRef: editorDocumentRef,
    commit,
    videoFile,
    videoFileRef,
    videoSigRef,
    videoEngineRef,
    clipFilesRef,
  });
  denoiseExportRef.current = denoiseOps.denoiseForExport;



  const currentTranscripts = () => transcriptInputsFor(editorDocumentRef.current, asrRef.current, clipAsrRef.current);
  const commitNarrationRanges = (ranges: { fromSec: number; toSec: number }[]) =>
    commit({ op: "narration.removeRanges", input: { ranges, ...currentTranscripts() } });
  const commitNarrationClipRemoval = (clipIds: readonly string[]) =>
    commit({ op: "narration.removeClips", input: { clipIds, ...currentTranscripts() } });

  const splitAtPlayhead = () => {
    const c = compRef.current;
    const audId = selectedAudioIdRef.current;
    if (audId) {
      const clip = (c.audioTracks ?? []).find((x) => x.id === audId);
      if (!clip) return;
      const split = audioOps.splitClip(audId, tRef.current, true);
      if (!split.ok)
        toast.error(split.error ?? t("workbench.movePlayheadToSplitAudio"));
      return;
    }

    const selectedIds = selectedVisualClipIdRef.current
      ? [selectedVisualClipIdRef.current]
      : selectedBlockIdsRef.current.size
        ? [...selectedBlockIdsRef.current]
        : [...selectedShotIdsRef.current];
    if (!selectedIds.length) return;

    const current = editorDocumentRef.current;
    const atFrame = Math.round(tRef.current * current.canvas.fps);
    const primarySelected = selectedIds.some((clipId) =>
      current.timeline.tracks
        .find((track) => track.id === current.semantics.primaryNarrativeTrackId)
        ?.clips.some((clip) => clip.id === clipId),
    );

    let next = current;
    let splitCount = 0;
    const splitOps: DocumentOp[] = [];
    for (const clipId of selectedIds) {
      const track = next.timeline.tracks.find((candidate) =>
        candidate.clips.some(
          (clip) =>
            clip.id === clipId &&
            atFrame > clip.startFrame &&
            atFrame < clip.startFrame + clip.durationFrames,
        ),
      );
      if (!track) continue;
      const command = { type: "clip.split" as const, trackId: track.id, clipId, atFrame, includeLinked: true };
      const split = applyEditorCommand(next, command);
      if (!split.ok) {
        toast.error(editorErrorMessage(split.error));
        return;
      }
      next = split.document;
      splitOps.push({ op: "command", input: { command } });
      splitCount += 1;
    }
    if (!splitCount) {
      toast.error(t("workbench.movePlayheadToSplitSelection"));
      return;
    }
    const landed = commit(splitOps);
    if (!landed.ok) toast.error(editorErrorMessage(landed.error));
  };
  const trimAtPlayhead = (
    side: "left" | "right",
  ): { ok: boolean; error?: string } => {
    const c = compRef.current;
    const audId = selectedAudioIdRef.current;
    if (audId) {
      const clip = (c.audioTracks ?? []).find((x) => x.id === audId);
      if (!clip)
        return { ok: false, error: tEnglish("workbench.movePlayheadToTrimAudio") };
      const w = audioClipWindow(clip, totalDuration(c));
      if (tRef.current <= w.start + 0.05 || tRef.current >= w.end - 0.05) {
        toast.error(t("workbench.movePlayheadToTrimAudio"));
        return { ok: false, error: tEnglish("workbench.movePlayheadToTrimAudio") };
      }
      const edit = audioOps.patchClip(
        audId,
        audioTrimPatch(clip, side, tRef.current),
        true,
      );
      if (!edit.ok) {
        toast.error(edit.error ?? t("workbench.movePlayheadToTrimAudio"));
        return { ok: false, error: edit.error };
      }
      return { ok: true };
    }
    if (!primaryNarrativeClips(editorDocumentRef.current).length)
      return { ok: false, error: tEnglish("workbench.noVideoYet") };
    const range = narrativeTrimRangeAtTimelineSecond(
      editorDocumentRef.current,
      tRef.current,
      side,
    );
    if (!range) {
      toast.error(t("workbench.movePlayheadToTrim"));
      return { ok: false, error: tEnglish("workbench.movePlayheadToTrim") };
    }
    const edit = commitNarrationRanges([range]);
    if (!edit.ok) {
      toast.error(editorErrorMessage(edit.error));
      return { ok: false, error: editorErrorMessage(edit.error) };
    }
    setSelectedShotId(null);
    applyT(range.fromSec);
    return { ok: true };
  };
  const deleteShot = (sid: string): { ok: boolean; error?: string } => {
    const clips = primaryNarrativeClips(editorDocumentRef.current);
    const range = narrativeClipTimelineRange(editorDocumentRef.current, sid);
    if (!range) {
      toast.error(t("workbench.shotNotFound"));
      return { ok: false, error: tEnglish("workbench.shotNotFound") };
    }
    if (clips.length > 1) {
      const edit = commitNarrationRanges([range]);
      if (!edit.ok) {
        toast.error(editorErrorMessage(edit.error));
        return { ok: false, error: editorErrorMessage(edit.error) };
      }
    } else {
      const edit = commitNarrationClipRemoval([sid]);
      if (!edit.ok) {
        toast.error(editorErrorMessage(edit.error));
        return { ok: false, error: editorErrorMessage(edit.error) };
      }
    }
    setSelectedShotId(null);
    applyT(range.fromSec);
    return { ok: true };
  };
  const deleteShots = (ids: Set<string>) => {
    const clips = primaryNarrativeClips(editorDocumentRef.current);
    const targets = clips
      .filter((clip) => ids.has(clip.id))
      .map((clip) => ({
        clip,
        range: narrativeClipTimelineRange(editorDocumentRef.current, clip.id)!,
      }))
      .sort((a, b) => b.range.fromSec - a.range.fromSec);
    if (targets.length === 0) return;
    if (targets.length === 1) return deleteShot(targets[0]!.clip.id);
    if (targets.length === clips.length) {
      const edit = commitNarrationClipRemoval(
        targets.map((target) => target.clip.id),
      );
      if (!edit.ok) {
        toast.error(editorErrorMessage(edit.error));
        return;
      }
      setSelectedShotId(null);
      applyT(0);
      toast.success(t("workbench.deletedNScenes", { n: targets.length }));
      return;
    }
    const removedRanges = targets.map((target) => target.range);
    const firstStart = Math.min(...removedRanges.map((range) => range.fromSec));
    const edit = commitNarrationRanges(removedRanges);
    if (!edit.ok) {
      toast.error(editorErrorMessage(edit.error));
      return;
    }
    setSelectedShotId(null);
    applyT(Number.isFinite(firstStart) ? firstStart : 0);
    toast.success(t("workbench.deletedNScenes", { n: targets.length }));
  };
  const deleteAssetSource = (src: string | null, sig?: string | null): boolean => {
    if (
      sig &&
      projectOutputs.outputsRef.current.inactive.some((output) => {
        if (output.videoSig === sig) return true;
        const assetIds = new Set(
          Object.values(output.document.assets)
            .filter((asset) => asset.locator.localSig === sig)
            .map((asset) => asset.id),
        );
        return assetIds.size > 0 && output.document.timeline.tracks.some((track) =>
          track.clips.some((clip) => 'assetId' in clip && typeof clip.assetId === 'string' && assetIds.has(clip.assetId)),
        );
      })
    ) {
      toast.error(t("panels.assetUsedByOtherOutput"));
      return false;
    }
    const isMain = src == null;
    const shots = ensureShots(compRef.current);
    const spans = clipSpans(shots)
      .filter((sp) => (isMain ? !sp.clip.src : sp.clip.src === src))
      .sort((a, b) => b.editedStart - a.editedStart);
    if (spans.length === 0 && !isMain) return true;
    const removedClipIds = new Set(spans.map((span) => span.clip.id));
    const primaryTrack = editorDocumentRef.current.timeline.tracks.find(
      (track) =>
        track.id ===
        editorDocumentRef.current.semantics.primaryNarrativeTrackId,
    );
    const deletedAssetIds = new Set(
      (primaryTrack?.clips ?? []).flatMap((clip) =>
        clip.kind === "narrative" && removedClipIds.has(clip.id)
          ? [clip.assetId]
          : [],
      ),
    );
    if (isMain && firstNarrativeAssetId(editorDocumentRef.current)) {
      deletedAssetIds.add(
        firstNarrativeAssetId(editorDocumentRef.current)!,
      );
    }
    const firstStart = spans.length ? spans[spans.length - 1]!.editedStart : 0;
    const removal: DocumentOp = spans.length === shots.length
      ? { op: "narration.removeClips", input: { clipIds: spans.map((span) => span.clip.id), ...currentTranscripts() } }
      : { op: "narration.removeRanges", input: {
          ranges: spans.map((span) => ({ fromSec: span.editedStart, toSec: span.editedEnd })),
          ...currentTranscripts(),
        } };
    const edit = commit([removal, { op: "assets.prune", input: { assetIds: [...deletedAssetIds] } }]);
    if (!edit.ok) {
      toast.error(editorErrorMessage(edit.error));
      return false;
    }
    if (isMain) {
      setVideoFile(null);
      videoSigRef.current = null;
      asrRef.current = null;
      setAsrSentences(null);
      visualRef.current = null;
      setVisual(null);
    }
    setSelectedShotId(null);
    setSelectedShotIds(new Set());
    applyT(Math.max(0, firstStart));
    return true;
  };
  const followedSwapsRef = useRef(new Set<string>());
  const followingSwapsRef = useRef(false);
  const followReplacedMedia = async (swaps: ReadonlyArray<{ from: string; to: string }>) => {
    if (followingSwapsRef.current) return;
    followingSwapsRef.current = true;
    let moved = 0;
    let kept = 0;
    try {
      const output = projectOutputs.outputsRef.current.active.id;
      for (const swap of swaps) {
        const key = `${output}:${swap.from}:${swap.to}`;
        if (followedSwapsRef.current.has(key)) continue;
        const clipIds = editorDocumentRef.current.timeline.tracks.flatMap((track) => track.clips).filter((clip) => "assetId" in clip && clip.assetId === swap.from).map((clip) => clip.id);
        const known = () => !!editorDocumentRef.current.assets[swap.to] || localAssetIndexRef.current.some((entry) => entry.assetId === swap.to);
        for (let tries = 0; clipIds.length && tries < 20 && !known(); tries++) await new Promise((resolve) => setTimeout(resolve, 100));
        if (clipIds.length && !known()) continue;
        followedSwapsRef.current.add(key);
        for (const clipId of clipIds) {
          const swapped = await runToolRef.current("swap_clip_media", { clipId, assetId: swap.to });
          if (swapped.ok) moved += 1;
          else kept += 1;
        }
      }
    } finally {
      followingSwapsRef.current = false;
    }
    if (moved) toast.success(t("workbench.clipsFollowedNewFile", { n: moved }));
    if (kept) toast.warn(t("workbench.clipsKeptOldFile", { n: kept }));
  };
  const srcLive = (src: string) => {
    return sourceRuntimeIsLive(src, {
      runtimeFileUrls: clipFilesRef.current,
    });
  };
  const reconnectSource = async (src: string | null, sig?: string | null) => {
    const indexedKind = sig
      ? localAssetIndexRef.current.find((entry) => entry.contentSig === sig)?.kind
      : undefined;
    const indexed = sig
      ? localAssetIndexRef.current.find((entry) => entry.contentSig === sig)
      : undefined;
    let f = sig ? (indexed ? await resolveAssetBytes(indexed, { projectId }) : await loadLocalVideo(sig)) : null;
    if (!f) {
      f = await pickFile(indexedKind === "image" ? "image/*" : "video/*");
      if (!f) return;
      if (sig && fileSig(f) !== sig) {
        toast.error(t("workbench.checksumMismatch"));
        return;
      }
    }
    if (src == null) {
      void pickVideoFile(f, {
        ...(sig ? { asSig: sig } : {}),
        reconnect: true,
      });
      return;
    }
    const sg = sig ?? fileSig(f);
    await reconnectIndexedSource(
      src,
      f,
      sg,
      indexedKind === "image" ? "image" : "video",
    );
  };
  const deleteBlocks = (ids: Set<string>) => {
    const targets = compRef.current.blocks.filter(
      (b) =>
        ids.has(b.id) && !isSentenceCaption(b) && !genIdsRef.current.has(b.id),
    );
    if (targets.length === 0) return;
    if (targets.length === 1) return removeBlock(targets[0]!.id);
    const kill = new Set(targets.map((b) => b.id));
    for (const b of targets) postPreview({ type: "hf:remove", id: b.id });
    const edit = commit({ op: "overlay.remove", input: { clipIds: [...kill] } });
    if (!edit.ok) {
      toast.error(editorErrorMessage(edit.error));
      return;
    }
    setSelectedIdRaw(null);
    setSelectedBlockIds(new Set());
    toast.success(t("workbench.deletedNElements", { n: targets.length }));
  };
  const deleteVisualClip = (clipId: string) => {
    const track = editorDocumentRef.current.timeline.tracks.find(
      (candidate) =>
        candidate.type !== "audio" &&
        candidate.id !==
          editorDocumentRef.current.semantics.primaryNarrativeTrackId &&
        candidate.clips.some((clip) => clip.id === clipId),
    );
    if (!track) return;
    const removed = commit([
      { op: "command", input: { command: { type: "clips.remove", trackId: track.id, clipIds: [clipId], includeLinked: true } } },
      { op: "command", input: { command: { type: "captions.relay" } } },
    ]);
    if (!removed.ok) {
      toast.error(editorErrorMessage(removed.error));
      return;
    }
    setSelectedVisualClipId(null);
  };
  const selectedLayoutClip = selectedVisualClipId
    ? editorDocument.timeline.tracks
        .flatMap((track) => track.id === editorDocument.semantics.primaryNarrativeTrackId ? [] : track.clips)
        .find((clip): clip is MediaTimelineClip => clip.id === selectedVisualClipId && clip.kind === "media") ?? null
    : null;
  const selectedShot =
    selectedCanvasMedia?.assetKind === "video"
      ? selectedCanvasMedia.settingsShot
      : null;
  const selectedShotClip = selectedShot
    ? editorDocument.timeline.tracks
        .flatMap((track) => track.clips)
        .find((clip) => clip.id === selectedShot.id && (clip.kind === "narrative" || clip.kind === "media")) ?? null
    : null;
  const selectedImageClip = (() => {
    if (!selectedVisualClipId) return null;
    for (const track of editorDocument.timeline.tracks) {
      const clip = track.clips.find((candidate) => candidate.id === selectedVisualClipId);
      if (clip?.kind === "media" && editorDocument.assets[clip.assetId]?.kind === "image") return { trackId: track.id, clip };
    }
    return null;
  })();
  const effectFrame = Math.round(canvasPreviewSec * editorDocument.canvas.fps);
  const effectTargetList = effectTargets(editorDocument, effectSelection, effectFrame);
  const applyEffectUpdates = (updates: readonly EffectUpdate[]) => {
    if (!updates.length) return;
    const primaryId = editorDocumentRef.current.semantics.primaryNarrativeTrackId;
    const spine = updates.filter((update) => update.target.trackId === primaryId);
    const ops: DocumentOp[] = spine.length
      ? [{ op: "narrative.patch", input: { updates: spine.map((update) => ({ clipId: update.target.clipId, patch: { filter: update.next && !colorIsNeutral(update.next) ? update.next : null } })) } }]
      : [];
    for (const { target, next } of updates) {
      if (target.trackId === primaryId) continue;
      if (target.kind === "video") ops.push({ op: "media.videoSettings", input: { trackId: target.trackId, clipId: target.clipId, patch: { filter: next && !colorIsNeutral(next) ? next : null } } });
      else ops.push({ op: "command", input: { command: { type: "clip.patch", trackId: target.trackId, clipId: target.clipId, patch: { filter: normalizeColor(next) } } } });
    }
    const result = commit(ops);
    if (!result.ok) toast.error(editorErrorMessage(result.error));
    for (const { target, next } of updates) {
      if (target.kind === "image") {
        if (result.ok) showImageGrade(target.clipId, normalizeColor(next));
        continue;
      }
      const elKey = target.trackId === primaryId ? `clip_${target.clipId}` : `hf-visual-${target.clipId}`;
      void loadLutsFor([next], editorDocumentRef.current).then(() => videoEngineRef.current?.previewColor(elKey, undefined));
    }
  };
  const previewEffectUpdates = (updates: readonly EffectUpdate[]) => {
    for (const { target, next } of updates) {
      if (!next) continue;
      if (target.kind === "image") showImageGrade(target.clipId, next);
      else previewShotFilter(target.clipId, next);
    }
  };
  const effectRegionEditor = (() => {
    if (!effectEdit || !effectsListOpen || playing || scrubHideSel) return null;
    const at = effectFrame;
    const target = effectTargetList.find((candidate) => at >= candidate.startFrame && at < candidate.endFrame && candidate.filter?.effects?.some((effect) => effect.id === effectEdit && effect.regions?.length));
    const regions = target?.filter?.effects?.find((effect) => effect.id === effectEdit)?.regions;
    if (!target || !regions?.length) return null;
    const geometry = (() => {
      const primaryId = editorDocument.semantics.primaryNarrativeTrackId;
      if (target.trackId === primaryId) {
        if (primaryNarrative.hidden) return null;
        const entry = renderPlan.narrative.find((candidate) => candidate.clipId === target.clipId);
        return entry?.clip.enabled ? narrativeCanvasGeometry(entry) : null;
      }
      const track = renderPlan.tracks.find((candidate) => candidate.id === target.trackId);
      const entry = track && !track.hidden ? track.clips.find((candidate) => candidate.clipId === target.clipId) : undefined;
      return entry && entry.clip.kind === "media" && entry.clip.enabled ? visualCanvasGeometry(entry, entry.clip) : null;
    })();
    if (!geometry) return null;
    const id = effectEdit;
    const toRegion = (box: MediaCanvasBox, keepSize: boolean): PictureEffectRegion | undefined => {
      const raw = canvasBoxPictureRegion(geometry, box);
      if (!keepSize) {
        const x = Math.max(0, raw.x);
        const y = Math.max(0, raw.y);
        return normalizePictureEffectRegion({ x, y, w: Math.min(1, raw.x + raw.w) - x, h: Math.min(1, raw.y + raw.h) - y });
      }
      const w = Math.min(1, raw.w);
      const h = Math.min(1, raw.h);
      return normalizePictureEffectRegion({ x: Math.min(1 - w, Math.max(0, raw.x)), y: Math.min(1 - h, Math.max(0, raw.y)), w, h });
    };
    const current = Math.min(effectArea, regions.length - 1);
    const boxes = regions.map((region) => pictureRegionCanvasBox(geometry, region));
    const withArea = (next: PictureEffectRegion) => regions.map((region, index) => (index === current ? next : region));
    const drag = (keepSize: boolean) => ({
      box: boxes[current]!,
      onLive: (box: MediaCanvasBox) => {
        const next = toRegion(box, keepSize);
        if (next) previewEffectUpdates(patchEffectOn(effectTargetList, id, { regions: withArea(next) }));
      },
      onCommit: (box: MediaCanvasBox) => {
        const next = toRegion(box, keepSize);
        if (next) applyEffectUpdates(patchEffectOn(effectTargetList, id, { regions: withArea(next) }));
      },
    });
    const remove = () => {
      const rest = regions.filter((_, index) => index !== current);
      applyEffectUpdates(patchEffectOn(effectTargetList, id, { regions: rest.length ? rest : null }));
      if (rest.length) setEffectArea(Math.min(current, rest.length - 1));
      else setEffectEdit(null);
    };
    return { boxes, current, drag, remove, choose: setEffectArea };
  })();

  const undoLast = () => {
    if (genIdsRef.current.size) {
      toast.error(t("workbench.elementGeneratingUndoAfter"));
      return;
    }
    const stack = undoStackRef.current;
    while (
      stack.length &&
      stack[stack.length - 1] === editorDocumentRef.current
    )
      stack.pop();
    const prev = stack.pop();
    if (!prev) {
      toast.info(t("workbench.nothingUndo"));
      return;
    }
    redoStackRef.current.push(editorDocumentRef.current);
    committer.replace(prev, { origin: "restore" });
    activateOutputDocumentRef.current(prev, compRef.current);
    setSelectedId(null);
    setSelectedShotId(null);
    setSelectedVisualClipId(null);
    toast.success(
      t("workbench.undone") +
        (stack.length
          ? t("workbench.nMoreUndoSteps", { n: stack.length })
          : ""),
    );
  };
  const redoLast = () => {
    if (genIdsRef.current.size) {
      toast.error(t("workbench.elementGeneratingRedoAfter"));
      return;
    }
    const next = redoStackRef.current.pop();
    if (!next) {
      toast.info(t("workbench.nothingRedo"));
      return;
    }
    undoStackRef.current.push(editorDocumentRef.current);
    if (undoStackRef.current.length > UNDO_CAP) undoStackRef.current.shift();
    committer.replace(next, { origin: "restore" });
    activateOutputDocumentRef.current(next, compRef.current);
    setSelectedId(null);
    setSelectedShotId(null);
    setSelectedVisualClipId(null);
    toast.success(
      t("workbench.redone") +
        (redoStackRef.current.length
          ? t("workbench.nMoreRedoSteps", { n: redoStackRef.current.length })
          : ""),
    );
  };
  const deleteSelection = (): boolean => {
    if (effectRegionEditor) {
      effectRegionEditor.remove();
      return true;
    }
    if (removeSelectedTransition()) return true;
    const audioId = selectedAudioIdRef.current;
    if (audioId) {
      audioOps.removeClip(audioId);
      setSelectedAudioId(null);
      return true;
    }
    const visualClipId = selectedVisualClipIdRef.current;
    if (visualClipId) {
      deleteVisualClip(visualClipId);
      return true;
    }
    const blockIds = selectedBlockIdsRef.current;
    const blockId = selectedIdRef.current;
    if (blockIds.size > 1 || (!blockId && blockIds.size)) {
      deleteBlocks(blockIds);
      return true;
    }
    if (blockId) {
      removeBlock(blockId);
      return true;
    }
    const shotIds = selectedShotIdsRef.current;
    if (shotIds.size) {
      deleteShots(shotIds);
      return true;
    }
    return false;
  };
  const formatRangeStamp = (sec: number) => {
    const clamped = Math.max(0, sec);
    const mins = Math.floor(clamped / 60);
    const rem = clamped - mins * 60;
    return `${mins}:${rem < 10 ? "0" : ""}${rem.toFixed(1)}`;
  };
  const findClipForContext = (target: TimelineClipContextTarget | null) => {
    if (!target || target.kind === "transition") return null;
    const tracks = editorDocumentRef.current.timeline.tracks;
    if (target.trackId) {
      const track = tracks.find((candidate) => candidate.id === target.trackId);
      const clip = track?.clips.find((candidate) => candidate.id === target.id);
      if (track && clip) return { track, clip };
    }
    for (const track of tracks) {
      const clip = track.clips.find((candidate) => candidate.id === target.id);
      if (clip) return { track, clip };
    }
    return null;
  };
  const clipMenuInfo = (() => {
    if (!clipContextMenu) return null;
    if (clipContextMenu.kind === "transition") {
      return {
        enabled: true,
        muted: false,
        canDuplicate: false,
        canSplit: false,
        canToggleEnabled: false,
        canToggleMute: false,
        canEffects: false,
        canSettings: false,
        canExport: hasContent && !exporting && clipContextMenu.endSec - clipContextMenu.startSec > 0.04,
      };
    }
    const tracks = editorDocument.timeline.tracks;
    let foundTrack = clipContextMenu.trackId
      ? tracks.find((candidate) => candidate.id === clipContextMenu.trackId)
      : undefined;
    let foundClip = foundTrack?.clips.find((candidate) => candidate.id === clipContextMenu.id);
    if (!foundClip) {
      for (const track of tracks) {
        const clip = track.clips.find((candidate) => candidate.id === clipContextMenu.id);
        if (clip) {
          foundTrack = track;
          foundClip = clip;
          break;
        }
      }
    }
    if (!foundTrack || !foundClip) return null;
    const locked = foundTrack.locked || genIdsRef.current.has(foundClip.id);
    const isVideoMedia = foundClip.kind === "media" && editorDocument.assets[foundClip.assetId]?.kind === "video";
    const muted =
      foundClip.kind === "audio"
        ? !!foundClip.properties.muted
        : foundClip.kind === "narrative"
          ? !!foundClip.properties.audioMuted
          : foundClip.kind === "media" && isVideoMedia
            ? !!foundClip.video?.audioMuted
            : false;
    return {
      enabled: foundClip.enabled,
      muted,
      canDuplicate:
        !locked &&
        (foundClip.kind === "narrative" ||
          foundClip.kind === "media" ||
          foundClip.kind === "graphic" ||
          foundClip.kind === "audio" ||
          (foundClip.kind === "caption" && !foundClip.managed)),
      canSplit:
        !locked &&
        foundClip.kind !== "caption" &&
        clipContextMenu.endSec - clipContextMenu.startSec > 0.16,
      canToggleEnabled: !locked,
      canToggleMute: !locked && (foundClip.kind === "audio" || foundClip.kind === "narrative" || isVideoMedia),
      canEffects: foundClip.kind === "narrative" || foundClip.kind === "media",
      canSettings:
        foundClip.kind === "narrative" ||
        foundClip.kind === "media" ||
        (foundClip.kind === "graphic" && foundClip.block.templateId === "media"),
      canExport: hasContent && !exporting && clipContextMenu.endSec - clipContextMenu.startSec > 0.04,
    };
  })();
  const nonOverlappingStartFrame = (
    clips: ReadonlyArray<{ startFrame: number; durationFrames: number }>,
    preferredStart: number,
    durationFrames: number,
  ) => {
    const preferredEnd = preferredStart + durationFrames;
    const overlaps = clips.some(
      (candidate) => candidate.startFrame < preferredEnd && candidate.startFrame + candidate.durationFrames > preferredStart,
    );
    if (!overlaps) return preferredStart;
    return clips.reduce((maxEnd, candidate) => Math.max(maxEnd, candidate.startFrame + candidate.durationFrames), 0);
  };
  const duplicateContextClip = (target: TimelineClipContextTarget) => {
    const found = findClipForContext(target);
    if (!found) return;
    const { track, clip } = found;
    const newClipId = `${clip.kind === "graphic" ? "blk" : clip.kind === "audio" ? "aud" : "clip"}_${shotId()}`;
    if (clip.kind === "graphic" || clip.kind === "caption") {
      const startFrame = nonOverlappingStartFrame(track.clips, clip.startFrame + clip.durationFrames, clip.durationFrames);
      const res = commit({
        op: "command",
        input: { command: { type: "overlay.duplicate", clipId: clip.id, newClipId, startFrame, toTrackId: track.id } },
      });
      if (!res.ok) {
        toast.error(editorErrorMessage(res.error));
        return;
      }
      setSelectedId(newClipId);
      setSelectedShotId(null);
      setSelectedVisualClipId(null);
      toast.success(t("workbench.clipMenuDuplicated"));
      return;
    }
    if (clip.kind === "audio") {
      const startFrame = nonOverlappingStartFrame(track.clips, clip.startFrame + clip.durationFrames, clip.durationFrames);
      const { linkGroupId: _omitLink, ...rest } = clip;
      const res = commit({
        op: "command",
        input: {
          command: {
            type: "audio.insert",
            trackId: track.id,
            clip: { ...rest, id: newClipId, startFrame, anchor: { ...clip.anchor }, properties: { ...clip.properties } },
          },
        },
      });
      if (!res.ok) {
        toast.error(editorErrorMessage(res.error));
        return;
      }
      setSelectedAudioId(newClipId);
      toast.success(t("workbench.clipMenuDuplicated"));
      return;
    }
    if (clip.kind === "narrative") {
      const { startFrame: _omitStart, linkGroupId: _omitLink, ...rest } = clip;
      const res = commit({
        op: "command",
        input: {
          command: {
            type: "clips.insert",
            trackId: track.id,
            atFrame: clip.startFrame + clip.durationFrames,
            mode: "ripple",
            clips: [{ ...rest, id: newClipId, offsetFrames: 0, properties: { ...clip.properties } }],
          },
        },
      });
      if (!res.ok) {
        toast.error(editorErrorMessage(res.error));
        return;
      }
      selectShot(newClipId);
      toast.success(t("workbench.clipMenuDuplicated"));
      return;
    }
    if (clip.kind === "media") {
      const atFrame = nonOverlappingStartFrame(track.clips, clip.startFrame + clip.durationFrames, clip.durationFrames);
      const { startFrame: _omitStart, linkGroupId: _omitLink, ...rest } = clip;
      const res = commit({
        op: "command",
        input: {
          command: {
            type: "clips.insert",
            trackId: track.id,
            atFrame,
            mode: "overwrite",
            clips: [{ ...rest, id: newClipId, offsetFrames: 0 }],
          },
        },
      });
      if (!res.ok) {
        toast.error(editorErrorMessage(res.error));
        return;
      }
      selectVisualClip(newClipId);
      toast.success(t("workbench.clipMenuDuplicated"));
    }
  };
  const splitContextClip = (target: TimelineClipContextTarget) => {
    const found = findClipForContext(target);
    if (!found) return;
    const { track, clip } = found;
    const fps = editorDocumentRef.current.canvas.fps;
    const clipStartSec = clip.startFrame / fps;
    const clipEndSec = (clip.startFrame + clip.durationFrames) / fps;
    const playheadInside = tRef.current > clipStartSec + 0.08 && tRef.current < clipEndSec - 0.08;
    const clickInside = target.atSec > clipStartSec + 0.08 && target.atSec < clipEndSec - 0.08;
    const splitSec = playheadInside
      ? tRef.current
      : clickInside
        ? target.atSec
        : (clipStartSec + clipEndSec) / 2;
    if (clip.kind === "audio") {
      const split = audioOps.splitClip(clip.id, splitSec, true);
      if (!split.ok) toast.error(split.error ?? t("workbench.movePlayheadToSplitAudio"));
      return;
    }
    const atFrame = Math.min(
      clip.startFrame + clip.durationFrames - 1,
      Math.max(clip.startFrame + 1, Math.round(splitSec * fps)),
    );
    const res = commit({
      op: "command",
      input: { command: { type: "clip.split", trackId: track.id, clipId: clip.id, atFrame, includeLinked: true } },
    });
    if (!res.ok) toast.error(editorErrorMessage(res.error));
  };
  const openContextClipEffects = (target: TimelineClipContextTarget) => {
    if (target.kind === "visual") selectVisualClip(target.id);
    else if (target.kind === "shot") selectShot(target.id);
    if (tRef.current < target.startSec || tRef.current > target.endSec) {
      applyT(Math.min(target.endSec, Math.max(target.startSec, target.atSec)));
    }
    setLibCollapsed(false);
    setFloatWin(null);
    setLibTab("effects");
  };
  const openContextClipSettings = (target: TimelineClipContextTarget) => {
    timelineCbs.onOpenClipMotion(target.id);
  };
  const toggleContextClipEnabled = (target: TimelineClipContextTarget) => {
    const found = findClipForContext(target);
    if (!found) return;
    setTimelineClipEnabled(found.track.id, found.clip.id, !found.clip.enabled);
  };
  const toggleContextClipMute = (target: TimelineClipContextTarget) => {
    const found = findClipForContext(target);
    if (!found) return;
    const { clip } = found;
    if (clip.kind === "audio") {
      audioOps.patchClip(clip.id, { muted: !clip.properties.muted }, true);
      return;
    }
    if (clip.kind === "narrative") {
      setShotAudio(clip.id, { mute: !clip.properties.audioMuted });
      return;
    }
    if (clip.kind === "media" && editorDocumentRef.current.assets[clip.assetId]?.kind === "video") {
      setShotAudio(clip.id, { mute: !clip.video?.audioMuted });
    }
  };
  const exportContextClip = (target: TimelineClipContextTarget) => {
    if (target.endSec <= target.startSec + 0.04) return;
    setExportRange({ startSec: target.startSec, endSec: target.endSec });
    setExportOpen(true);
  };
  const deleteContextClip = (target: TimelineClipContextTarget) => {
    if (target.kind === "transition") {
      if (commitTransition({ type: "transitions.remove", ids: [target.id] })) {
        if (selectedTransitionIdRef.current === target.id) setSelectedTransitionId(null);
      }
      return;
    }
    if (target.kind === "audio") {
      audioOps.removeClip(target.id);
      if (selectedAudioIdRef.current === target.id) setSelectedAudioId(null);
      return;
    }
    if (target.kind === "visual") {
      deleteVisualClip(target.id);
      return;
    }
    if (target.kind === "block" || target.kind === "caption") {
      removeBlock(target.id);
      return;
    }
    if (target.kind === "shot") {
      deleteShots(new Set([target.id]));
    }
  };
  const jumpPlayhead = (to: "start" | "end") => {
    if (playingRef.current) setPlaying(false);
    applyT(to === "start" ? 0 : totalDuration(compRef.current));
    locateTimeline(true);
  };
  const canTrimAt = (side: "left" | "right", now: number): boolean => {
    if (selectedAudioId) {
      const clip = (comp.audioTracks ?? []).find((candidate) => candidate.id === selectedAudioId);
      if (!clip) return false;
      const sounding = audioClipWindow(clip, totalDuration(comp));
      return now > sounding.start + 0.05 && now < sounding.end - 0.05;
    }
    const range = narrativeTrimRangeAtTimelineSecond(editorDocument, now, side);
    return !!range && range.toSec - range.fromSec > 0.5 / editorDocument.canvas.fps;
  };
  const { trimFromToolbar } = useStableCallbacks({ trimFromToolbar: (side: "left" | "right") => { trimAtPlayhead(side); } });
  keysRef.current = {
    deleteSelection,
    closeCode: () => setFloatWin(null),
    closeFloat: () => setFloatWin(null),
    undo: undoLast,
    redo: redoLast,
    jumpPlayhead,
    floatWin,
  };
  const canUndo = (() => {
    const st = undoStackRef.current;
    let i = st.length - 1;
    while (i >= 0 && st[i] === editorDocument) i--;
    return i >= 0;
  })();
  const canRedo = redoStackRef.current.length > 0;

  const setBlockBg = (id: string, bg: string | undefined) =>
    patchOverlays([{ clipId: id, block: { bg } }], { coalesce: `bg:${id}` });
  const setBlockBorder = (id: string, border: string | undefined) =>
    patchOverlays([{ clipId: id, block: { border } }], { coalesce: `border:${id}` });
  const setBlockOpacity = (id: string, v: number) =>
    patchOverlays([
      { clipId: id, block: { opacity: v >= 0.995 ? undefined : v } },
    ], { coalesce: `opacity:${id}` });
  const setBlockRadius = (id: string, v: number) =>
    patchOverlays([{ clipId: id, block: { radius: v > 0 ? v : undefined } }], { coalesce: `radius:${id}` });
  const setBlockRotation = (id: string, v: number, undo: CommitUndo = { coalesce: `rotation:${id}` }) =>
    patchOverlays([{ clipId: id, block: { rotation: v ? v : undefined } }], undo);
  const matteFileForShot = useCallback(
    async (
      s: VideoShot,
    ): Promise<{ key: string; file: File; upTo: number } | null> => {
      if (!s.src) {
        const f = videoFileRef.current;
        const dur = firstNarrativeDurationSec(editorDocumentRef.current);
        return f && dur ? { key: "main", file: f, upTo: dur } : null;
      }
      let f = clipFilesRef.current.get(s.src) ?? null;
      if (!f && !s.src.startsWith("blob:")) {
        try {
          f = (await materializeRemoteMedia(s.src, {
            name: "clip.mp4",
            type: "video/mp4",
            sig: s.srcSig,
          })).file;
          clipFilesRef.current.set(s.src, f);
        } catch {
        }
      }
      return f ? { key: s.src, file: f, upTo: s.srcEnd } : null;
    },
    [],
  );
  const frameSourcesKey = [...new Set((comp.shots ?? []).filter((s) => s.src).map((s) => s.srcSig ?? s.src))].join("|");
  const [pictureSearchOn, setPictureSearchOn] = useState(() => !!studioProviders().frameSearch);
  useEffect(() => studioProviders().frameSearchModel?.subscribe(() => setPictureSearchOn(!!studioProviders().frameSearch)), []);
  useEffect(() => {
    if (!studioProviders().frameSearch || !projectId || !bootDataReady) return;
    const ab = new AbortController();
    void (async () => {
      const seen = new Set<string>();
      for (const shot of compRef.current.shots ?? []) {
        const sig = shot.src ? shot.srcSig ?? shot.src : null;
        if (!sig || seen.has(sig) || ab.signal.aborted) continue;
        seen.add(sig);
        await indexSource(sig, async () => (await matteFileForShot(shot))?.file ?? null, ab.signal);
      }
      const waiting: typeof localAssetIndexRef.current = [];
      for (const entry of localAssetIndexRef.current) {
        if ((entry.kind ?? "video") !== "audio" && !(await cachedFrameIndex(libraryPictureKey(entry.contentSig)))) waiting.push(entry);
      }
      if (ab.signal.aborted || !waiting.length) return;
      let done = 0;
      indexProgress.set({ done, total: waiting.length });
      try {
        for (const entry of waiting) {
          if (ab.signal.aborted) return;
          const key = libraryPictureKey(entry.contentSig);
          const open = () => loadLocalAssetFile(projectId, entry).catch(() => null);
          if ((entry.kind ?? "video") === "image") await indexImage(key, open);
          else await indexSource(key, open, ab.signal, { maxFrames: LIBRARY_VIDEO_FRAMES, step: LIBRARY_STEP_SEC });
          indexProgress.set({ done: ++done, total: waiting.length });
        }
      } finally {
        indexProgress.set({ done: 0, total: 0 });
      }
    })();
    return () => ab.abort();
  }, [projectId, bootDataReady, frameSourcesKey, localAssetIndexRev, matteFileForShot, pictureSearchOn]);
  const clipAsrBusyRef = useRef<Set<string>>(new Set());
  const clipAsrFailRef = useRef<Set<string>>(new Set());
  const captionsOn = isCaptionsOn(comp);
  useEffect(() => {
    if (!transcriptOpen && !captionsOn) return;
    const assetIdByClipId = new Map(primaryNarrativeClips(editorDocumentRef.current).map((clip) => [clip.id, clip.assetId]));
    for (const shot of (comp.shots ?? []).filter((s) => s.src)) {
      const src = shot.src!;
      const assetId = assetIdByClipId.get(shot.id);
      if (assetId && Object.prototype.hasOwnProperty.call(editorDocumentRef.current.semantics.transcripts, assetId)) continue;
      if (
        clipAsrRef.current[src] ||
        clipAsrBusyRef.current.has(src) ||
        clipAsrFailRef.current.has(src)
      )
        continue;
      clipAsrBusyRef.current.add(src);
      void (async () => {
        try {
          const got = await matteFileForShot(shot);
          if (!got) {
            clipAsrFailRef.current.add(src);
            return;
          }
          const segs = await studioProviders().transcriber.transcribe(got.file, { projectId });
          const landedAssetId = primaryNarrativeClips(editorDocumentRef.current)
            .find((clip) => clip.id === shot.id || compRef.current.shots?.some((s) => s.id === clip.id && s.src === src))?.assetId;
          if (landedAssetId) {
            commit({ op: "transcripts.set", input: { transcripts: { [landedAssetId]: segs } } }, { undo: "none" });
          }
          setClipAsr((m) => ({ ...m, [src]: segs }));
          clipAsrRef.current = { ...clipAsrRef.current, [src]: segs };
        } catch (e) {
          console.warn("[studio] clip transcribe failed", e);
          clipAsrFailRef.current.add(src);
        } finally {
          clipAsrBusyRef.current.delete(src);
        }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [transcriptOpen, captionsOn, comp.shots]);
  const borderSwatches: [string, string][] = (() => {
    const raw: [string, string][] = [];
    if (comp.palette?.accent)
      raw.push(["panels.themeAccent", comp.palette.accent]);
    raw.push(["panels.white", "#ffffff"], ["panels.black", "#101114"]);
    const seen = new Set<string>();
    return raw.filter(
      ([, v]) =>
        !seen.has(v.toLowerCase()) && (seen.add(v.toLowerCase()), true),
    );
  })();
  const glass = (hex: string) =>
    /^#[0-9a-fA-F]{6}$/.test(hex) ? `${hex}e6` : hex;
  const bgSwatches = (() => {
    const raw: [string, string][] = [];
    if (comp.palette?.paper)
      raw.push(["panels.themePaper", glass(comp.palette.paper)]);
    if (comp.palette?.panel)
      raw.push(["workbench.themePanel", glass(comp.palette.panel)]);
    raw.push(["panels.white", "#ffffff"], ["panels.black", "#101114"]);
    const seen = new Set<string>();
    return raw.filter(
      ([, v]) =>
        !seen.has(v.toLowerCase()) && (seen.add(v.toLowerCase()), true),
    );
  })();
  const {
    chatElements,
    transcriptForAgent,
    ensureClipTranscripts,
    untranscribedClips,
  } = useAgentContext({
    comp,
    compRef,
    documentRef: editorDocumentRef,
    videoSigRef,
    videoFileRef,
    clipAsrRef,
    clipAsrBusyRef,
    clipAsrFailRef,
    setClipAsr,
    commit,
    matteFileForShot,
  });
  const projectDocuments = useProjectDocuments(projectId);
  const chatMentionElements = useMemo<StudioElementRef[]>(
    () => buildChatMentionElements(localAssetIndexRef.current, chatElements, projectDocuments),
    [chatElements, localAssetIndexRev, projectDocuments],
  );
  const getChatDocument = useCallback(() => editorDocumentRef.current, []);
  const getChatComp = useCallback(() => compRef.current, [compRef]);
  const captureTimelineFrameAt = useCallback(
    async (atSec: number, maxDim = 640) => {
      const document = editorDocumentRef.current;
      const plan = editorDocumentRenderPlan(document, { resolveAssetUrl });
      const primary = primaryNarrativeRenderPlan(plan);
      return captureCompositionFrame({
        comp: compositionRenderView(compRef.current, plan),
        videoPlacements: primary.activePlacements,
        primaryVisualHidden: primary.hidden,
        visualMediaClips: supplementalVisualMedia(plan),
        timelineDurationSec: plan.durationSec,
        videoFile: videoFileRef.current,
        clipFiles: clipFilesRef.current,
        luts: document.luts,
        atSec,
        maxDim,
      });
    },
    [compRef, editorDocumentRef, resolveAssetUrl],
  );
  useEffect(() => setTimelineFrameSource(async (frame) => {
    const fps = Math.max(1, editorDocumentRef.current.canvas.fps);
    const atSec = frame / fps;
    return { dataUrl: (await captureTimelineFrameAt(atSec)).dataUrl, atSec };
  }), [captureTimelineFrameAt, editorDocumentRef]);
  const setTimelineFramePickMode = useCallback(
    (active: boolean) => {
      if (!active) {
        restoreChatAfterTimelineFramePick();
        return;
      }
      if (active && playingRef.current) setPlaying(false);
      const shouldCollapse = shouldCollapseChatForTimelineFramePick(
        window.innerWidth - RAIL_NAV_W - columnWidths.right,
        columnWidths.left,
      );
      timelineFramePickAutoClosedChatRef.current = shouldCollapse;
      setTimelineFramePickActive(true);
    },
    [columnWidths.left, columnWidths.right, restoreChatAfterTimelineFramePick],
  );
  const pickTimelineFrame = useCallback(
    async (atSec: number) => {
      const document = editorDocumentRef.current;
      const plan = editorDocumentRenderPlan(document, { resolveAssetUrl });
      const fps = Math.max(1, document.canvas.fps);
      if (plan.durationSec <= 0) return;
      const exactAt = quantizeTimelineFrameSecond(atSec, plan.durationSec, fps);
      const frameId = `timeline-frame-${Date.now()}`;
      restoreChatAfterTimelineFramePick();
      setTimelineFramePickBusy(true);
      applyT(exactAt);
      chatRef.current?.beginTimelineFrameCapture({
        id: frameId,
        atSec: exactAt,
        fps,
      });
      try {
        const frame = await captureTimelineFrameAt(exactAt, 1280);
        chatRef.current?.resolveTimelineFrameCapture({
          id: frameId,
          atSec: exactAt,
          fps,
          ...frame,
        });
      } catch {
        chatRef.current?.failTimelineFrameCapture(frameId);
        toast.error(t("chatGen.timelineFrameCaptureFailed"));
      } finally {
        setTimelineFramePickBusy(false);
      }
    },
    [
      applyT,
      captureTimelineFrameAt,
      editorDocumentRef,
      resolveAssetUrl,
      restoreChatAfterTimelineFramePick,
    ],
  );

  const runToolRef = useRef<
    (
      toolId: string,
      input: Record<string, unknown>,
    ) => Promise<StudioToolResult>
  >(() =>
    Promise.resolve({ ok: false, error: tEnglish("editorError.operationFailed") }),
  );
  const {
    setCaptionStyle,
    mappedCaptionSegs,
    captionsPanelProps,
    applyCaptionPreset,
    relayoutCaptions,
    removeCaptionLayer,
    deleteCaptionCue,
  } = useCaptionsOps({
    comp,
    tSec,
    asrSentences,
    clipAsr,
    setClipAsr,
    setAsrSentences,
    setSelectedIdRaw,
    setSelectedBlockIds,
    setPlaying,
    compRef,
    clipAsrRef,
    asrRef,
    videoFileRef,
    playingRef,
    tRef,
    documentRef: editorDocumentRef,
    commit,
    ensureShots,
    stepAsr,
    refreshAsr,
    ensureClipTranscripts,
    postPreview,
    applyT,
    runTool: (toolId, input) => runToolRef.current(toolId, input),
  });
  const migrateTranscriptCues = useCallback(() => {
    if (asrRef.current?.some((s) => s.cue)) {
      asrRef.current = desegmentCues(asrRef.current);
      setAsrSentences(asrRef.current);
    }
    for (const [src, segs] of Object.entries(clipAsrRef.current)) {
      if (!segs.some((s) => s.cue)) continue;
      const m = { ...clipAsrRef.current, [src]: desegmentCues(segs) };
      clipAsrRef.current = m;
      setClipAsr(m);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const {
    videoDurationOf,
    insertClipCore,
    reconnectIndexedSource,
    insertLibraryClipAt,
    clipPending,
    clipStripsStore,
    demandFilmstrip,
    resetRuntime: resetClipRuntime,
  } = useClipInsert({
    projectId,
    compRef,
    clipFilesRef,
    clipAsrRef,
    documentRef: editorDocumentRef,
    localAssetIndexRef,
    commit,
    republishDocument: () => committer.republish(),
    rememberAssetUrl,
    setSelectedId,
    setSelectedShotId,
    applyT,
    ensureClipTranscripts,
    runTool: (toolId, input) => runToolRef.current(toolId, input),
  });
  const resetForOutputChange = useCallback(() => {
    setPlaying(false);
    restoreChatAfterTimelineFramePick();
    videoEngineRef.current?.pause();
    setSelectedId(null);
    setSelectedShotId(null);
    setSelectedVisualClipId(null);
    setSelectedAudioId(null);
    setCodeBlockId(null);
    setFloatWinRaw(null);
    undoStackRef.current = [];
    redoStackRef.current = [];
    chatRef.current?.clearElementPills();
    if (objectUrlRef.current) {
      URL.revokeObjectURL(objectUrlRef.current);
      objectUrlRef.current = null;
    }
    for (const url of clipFilesRef.current.keys()) {
      if (url.startsWith("blob:")) URL.revokeObjectURL(url);
    }
    clipFilesRef.current.clear();
    resetClipRuntime();
    audioOps.resetRuntime();
    filmstripGenRef.current += 1;
    setFilmstrip((previous) => {
      previous.forEach((frame) => URL.revokeObjectURL(frame.url));
      return [];
    });
    for (const url of localImagePreviewUrlsRef.current.values()) URL.revokeObjectURL(url);
    localImagePreviewUrlsRef.current.clear();
    setLocalImagePreviewUrls(new Map());
    localAssetRuntime.reset();
    clearRuntimeAssetUrls();
    tRef.current = 0;
    playhead.set(0);
    setT(0);
  }, [audioOps, clearRuntimeAssetUrls, localAssetRuntime, resetClipRuntime, restoreChatAfterTimelineFramePick, setSelectedId, setSelectedShotId]);
  const outputRuntime = useProjectOutputRuntime({
    projectId,
    getActiveId: () => projectOutputs.outputsRef.current.active.id,
    switchTo: projectOutputs.switchTo,
    create: projectOutputs.create,
    listOutputIds: () =>
      [
        projectOutputs.outputsRef.current.active,
        ...projectOutputs.outputsRef.current.inactive,
      ]
        .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
        .map((output) => output.id),
    remove: projectOutputs.remove,
    replaceDocument: (document) => committer.replace(document, { origin: "restore" }),
    getComposition: () => compRef.current,
    onDocumentActivated: (document, composition) =>
      activateOutputDocumentRef.current(document, composition),
    videoFileRef,
    videoSigRef,
    coverThumbRef,
    pendingRestoreRef,
    setVideoFile,
    pickVideoFile,
    prepareAssets: prepareExportAssets,
    resetEditor: resetForOutputChange,
  });
  const outputTabs = [
    {
      ...projectOutputs.outputs.active,
      coverThumb: hasCoverVisual ? coverThumbRef.current : null,
      durationSec: totalDuration(comp) || comp.video?.durationSec || null,
      canvasWidth: editorDocument.canvas.width,
      canvasHeight: editorDocument.canvas.height,
    },
    ...projectOutputs.outputs.inactive.map((output) => ({
      ...output,
      durationSec:
        editorDocumentRenderPlan(output.document).durationSec ||
        output.videoDurationSec,
      canvasWidth: output.document.canvas.width,
      canvasHeight: output.document.canvas.height,
    })),
  ].sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
  const sheetOutputs = useMemo(() => [
    { ...projectOutputs.outputs.active, document: editorDocument },
    ...projectOutputs.outputs.inactive,
  ].sort((a, b) => a.order - b.order || a.createdAt - b.createdAt).map((output) => ({
    id: output.id,
    title: output.title || t("workbench.untitledOutput"),
    sigs: documentSigs(output.document),
  })), [projectOutputs.outputs, editorDocument]);
  const placeSheetPiecesRef = useRef<(pieces: readonly PanelMediaAsset[]) => Promise<number>>(async () => 0);
  placeSheetPiecesRef.current = async (pieces) => {
    const primary = () => {
      const document = editorDocumentRef.current;
      return document.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId)?.clips ?? [];
    };
    let at = tRef.current;
    let placed = 0;
    for (const piece of pieces) {
      const before = new Set(primary().map((clip) => clip.id));
      await insertLibraryClipAt(piece, at, placed ? { target: { kind: "primary" }, mode: "ripple", quiet: true } : { quiet: true });
      const added = primary().find((clip) => !before.has(clip.id));
      if (!added) break;
      at = (added.startFrame + added.durationFrames) / editorDocumentRef.current.canvas.fps;
      placed++;
    }
    return placed;
  };
  const sheetTimeline = useMemo<WorkSurfaceTimeline>(() => ({
    outputs: sheetOutputs,
    activeId: projectOutputs.outputs.active.id,
    place: (pieces) => placeSheetPiecesRef.current(pieces),
    drag: (piece) => {
      setDraggedPanelAsset(piece);
      setDragAsset(piece);
    },
  }), [sheetOutputs, projectOutputs.outputs.active.id]);
  const switchOutput = (id: string) => {
    if (exporting) {
      toast.info(t("workbench.switchBlockedByExport"));
      return;
    }
    void outputRuntime.switchOutput(id);
  };
  const createOutput = () => {
    outputRuntime.createOutput("");
  };
  const [batchExportOpen, setBatchExportOpen] = useState(false);
  const [batchSelected, setBatchSelected] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [outputBatch, setOutputBatch] = useState<OutputBatchState | null>(null);
  const outputBatchCancelRef = useRef(false);
  const activeOutputIdRef = useRef(projectOutputs.outputs.active.id);
  activeOutputIdRef.current = projectOutputs.outputs.active.id;
  const switchOutputFnRef = useRef(outputRuntime.switchOutput);
  switchOutputFnRef.current = outputRuntime.switchOutput;
  const exportVideoFnRef = useRef(exportVideo);
  exportVideoFnRef.current = exportVideo;
  const batchExportableOutputs = outputTabs.filter((o) => o.durationSec);
  const openBatchExport = () => {
    if (outputBatch?.running || exporting) return;
    setOutputBatch(null);
    setBatchSelected(new Set(batchExportableOutputs.map((o) => o.id)));
    setBatchExportOpen(true);
  };
  const toggleBatchSelect = (id: string) => {
    setBatchSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleBatchSelectAll = (all: boolean) => {
    setBatchSelected(
      new Set(all ? batchExportableOutputs.map((o) => o.id) : []),
    );
  };
  const startBatchExport = () => {
    const ids = batchExportableOutputs
      .filter((o) => batchSelected.has(o.id))
      .map((o) => o.id);
    if (!ids.length || outputBatch?.running || exporting) return;
    outputBatchCancelRef.current = false;
    setPlaying(false);
    setOutputBatch({
      running: true,
      total: ids.length,
      done: 0,
      currentId: null,
      doneIds: [],
      failedIds: [],
    });
    const opts = exportOpts;
    const startedOn = activeOutputIdRef.current;
    void (async () => {
      const doneIds: string[] = [];
      const failedIds: string[] = [];
      for (const id of ids) {
        if (outputBatchCancelRef.current) break;
        setOutputBatch((s) => (s ? { ...s, currentId: id } : s));
        let ok =
          id === activeOutputIdRef.current ||
          (await switchOutputFnRef.current(id));
        if (outputBatchCancelRef.current) break;
        if (ok) {
          const r = await exportVideoFnRef.current(opts);
          if (outputBatchCancelRef.current && !r.ok) break;
          ok = !!r.ok;
        }
        (ok ? doneIds : failedIds).push(id);
        setOutputBatch((s) =>
          s
            ? {
                ...s,
                done: doneIds.length + failedIds.length,
                currentId: null,
                doneIds: [...doneIds],
                failedIds: [...failedIds],
              }
            : s,
        );
      }
      if (activeOutputIdRef.current !== startedOn) await switchOutputFnRef.current(startedOn);
      setOutputBatch((s) => (s ? { ...s, running: false, currentId: null } : s));
    })();
  };
  const cancelBatchExport = () => {
    outputBatchCancelRef.current = true;
    cancelExport();
  };
  const requestDeleteOutput = (id: string) => {
    const output = outputTabs.find((item) => item.id === id);
    if (!output || outputTabs.length <= 1) return;
    const title = output.title || t("workbench.untitledOutput");
    void (async () => {
      const ok = await confirm({
        title: t("workbench.deleteOutputConfirmTitle"),
        description: t("workbench.deleteOutputConfirmDescription", { title }),
        confirmLabel: t("workbench.deleteOutput"),
        tone: "danger",
      });
      if (ok) await outputRuntime.deleteOutput(id);
    })();
  };
  const {
    insertGeneratedElement,
    bumpBlockLayer,
    saveBlockAsElement,
    syncBlockContent,
    syncBusyId,
  } = useElementOps({
    projectId,
    playing,
    compRef,
    tRef,
    asrRef,
    elementTargetRef,
    chatRef,
    documentRef: editorDocumentRef,
    commit,
    setSelectedId,
    setSelectedShotId,
    setPendingInsert,
    setGenRefreshTick,
    applyT,
    ensureShots,
    mappedCaptionSegs,
    composeBlockChecked,
    insertKitBlock: insertTemplateBlock,
    openChat,
  });
  const {
    edgeDrag,
    scaleDrag,
    gripDrag,
    rotateDrag,
    canvasGripDrag,
    canvasScaleDrag,
    canvasEdgeDrag,
  } = useBoxDrag({
    fit,
    compRef,
    genIdsRef,
    stageBoxRef,
    rotateOverlayRef,
    rotateLabelRef,
    dragCursorRef,
    setBodyDragging,
    setGhostRect,
    setGuideVis,
    documentRef: editorDocumentRef,
    commit,
    postPreview,
    setBlockRotation: (id: string, deg: number) => setBlockRotation(id, deg, "step"),
  });
  const {
    cutTimelineRanges,
    restoreTimelineRanges,
    maskTimelineScriptWords,
    decorateTimelineScriptWords,
    asrBusy,
  } = useScriptCut({
    projectId,
    comp,
    document: editorDocument,
    floatWin: transcriptOpen ? "script" : null,
    asrSentences,
    compRef,
    tRef,
    asrRef,
    clipAsrRef,
    setClipAsr,
    setAsrSentences,
    documentRef: editorDocumentRef,
    commit,
    setSelectedId,
    setSelectedShotId,
    applyT,
    ensureShots,
    stepAsr,
  });
  const [addTarget, setAddTarget] = useState<TranscriptAddTarget | null>(null);
  const closeAddTarget = useCallback(() => setAddTarget(null), []);
  const addAtTranscriptRange = (kind: TranscriptAddKind, text: string, startSec: number, endSec: number, at: { left: number; top: number; before: string; after: string }) => {
    const durationSec = Math.max(0.5, endSec - startSec);
    if (kind === 'text') {
      insertDisplayText("clean", { text, startSec, durationSec });
      return;
    }
    setAddTarget({ kind, text, startSec, endSec: startSec + durationSec, ...at });
  };
  const rangeFor = (target: TranscriptAddTarget) => ({ at: target.startSec, dur: target.endSec - target.startSec });
  const insertLibraryOverRange = (target: TranscriptAddTarget, asset: Parameters<typeof insertLibraryClipAt>[0]) => {
    const { at, dur } = rangeFor(target);
    setAddTarget(null);
    void insertLibraryClipAt(asset, at, { target: brollTargetForRange(editorDocumentRef.current, at, at + dur), mode: "overwrite", fitSec: dur });
  };
  const askAtTranscriptRange = (text: string, startSec: number, endSec: number) => {
    if (quoteCaptionRange(projectId, text, startSec, endSec)) openChat();
  };
  const transcriptControls = captionsPanelProps();
  const transcriptPanel = (
    <div data-cap-keep className="flex min-h-0 flex-1 flex-col">
      <CaptionsPanel {...transcriptControls}>
        <TranscriptEditor
          active={transcriptOpen}
          document={editorDocument}
          currentTimeSec={tSec}
          playing={playing}
          extracting={asrBusy || transcriptControls.generating}
          onExtract={transcriptControls.onExtract}
          onSeek={(sec) => { setPlaying(false); applyT(Math.max(0, sec)); locateTimeline(true); }}
          onCut={cutTimelineRanges}
          onRestore={restoreTimelineRanges}
          onEdit={(cueEdits) => {
            const result = commit({ op: 'captions.edit', input: { cueEdits } });
            if (!result.ok) toast.error(editorErrorMessage(result.error));
            return result.ok;
          }}
          onDecorate={decorateTimelineScriptWords}
          onMask={maskTimelineScriptWords}
          onAddAtRange={addAtTranscriptRange}
          onAskAtRange={askAtTranscriptRange}
          addKinds={shell.curatedAssets ? undefined : ['text', 'media']}
          autoHighlight={studioProviders().autoHighlight}
        />
      </CaptionsPanel>
      {addTarget && (addTarget.kind === 'media' || shell.curatedAssets) && <TranscriptAddPopover
        target={addTarget}
        onClose={closeAddTarget}
        library={addTarget.kind !== 'media' && shell.curatedAssets ? <shell.curatedAssets.Panel
          comp={comp}
          focusSection={{ section: addTarget.kind === 'mg' ? 'components' : 'audio', nonce: 0 }}
          onInsertKit={(cid, props) => { const { at } = rangeFor(addTarget); setAddTarget(null); if (!playing) applyT(at); insertTemplateBlock(`kit:${cid}`, props); }}
          onInsert={(m, l, d) => { const { at, dur } = rangeFor(addTarget); setAddTarget(null); void insertPanelMedia(m, l, at, d, dur); }}
          onInsertClip={(a) => insertLibraryOverRange(addTarget, a)}
          onInsertElement={(element, prompt) => { const { at, dur } = rangeFor(addTarget); setAddTarget(null); insertGeneratedElement(element, prompt, at, dur); }}
          onUseAudio={(url, label, sig) => { const { at } = rangeFor(addTarget); setAddTarget(null); void audioOps.mountAudioFromUrl(url, label, { sig, startSec: at }).then((id) => id && setSelectedAudioId(id)); }}
        /> : <MyAssetsPanel
          comp={comp}
          projectId={projectId}
          cloudRegistry={localAssetIndexKnownRef.current ? localAssetIndexRef.current : undefined}
          registrySyncReady={false}
          videoSig={null}
          mainSourceUrl={null}
          hasMainSource={false}
          onDeleteAsset={deleteAssetSource}
          isSrcLive={srcLive}
          loadingSigs={loadingSourceSigs}
          onReconnectSource={(src, sig) => void reconnectSource(src, sig)}
          onInsert={(m, l, d) => { const { at, dur } = rangeFor(addTarget); setAddTarget(null); void insertPanelMedia(m, l, at, d, dur); }}
          onInsertClip={(a) => insertLibraryOverRange(addTarget, a)}
        />}
      />}
    </div>
  );
  const registerGeneratedAssets = useCallback((records: GeneratedAssetRecord[]) => {
    const known = new Set(localAssetIndexRef.current.map((entry) => entry.assetId));
    const fresh = records
      .map((record) => generatedAssetIndexEntry(record, record.kind === 'video' ? t('common.videoGeneration') : record.kind === 'audio' ? t('panels.music') : t('common.imageGeneration')))
      .filter((entry) => !known.has(entry.assetId));
    if (!fresh.length) return;
    changeLocalAssetIndex([...fresh, ...localAssetIndexRef.current]);
  }, [changeLocalAssetIndex]);
  const registerLocalAsset = (entry: LocalAssetIndexEntry) => {
    const previous = localAssetIndexRef.current.find(
      (item) => item.assetId === entry.assetId,
    );
    changeLocalAssetIndex([
      { ...entry, createdAt: previous?.createdAt ?? entry.createdAt },
      ...localAssetIndexRef.current.filter((item) => item.assetId !== entry.assetId),
    ]);
  };
  const listProjectOutputsForAgent = () => {
    const liveOutputs = projectOutputs.outputsRef.current;
    const liveComposition = compRef.current;
    return [
      {
        ...liveOutputs.active,
        durationSec: totalDuration(liveComposition) || liveComposition.video?.durationSec || null,
      },
      ...liveOutputs.inactive.map((output) => ({
        ...output,
        durationSec:
          editorDocumentRenderPlan(output.document).durationSec ||
          output.videoDurationSec,
      })),
    ]
      .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt)
      .map((output, index) => ({
        id: output.id,
        position: index + 1,
        title: output.title || t("workbench.untitledOutput"),
        active: output.id === liveOutputs.active.id,
        durationSec: output.durationSec,
        ...(output.skill ? { skill: output.skill } : {}),
      }));
  };
  const createProjectOutputForAgent = (title: string, skill?: string) => {
    const created = outputRuntime.createOutput(title, skill);
    return { id: created.id, title: created.title || title };
  };
  const duplicateProjectOutputForAgent = (title: string) => {
    const duplicated = projectOutputs.duplicate(title);
    return { id: duplicated.id, title: duplicated.title || title };
  };
  const renameProjectOutputForAgent = (id: string, title: string) => {
    if (!projectOutputs.resolve({ id }, false)) return false;
    projectOutputs.rename(id, title);
    return true;
  };
  const deleteProjectOutputForAgent = (id: string) =>
    outputRuntime.deleteOutput(id);
  const switchProjectOutputForAgent = async (id: string) => {
    if (id === projectOutputs.outputsRef.current.active.id) return true;
    const switched = await outputRuntime.switchOutput(id);
    return switched && projectOutputs.outputsRef.current.active.id === id;
  };
  const usageSinkRef = useRef<((usage: WorkflowUsage) => void) | null>(null);
  const agentToolCtx: AgentToolCtx = {
    usageSinkRef,
    projectId,
    documentRef: editorDocumentRef,
    resolveAssetUrl,
    prepareLocalAssetRuntime,
    commit,
    replaceDocument: (document, options) => committer.replace(document, options),
    beginTransactionScope: () => committer.scope(),
    listProjectOutputs: listProjectOutputsForAgent,
    resolveProjectOutput: projectOutputs.resolve,
    createProjectOutput: createProjectOutputForAgent,
    duplicateProjectOutput: duplicateProjectOutputForAgent,
    switchProjectOutput: switchProjectOutputForAgent,
    renameProjectOutput: renameProjectOutputForAgent,
    deleteProjectOutput: deleteProjectOutputForAgent,
    compRef,
    setSelectedId,
    setSelectedShotId,
    selectedIdRef,
    applyT,
    tRef,
    playStopAtRef,
    playingRef,
    setPlaying,
    seekBlockSettled,
    postPreview,
    pushUndoSnapshot,
    undoStackRef,
    redoStackRef,
    genIdsRef,
    markGenerating,
    videoFileRef,
    clipFilesRef,
    localTranscriptCacheRef,
    pickVideoFile,
    registerLocalAsset,
    localAssetIndexRef,
    ensureClipTranscripts,
    untranscribedClips,
    transcriptForAgent,
    stepAsr,
    stepVisual,
    visualRef,
    visualBriefRef,
    applyVisualResult,
    composeBlockChecked,
    noteOf,
    splitAtPlayhead,
    trimAtPlayhead,
    deleteShot,
    audioMount: audioOps.mountAudioFile,
    audioPatch: audioOps.patchClip,
    audioRemove: audioOps.removeClip,
    audioRemoveMany: audioOps.removeClips,
    audioSplit: audioOps.splitClip,
    setDenoise: denoiseOps.setDenoise,
    videoDurationOf,
    insertClipCore,
    setCaptionStyle,
    applyCaptionPreset,
    relayoutCaptions,
    removeCaptionLayer,
    measureMixLoudness,
    chatRef,
  };
  const persistToolMutation = async (
    pending: Promise<StudioToolResult>,
  ): Promise<StudioToolResult> => {
    const result = await pending;
    const data = result.data && typeof result.data === "object"
      ? (result.data as Record<string, unknown>)
      : null;
    if (!result.ok || !data?.delta) return result;
    void cloudSaveQueueRef.current?.flush();
    return result;
  };
  useEffect(() => {
    if (selectedId || selectedShotId || selectedAudioId) setSelectedTransitionId(null);
  }, [selectedId, selectedShotId, selectedAudioId]);
  const runStudioTool = (
    toolId: string,
    input: Record<string, unknown>,
    opts?: { signal?: AbortSignal; coverRequested?: boolean; roughCut?: import("@pireel/studio-ui/first-pass").RoughCutExecution },
  ) => (toolId === 'generate_cover' || toolId === 'run_v3' && input.name === 'generate_cover') ? (async () => {
    const args = (toolId === 'run_v3' ? input.args ?? input.input ?? {} : input) as Record<string, unknown>;
    try {
      if (args.action !== 'status' && !editorDocumentRef.current.semantics.editingSkills?.includes('cover') && !opts?.coverRequested) return { ok: true, summary: localeRef.current === 'zh' ? t('ui.workbenchCover.autoOff') : 'Automatic cover is off', data: { status: 'disabled', available: false } };
      let data;
      if (args.action === 'status') data = await coverController.refresh();
      else {
        setCoverSceneBusy(true);
        try { data = await coverController.complete({ regenerate: args.regenerate === true }, opts?.signal); }
        finally { setCoverSceneBusy(false); }
      }
      return { ok: data.status !== 'failed', summary: coverSceneStatus(coverSceneFromDocument(editorDocumentRef.current)), data };
    } catch { return { ok: false, error: localeRef.current === 'zh' ? t('ui.workbenchCover.incomplete') : 'Cover incomplete. Retry in the cover scene.' }; }
  })() : (toolId === "run_v3"
    ? persistToolMutation(runAgentExternalTool(agentToolCtx, "run_v3", { ...input, ...(opts?.signal ? { signal: opts.signal } : {}) }, opts?.roughCut ? { ...opts.roughCut, persist: async () => { await cloudSaveQueueRef.current?.flush(); } } : undefined))
    : persistToolMutation(runAgentStudioTool(agentToolCtx, toolId, input, opts)));
  runToolRef.current = runStudioTool;
  const runExternalTool = async (tool: string, input: Record<string, unknown>, execution?: import("@pireel/studio-ui/first-pass").RoughCutExecution) => {
    const activeBefore = projectOutputs.outputsRef.current.active;
    const anchored = bridgeOutputAnchorRef.current;
    if (!OUTPUT_ANCHOR_TOOLS.has(tool) && anchored && anchored.id !== activeBefore.id) {
      return {
        ok: false,
        error: tEnglish("workbench.outputChangedUnderAgent", { active: activeBefore.title || tEnglish("workbench.untitledOutput"), anchored: anchored.title || tEnglish("workbench.untitledOutput") }),
        data: { activeOutputId: activeBefore.id, anchoredOutputId: anchored.id },
      } satisfies StudioToolResult;
    }
    setBridgeToolsInFlight((n) => n + 1);
    try {
      return await persistToolMutation(runAgentExternalTool(agentToolCtx, tool, input, execution ? { ...execution, persist: async () => { await cloudSaveQueueRef.current?.flush(); } } : undefined));
    } finally {
      setBridgeToolsInFlight((n) => Math.max(0, n - 1));
      const activeAfter = projectOutputs.outputsRef.current.active;
      bridgeOutputAnchorRef.current = { id: activeAfter.id, title: activeAfter.title };
    }
  };

  const localAgentToolRef = useRef(runExternalTool);
  const textOnScreenRef = useRef(() => textOnScreenNow(agentToolCtx, undefined, { captions: true }));
  textOnScreenRef.current = () => textOnScreenNow(agentToolCtx, undefined, { captions: true });
  localAgentToolRef.current = runExternalTool;
  const cancelExportRef = useRef(cancelExport);
  cancelExportRef.current = cancelExport;
  const [renderCut] = useState(() => cutRenderer({
    render: (sinkUrl) => {
      const fps = editorDocumentRef.current.canvas.fps;
      return exportVideoFnRef.current({ res: 540, fps: fps === 24 || fps === 60 ? fps : 30, format: "mp4" }, sinkUrl, { sinkOnly: true });
    },
    cancel: () => cancelExportRef.current(),
    progress: () => exportPctRef.current,
  }));
  useEffect(() => {
    const serve = studioProviders().serveAgentTools;
    if (!serve || !projectId || !bootDataReady) return;
    return serve(projectId, {
      run: (name, args, caller) => withInlineToolFrames(() => toolHost
        ? localAgentToolRef.current("run_v3", { name, args })
        : runLocalTaskTool(projectId, caller?.sessionId, name, args, (taskArgs, roughCut) => localAgentToolRef.current("run_v3", { name, args: taskArgs }, roughCut))),
      document: () => editorDocumentRef.current,
      media: (assetId) => {
        const asset = editorDocumentRef.current.assets[assetId];
        if (asset) return { kind: asset.kind, label: asset.label ?? assetId, ...(asset.locator.localSig ? { contentSig: asset.locator.localSig } : {}) };
        const entry = localAssetIndexRef.current.find((item) => item.assetId === assetId);
        return entry ? { kind: entry.kind ?? "video", label: entry.label, contentSig: entry.contentSig } : null;
      },
      flush: async () => { await cloudSaveQueueRef.current?.flush(); },
      renderCut,
      addLut: (name, text) => addLutRef.current(name, text),
    });
  }, [projectId, bootDataReady, toolHost, renderCut]);
  useEffect(() => {
    if (!projectId || !bootDataReady || toolHost) return;
    const firstVideo = () => localAssetIndexRef.current.find((entry) => (entry.kind ?? "video") === "video");
    return serveLocalEditingTasks(projectId, {
      document: () => editorDocumentRef.current,
      evidence: () => fineCutClipIds(editorDocumentRef.current),
      setup: () => ({ brand: compRef.current.brand ?? null, ...(compRef.current.editingSkills ? { skills: compRef.current.editingSkills } : {}) }),
      hasMedia: () => localAssetIndexRef.current.length > 0,
      source: () => {
        const video = firstVideo();
        return video ? { name: video.label, ...(video.durationSec != null ? { durationSec: video.durationSec } : {}), ...(video.posterKey ? { posterKey: video.posterKey } : {}) } : undefined;
      },
      sourceOf: (assetId) => localAssetIndexRef.current.find((entry) => entry.assetId === assetId),
      runCover: () => runStudioTool("run_v3", { name: "generate_cover", args: {} }, { coverRequested: false }),
      textOnScreen: () => textOnScreenRef.current(),
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reads the live refs; served once per open project
  }, [projectId, bootDataReady, toolHost]);

  function buildCloudSections(): ProjectSyncSections | null {
    const c = compRef.current;
    if (!projectId) return null;
    const hasContent = hasTimelineContent(c);
    if (!hasContent && !everCanvasContentRef.current) {
      const hasLibraryState = localAssetIndexKnownRef.current;
      const hasInactiveOutputs =
        projectOutputs.outputsRef.current.inactive.length > 0;
      return hasLibraryState || hasInactiveOutputs
        ? {
            context: {
              schemaVersion: STUDIO_PROJECT_CONTEXT_SCHEMA_VERSION,
              outputs: projectOutputs.outputsRef.current,
              ...(localAssetIndexKnownRef.current
                ? { localAssets: persistedLocalAssets() }
                : {}),
            },
            videoSig: videoSigRef.current,
            videoDurationSec: firstNarrativeDurationSec(
              editorDocumentRef.current,
            ),
          }
        : null;
    }
    return {
      context: {
        schemaVersion: STUDIO_PROJECT_CONTEXT_SCHEMA_VERSION,
        outputs: projectOutputs.outputsRef.current,
        ...(localAssetIndexKnownRef.current
          ? { localAssets: persistedLocalAssets() }
          : {}),
      },
      videoSig:
        videoSigRef.current ??
        (videoFileRef.current ? fileSig(videoFileRef.current) : null),
      videoDurationSec: firstNarrativeDurationSec(editorDocumentRef.current),
    };
  }

  const projectSyncDeps: ProjectSyncDeps = {
    projectId,
    send: (wire) => studioProviders().projects.save(projectId, wire),
    sections: buildCloudSections,
    canWrite: () => !migrationWriteBlockedRef.current,
    getDocument: () => editorDocumentRef.current,
    onMigrationRequired: blockForDocumentMigration,
    onGone: (gone) => {
      if (folderGoneNoticeRef.current) toast.dismiss(folderGoneNoticeRef.current);
      folderGoneNoticeRef.current = gone ? toast.keep(t("workbench.projectFolderGone")) : null;
      if (!gone) toast.success(t("workbench.projectFolderBack"));
    },
    onSaveFailing: (failing) => {
      if (saveFailingNoticeRef.current) toast.dismiss(saveFailingNoticeRef.current);
      saveFailingNoticeRef.current = failing
        ? toast.keep(
            t(
              failing.reason === "space"
                ? "workbench.projectSaveFailingSpace"
                : failing.reason === "access"
                  ? "workbench.projectSaveFailingAccess"
                  : "workbench.projectSaveFailingOther",
            ),
          )
        : null;
      if (!failing) toast.success(t("workbench.projectSaveBack"));
    },
    store: localPendingTransactionStore(projectId),
    load: () => studioProviders().projects.load(projectId),
    recover: () => committer.replaceTransaction(),
    onAck: (_ack, info) => {
      if (!info.diverged) return;
      const remote = info.project;
      if (!remote) {
        console.warn("[studio] server document diverged but could not be loaded; pending edits stay queued");
        return;
      }
      projectOutputs.hydrate(remote.context.outputs);
      setLocalAssetIndex(nativeProjectSharedLocalAssets(remote.document, remote.context));
      const { dropped } = committer.rebase(remote.document, info.pending);
      if (dropped.length) console.warn("[studio] pending edits could not be replayed onto the server document", dropped.map((tx) => tx.id));
      hydrateNativeSession(editorDocumentRef.current, compRef.current, true);
    },
  };
  if (
    !cloudSaveQueueRef.current ||
    cloudSaveQueueProjectRef.current !== projectId
  ) {
    cloudSaveQueueRef.current?.dispose();
    cloudSaveQueueRef.current = new ProjectSync(projectSyncDeps);
    cloudSaveQueueProjectRef.current = projectId;
  } else {
    cloudSaveQueueRef.current.configure(projectSyncDeps);
  }
  projectSyncRef.current = cloudSaveQueueRef.current;
  const cloudSaveQueue = cloudSaveQueueRef.current;

  useEffect(() => {
    const lifecycle = cloudSaveQueueDisposerRef.current!.retain(cloudSaveQueue);
    return () => {
      cloudSaveQueueDisposerRef.current!.release(
        cloudSaveQueue,
        lifecycle,
        () => {
          cloudSaveQueue.dispose();
          if (cloudSaveQueueRef.current === cloudSaveQueue)
            cloudSaveQueueRef.current = null;
          if (folderGoneNoticeRef.current) toast.dismiss(folderGoneNoticeRef.current);
          folderGoneNoticeRef.current = null;
          if (saveFailingNoticeRef.current) toast.dismiss(saveFailingNoticeRef.current);
          saveFailingNoticeRef.current = null;
        },
      );
    };
  }, [cloudSaveQueue]);

  useEffect(() => {
    setBgOpen(false);
  }, [selectedId]);

  useEffect(() => {
    let el: StudioElementRef | null = null;
    const c = compRef.current;
    if (selectedId) {
      const b = c.blocks.find((x) => x.id === selectedId);
      if (b)
        el = {
          id: b.id,
          label: blockDisplayTitle(b),
          kind: blockKind(b),
          isShot: false,
        };
    } else if (selectedShotId) {
      const i = (c.shots ?? []).findIndex((s) => s.id === selectedShotId);
      if (i >= 0)
        el = {
          id: selectedShotId,
          label: t("workbench.shotN", { n: i + 1 }),
          kind: "shot",
          isShot: true,
        };
    } else if (selectedVisualClipId) {
      const clips = agentMediaClipRefs(editorDocumentRef.current);
      const i = clips.findIndex((clip) => clip.id === selectedVisualClipId);
      if (i >= 0)
        el = {
          id: selectedVisualClipId,
          label: clips[i]!.label ?? t("workbench.brollClipN", { n: i + 1 }),
          kind: clips[i]!.kind,
          isShot: false,
        };
    }
    chatRef.current?.insertElementPill(el);
  }, [selectedId, selectedShotId, selectedVisualClipId]);

  const selHiddenAt = (v: number | null): boolean => {
    if (v == null) return false;
    const c = compRef.current;
    const sb = selectedIdRef.current
      ? c.blocks.find((b) => b.id === selectedIdRef.current)
      : null;
    if (sb) {
      if (isSentenceCaption(sb)) {
        return !c.blocks.some(
          (b) =>
            isSentenceCaption(b) &&
            v >= b.startSec &&
            v < b.startSec + b.durationSec,
        );
      }
      return v < sb.startSec - 0.01 || v > sb.startSec + sb.durationSec + 0.01;
    }
    const clipId = selectedVisualClipIdRef.current ?? selectedShotIdRef.current;
    if (!clipId) return false;
    const fps = editorDocumentRef.current.canvas.fps;
    const clip = editorDocumentRef.current.timeline.tracks
      .flatMap((track) => track.clips)
      .find((candidate) => candidate.id === clipId);
    if (!clip) return true;
    const start = clip.startFrame / fps;
    const end = (clip.startFrame + clip.durationFrames) / fps;
    return v < start - 0.01 || v > end + 0.01;
  };

  const selOnScreen = (b: Block): boolean => {
    if (scrubActive) return true;
    if (isSentenceCaption(b))
      return comp.blocks.some(
        (x) =>
          isSentenceCaption(x) &&
          canvasPreviewSec >= x.startSec &&
          canvasPreviewSec < x.startSec + x.durationSec,
      );
    return (
      canvasPreviewSec >= b.startSec - 0.01 &&
      canvasPreviewSec < b.startSec + b.durationSec + 0.01
    );
  };

  const chatCbs = useStableCallbacks({ runTool: runStudioTool });

  const togglePrimaryAutoSnap = () => {
    if (timelineSnapEnabled) {
      setTimelineSnapEnabled(false);
      return;
    }
    const clips = primaryNarrativeClips(editorDocumentRef.current);
    let cursor = 0;
    const needsPacking = clips.some((clip) => {
      const shifted = clip.startFrame !== cursor;
      cursor += clip.durationFrames;
      return shifted;
    });
    if (needsPacking && clips[0]) {
      const edit = commit({ op: "visual.move", input: {
        clipId: clips[0].id,
        atSec: 0,
        target: { kind: "primary" },
        primaryOrder: clips.map((clip) => clip.id),
      } });
      if (!edit.ok) {
        toast.error(editorErrorMessage(edit.error));
        return;
      }
    }
    setTimelineSnapEnabled(true);
  };

  const commitVisualClipMove = (
    clipId: string,
    startSec: number,
    target: TimelineMediaDropTarget,
  ) => {
    const sourceEntry = renderPlan.tracks
      .flatMap((track) => track.clips)
      .find((entry) => entry.clipId === clipId);
    const sourceAsset = sourceEntry?.asset;
    if (sourceAsset) {
      const runtimeUrl =
        resolveAssetUrl(sourceAsset) ??
        (sourceAsset.id ===
        firstNarrativeAssetId(editorDocumentRef.current)
          ? (objectUrlRef.current ?? undefined)
          : undefined);
      if (runtimeUrl) rememberAssetUrl(sourceAsset.id, runtimeUrl);
    }
    const primaryOrder = timelineSnapEnabled
      ? (() => {
          const ids = primaryNarrativeClips(editorDocumentRef.current)
            .map((clip) => clip.id)
            .filter((id) => id !== clipId);
          if (target.kind === "primary") {
            const index = Math.max(
              0,
              Math.min(ids.length, target.insertIndex ?? ids.length),
            );
            ids.splice(index, 0, clipId);
          }
          return ids;
        })()
      : undefined;
    const edit = commit({ op: "visual.move", input: {
      clipId,
      atSec: startSec,
      ...(primaryOrder ? { primaryOrder } : {}),
      target:
        target.kind === "visual-new"
          ? {
              kind: "visual-new",
              id: `track_visual_${blockId("lane")}`,
              name: "Visual media",
              stackOrder: target.stackOrder,
              index: documentIndexAtTimelineSlot(editorDocumentRef.current, target.slot),
            }
          : target.kind === "primary"
            ? { kind: "primary" }
            : target,
    } });
    if (!edit.ok) {
      toast.error(editorErrorMessage(edit.error));
      return;
    }
    if (target.kind === "primary") setSelectedShotId(clipId);
    else selectVisualClip(clipId);
  };

  const commitVisualClipResize = (
    clipId: string,
    edge: "left" | "right",
    atSec: number,
  ) => {
    const edit = commit({ op: "visual.resize", input: { clipId, edge, atSec } });
    if (!edit.ok) {
      toast.error(edit.error.message || t("editorError.operationFailed"));
      return;
    }
    selectVisualClip(clipId);
  };

  const commitNarrativeClipResize = (
    clipId: string,
    edge: "left" | "right",
    atSec: number,
  ) => {
    const edit = commit({ op: "narrative.resize", input: { clipId, edge, atSec } });
    if (!edit.ok) {
      toast.error(edit.error.message || t("editorError.operationFailed"));
      return;
    }
    setSelectedShotId(clipId);
  };

  const [slipTwoUp, setSlipTwoUp] = useState<{
    source: string;
    startSec: number;
    endSec: number;
  } | null>(null);
  const onSlipPreview = (
    state: { shotId: string; startSec: number; endSec: number } | null,
  ) => {
    if (!state) {
      setSlipTwoUp(null);
      return;
    }
    const primaryId = editorDocumentRef.current.semantics.primaryNarrativeTrackId;
    const entry = renderPlan.tracks
      .find((track) => track.id === primaryId)
      ?.clips.find((candidate) => candidate.clipId === state.shotId);
    setSlipTwoUp(entry?.resolvedSource
      ? { source: entry.resolvedSource, startSec: state.startSec, endSec: state.endSec }
      : null);
  };

  const commitNarrativeClipSlip = (clipId: string, sourceDeltaSec: number) => {
    const edit = commit({ op: "narrative.slip", input: { clipId, sourceDeltaSec } });
    if (!edit.ok) {
      toast.error(edit.error.message || t("editorError.operationFailed"));
      return;
    }
    setSelectedShotId(clipId);
  };

  const timelineCbs = useStableCallbacks({
    onPps: setPps,
    onSeek: (v: number) => {
      if (playing) setPlaying(false);
      applyT(v);
    },
    onScrub: (v: number | null) => {
      if (playing) {
        if (v == null) {
          setScrubActive(false);
          setScrubPreviewSec(null);
          setScrubHideSel(false);
        }
        return;
      }
      setScrubActive(v != null);
      const selectedClipId = selectedVisualClipIdRef.current ?? selectedShotIdRef.current;
      const selectedClip = selectedClipId
        ? editorDocumentRef.current.timeline.tracks
            .flatMap((track) => track.clips)
            .find((clip) => clip.id === selectedClipId)
        : null;
      setScrubPreviewSec(
        (selectedClip?.kind === "media" || selectedClip?.kind === "narrative") && selectedClip.keyframes?.placement?.length
          ? v
          : null,
      );
      postPreview({ type: "hf:seek", t: v == null ? tRef.current : v });
      videoEngineRef.current?.seek(v == null ? tRef.current : v);
      setScrubHideSel(selHiddenAt(v));
    },
    onSelect: (id: string | null) => {
      setSelectedId(id);
      setScrubHideSel(false);
      if (id) setSelectedShotId(null);
    },
    onSelectBlock: (id: string, additive?: boolean) => {
      if (additive) {
        toggleBlockSelect(id);
        return;
      }
      setSelectedId(id);
      setScrubHideSel(false);
      setSelectedShotId(null);
    },
    onBoxSelectBlocks: selectBlocksBox,
    onSelectShot: selectShot,
    onBoxSelectShots: selectShotsBox,
    onMoveShot: commitVisualClipMove,
    onResizeShot: commitNarrativeClipResize,
    onSlipShot: commitNarrativeClipSlip,
    onSlipPreview,
    onSelectVisualClip: selectVisualClip,
    onOpenClipMotion: (clipId: string) => {
      const clip = editorDocumentRef.current.timeline.tracks.flatMap((track) => track.clips).find((candidate) => candidate.id === clipId);
      if (clip?.kind === "narrative" || clip?.kind === "media") {
        openShotSettings(clipId);
        return;
      }
      if (clip?.kind !== "graphic") return;
      setSelectedId(clipId);
      setScrubHideSel(false);
      setSelectedShotId(null);
      if (clip.block.templateId === "media") setFloatWin("anim");
    },
    onDeselectAll: () => {
      setSelectedVisualClipId(null);
      setSelectedId(null);
      setSelectedShotIds(new Set());
      setSelectedShotIdRaw(null);
      setSelectedAudioId(null);
    },
    onMoveBlock: moveBlock,
    onResizeBlock: resizeBlock,
    onResizeCaption: resizeCaption,
    onMoveBlockTrack: (
      id: string,
      targetLane: { trackId?: string; stackOrder: number },
      startSec: number,
    ) => {
      if (genLockToast(id)) return;
      const target = targetLane.trackId
        ? editorDocumentRef.current.timeline.tracks.find(
            (track) =>
              track.id === targetLane.trackId &&
              track.type !== "audio" &&
              track.role !== "primaryNarrative",
          )
        : editorDocumentRef.current.timeline.tracks.find(
            (track) =>
              track.type !== "audio" &&
              track.role !== "primaryNarrative" &&
              track.stackOrder === targetLane.stackOrder,
          );
      if (!target) {
        toast.error(t("workbench.elementNotFound"));
        return;
      }
      const edit = commit({ op: "overlay.move", input: { clipId: id, toTrackId: target.id, startSec } });
      if (!edit.ok) toast.error(editorErrorMessage(edit.error));
    },
    onMoveBlockNewTrack: (id: string, newTrackIndex: number, startSec: number) => {
      if (genLockToast(id)) return;
      const current = editorDocumentRef.current;
      const order = timelineTrackOrder(current);
      const slot = Math.max(0, Math.min(order.length, newTrackIndex));
      const isVisualLayer = (track: (typeof order)[number]) => track.type !== "audio";
      const above = [...order.slice(0, slot)]
        .reverse()
        .find(isVisualLayer)?.stackOrder;
      const below = order.slice(slot).find(isVisualLayer)?.stackOrder;
      const edit = commit({ op: "overlay.move", input: {
        clipId: id,
        newTrack: {
          id: `track_graphics_${blockId("lane")}`,
          name: "Graphics",
          stackOrder: stackBetween(above, below),
          index: documentIndexAtTimelineSlot(current, slot),
        },
        startSec,
      } });
      if (!edit.ok) toast.error(editorErrorMessage(edit.error));
    },
    onDropAsset: (t: number) => {
      const a = dragAsset;
      setDragAsset(null);
      if (a?.type === "image") void insertPanelMedia(a, a.label, t);
      else if (a?.type === "element")
        insertGeneratedElement(a.element, a.prompt, t);
    },
    onDropAssetClip: (
      t: number,
      target: TimelineMediaDropTarget,
      mode: TimelineInsertMode,
    ) => {
      const a = dragAsset;
      setDragAsset(null);
      if (a && a.type !== "element" && a.type !== "audio")
        void insertLibraryClipAt(a, t, { target, mode });
    },
    onMoveVisualClip: commitVisualClipMove,
    onResizeVisualClip: commitVisualClipResize,
    onDropAssetAudio: (t: number) => {
      const a = dragAsset;
      setDragAsset(null);
      if (a?.type === "audio")
        void audioOps.mountAudioFromUrl(a.url, a.label, {
          startSec: t,
          sig: a.sig,
        });
    },
    onMoveAudio: (id, startSec, target) => {
      const edit = commit({ op: "audio.move", input: {
        clipId: id,
        startSec,
        ...(target?.kind === "track" ? { toTrackId: target.trackId } : {}),
        ...(target ? { newTrackIndex: documentIndexAtTimelineSlot(editorDocumentRef.current, target.newTrackIndex) } : {}),
        ...(target?.kind === "new-track" ? { forceNewTrack: true } : {}),
      } });
      if (!edit.ok) toast.error(editorErrorMessage(edit.error));
    },
    onTrimAudio: (
      id: string,
      patch: { startSec?: number; inSec?: number; outSec?: number },
    ) => audioOps.patchClip(id, patch, true),
    onFadeAudio: (id: string, edge: "in" | "out", sec: number) =>
      audioOps.patchClip(
        id,
        edge === "in" ? { fadeInSec: sec } : { fadeOutSec: sec },
        true,
      ),
    onToggleAudioClipMute: (id: string, muted: boolean) =>
      audioOps.patchClip(id, { muted }, true),
    onSelectAudio: (id: string | null) => {
      setSelectedAudioId(id);
      if (id) {
        setSelectedVisualClipId(null);
        setSelectedId(null);
        setSelectedShotIds(new Set());
        setSelectedShotIdRaw(null);
      }
    },
    onOpenMusicPanel: () => openAudioTab(),
    onToggleVideoMute: () => {
      patchTrackFlags(primaryNarrative.trackId, {
        muted: !primaryNarrative.muted,
      });
    },
    onToggleVideoHidden: () => {
      patchTrackFlags(primaryNarrative.trackId, {
        hidden: !primaryNarrative.hidden,
      });
    },
    onToggleAudioMute: () => {
      if (musicTrack)
        patchTrackFlags(musicTrack.id, { muted: !musicTrack.muted });
    },
    onToggleTrackMute: (trackId: string) => {
      const track = renderPlan.tracks.find(
        (candidate) => candidate.id === trackId,
      );
      if (track)
        patchTrackFlags(trackId, { muted: !track.muted });
    },
    onToggleTrackHidden: (trackId: string) => {
      const track = renderPlan.tracks.find(
        (candidate) => candidate.id === trackId,
      );
      if (track) patchTrackFlags(trackId, { hidden: !track.hidden });
    },
    onReorderTracks: (
      topToBottom: Array<{ trackId?: string; stackOrder: number }>,
    ) => {
      const current = editorDocumentRef.current;
      const tracks = current.timeline.tracks;
      const targetIds = topToBottom.flatMap((target) =>
        target.trackId ? [target.trackId] : [],
      );
      const listed = new Set(targetIds);
      if (
        listed.size !== targetIds.length ||
        targetIds.some((id) => !tracks.some((track) => track.id === id)) ||
        tracks.some((track) => track.type !== "audio" && !listed.has(track.id))
      ) {
        toast.error("Track reorder must contain every timeline track exactly once.");
        return;
      }

      const visualIds = targetIds.filter((id) => {
        const track = tracks.find((candidate) => candidate.id === id);
        return track?.type !== "audio" && track?.role !== "managedCaptions";
      });
      const visualEdit = reorderOverlayDocumentTracks(current, visualIds);
      if (!visualEdit.ok) {
        toast.error(editorErrorMessage(visualEdit.error));
        return;
      }
      const reorder: DocumentOp[] = [{ op: "overlay.reorderTracks", input: { topToBottomTrackIds: visualIds } }];
      let next = visualEdit.document;
      const audioOrder = targetIds.filter((id) => tracks.find((track) => track.id === id)?.type === "audio");
      let audioAt = 0;
      const arrayOrder = next.timeline.tracks.map((track) => (track.type === "audio" && listed.has(track.id) ? audioOrder[audioAt++]! : track.id));
      for (const [toIndex, trackId] of arrayOrder.entries()) {
        if (next.timeline.tracks[toIndex]?.id === trackId) continue;
        const command = { type: "track.move" as const, trackId, toIndex };
        const moved = applyEditorCommand(next, command);
        if (!moved.ok) {
          toast.error(editorErrorMessage(moved.error));
          return;
        }
        next = moved.document;
        reorder.push({ op: "command", input: { command } });
      }
      const landed = commit(reorder);
      if (!landed.ok) toast.error(editorErrorMessage(landed.error));
    },
  });

  const hydrateNativeSession = useCallback(
    (
      document: EditorDocumentV2,
      composition?: Composition,
      replace = false,
    ) => {
      const metadata = nativeProjectSessionMetadata(document, composition);
      if (
        replace ||
        (metadata.mainTranscript?.length && !asrRef.current?.length)
      ) {
        asrRef.current = metadata.mainTranscript ?? null;
        setAsrSentences(metadata.mainTranscript ?? null);
      }
      if (
        replace ||
        (Object.keys(metadata.clipTranscripts).length &&
          !Object.keys(clipAsrRef.current).length)
      ) {
        clipAsrRef.current = metadata.clipTranscripts;
        setClipAsr(metadata.clipTranscripts);
      }
    },
    [],
  );
  activateOutputDocumentRef.current = (document, composition) =>
    hydrateNativeSession(document, composition, true);

  const applyDraft = useCallback(
    (d: StudioDraft) => {
      pendingRestoreRef.current = d;
      projectOutputs.hydrate(d.context?.outputs);
      setLocalAssetIndex(nativeProjectSharedLocalAssets(d.document, d.context));
      coverThumbRef.current = d.coverThumb ?? null;
      const migrated = shell.migrateProjectPayload?.(d.document, d.comp) ?? {
        document: d.document,
        composition: d.comp,
      };
      const restoredDocument = migrated.document;
      const restoredComposition = migrated.composition;
      const wantsMain =
        (restoredComposition.shots ?? []).some((s) => !s.src) ||
        (!(restoredComposition.shots ?? []).length &&
          d.videoDurationSec != null);
      const primaryId = firstNarrativeAssetId(restoredDocument);
      const mainSig =
        (primaryId
          ? restoredDocument.assets[primaryId]?.locator.localSig
          : undefined) ?? d.videoSig;
      if (mainSig && wantsMain) videoSigRef.current = mainSig;
      committer.replace(restoredDocument, { origin: "hydrate", runtimeComposition: {
        ...restoredComposition,
        video: null,
      } });
      hydrateNativeSession(restoredDocument, restoredComposition);
      if (mainSig && wantsMain) {
        void loadLocalVideo(mainSig).then(async (f) => {
          if (f && pendingRestoreRef.current === d) {
            void pickVideoFile(f, { asSig: mainSig, reconnect: true });
            return;
          }
          if (f) return;
          const primaryCloudKey = primaryId ? restoredDocument.assets[primaryId]?.locator.cloudKey : undefined;
          if (primaryCloudKey) {
            toast.info(t("workbench.retrievingVideo"));
            const cf = await studioProviders().accountMedia.fetch(mainSig, { cloudKey: primaryCloudKey });
            if (cf && pendingRestoreRef.current === d) {
              void pickVideoFile(cf, { asSig: mainSig, reconnect: true });
              return;
            }
          }
        });
      }
    },
    [hydrateNativeSession, shell],
  );
  const autoRestoredRef = useRef(false);
  const [localAssetIndexSyncReady, setLocalAssetIndexSyncReady] =
    useState(false);
  useEffect(() => {
    if (!localAssetIndexSyncReady || !projectId) return;
    let cancelled = false;
    void Promise.all([
      listStudioGens(projectId, "image", 60).catch(() => []),
      listStudioGens(projectId, "video", 60).catch(() => []),
      listStudioGens(projectId, "audio", 60).catch(() => []),
    ]).then(([images, videos, audios]) => {
      if (cancelled) return;
      registerGeneratedAssets(generatedRecordsFromJobs([
        ...images.map((job) => ({ ...job, kind: "image" as const })),
        ...videos.map((job) => ({ ...job, kind: "video" as const })),
        ...audios.map((job) => ({ ...job, kind: "audio" as const })),
      ]));
    });
    return () => {
      cancelled = true;
    };
  }, [projectId, localAssetIndexSyncReady, registerGeneratedAssets]);
  const adoptedStockRef = useRef<string | null>(null);
  useEffect(() => {
    if (!localAssetIndexSyncReady || !projectId || adoptedStockRef.current === projectId) return;
    adoptedStockRef.current = projectId;
    const adopt = adoptableStockAssets(editorDocumentRef.current.assets, Date.now());
    if (!adopt.length) return;
    const known = new Set(localAssetIndexRef.current.map((entry) => entry.assetId));
    const fresh = adopt.map((item) => item.entry).filter((entry) => !known.has(entry.assetId));
    if (fresh.length) changeLocalAssetIndex([...fresh, ...localAssetIndexRef.current]);
    commit({ op: "agent.timeline", input: { tool: "register_media", input: { assets: adopt.map(({ id, kind, localSig }) => ({ id, kind, localSig })) } } }, { undo: "none" });
  }, [projectId, localAssetIndexSyncReady, changeLocalAssetIndex, commit, editorDocumentRef]);
  useEffect(() => {
    const next = runtimeTranscriptsFollowingDocument(editorDocumentRef.current, compRef.current, {
      main: asrRef.current,
      clips: clipAsrRef.current,
    });
    if (!next) return;
    if (next.clips !== clipAsrRef.current) {
      clipAsrRef.current = next.clips;
      setClipAsr(next.clips);
    }
    if (next.main !== asrRef.current) {
      asrRef.current = next.main;
      setAsrSentences(next.main);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editorDocument]);

  const captionDeriveRunRef = useRef<{ published: EditorDocumentV2 | null; runs: number }>({ published: null, runs: 0 });
  useEffect(() => {
    if (!bootDataReady) return;
    const before = editorDocumentRef.current;
    const chain = captionDeriveRunRef.current;
    chain.runs = chain.published === before ? chain.runs + 1 : 0;
    if (chain.runs >= CAPTION_DERIVE_MAX_CHAIN) {
      if (chain.runs === CAPTION_DERIVE_MAX_CHAIN) {
        console.error("[studio] caption derivation did not settle; relay paused for this document", {
          transcripts: JSON.stringify(before.semantics.transcripts).length,
          managedCaptionTrackId: before.semantics.managedCaptionTrackId,
          managedCaptionSource: before.semantics.managedCaptionSource,
        });
      }
      return;
    }
    const edit = commit({ op: "captions.edit", input: { ...transcriptInputsFor(before, asrRef.current, clipAsrRef.current) } }, { origin: "system", undo: "none" });
    if (edit.ok && editorDocumentRef.current !== before) {
      chain.published = editorDocumentRef.current;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    bootDataReady,
    asrSentences,
    clipAsr,
    comp.shots,
    comp.captionStyle,
    comp.width,
    comp.height,
    comp.blocks,
  ]);
  useEffect(() => {
    if (autoRestoredRef.current) return;
    autoRestoredRef.current = true;
    const seedUndo = () => {
      if (toolHost) return;
      void studioProviders().projects.checkpoints(projectId).then((kept) => {
        if (!kept.length || undoStackRef.current.length) return;
        const steps = undoFromCheckpoints(kept, editorDocumentRef.current, UNDO_CAP, (document) => shell.migrateProjectPayload?.(document, projectDocumentToComposition(document)).document ?? document);
        if (!steps.length) return;
        undoStackRef.current = steps;
        setUndoSeeded((count) => count + 1);
      }, (error) => console.warn("[studio] the steps before earlier agent turns could not be read:", error));
    };
    const applyRemote = (remote: StudioProjectDto) => {
      cloudSaveQueue.seed(remote);
      applyDraft(draftFromProject(remote));
      seedUndo();
      const pending = cloudSaveQueue.pendingTransactions;
      if (pending.length) {
        committer.rebase(editorDocumentRef.current, pending);
        void cloudSaveQueue.flush();
      }
    };
    void (async () => {
      const loadP = studioProviders().projects.load(projectId);
      const remote = await Promise.race([
        loadP,
        new Promise<undefined>((res) =>
          setTimeout(() => res(undefined), 15_000),
        ),
      ]);
      if (remote !== undefined) setLocalAssetIndexSyncReady(true);
      if (remote) {
        applyRemote(remote);
        return;
      }
      if (remote === undefined)
        toast.error(t("workbench.projectLoadingSlowly"));
      if (remote === undefined) {
        void loadP.then((late) => {
          setLocalAssetIndexSyncReady(true);
          if (!late) return;
          hydrateNativeSession(
            late.document,
            projectDocumentToComposition(late.document),
          );
          const untouched = !hasTimelineContent(compRef.current);
          if (untouched) {
            applyRemote(late);
            toast.success(t("workbench.projectReconnected"));
          }
          migrateTranscriptCues();
        });
      }
    })().finally(() => {
      migrateTranscriptCues();
      setBootDataReady(true);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!bootDataReady || !projectId) return;
    let dead = false;
    let timer: number | null = null;
    let request = 0;
    const scheduleIndexRefresh = () => {
      if (document.visibilityState !== "visible") return;
      const ticket = ++request;
      if (timer != null) window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        void cloudSaveQueue.whenIdle().then(async () => {
          if (cloudSaveQueueRef.current?.hasPending) return;
          const mutationRev = localAssetIndexMutationRevRef.current;
          const remote = await studioProviders().projects.load(projectId);
          if (
            dead ||
            ticket !== request ||
            mutationRev !== localAssetIndexMutationRevRef.current ||
            cloudSaveQueueRef.current?.hasPending
          )
            return;
          if (remote)
            setLocalAssetIndex(
              nativeProjectSharedLocalAssets(remote.document, remote.context),
            );
        });
      }, 1800);
    };
    window.addEventListener("focus", scheduleIndexRefresh);
    document.addEventListener("visibilitychange", scheduleIndexRefresh);
    return () => {
      dead = true;
      request += 1;
      if (timer != null) window.clearTimeout(timer);
      window.removeEventListener("focus", scheduleIndexRefresh);
      document.removeEventListener("visibilitychange", scheduleIndexRefresh);
    };
  }, [bootDataReady, projectId, setLocalAssetIndex]);

  const everCanvasContentRef = useRef(false);
  useEffect(() => {
    if (hasTimelineContent(comp)) everCanvasContentRef.current = true;
  }, [comp]);

  useEffect(() => {
    if (!bootDataReady || !projectId) return;
    const activation = cloudAutosaveActivationRef.current!.activation;
    if (!activation.active) return;
    const metadata = livePersistenceMetadataRef.current;
    const current = editorDocumentRef.current;
    const folded = applyEditorDocumentPersistenceMetadata({ projectId, document: current, ...metadata });
    if (canonicalEqual(folded, current)) return;
    commit({ op: "document.foldMetadata", input: metadata }, { origin: "system", undo: "none" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bootDataReady, projectId, editorDocument, localAssetIndexRev, videoFile]);

  useEffect(() => {
    if (!bootDataReady || !projectId) return;
    const activation = cloudAutosaveActivationRef.current!.activation;
    if (!activation.active) return activation.defer();
    if (migrationWriteBlockedRef.current) return;
    cloudSaveQueue.markDirty();
    const timer = window.setTimeout(() => {
      if (migrationWriteBlockedRef.current) return;
      void cloudSaveQueue.flush();
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [
    bootDataReady,
    comp,
    editorDocument,
    videoFile,
    projectId,
    localAssetIndexRev,
    asrSentences,
    clipAsr,
    projectOutputs.outputs,
    cloudSaveQueue,
  ]);

  const [startPrompt, setStartPrompt] = useState<string | null>(null);
  useEffect(() => {
    if (!bootDataReady || !projectId || toolHost) return;
    const prompt = takeAgentStartPrompt(projectId);
    if (prompt) setStartPrompt(prompt);
  }, [bootDataReady, projectId, toolHost]);
  const onStartPromptSent = useCallback(() => { acknowledgeAgentStartPrompt(projectId); setStartPrompt(null); }, [projectId]);
  const projectEdited = useMemo(() => documentIsEdited(editorDocument), [editorDocument]);

  useEffect(() => {
    if (!bootDataReady || !projectId) return;
    const semantics = committer.document.semantics;
    const ops: DocumentOp[] = [];
    if (semantics.brand === undefined) ops.push({ op: 'command', input: { command: { type: 'brand.set', brand: null } } });
    if (semantics.editingSkills === undefined && semantics.brand) ops.push({ op: 'command', input: { command: { type: 'editingSkills.set', ids: brandStartingSkills(semantics.brand) } } });
    if (ops.length) commit(ops, { origin: 'system', undo: 'none' });
  }, [bootDataReady, projectId, comp.brand, comp.editingSkills]);
  const setProjectBrand = useCallback((brand: PlaybookSnapshot | null) => {
    const edit = commit([
      { op: 'command', input: { command: { type: 'brand.set', brand } } },
      ...(documentIsEdited(editorDocumentRef.current) ? [] : [{ op: 'command' as const, input: { command: { type: 'editingSkills.set' as const, ids: resolveEditingRunConfig({ brand }).skills } } }]),
    ]);
    if (!edit.ok) toast.error(editorErrorMessage(edit.error));
  }, []);


  useEffect(() => {
    if (!projectId) return;
    const onHide = () => {
      if (
        document.visibilityState !== "hidden" ||
        migrationWriteBlockedRef.current
      )
        return;
      void cloudSaveQueue.flush();
    };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId]);

  useEffect(() => {
    const retryPendingSave = () => {
      if (migrationWriteBlockedRef.current) return;
      void cloudSaveQueue.flush();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") retryPendingSave();
    };
    window.addEventListener("online", retryPendingSave);
    window.addEventListener("focus", retryPendingSave);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", retryPendingSave);
      window.removeEventListener("focus", retryPendingSave);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [cloudSaveQueue]);

  const dockContent: Record<DockTab, ReactNode> = {
    chat: toolHost ? null : <div data-studio-chat-panel className="flex min-h-0 flex-1 flex-col"><StudioChat
                    key={projectId}
                    ref={chatRef}
                    projectId={projectId}
                    projectCover={projectCover}
                    onApplyCover={onApplyCover}
                    coverApplying={coverApplying}
                    coverScene={coverScene}
                    onOpenCover={openCoverScene}
                    localAssetIndex={localAssetIndexRef.current}
                    onInsertMedia={(m) => void insertPanelMedia({ type: m.type, url: m.url }, m.label)}
                    onAddFilesToProject={stableAddFilesToProject}
                    onUseAudio={(url, label) => void audioOps.mountAudioFromUrl(url, label)}
                    runTool={chatCbs.runTool}
                    getComp={getChatComp}
                    getDocument={getChatDocument}
                    startPrompt={startPrompt}
                    onStartPromptSent={onStartPromptSent}
                    projectEdited={projectEdited}
                    projectBrand={comp.brand}
                    onProjectBrand={setProjectBrand}
                    editingSkills={comp.editingSkills}
                    onEditingSkills={chatDocCbs.setEditingSkills}
                    timelineFramePickActive={timelineFramePickActive}
                    timelineFramePickBusy={timelineFramePickBusy}
                    timelineFramePickAvailable={
                      duration > 0 && hasTimelineContent(comp)
                    }
                    onTimelineFramePickActiveChange={setTimelineFramePickMode}
                    elements={chatMentionElements}
                  /></div>,
    assets: <div className="flex min-h-0 flex-1 flex-col"><AssetsPanel
                    comp={comp}
                    projectId={projectId}
                    localAssetIndex={
                      localAssetIndexKnownRef.current
                        ? localAssetIndexRef.current
                        : undefined
                    }
                    localAssetIndexSyncReady={localAssetIndexSyncReady}
                    onLocalAssetIndexChange={changeLocalAssetIndex}
                    onLocalAssetAvailable={acceptLocalAssetFile}
                    onMediaReplaced={(swaps) => void followReplacedMedia(swaps)}
                    onUseAsReference={(entry) => {
                      openChat();
                      chatRef.current?.beginGeneration("image");
                      chatRef.current?.insertMention(localAssetMentionRef(entry));
                    }}
                    videoSig={null}
                    mainSourceUrl={null}
                    hasMainSource={false}
                    onDeleteAsset={deleteAssetSource}
                    isSrcLive={srcLive}
                    loadingSigs={loadingSourceSigs}
                    onReconnectSource={(src, sig) =>
                      void reconnectSource(src, sig)
                    }
                    onInsert={(m, l, d) =>
                      void insertPanelMedia(m, l, undefined, d)
                    }
                    onInsertClip={(a) =>
                      void insertLibraryClipAt(a, tRef.current)
                    }
                    onInsertElement={insertGeneratedElement}
                    onInsertKit={(cid, props) =>
                      insertTemplateBlock(`kit:${cid}`, props)
                    }
                    onDragAsset={(asset) => { setDraggedPanelAsset(asset); setDragAsset(asset); }}
                    onOpenGeneration={(type, prompt) =>
                      openGeneration(type, prompt)
                    }
                    onUseAudio={(url, label, sig) =>
                      void audioOps
                        .mountAudioFromUrl(url, label, { sig })
                        .then((id) => id && setSelectedAudioId(id))
                    }
                    genRefreshTick={genRefreshTick}
                  /></div>,
    "caption-style": <CaptionStylePanel styleCtl={transcriptControls.styleCtl} active={captionsOn}
      generating={transcriptControls.generating} onPickPreset={transcriptControls.onPickPreset}
      script={transcriptPanel} section={captionSection} onSection={setCaptionSection} />,
    audio: <>{SoundPicker && replacingSound && <SoundPicker open projectId={projectId} current={{ label: replacingSound.label, durationSec: replacingSound.durationSec }}
                    onClose={() => setReplacingSound(null)}
                    onChoose={async ({ url, label }) => {
                      const id = await audioOps.replaceClipSource(replacingSound.id, url, label);
                      if (!id) throw new Error(t('panels.replaceSoundFailed'));
                      setSelectedAudioId(id); setReplacingSound(null);
                    }} />}
                  <MusicPanel
                    clips={comp.audioTracks ?? []}
                    selectedId={selectedAudioId}
                    usable={audioOps.clipUsable}
                    onPatch={(id, patch) => audioOps.patchClip(id, patch, { coalesce: `audio:${id}:${Object.keys(patch).join(",")}` })}
                    peakOf={(c) =>
                      c.sig ? (audioOps.clipPeaks.get(c.sig) ?? null) : null
                    }
                    shots={
                      selectedVisualClipId
                        ? selectedShot
                          ? [selectedShot]
                          : []
                        : (comp.shots ?? []).filter((sh) =>
                            selectedShotIds.has(sh.id),
                          )
                    }
                    onSetShotAudio={(patch: {
                      volumeDb?: number;
                      fadeInSec?: number;
                      fadeOutSec?: number;
                    }) => {
                      const ids =
                        selectedVisualClipId && selectedShot
                          ? [selectedShot.id]
                          : (comp.shots ?? [])
                              .filter((sh) => selectedShotIds.has(sh.id))
                              .map((sh) => sh.id);
                      if (!ids.length) return;
                      const undo = { coalesce: `shot-audio:${ids.join(",")}` };
                      for (const id of ids) setShotAudio(id, patch, undo);
                    }}
                    onReplaceSound={SoundPicker ? setReplacingSound : undefined}
                    loudness={{
                      targetLufs: comp.audioLoudness?.targetLufs ?? null,
                      busy: loudnessBusy,
                      onChange: (on) => void setMixLoudness(on),
                    }}
                    separation={(() => {
                      if (!studioProviders().separateVoice) return undefined;
                      const shot = selectedVisualClipId ? selectedShot : (comp.shots ?? []).filter((sh) => selectedShotIds.has(sh.id)).length === 1 ? (comp.shots ?? []).find((sh) => selectedShotIds.has(sh.id)) ?? null : null;
                      if (!voiceSplitTarget(shot)) return undefined;
                      return {
                        progress: voiceSplitProgress,
                        stems: voiceSplitStems,
                        start: (keep) => void separateVoice(keep, shot),
                        ...(studioProviders().separateStems ? { startStems: (keep: string[]) => void separateVoice(keep, shot) } : {}),
                        cancel: () => voiceSplitStopRef.current?.abort(),
                      };
                    })()}
                  /></>,
    transitions: <TransitionPanel
      effect={selectedTransition?.effect ?? null}
      direction={selectedTransition?.direction ?? "left"}
      selected={!!selectedTransition}
      onPick={pickTransition}
      onDirection={(direction) => {
        if (selectedTransitionIdRef.current) commitTransition({ type: "transitions.patch", id: selectedTransitionIdRef.current, patch: { direction } });
      }}
    />,
    effects: <PictureEffectsPanel
      document={editorDocument}
      selectedClipIds={effectSelection}
      frame={effectFrame}
      onApply={applyEffectUpdates}
      onPreview={previewEffectUpdates}
      editing={effectEdit}
      onEdit={editEffect}
    />,
  };
  const motionPanelClipId = floatWin === "shot" || floatWin === "layout" || floatWin === "color"
    ? selectedVisualClipId ?? selectedShot?.id ?? null
    : floatWin === "props"
      ? selectedCustomBlockId
      : floatWin === "text"
        ? selectedDisplayTextBlockId
        : floatWin === "anim"
          ? selectedId
          : null;
  const motionPanelPlacement = motionPanelClipId ? placementMotion(motionPanelClipId) : undefined;
  const clipMotionSection = motionPanelClipId ? (
    <ClipMotionList
      clipId={motionPanelClipId}
      items={clipMotion(editorDocument, motionPanelClipId)}
      {...(motionPanelPlacement ? { placement: motionPanelPlacement } : {})}
      onRemove={(kind) => {
        const result = commit({ op: "clip.clearMotion", input: { clipId: motionPanelClipId, kind } });
        if (!result.ok) toast.error(editorErrorMessage(result.error));
      }}
    />
  ) : null;
  const dockContextContent = <>{floatWin ? (
                  <div className="bg-panel flex h-8 shrink-0 items-center gap-1 px-2.5">
                    <span className="text-ink truncate px-1 text-[12px] font-medium">
                      {floatWin === "props"
                        ? t("workbench.editableProperties")
                        : floatWin === "text"
                        ? t("displayText.title")
                        : floatWin === "script"
                        ? t("workbench.smartScriptCut")
                        : floatWin === "anim"
                            ? t("workbench.assetMotion")
                            : floatWin === "captions"
                              ? t("panels.captions")
                              : floatWin === "layout"
                                ? t("panels.pipLayout")
                              : floatWin === "color"
                                ? t("panels.filters")
                              : floatWin === "shot"
                                ? (() => {
                                    const i = (comp.shots ?? []).findIndex(
                                      (s) => s.id === selectedShotId,
                                    );
                                    return (
                                      t("workbench.cameraFraming") +
                                      (i >= 0
                                        ? t("workbench.sceneN", { n: i + 1 })
                                        : "")
                                    );
                                  })()
                                : (() => {
                                      const cb = codeBlockId
                                        ? comp.blocks.find(
                                            (x) => x.id === codeBlockId,
                                          )
                                        : null;
                                      return t("workbench.sourceLabel", {
                                        label: cb?.label || codeBlockId || "",
                                      });
                                    })()}
                    </span>
                    <button
                      type="button"
                      onClick={() => setFloatWin(null)}
                      title={t("workbench.close")}
                      aria-label={t("workbench.closePanel")}
                      className="text-ink-4 hover:text-ink ml-auto rounded p-1"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ) : null}{clipMotionSection}{floatWin && (
                  <div className="flex min-h-0 flex-1">

                    {floatWin === "props" && selectedCustomBlock && (
                      <ComponentPropsPanel
                        block={selectedCustomBlock}
                        look={comp.look}
                        canvas={{ width: comp.width, height: comp.height }}
                        swatches={bgSwatches.map(([name, value]) => ({ label: t("panels.backgroundName", { name: t(name) }), value }))}
                        themeVars={effectiveThemeVars(getTheme(comp.theme), comp.palette)}
                        onBlockPatch={(patch) => selectedCustomBlock && patchInspectorBlock(selectedCustomBlock.id, patch)}
                        onValues={(next) => selectedCustomBlock && patchComponentValues(selectedCustomBlock.id, next)}
                        onLive={(message) => selectedCustomBlock && postPreview({ type: "hf:blockProps", blockId: selectedCustomBlock.id, ...message })}
                        onText={(key, value) => selectedCustomBlock && setSlot(selectedCustomBlock.id, key, value)}
                        onReplaceImage={(index) => selectedCustomBlock && void replaceCustomImg(selectedCustomBlock.id, index)}
                        onRemoveImage={(index) => selectedCustomBlock && patchCustomImg(selectedCustomBlock.id, index, () => "remove")}
                      />
                    )}
                    {floatWin === "text" && selectedDisplayTextBlock && (
                      <DisplayTextPanel
                        block={selectedDisplayTextBlock}
                        onPatch={patchDisplayText}
                        onPreset={(preset: DisplayTextPresetId, animation: DisplayTextAnimationId) =>
                          patchDisplayText({ preset, animation })
                        }
                      />
                    )}
                    {floatWin === "code" &&
                      (() => {
                        const cb = codeBlockId
                          ? comp.blocks.find((x) => x.id === codeBlockId)
                          : null;
                        return cb ? (
                          <ElementSourceEditor
                            key={cb.id}
                            block={cb}
                            boxPx={{ w: (cb.box?.w ?? 1) * comp.width, h: (cb.box?.h ?? 1) * comp.height }}
                            locked={genIds.has(cb.id)}
                            loop={codeLoop}
                            onLoop={toggleCodeLoop}
                            onDraft={(draft) => handleCodeDraft(cb.id, draft)}
                            onApply={(draft) => handleCodeApply(cb.id, draft)}
                            runAi={(instruction, draft, onNote) =>
                              runCodeAi(cb, instruction, draft, onNote)
                            }
                          />
                        ) : (
                          <div className="text-ink-4 flex flex-1 items-center justify-center gap-2 text-[12px]">
                            {t("workbench.elementDeleted")}
                            <button
                              type="button"
                              onClick={() => setFloatWin(null)}
                              className="text-ink underline"
                            >
                              {t("workbench.close")}
                            </button>
                          </div>
                        );
                      })()}
                    {floatWin === "shot" && selectedShot && (
                      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                        {selectedShot.src?.startsWith("blob:") &&
                          !clipFilesRef.current.has(selectedShot.src) && (
                            <div className="border-line flex items-center gap-2 border-b px-3 py-2">
                              <span className="text-ink-2 min-w-0 flex-1 text-[11px]">
                                {t("workbench.insertSourceMissing")}
                              </span>
                              <button
                                type="button"
                                onClick={() =>
                                  void reconnectSource(
                                    selectedShot.src!,
                                    selectedShot.srcSig,
                                  )
                                }
                                className="bg-accent shrink-0 rounded px-2.5 py-1 text-[11px] font-medium text-accent-foreground transition hover:brightness-110"
                              >
                                {t("workbench.rePickFile")}
                              </button>
                            </div>
                          )}
                        <ShotTreatmentPanel
                          shot={selectedShot}
                          source={pictureSourceSize(selectedShot.id)}
                          canvas={{ width: comp.width, height: comp.height }}
                          onSetPlacement={setShotPlacement}
                          onPreviewPlacement={postShotPlacement}
                          {...(placementMotion(selectedShot.id) ? { motion: placementMotion(selectedShot.id)! } : {})}
                          onSetFilter={setShotFilter}
                          onPreviewFilter={previewShotFilter}
                          effectEditing={effectEdit}
                          onEffectEdit={editEffect}
                          onSetAudio={setShotAudio}
                          speed={clipSpeedInDocument(editorDocument, selectedShot.id)}
                          onSetSpeed={setShotSpeed}
                          luts={documentLuts(editorDocument)}
                          onAddLut={addProjectLut}
                          {...(selectedShotClip
                            ? {
                                cutout: !!clipCutout(selectedShotClip),
                                onCutout: () => {
                                  const result = commit({ op: "clip.cutout", input: { clipId: selectedShotClip.id, on: true } });
                                  if (!result.ok) toast.error(editorErrorMessage(result.error));
                                },
                                ...(selectedShotClip.kind === "media" && cutoutPickerAvailable()
                                  ? { onChooseCutout: () => setCutoutPick({ clipId: selectedShotClip.id, frame: Math.round(tRef.current * editorDocumentRef.current.canvas.fps) }) }
                                  : {}),
                              }
                            : {})}
                        />
                        {studioProviders().improveVideo && qualitySource(selectedShot) && (
                          <VideoQualityRow
                            modes={studioProviders().improveVideo!.modes}
                            shortSide={qualitySource(selectedShot)!.shortSide}
                            running={qualityRun}
                            onStart={(action) => void improveShot(selectedShot, action)}
                            onCancel={() => qualityStopRef.current?.abort()}
                          />
                        )}
                      </div>
                    )}
                    {floatWin === "shot" && !selectedShot && selectedImageClip && (() => {
                      const target = pictureClipPlacement(editorDocument, selectedImageClip.clip.id);
                      return target ? (
                        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-auto p-3 text-[11.5px]">
                          <ClipPlacementPanel
                            clipId={target.clipId}
                            placement={target.placement}
                            source={target.source}
                            canvas={{ width: comp.width, height: comp.height }}
                            onSetPlacement={setShotPlacement}
                            onPreviewPlacement={postShotPlacement}
                            {...(placementMotion(target.clipId) ? { motion: placementMotion(target.clipId)! } : {})}
                          />
                        </div>
                      ) : null;
                    })()}
                    {floatWin === "color" && selectedImageClip && (
                      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto p-3 text-[11.5px]">
                        <ColorPanel
                          color={selectedImageClip.clip.filter}
                          luts={documentLuts(editorDocument)}
                          onCommit={(next) => setImageFilter(selectedImageClip.trackId, selectedImageClip.clip.id, next)}
                          onPreview={(next) => showImageGrade(selectedImageClip.clip.id, next)}
                          onAddLut={addProjectLut}
                        />
                        <AppliedEffects
                          color={selectedImageClip.clip.filter}
                          onCommit={(next) => setImageFilter(selectedImageClip.trackId, selectedImageClip.clip.id, next)}
                          onPreview={(next) => showImageGrade(selectedImageClip.clip.id, next)}
                          editing={effectEdit}
                          onEdit={editEffect}
                        />
                      </div>
                    )}
                    {floatWin === "layout" && selectedLayoutClip && (
                      <PipLayoutPanel
                        value={cutawayLayout(editorDocument, selectedLayoutClip.id)}
                        canvas={{ width: comp.width, height: comp.height }}
                        asset={(() => {
                          const metadata = editorDocument.assets[selectedLayoutClip.assetId]?.metadata;
                          return metadata?.width && metadata.height ? { width: metadata.width, height: metadata.height } : undefined;
                        })()}
                        onChange={(layout) => {
                          const result = commit({ op: "media.pipLayout", input: { clipId: selectedLayoutClip.id, layout } });
                          if (!result.ok) toast.error(editorErrorMessage(result.error));
                        }}
                      />
                    )}
                    {floatWin === "anim" &&
                      (() => {
                        const b = selectedId
                          ? comp.blocks.find((x) => x.id === selectedId)
                          : null;
                        if (!b) return null;
                        return (
                          <MediaAnimPanel
                            anim={
                              (b.slots.anim ?? {}) as {
                                enter?: string;
                                exit?: string;
                                dur?: number;
                              }
                            }
                            onChange={(patch) => {
                              const merged = setBlockAnim(b.id, patch);
                              if (!merged) return;
                              if (patch.enter !== undefined)
                                postPreview({
                                  type: "hf:animPreview",
                                  id: b.id,
                                  phase: "in",
                                  effect: patch.enter,
                                  dur: merged.dur ?? 0.5,
                                });
                              else if (patch.exit !== undefined)
                                postPreview({
                                  type: "hf:animPreview",
                                  id: b.id,
                                  phase: "out",
                                  effect: patch.exit,
                                  dur: merged.dur ?? 0.5,
                                });
                              else if (patch.dur !== undefined)
                                postPreview({
                                  type: "hf:animPreview",
                                  id: b.id,
                                  phase: "in",
                                  effect: merged.enter ?? "fade",
                                  dur: patch.dur,
                                });
                            }}
                          />
                        );
                      })()}
                  </div>
                )}</>;

  const captionsForSrt = captionsOn ? transcriptControls.rows : [];
  const downloadCaptionsSrt = () => {
    if (!captionsForSrt.length) return;
    const cue = (start: number, dur: number | undefined, text: string) => ({ startSec: start, endSec: start + (dur ?? 2), text });
    const base = (projectOutputs.outputs.active.title || t("workbench.untitledOutput")).replace(/[\\/:*?"<>|]+/g, "-");
    const save = (text: string, file: string) => {
      const url = URL.createObjectURL(new Blob([text], { type: "application/x-subrip" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = file;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    };
    save(toSrt(captionsForSrt.map((row) => cue(row.editedStart, row.dur, row.text))), `${base}.srt`);
    const translated = captionsForSrt.flatMap((row) => (row.sub ? [cue(row.editedStart, row.dur, row.sub)] : []));
    if (translated.length) save(toSrt(translated), `${base}-translation.srt`);
  };

  const [nleExport, setNleExport] = useState<NleExportState | null>(null);
  const nleCancelRef = useRef(false);
  const startNleExport = async () => {
    if (nleExport?.phase === "running") return;
    nleCancelRef.current = false;
    setNleExport({ phase: "running", stage: "media", pct: 0 });
    const span = { media: [0, 30], graphics: [30, 90], package: [90, 100] } as const;
    try {
      await prepareExportAssets(editorDocumentRef.current);
      const rows = isCaptionsOn(compRef.current) ? transcriptControls.rows : [];
      const cue = (start: number, dur: number | undefined, text: string) => ({ startSec: start, endSec: start + (dur ?? 2), text });
      const result = await buildNlePackage({
        document: editorDocumentRef.current,
        comp: compRef.current,
        title: projectOutputs.outputs.active.title || t("workbench.untitledOutput"),
        assetFile: async (asset) => {
          const url = resolveAssetUrl(asset);
          if (!url) return null;
          const type = asset.kind === "audio" ? "audio/mpeg" : asset.kind === "image" ? "image/png" : "video/mp4";
          return (await materializeRemoteMedia(url, { name: asset.label || asset.id, type })).file;
        },
        captions: rows.map((row) => cue(row.editedStart, row.dur, row.text)),
        translatedCaptions: rows.flatMap((row) => (row.sub ? [cue(row.editedStart, row.dur, row.sub)] : [])),
        shouldCancel: () => nleCancelRef.current,
        onProgress: (stage, done, total) => {
          const [from, to] = span[stage];
          setNleExport({ phase: "running", stage, pct: Math.round(from + ((to - from) * done) / Math.max(1, total)) });
        },
      });
      downloadBlob(result.blob, result.fileName);
      setNleExport({ phase: "done", notes: result.notes, fileName: result.fileName });
    } catch (error) {
      if (error instanceof NleExportCanceled || nleCancelRef.current) {
        setNleExport(null);
        return;
      }
      setNleExport({ phase: "error", message: error instanceof Error ? error.message : String(error) });
    }
  };

  const exportControls = <TooltipProvider delayDuration={200}>
            <div className="flex shrink-0 items-center gap-2">
              <div className="flex shrink-0 items-center">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => { setExportRange(null); setExportOpen(true); }}
                      disabled={exporting || !hasContent}
                      className="border-accent bg-accent text-accent-foreground hover:bg-accent/90 inline-flex shrink-0 items-center gap-1.5 rounded-l-md border px-2.5 py-1.5 text-[12px] font-medium transition-colors disabled:opacity-50"
                    >
                      {exporting ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <FileVideo size={14} />
                      )}{" "}
                      {exporting
                        ? exportStage === "preparing" ? t("workbench.exportPreparingShort") : t("workbench.exportingPctShort", { pct: exportPct })
                        : t("workbench.export")}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{t("tools.export_video.label")}</TooltipContent>
                </Tooltip>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      disabled={exporting}
                      title={t("workbench.moreExportOptions")}
                      aria-label={t("workbench.moreExportOptions")}
                      className="border-accent bg-accent text-accent-foreground hover:bg-accent/90 -ml-px inline-flex shrink-0 items-center justify-center self-stretch rounded-r-md border border-l-accent-foreground/20 px-1.5 transition-colors disabled:opacity-50 data-[state=open]:bg-accent/90"
                    >
                      <MoreHorizontal size={13} />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="end"
                    sideOffset={5}
                    className="min-w-[140px] text-[12px]"
                  >
                    <DropdownMenuItem
                      disabled={!batchExportableOutputs.length}
                      onSelect={openBatchExport}
                      className="text-[12px]"
                    >
                      <Layers size={13} />
                      {t("workbench.batchExport")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!hasContent || nleExport?.phase === "running"}
                      onSelect={() => { void startNleExport(); }}
                      className="text-[12px]"
                    >
                      <FolderOutput size={13} />
                      {t("workbench.exportForEditors")}
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      disabled={!captionsForSrt.length}
                      onSelect={downloadCaptionsSrt}
                      className="text-[12px]"
                    >
                      <Captions size={13} />
                      {t("workbench.downloadCaptionsSrt")}
                    </DropdownMenuItem>
                    {project?.onOpenFolder && <>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={project.onOpenFolder} className="text-[12px]">
                        <FolderOpen size={13} />
                        {t("workbench.openFolder")}
                      </DropdownMenuItem>
                    </>}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <NleExportDialog
                state={nleExport}
                onCancel={() => { nleCancelRef.current = true; }}
                onClose={() => setNleExport(null)}
              />
              <BatchExportDialog
                open={batchExportOpen}
                onOpenChange={setBatchExportOpen}
                outputs={batchExportableOutputs}
                selected={batchSelected}
                onToggleSelect={toggleBatchSelect}
                onToggleAll={toggleBatchSelectAll}
                opts={exportOpts}
                onOptsChange={setExportOpts}
                batch={outputBatch}
                exportPct={exportPct}
                onStart={startBatchExport}
                onCancel={cancelBatchExport}
              />
              <Dialog
                open={exportOpen}
                onOpenChange={(v) => {
                  if (!v && exporting) return;
                  setExportOpen(v);
                  if (!v) setExportRange(null);
                }}
              >
                <DialogContent
                  className="max-w-[320px]"
                  showCloseButton={!exporting}
                >
                  <DialogHeader>
                    <DialogTitle>{t("tools.export_video.label")}</DialogTitle>
                  </DialogHeader>
                  {exporting ? (
                    <div className="flex flex-col gap-3">
                      <div className="bg-line h-1.5 overflow-hidden rounded-full">
                        {exportStage === "preparing" ? (
                          <div className="bg-accent h-full w-1/3 animate-pulse rounded-full" />
                        ) : (
                          <div
                            className="bg-accent h-full rounded-full transition-[width] duration-300 ease-out"
                            style={{ width: `${exportPct}%` }}
                          />
                        )}
                      </div>
                      <p className="text-ink-3 text-[12px]">
                        {exportStage === "preparing"
                          ? t("workbench.exportPreparing")
                          : exportStage === "sound"
                            ? t("workbench.exportSoundPct", { pct: exportPct })
                            : t("workbench.renderingPctDownloads", { pct: exportPct })}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          cancelExport();
                          setExportOpen(false);
                        }}
                        className="border-line text-ink-2 hover:text-ink inline-flex items-center justify-center gap-1.5 rounded-md border px-3 py-2 text-[13px]"
                      >
                        <X size={14} /> {t("workbench.cancelExport")}
                      </button>
                    </div>
                  ) : (
                    <div className="flex flex-col gap-3">
                      {exportRange && (
                        <div
                          data-export-range-banner
                          className="border-accent/35 bg-accent/10 text-ink flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="truncate font-medium">
                            {t("workbench.exportRangeLabel", {
                              from: formatRangeStamp(exportRange.startSec),
                              to: formatRangeStamp(exportRange.endSec),
                              dur: Math.max(0.1, exportRange.endSec - exportRange.startSec).toFixed(1),
                            })}
                          </span>
                          <button
                            type="button"
                            onClick={() => setExportRange(null)}
                            className="text-ink-3 hover:text-ink shrink-0 text-[11px] underline"
                          >
                            {t("workbench.exportRangeReset")}
                          </button>
                        </div>
                      )}
                      <ExportOptRow
                        label={t("chatGen.resolution")}
                        value={exportCap ? Math.min(exportOpts.res, exportCap) : exportOpts.res}
                        options={[
                          [2160, "4K"],
                          [1440, "2K"],
                          [1080, "1080p"],
                          [720, "720p"],
                          [540, "540p"],
                        ]}
                        onPick={(res) => setExportOpts((o) => ({ ...o, res }))}
                        locked={(res) => !!exportCap && res > exportCap}
                        onLocked={(_res, text) => { setExportOpen(false); void offerMembership(t("workbench.exportAtResolution", { res: text }), t("workbench.exportAboveCapBody", { cap: exportCap ?? 0 })); }}
                      />
                      <ExportOptRow
                        label={t("workbench.frameRate")}
                        value={exportOpts.fps}
                        options={[
                          [24, "24"],
                          [30, "30"],
                          [60, "60"],
                        ]}
                        onPick={(fps) => setExportOpts((o) => ({ ...o, fps }))}
                      />
                      <ExportOptRow
                        label={t("workbench.format")}
                        value={exportOpts.format}
                        options={[
                          ["mp4", "MP4"],
                          ["mov", "MOV"],
                          ["webm", "WebM"],
                          ...studioProviders().nativeExport.formats.filter((format) => format !== "h264").map((format) => [format, format === "prores" ? "ProRes" : "HEVC"] as [ExportRenderOpts["format"], string]),
                        ]}
                        onPick={(format) =>
                          setExportOpts((o) => ({ ...o, format }))
                        }
                      />
                      {projectCover && (
                        <SceneSwitch
                          label={t("workbench.exportCoverFirst")}
                          checked={!!exportOpts.cover}
                          onChange={(cover) => setExportOpts((o) => ({ ...o, cover }))}
                        />
                      )}
                      {!canChooseExportFile() && (
                        <p className="text-ink-4 text-[11px] leading-relaxed">
                          {t("workbench.downloadsAutomaticallyWhenExport")}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          void exportVideo(exportOpts, undefined, {
                            chooseFile: true,
                            ...(exportRange ? { range: exportRange } : {}),
                          }).then(
                            (result) => {
                              if (!result.dismissed) {
                                setExportOpen(false);
                                setExportRange(null);
                              }
                            },
                            () => setExportOpen(false),
                          );
                        }}
                        className="bg-primary text-primary-foreground inline-flex items-center justify-center gap-1.5 rounded-md px-3 py-2 text-[13px] font-medium hover:opacity-90"
                      >
                        <Download size={14} /> {t("workbench.startExport")}
                      </button>
                    </div>
                  )}
                </DialogContent>
              </Dialog>
              {exporting && !exportOpen && (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => {
                        cancelExport();
                      }}
                      className="text-ink-3 hover:text-ink shrink-0 rounded p-1"
                    >
                      <X size={14} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {t("workbench.stopRendering")}
                  </TooltipContent>
                </Tooltip>
              )}
            </div>
  </TooltipProvider>;

  return (
    <div ref={workspaceRowRef} data-studio-workspace className="studio-scope bg-bg relative flex h-full min-h-0 w-full flex-col gap-1.5 overflow-hidden p-1.5">
      {cutoutPick && (
        <CutoutPicker
          open
          clipId={cutoutPick.clipId}
          frame={cutoutPick.frame}
          document={editorDocument}
          onCommit={(next) => committer.commit({ op: "document.replace", input: { document: next } }, { origin: "user" }).ok}
          onClose={() => setCutoutPick(null)}
        />
      )}
      <CoverSceneDialog canvas={editorDocument.canvas} open={coverSceneOpen} scene={coverScene} applied={projectCover} busy={coverSceneBusy || coverApplying} onClose={() => setCoverSceneOpen(false)} onPrepare={prepareCoverScene} onSaveDraft={saveCoverDraft} onLoadFrames={loadCoverFrames} onPreviewFrame={previewCoverFrame} onGenerate={generateCoverScene} onApply={onApplyCover} onApplyFrame={applyCoverFrame} />
      <StudioBootOverlay dataReady={bootDataReady} />
      <ProjectTopBar project={project ? { ...project, onOpenFolder: undefined } : project} backHref={backHref}
        center={surfaces.kinds.length ? <WorkSurfaceTabs shell={surfaces} dragging={!!dragAsset} /> : undefined}
        end={<>
          {!AccountControls && themeToggle}
          <div data-studio-export-controls hidden={surfaceAway} inert={surfaceAway} className="contents">{exportControls}</div>
          {AccountControls ? <AccountControls busy={bridgeToolsInFlight > 0} /> : CreditsBalance && <CreditsBalance busy={bridgeToolsInFlight > 0} />}
          {accountMenu && <div data-studio-account className="shrink-0">{accountMenu}</div>}
        </>} />
      <div data-studio-body className="flex min-h-0 min-w-0 flex-1 gap-1.5">
      <input
        type="file"
        accept={mediaAccept("video")}
        data-pireel-video-input
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.currentTarget.value = "";
          if (f) void pickVideoFile(f);
        }}
      />
          <WorkbenchDockPanel id="editor" side="left" visible={leftPanelVisible} width={columnWidths.left} onResize={(width) => resizeColumn("left", width)}>
            {dockContent.chat}
          </WorkbenchDockPanel>
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <input
          ref={fileInputRef}
          type="file"
          accept={mediaAccept("video")}
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void pickVideoFile(f);
            e.target.value = "";
          }}
        />

        <div className={`${surfaceAway ? "" : "mb-1.5 "}flex min-h-0 min-w-0 flex-1 gap-1.5`}>
          <div data-studio-preview hidden={surfaceAway} inert={manualEditingLocked || coverSceneOpen || surfaceAway} className={`isolate bg-canvas flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-sm`}>
            <div className="flex min-h-0 min-w-0 flex-1 p-3">
              <div
                ref={previewAreaRef}
                className="relative flex min-h-0 min-w-0 flex-1 items-center justify-center"
              >
                <SourceDownloadNotice sigs={loadingSourceSigs} />
                <div className="absolute bottom-2 right-2 z-[60]" data-cap-keep>
                  {ratioOpen && (
                    <div className="border-popup-line bg-panel absolute bottom-8 right-0 flex w-[60px] flex-col overflow-hidden rounded-md border shadow-lg">
                      <button
                        type="button"
                        onClick={applySourceCanvasRatio}
                        className={`whitespace-nowrap px-3 py-1.5 text-left text-[11.5px] transition ${
                          followsFirstSource
                            ? "bg-panel-2/35 text-ink font-medium"
                            : "text-ink-3 hover:bg-panel-2 hover:text-ink"
                        }`}
                      >
                        {t("workbench.ratioFollowSource")}
                      </button>
                      {CANVAS_RATIOS.map((r) => (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => applyCanvasRatio(r.w, r.h)}
                          className={`whitespace-nowrap px-3 py-1.5 text-left text-[11.5px] transition ${
                            currentRatioId === r.id
                              ? "bg-panel-2/35 text-ink font-medium"
                              : "text-ink-3 hover:bg-panel-2 hover:text-ink"
                          }`}
                        >
                          {r.id}
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => setRatioOpen((v) => !v)}
                    title={t("workbench.canvasRatio")}
                    className="border-line bg-panel/90 text-ink-2 hover:text-ink inline-flex h-[24px] w-[60px] items-center justify-center whitespace-nowrap rounded-md border px-2 text-[11px] backdrop-blur"
                  >
                    {followsFirstSource ? t("workbench.ratioFollowSource") : currentRatioId ?? t("workbench.ratioCustom")}
                  </button>
                </div>

                <div
                  ref={stageBoxRef}
                  data-cap-keep
                  data-block-selection-keep
                  className="relative"
                  style={{ width: boxW, height: boxH }}
                >
                  {!hasContent && (
                    <button
                      type="button"
                      data-pireel-video-trigger
                      onClick={() => fileInputRef.current?.click()}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={(e) => {
                        e.preventDefault();
                        const f = e.dataTransfer.files?.[0];
                        if (f) void pickVideoFile(f);
                      }}
                      className="border-line bg-panel/90 text-ink-3 hover:border-ink-3 hover:text-ink absolute left-1/2 top-1/2 z-20 flex w-[min(78%,320px)] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-5 py-6 shadow-lg backdrop-blur-sm transition"
                    >
                      {busyImport ? (
                        <Loader2 size={24} className="animate-spin" />
                      ) : (
                        <Upload size={24} />
                      )}
                      <div className="text-[12px] font-medium">
                        {busyImport
                          ? t("workbench.reading")
                          : t("workbench.startWithAnyMedia")}
                      </div>
                    </button>
                  )}
                  <div
                    className={`absolute inset-0 overflow-hidden shadow-xl ring-1 ring-black/20 ${
                      hasContent
                        ? ""
                        : "bg-canvas bg-[radial-gradient(circle_at_center,var(--color-line)_0_1px,transparent_1.5px)] bg-[length:14px_14px]"
                    }`}
                    style={
                      hasContent
                        ? { background: EMPTY_VIDEO_GROUND }
                        : undefined
                    }
                  >
                    {}
                    {([0, 1] as const).map((i) => (
                      <div
                        key={`${i}:${bufs.revs[i]}`}
                        ref={(el) => attachStageHost(i, el)}
                        data-hyperframes-preview={i}
                        className={
                          bufs.active === i ? "" : "pointer-events-none"
                        }
                        style={{
                          position: "absolute",
                          left: 0,
                          top: 0,
                          width: bufs.dims[i].w,
                          height: bufs.dims[i].h,
                          background: "transparent",
                          transform: `scale(${fit})`,
                          transformOrigin: "top left",
                          zIndex: bufs.active === i ? 2 : 1,
                          visibility: hasContent ? "visible" : "hidden",
                          outline: "none",
                        }}
                      />
                    ))}
                  </div>
                  {pendingInsert && rebuilding && (
                    <div
                      className="pointer-events-none absolute z-10"
                      style={{
                        left: `${pendingInsert.x * 100}%`,
                        top: `${pendingInsert.y * 100}%`,
                        width: `${pendingInsert.w * 100}%`,
                        height: `${pendingInsert.h * 100}%`,
                      }}
                    >
                      <div className="border-accent/70 flex h-full w-full items-center justify-center rounded-md border-2 border-dashed bg-black/20">
                        <span className="flex items-center gap-1.5 rounded-full bg-black/60 px-2.5 py-1 text-[11px] text-white">
                          <Loader2 size={12} className="animate-spin" />{" "}
                          {t("common.inserting")}
                        </span>
                      </div>
                    </div>
                  )}
                  {rebuilding && (
                    <div className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2">
                      <span className="flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1 text-[11px] text-white shadow">
                        <Loader2 size={12} className="animate-spin" />{" "}
                        {t("workbench.updatingCanvas")}
                      </span>
                    </div>
                  )}
                  {!canvasGeometrySettled && (
                    <div
                      aria-hidden
                      className="absolute inset-0 z-40 cursor-wait"
                    />
                  )}
                  {slipTwoUp && (
                    <SlipTwoUpOverlay
                      source={slipTwoUp.source}
                      startSec={slipTwoUp.startSec}
                      endSec={slipTwoUp.endSec}
                    />
                  )}
                  {effectRegionEditor?.boxes.map((box, index) =>
                    index === effectRegionEditor.current ? null : (
                      <div
                        key={index}
                        data-effect-area={index}
                        className="ring-accent/50 hover:ring-accent/80 absolute z-30 cursor-pointer ring-2"
                        style={boxSelectionRect(box, boxW, boxH, 0)}
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          effectRegionEditor.choose(index);
                        }}
                      />
                    ),
                  )}
                  {effectRegionEditor && (
                    <BoxEditOverlay
                      box={effectRegionEditor.drag(true).box}
                      stageW={boxW}
                      stageH={boxH}
                      overlayRef={rotateOverlayRef}
                      bodyMove
                      outset={0}
                      onMovePointerDown={(event) => canvasGripDrag(event, effectRegionEditor.drag(true))}
                      onScalePointerDown={(event, sgnX, sgnY) => canvasScaleDrag(event, effectRegionEditor.drag(false), sgnX, sgnY)}
                      onEdgePointerDown={(event, side) => canvasEdgeDrag(event, effectRegionEditor.drag(false), side)}
                      toolbar={
                        <div className="border-popup-line bg-panel flex items-center gap-1 rounded-lg border p-1 shadow-lg">
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              effectRegionEditor.remove();
                            }}
                            title={t("panels.effects.removeArea")}
                            aria-label={t("panels.effects.removeArea")}
                            className="text-ink-3 hover:bg-panel-2 hover:text-ink inline-flex size-7 items-center justify-center rounded"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      }
                    />
                  )}
                  {!effectRegionEditor &&
                    !playing &&
                    !scrubHideSel &&
                    selectedCanvasMedia &&
                    (scrubActive ||
                      (canvasPreviewSec >=
                        selectedCanvasMedia.startSec - 1e-3 &&
                        canvasPreviewSec <
                          selectedCanvasMedia.endSec + 1e-3)) && (
                      <BoxEditOverlay
                        box={selectedCanvasMedia.box}
                        stageW={boxW}
                        stageH={boxH}
                        overlayRef={rotateOverlayRef}
                        bodyMove
                        outset={0}
                        onMovePointerDown={(event) => {
                          const host = stageHostsRef.current[bufsRef.current.active];
                          const hit = host?.hitTest(event.clientX, event.clientY)?.closest("[data-composition-id], [data-hf-visual-clip]");
                          const other = hit
                            && hit.id !== selectedCanvasMedia.elementId
                            && !["root", "vid"].includes(hit.getAttribute("data-composition-id") ?? "");
                          if (other) {
                            const rect = host!.element.getBoundingClientRect();
                            postPreview({
                              type: "hf:pickAt",
                              x: (event.clientX - rect.left) / Math.max(1, rect.width),
                              y: (event.clientY - rect.top) / Math.max(1, rect.height),
                            });
                            return;
                          }
                          canvasGripDrag(event, {
                            box: selectedCanvasMedia.box,
                            onLive: (box) =>
                              previewMediaCanvasBox(selectedCanvasMedia, box),
                            onCommit: (box) =>
                              setMediaCanvasBox(selectedCanvasMedia, box),
                            onPick: (x, y) =>
                              postPreview({ type: "hf:pickAt", x, y }),
                          });
                        }}
                        onScalePointerDown={(event, sgnX, sgnY) =>
                          canvasScaleDrag(
                            event,
                            {
                              box: selectedCanvasMedia.box,
                              onLive: (box) =>
                                previewMediaCanvasBox(selectedCanvasMedia, box),
                              onCommit: (box) =>
                                setMediaCanvasBox(selectedCanvasMedia, box),
                            },
                            sgnX,
                            sgnY,
                          )
                        }
                        onEdgePointerDown={(event, side) =>
                          canvasEdgeDrag(
                            event,
                            {
                              box: selectedCanvasMedia.box,
                              onLive: (box) =>
                                previewMediaCanvasBox(selectedCanvasMedia, box),
                              onCommit: (box) =>
                                setMediaCanvasBox(selectedCanvasMedia, box),
                            },
                            side,
                          )
                        }
                        toolbar={
                          selectedCanvasMedia.assetKind === "video" || selectedCanvasMedia.kind === "media" ? (
                            <div className="border-popup-line bg-panel flex items-center gap-1 rounded-lg border p-1 shadow-lg">
                              {selectedCanvasMedia.kind === "media" && (
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    if (floatWin === "layout") setFloatWin(null);
                                    else {
                                      selectVisualClip(selectedCanvasMedia.clipId);
                                      setFloatWin("layout");
                                    }
                                  }}
                                  title={t("panels.pipLayout")}
                                  aria-label={t("panels.pipLayout")}
                                  className={`inline-flex size-7 items-center justify-center rounded ${
                                    floatWin === "layout"
                                      ? "bg-panel-2/35 text-ink"
                                      : "text-ink-3 hover:bg-panel-2 hover:text-ink"
                                  }`}
                                >
                                  <PictureInPicture2 size={14} />
                                </button>
                              )}
                              {selectedCanvasMedia.assetKind === "image" && (
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    if (floatWin === "shot") setFloatWin(null);
                                    else openShotSettings(selectedCanvasMedia.clipId);
                                  }}
                                  title={t("workbench.cameraFraming")}
                                  aria-label={t("workbench.cameraFraming")}
                                  className={`inline-flex size-7 items-center justify-center rounded-md ${
                                    floatWin === "shot"
                                      ? "bg-panel-2/35 text-ink"
                                      : "text-ink-3 hover:bg-panel-2 hover:text-ink"
                                  }`}
                                >
                                  <Frame size={14} />
                                </button>
                              )}
                              {selectedCanvasMedia.assetKind === "image" && (
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    if (floatWin === "color") setFloatWin(null);
                                    else {
                                      selectVisualClip(selectedCanvasMedia.clipId);
                                      setFloatWin("color");
                                    }
                                  }}
                                  title={t("panels.filters")}
                                  aria-label={t("panels.filters")}
                                  className={`inline-flex size-7 items-center justify-center rounded ${
                                    floatWin === "color"
                                      ? "bg-panel-2/35 text-ink"
                                      : "text-ink-3 hover:bg-panel-2 hover:text-ink"
                                  }`}
                                >
                                  <Palette size={14} />
                                </button>
                              )}
                              {selectedCanvasMedia.assetKind === "video" && <>
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  if (floatWin === "shot") setFloatWin(null);
                                  else
                                    openShotSettings(
                                      selectedCanvasMedia.clipId,
                                    );
                                }}
                                title={t("workbench.cameraFraming")}
                                aria-label={t("workbench.cameraFraming")}
                                className={`inline-flex size-7 items-center justify-center rounded ${
                                  floatWin === "shot"
                                    ? "bg-panel-2/35 text-ink"
                                    : "text-ink-3 hover:bg-panel-2 hover:text-ink"
                                }`}
                              >
                                <Frame size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={(event) => {
                                  event.stopPropagation();
                                  openAudioTab();
                                }}
                                title={t("panels.videoSound")}
                                aria-label={t("panels.videoSound")}
                                className={`inline-flex size-7 items-center justify-center rounded ${
                                  !floatWin && libTab === "audio"
                                    ? "bg-panel-2/35 text-ink"
                                    : "text-ink-3 hover:bg-panel-2 hover:text-ink"
                                }`}
                              >
                                <AudioLines size={14} />
                              </button>
                              </>}
                            </div>
                          ) : undefined
                        }
                      />
                    )}
                  {!playing &&
                    !scrubHideSel &&
                    (() => {
                      const sb = selectedId
                        ? comp.blocks.find((b) => b.id === selectedId)
                        : null;
                      if (!sb || !selOnScreen(sb)) return null;
                      if (isSentenceCaption(sb)) {
                        const subSelected =
                          capSelPart === "sub" &&
                          typeof sb.slots.sub === "string" &&
                          !!sb.slots.sub;
                        const csSel = resolveCaptionStyle(comp);
                        const selWords = (sb.slots.words ?? []) as {
                          text: string;
                          start: number;
                          end: number;
                        }[];
                        const mainPresetSel0 = getCaptionPreset(csSel.preset);
                        const mainPresetSel =
                          csSel.bg === undefined
                            ? mainPresetSel0
                            : { ...mainPresetSel0, bg: csSel.bg ?? undefined };
                        const mainLines =
                          sb.slots.cue === true && selWords.length && mainPresetSel.stack
                            ? Math.max(
                                1,
                                captionStackRows(
                                  selWords,
                                  mainPresetSel,
                                  csSel.wPct ?? 56,
                                  csSel.scale,
                                  comp.width,
                                  { bold: csSel.bold, font: csSel.font },
                                ).reduce((sum, _row, k) => sum + captionStackScale(mainPresetSel.stack!, k), 0),
                              )
                          : sb.slots.cue === true && selWords.length
                            ? Math.max(
                                1,
                                captionLineSegments(
                                  selWords,
                                  mainPresetSel,
                                  csSel.wPct ?? 56,
                                  csSel.scale,
                                  comp.width,
                                  { bold: csSel.bold, font: csSel.font },
                                ).length,
                              )
                            : 1;
                        const subStyleSel = (() => {
                          const base = resolveSubCaptionStyle(comp);
                          if (csSel.sub?.yPct != null) return base;
                          const subText0 =
                            typeof sb.slots.sub === "string"
                              ? sb.slots.sub
                              : "";
                          if (!subText0) return base;
                          const subPBase = getCaptionPreset(base.preset);
                          const subP0 =
                            base.bg === undefined
                              ? subPBase
                              : { ...subPBase, bg: base.bg ?? undefined };
                          const n0 = Math.max(
                            1,
                            captionLineSegments(
                              wordsFromText(subText0, 0, 1),
                              subP0,
                              base.wPct ?? 56,
                              base.scale,
                              comp.width,
                              { bold: base.bold, font: base.font },
                            ).length,
                          );
                          if (n0 <= 1) return base;
                          const subFs0 = Math.max(
                            9,
                            Math.round(BASE_CAPTION_FONT_PX * base.scale),
                          );
                          const extra =
                            (subFs0 * 1.35 + Math.round(subFs0 * 0.15)) *
                            (n0 - 1);
                          return {
                            ...base,
                            yPct: Math.min(
                              99,
                              base.yPct + (extra / comp.height) * 100,
                            ),
                          };
                        })();
                        const subText =
                          typeof sb.slots.sub === "string" ? sb.slots.sub : "";
                        const subPresetSel0 = getCaptionPreset(
                          subStyleSel.preset,
                        );
                        const subPresetSel =
                          subStyleSel.bg === undefined
                            ? subPresetSel0
                            : {
                                ...subPresetSel0,
                                bg: subStyleSel.bg ?? undefined,
                              };
                        const subLines = subText
                          ? Math.max(
                              1,
                              captionLineSegments(
                                wordsFromText(subText, 0, 1),
                                subPresetSel,
                                subStyleSel.wPct ?? 56,
                                subStyleSel.scale,
                                comp.width,
                                { bold: subStyleSel.bold, font: subStyleSel.font },
                              ).length,
                            )
                          : 1;
                        return (
                          <>
                            {subSelected && (
                              <CaptionEditOverlay
                                style={subStyleSel}
                                compH={comp.height}
                                stageW={boxW}
                                stageH={boxH}
                                measured={capSubMeasure}
                                lines={subLines}
                                metrics={{
                                  line: 1.35,
                                  padY: 0.18,
                                  rowGap: 0.15,
                                }}
                                onChange={(patch) => {
                                  const keep =
                                    compRef.current.captionStyle?.sub ?? {};
                                  setCaptionStyle({
                                    sub: { ...keep, ...patch },
                                  });
                                }}
                                onLive={(v) =>
                                  postPreview({
                                    type: "hf:capSubStyle",
                                    xPct: v.xPct ?? 50,
                                    yPct: v.yPct,
                                    ...(v.hPct ? { hPct: v.hPct } : {}),
                                  })
                                }
                              />
                            )}
                            {!subSelected && (
                              <CaptionEditOverlay
                                style={resolveCaptionStyle(comp)}
                                compH={comp.height}
                                stageW={boxW}
                                stageH={boxH}
                                measured={capMeasure}
                                lines={mainLines}
                                onChange={setCaptionStyle}
                                onLive={(s) =>
                                  postPreview({
                                    type: "hf:capStyle",
                                    xPct: s.xPct ?? 50,
                                    yPct: s.yPct,
                                    ...(s.hPct ? { hPct: s.hPct } : {}),
                                  })
                                }
                              />
                            )}
                          </>
                        );
                      }
                      if (!sb.box) return null;
                      if (genIds.has(sb.id)) {
                        return (
                          <div
                            className="pointer-events-none absolute z-10 flex items-center justify-center"
                            style={{
                              left: sb.box.x * boxW,
                              top: sb.box.y * boxH,
                              width: sb.box.w * boxW,
                              height: sb.box.h * boxH,
                            }}
                          >
                            <span className="inline-flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white/90">
                              <Loader2 size={10} className="animate-spin" />{" "}
                              {t("workbench.generating")}
                            </span>
                          </div>
                        );
                      }
                      return (
                        <BoxEditOverlay
                          box={sb.box}
                          stageW={boxW}
                          stageH={boxH}
                          rotation={sb.rotation}
                          overlayRef={rotateOverlayRef}
                          labelRef={rotateLabelRef}
                          onMovePointerDown={(e) => gripDrag(e, sb.id)}
                          onEdgePointerDown={(e, side) => edgeDrag(e, sb, side)}
                          onScalePointerDown={(e, sgnX, sgnY) =>
                            scaleDrag(e, sb, sgnX, sgnY)
                          }
                          onRotatePointerDown={(e) => rotateDrag(e, sb)}
                        />
                      );
                    })()}
                  {!playing &&
                    !scrubHideSel &&
                    !bodyDragging &&
                    (() => {
                      const eb = selectedId
                        ? comp.blocks.find((b) => b.id === selectedId)
                        : null;
                      if (
                        !eb?.box ||
                        !selOnScreen(eb) ||
                        genIds.has(eb.id) ||
                        blockKind(eb) !== "media"
                      )
                        return null;
                      const s = eb.slots as {
                        media?: { url?: string };
                        spec?: unknown;
                      };
                      if (
                        s.media?.url ||
                        typeof s.spec === "string" ||
                        mediaBusy[eb.id]
                      )
                        return null;
                      return (
                        <div
                          className="pointer-events-none absolute z-40 flex items-center justify-center gap-2"
                          style={{
                            left: eb.box.x * boxW,
                            top: eb.box.y * boxH,
                            width: eb.box.w * boxW,
                            height: eb.box.h * boxH,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => aiFillBlock(eb.id)}
                            className="bg-primary text-primary-foreground pointer-events-auto rounded-full px-3 py-1 text-[12px] font-medium shadow-lg"
                          >
                            {t("workbench.aiGenerate")}
                          </button>
                          <button
                            type="button"
                            onClick={() => void uploadIntoBlock(eb.id)}
                            className="bg-panel text-ink border-line pointer-events-auto rounded-full border px-3 py-1 text-[12px] font-medium shadow-lg"
                          >
                            {t("panels.upload")}
                          </button>
                        </div>
                      );
                    })()}
                  {dragAsset && (
                    <div
                      className="ring-accent/60 absolute inset-0 z-50 rounded-xl ring-2"
                      onDragOver={(e) => {
                        e.preventDefault();
                        e.dataTransfer.dropEffect = "copy";
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        handleAssetDrop(e);
                      }}
                    />
                  )}
                  {!playing &&
                    !scrubHideSel &&
                    (() => {
                      const mb = selectedId
                        ? comp.blocks.find((b) => b.id === selectedId)
                        : null;
                      if (!mb || !selOnScreen(mb) || genIds.has(mb.id))
                        return null;
                      if (isSentenceCaption(mb)) return null;
                      if (imgSel && imgSel.blockId === mb.id) return null;
                      const p = toolbarXY(mb.box);
                      if (blockKind(mb) === "media") {
                        const m = mb.slots.media as MediaRef | undefined;
                        return (
                          <TooltipProvider delayDuration={200}>
                            <div
                              ref={toolbarRef}
                              className="border-popup-line bg-panel absolute z-50 flex items-center gap-1 rounded-lg border px-1.5 py-1 shadow-lg"
                              style={{
                                left: p.left,
                                top: p.top,
                                transform: "translateX(-50%)",
                              }}
                            >
                              {mb.box && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <button
                                      type="button"
                                      onPointerDown={(e) => gripDrag(e, mb.id)}
                                      aria-label={t("workbench.dragMove")}
                                      className="text-ink-3 hover:text-ink cursor-move rounded p-1"
                                    >
                                      <GripVertical size={13} />
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    {t("workbench.dragMove")}
                                  </TooltipContent>
                                </Tooltip>
                              )}
                              {m?.url && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void replaceBlockMedia(mb.id)
                                      }
                                      disabled={!!mediaBusy[mb.id]}
                                      className="text-ink-3 hover:text-ink inline-flex items-center gap-1 rounded p-1 text-[11px] whitespace-nowrap disabled:opacity-40"
                                    >
                                      {mediaBusy[mb.id] ? (
                                        <Loader2
                                          size={13}
                                          className="animate-spin"
                                        />
                                      ) : m.type === "video" ? (
                                        <FileVideo size={13} />
                                      ) : (
                                        <ImageIcon size={13} />
                                      )}{" "}
                                      {m.type === "video"
                                        ? t("workbench.replaceVideo")
                                        : t("workbench.replaceImage")}
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    {m.type === "video"
                                      ? t("workbench.replaceVideoLabel")
                                      : t("workbench.replaceImageLabel")}
                                  </TooltipContent>
                                </Tooltip>
                              )}
                              {m?.url && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <button
                                      type="button"
                                      onClick={(e) =>
                                        floatWin === "anim"
                                          ? setFloatWin(null)
                                          : openFloatAt(
                                              "anim",
                                              e.currentTarget.getBoundingClientRect(),
                                            )
                                      }
                                      className={`inline-flex items-center gap-1 rounded p-1 text-[11px] whitespace-nowrap ${floatWin === "anim" ? "text-ink bg-panel-2/35" : "text-ink-3 hover:text-ink"}`}
                                    >
                                      <Wand2 size={13} />{" "}
                                      {t("workbench.motion")}
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    {t("workbench.enterExitMotion")}
                                  </TooltipContent>
                                </Tooltip>
                              )}
                              {mb.box && (
                                <CardShapeControls
                                  block={mb}
                                  onRadius={(v) => {
                                    postPreview({
                                      type: "hf:radius",
                                      blockId: mb.id,
                                      px: v,
                                    });
                                    setBlockRadius(mb.id, v);
                                  }}
                                />
                              )}
                              <div className="bg-line mx-0.5 h-4 w-px" />
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                    type="button"
                                    onClick={() => removeBlock(mb.id)}
                                    aria-label={t("tools.delete_block.label")}
                                    className="text-ink-3 rounded p-1 hover:text-destructive"
                                  >
                                    <Trash2 size={13} />
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent>
                                  {t("tools.delete_block.label")}
                                </TooltipContent>
                              </Tooltip>
                            </div>
                          </TooltipProvider>
                        );
                      }
                      return (
                        <TooltipProvider delayDuration={200}>
                          <div
                            ref={toolbarRef}
                            className="border-popup-line bg-panel absolute z-50 flex items-center gap-1 rounded-lg border px-1.5 py-1 shadow-lg"
                            style={{
                              left: p.left,
                              top: p.top,
                              transform: "translateX(-50%)",
                            }}
                          >
                            {mb.box && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                    type="button"
                                    onPointerDown={(e) => gripDrag(e, mb.id)}
                                    aria-label={t("workbench.dragMove")}
                                    className="text-ink-3 hover:text-ink cursor-move rounded p-1"
                                  >
                                    <GripVertical size={13} />
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent>
                                  {t("workbench.dragMove")}
                                </TooltipContent>
                              </Tooltip>
                            )}
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (agentView) {
                                      const label =
                                        mb.label?.slice(0, 30) || blockKind(mb);
                                      const cmd = `Pireel block ${mb.id} ("${label}"): `;
                                      void navigator.clipboard
                                        .writeText(cmd)
                                        .then(
                                          () =>
                                            toast.success(
                                              t(
                                                "workbench.copiedPasteIntoAgent",
                                              ),
                                            ),
                                          () =>
                                            toast.error(
                                              t("workbench.copyFailed"),
                                            ),
                                        );
                                      return;
                                    }
                                    openChat();
                                    setTimeout(
                                      () => chatRef.current?.focusInput(),
                                      0,
                                    );
                                  }}
                                  className="text-ink-3 hover:text-ink inline-flex items-center gap-1 rounded p-1 text-[11px] whitespace-nowrap"
                                >
                                  <Sparkles size={13} /> {t("chatGen.aiEdit")}
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>
                                {agentView
                                  ? t("workbench.copyBlockReferenceAgent")
                                  : t("workbench.tellChatHowChange")}
                              </TooltipContent>
                            </Tooltip>
                            {isBlockContentSyncable(mb) &&
                              !!studioProviders().syncFill && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <button
                                      type="button"
                                      onClick={() => void syncBlockContent(mb)}
                                      disabled={syncBusyId === mb.id}
                                      className="text-ink-3 hover:text-ink inline-flex items-center gap-1 rounded p-1 text-[11px] whitespace-nowrap disabled:opacity-50"
                                    >
                                      {syncBusyId === mb.id ? (
                                        <Loader2
                                          size={13}
                                          className="animate-spin"
                                        />
                                      ) : (
                                        <RefreshCw size={13} />
                                      )}{" "}
                                      {t("workbench.syncContent")}
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    {t("workbench.autoFillElementText")}
                                  </TooltipContent>
                                </Tooltip>
                              )}
                            {mb.templateId === "custom" &&
                              typeof (mb.slots as { innerHtml?: unknown })
                                .innerHtml === "string" && (
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <button
                                      type="button"
                                      onClick={() => saveBlockAsElement(mb)}
                                      aria-label={t("workbench.saveAsElement")}
                                      className="text-ink-3 hover:text-ink inline-flex items-center rounded p-1"
                                    >
                                      <Save size={13} />
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    {t("workbench.saveAsElementKeep")}
                                  </TooltipContent>
                                </Tooltip>
                              )}
                            {!isSentenceCaption(mb) && (
                              <>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <button
                                      type="button"
                                      onClick={() => bumpBlockLayer(mb, 1)}
                                      aria-label={t("workbench.bringForward")}
                                      className="text-ink-3 hover:text-ink rounded p-1"
                                    >
                                      <ChevronUp size={13} />
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    {t(
                                      "workbench.bringForwardCoversOverlapping",
                                    )}
                                  </TooltipContent>
                                </Tooltip>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <button
                                      type="button"
                                      onClick={() => bumpBlockLayer(mb, -1)}
                                      aria-label={t("workbench.sendBackward")}
                                      className="text-ink-3 hover:text-ink rounded p-1"
                                      disabled={mb.trackIndex <= 1}
                                    >
                                      <ChevronDown size={13} />
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent>
                                    {t("workbench.sendBackward")}
                                  </TooltipContent>
                                </Tooltip>
                              </>
                            )}
                            {(mb.templateId === "custom" || mb.templateId === "title" || mb.templateId.startsWith("kit:") || mb.templateId.startsWith("look:")) && (
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setFloatWin(mb.templateId === "title" ? "text" : "props");
                                      setLibCollapsed(false);
                                    }}
                                    aria-label={t("workbench.editableProperties")}
                                    className={`rounded p-1 ${floatWin === (mb.templateId === "title" ? "text" : "props") ? "text-ink bg-panel-2/35" : "text-ink-3 hover:text-ink"}`}
                                  >
                                    <SlidersHorizontal size={13} />
                                  </button>
                                </TooltipTrigger>
                                <TooltipContent>{t("workbench.editableProperties")}</TooltipContent>
                              </Tooltip>
                            )}
                            {!isSentenceCaption(mb) &&
                              !mb.templateId.startsWith("kit:") && (
                                <span className="relative inline-flex">
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <button
                                        type="button"
                                        onClick={() => setBgOpen((o) => !o)}
                                        aria-label={t(
                                          "workbench.elementBackground",
                                        )}
                                        className={`rounded p-1 ${bgOpen ? "text-ink bg-panel-2/35" : "text-ink-3 hover:text-ink"}`}
                                      >
                                        <Palette size={13} />
                                      </button>
                                    </TooltipTrigger>
                                    <TooltipContent>
                                      {t("workbench.backgroundBorder")}
                                    </TooltipContent>
                                  </Tooltip>
                                  {bgOpen && (
                                    <div className="border-popup-line bg-panel absolute left-1/2 top-full z-50 mt-1.5 flex -translate-x-1/2 flex-col gap-2 rounded-lg border px-2.5 py-2 shadow-xl">
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-ink-4 w-9 shrink-0 text-[10px]">
                                          {t("workbench.background")}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setBlockBg(mb.id, undefined)
                                          }
                                          title={t(
                                            "workbench.noBackgroundTransparentOver",
                                          )}
                                          aria-label={t(
                                            "workbench.noBackground",
                                          )}
                                          className={`h-5 w-5 shrink-0 rounded-full border bg-[linear-gradient(135deg,transparent_44%,#f43f5e_44%,#f43f5e_56%,transparent_56%)] ${!mb.bg ? "border-accent ring-1 ring-accent" : "border-line"}`}
                                        />
                                        {bgSwatches.map(([name, colorVal]) => (
                                          <button
                                            key={name}
                                            type="button"
                                            onClick={() =>
                                              setBlockBg(mb.id, colorVal)
                                            }
                                            title={t("panels.backgroundName", {
                                              name: t(name),
                                            })}
                                            aria-label={t(
                                              "panels.backgroundName",
                                              { name: t(name) },
                                            )}
                                            className={`h-5 w-5 shrink-0 rounded-full border ${mb.bg === colorVal ? "border-accent ring-1 ring-accent" : "border-line"}`}
                                            style={{ background: colorVal }}
                                          />
                                        ))}
                                        <label
                                          title={t(
                                            "panels.customBackgroundColor",
                                          )}
                                          className="border-line relative h-5 w-5 shrink-0 cursor-pointer overflow-hidden rounded-full border"
                                          style={{
                                            background:
                                              "conic-gradient(#f43f5e,#f59e0b,#84cc16,#06b6d4,#6366f1,#d946ef,#f43f5e)",
                                          }}
                                        >
                                          <input
                                            type="color"
                                            value={
                                              /^#[0-9a-fA-F]{6}/.test(
                                                mb.bg ?? "",
                                              )
                                                ? mb.bg!.slice(0, 7)
                                                : "#ffffff"
                                            }
                                            onChange={(e) =>
                                              setBlockBg(mb.id, e.target.value)
                                            }
                                            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                                            aria-label={t(
                                              "panels.customBackgroundColor",
                                            )}
                                          />
                                        </label>
                                      </div>
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-ink-4 w-9 shrink-0 text-[10px]">
                                          {t("workbench.border")}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() =>
                                            setBlockBorder(mb.id, undefined)
                                          }
                                          title={t("workbench.noBorder")}
                                          aria-label={t("workbench.noBorder")}
                                          className={`h-5 w-5 shrink-0 rounded-full border bg-[linear-gradient(135deg,transparent_44%,#f43f5e_44%,#f43f5e_56%,transparent_56%)] ${!mb.border ? "border-accent ring-1 ring-accent" : "border-line"}`}
                                        />
                                        {borderSwatches.map(
                                          ([name, colorVal]) => (
                                            <button
                                              key={name}
                                              type="button"
                                              onClick={() =>
                                                setBlockBorder(mb.id, colorVal)
                                              }
                                              title={t("workbench.borderName", {
                                                name: t(name),
                                              })}
                                              aria-label={t(
                                                "workbench.borderName",
                                                { name: t(name) },
                                              )}
                                              className={`relative h-5 w-5 shrink-0 rounded-full border ${mb.border === colorVal ? "border-accent ring-1 ring-accent" : "border-line"}`}
                                            >
                                              <span
                                                className="absolute inset-[3px] rounded-full border-2"
                                                style={{
                                                  borderColor: colorVal,
                                                }}
                                              />
                                            </button>
                                          ),
                                        )}
                                        <label
                                          title={t(
                                            "workbench.customBorderColor",
                                          )}
                                          className="border-line relative h-5 w-5 shrink-0 cursor-pointer overflow-hidden rounded-full border"
                                          style={{
                                            background:
                                              "conic-gradient(#f43f5e,#f59e0b,#84cc16,#06b6d4,#6366f1,#d946ef,#f43f5e)",
                                          }}
                                        >
                                          <input
                                            type="color"
                                            value={
                                              /^#[0-9a-fA-F]{6}$/.test(
                                                mb.border ?? "",
                                              )
                                                ? mb.border!
                                                : "#ffffff"
                                            }
                                            onChange={(e) =>
                                              setBlockBorder(
                                                mb.id,
                                                e.target.value,
                                              )
                                            }
                                            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
                                            aria-label={t(
                                              "workbench.customBorderColor",
                                            )}
                                          />
                                        </label>
                                      </div>
                                      <div className="flex items-center gap-1.5">
                                        <span className="text-ink-4 w-9 shrink-0 text-[10px]">
                                          {t("panels.opacity")}
                                        </span>
                                        <input
                                          type="range"
                                          min={10}
                                          max={100}
                                          step={5}
                                          value={Math.round(
                                            (mb.opacity ?? 1) * 100,
                                          )}
                                          onChange={(e) =>
                                            setBlockOpacity(
                                              mb.id,
                                              Number(e.target.value) / 100,
                                            )
                                          }
                                          className="zoom-range w-28"
                                          aria-label={t(
                                            "workbench.elementOpacity",
                                          )}
                                        />
                                        <span className="text-ink-3 w-8 shrink-0 text-right font-mono text-[10px] tabular-nums">
                                          {Math.round((mb.opacity ?? 1) * 100)}%
                                        </span>
                                      </div>
                                    </div>
                                  )}
                                </span>
                              )}
                            {mb.box && (
                              <CardShapeControls
                                block={mb}
                                onRadius={(v) => {
                                  postPreview({
                                    type: "hf:radius",
                                    blockId: mb.id,
                                    px: v,
                                  });
                                  setBlockRadius(mb.id, v);
                                }}
                              />
                            )}
                            <div className="bg-line mx-0.5 h-4 w-px" />
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  onClick={() => removeBlock(mb.id)}
                                  aria-label={t("workbench.deleteElement")}
                                  className="text-ink-3 rounded p-1 hover:text-destructive"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>
                                {t("workbench.deleteElement")}
                              </TooltipContent>
                            </Tooltip>
                          </div>
                        </TooltipProvider>
                      );
                    })()}
                  {!playing &&
                    !scrubHideSel &&
                    !bodyDragging &&
                    imgSel &&
                    imgSel.blockId === selectedId &&
                    !genIds.has(imgSel.blockId) &&
                    (() => {
                      const r = imgSel.rect;
                      const p = toolbarXY(r);
                      return (
                        <TooltipProvider delayDuration={200}>
                          <div
                            className="border-accent/80 pointer-events-none absolute z-30 rounded border-2"
                            style={{
                              left: r.x * boxW,
                              top: r.y * boxH,
                              width: r.w * boxW,
                              height: r.h * boxH,
                            }}
                          />
                          <div
                            className="border-popup-line bg-panel absolute z-50 flex items-center gap-1 rounded-lg border px-1.5 py-1 shadow-lg"
                            style={{
                              left: p.left,
                              top: p.top,
                              transform: "translateX(-50%)",
                            }}
                          >
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void replaceCustomImg(
                                      imgSel.blockId,
                                      imgSel.index,
                                    )
                                  }
                                  disabled={!!mediaBusy[imgSel.blockId]}
                                  className="text-ink-3 hover:text-ink inline-flex items-center gap-1 rounded p-1 text-[11px] whitespace-nowrap disabled:opacity-40"
                                >
                                  {mediaBusy[imgSel.blockId] ? (
                                    <Loader2
                                      size={13}
                                      className="animate-spin"
                                    />
                                  ) : (
                                    <ImageIcon size={13} />
                                  )}{" "}
                                  {t("workbench.replaceImage")}
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>
                                {t("workbench.replaceThisImage")}
                              </TooltipContent>
                            </Tooltip>
                            <div className="bg-line mx-0.5 h-4 w-px" />
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  onClick={() => {
                                    patchCustomImg(
                                      imgSel.blockId,
                                      imgSel.index,
                                      () => "remove",
                                    );
                                    setImgSel(null);
                                  }}
                                  aria-label={t("workbench.deleteImage")}
                                  className="text-ink-3 rounded p-1 hover:text-destructive"
                                >
                                  <Trash2 size={13} />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>
                                {t("workbench.deleteThisImage")}
                              </TooltipContent>
                            </Tooltip>
                          </div>
                        </TooltipProvider>
                      );
                    })()}
                  {Object.keys(mediaBusy).length > 0 && (
                    <div className="pointer-events-none absolute inset-0 z-30">
                      {comp.blocks
                        .filter((b) => mediaBusy[b.id])
                        .map((b) => (
                          <div
                            key={b.id}
                            className="absolute flex items-center justify-center"
                            style={
                              b.box
                                ? {
                                    left: b.box.x * boxW,
                                    top: b.box.y * boxH,
                                    width: b.box.w * boxW,
                                    height: b.box.h * boxH,
                                  }
                                : { inset: 0 }
                            }
                          >
                            <span className="inline-flex items-center gap-1 rounded bg-black/60 px-1.5 py-0.5 text-[10px] text-white/90">
                              <Loader2 size={10} className="animate-spin" />{" "}
                              {mediaBusy[b.id] === "upload"
                                ? t("workbench.uploading")
                                : t("workbench.loading")}
                            </span>
                          </div>
                        ))}
                    </div>
                  )}
                  {bodyDragging && dragCursorRef.current !== "" && (
                    <div
                      className="fixed inset-0 z-40"
                      style={{ cursor: dragCursorRef.current }}
                    />
                  )}
                  <div className="pointer-events-none absolute inset-0 z-20">
                    <div
                      ref={ghostRef}
                      className="border-accent pointer-events-none absolute rounded-md border-2 border-dashed"
                      style={{ display: "none" }}
                    />
                    <div
                      ref={guideVRef}
                      className="bg-accent/80 absolute bottom-0 left-1/2 top-0 w-px -translate-x-1/2"
                      style={{
                        display: "none",
                        boxShadow: "0 0 4px color-mix(in srgb, var(--color-accent) 50%, transparent)",
                      }}
                    />
                    <div
                      ref={guideHRef}
                      className="bg-accent/80 absolute left-0 right-0 top-1/2 h-px -translate-y-1/2"
                      style={{
                        display: "none",
                        boxShadow: "0 0 4px color-mix(in srgb, var(--color-accent) 50%, transparent)",
                      }}
                    />
                  </div>
                  {dbgGeom && (
                    <div className="pointer-events-none absolute inset-0 z-20">
                      <div className="absolute left-1 top-1 rounded bg-black/75 px-1.5 py-0.5 text-[9px] leading-tight text-emerald-600">
                        {t("workbench.geometryPass")}
                        {geomNote()}
                      </div>
                      {dbgGeom.rects.map((r, i) => (
                        <div
                          key={`safe${i}`}
                          className="absolute border-2 border-emerald-400"
                          style={{
                            left: `${r.x * 100}%`,
                            top: `${r.y * 100}%`,
                            width: `${r.w * 100}%`,
                            height: `${r.h * 100}%`,
                          }}
                        >
                          <span className="absolute left-0 top-0 bg-emerald-400 px-1 text-[9px] font-bold leading-tight text-black">
                            {t("workbench.safe")}
                            {i + 1}
                          </span>
                        </div>
                      ))}
                      {dbgGeom.subject && (
                        <div
                          className="absolute border border-dashed border-sky-400"
                          style={{
                            left: `${dbgGeom.subject.x * 100}%`,
                            top: `${dbgGeom.subject.y * 100}%`,
                            width: `${dbgGeom.subject.w * 100}%`,
                            height: `${dbgGeom.subject.h * 100}%`,
                          }}
                        >
                          <span className="absolute right-0 top-0 bg-sky-400 px-1 text-[9px] font-bold leading-tight text-black">
                            {t("workbench.subject")}
                          </span>
                        </div>
                      )}
                      {dbgGeom.face && (
                        <div
                          className="absolute border-2 border-red-500"
                          style={{
                            left: `${dbgGeom.face.x * 100}%`,
                            top: `${dbgGeom.face.y * 100}%`,
                            width: `${dbgGeom.face.w * 100}%`,
                            height: `${dbgGeom.face.h * 100}%`,
                          }}
                        >
                          <span className="absolute bottom-0 left-0 bg-red-500 px-1 text-[9px] font-bold leading-tight text-white">
                            {t("workbench.face")}
                          </span>
                        </div>
                      )}
                      {visual?.textBands?.map((r, i) => (
                        <div
                          key={`text${i}`}
                          className="absolute border-2 border-orange-400 bg-orange-400/15"
                          style={{
                            left: `${r.x * 100}%`,
                            top: `${r.y * 100}%`,
                            width: `${r.w * 100}%`,
                            height: `${r.h * 100}%`,
                          }}
                        >
                          <span className="absolute right-0 top-0 bg-orange-400 px-1 text-[9px] font-bold leading-tight text-black">
                            {t("workbench.captionBandReserved")}
                          </span>
                        </div>
                      ))}
                      <div className="absolute bottom-1 left-1 rounded bg-black/75 px-1.5 py-0.5 text-[9px] leading-tight text-white">
                        {liveGeom ? "live frame" : "segment agg"} · t=
                        {tSec.toFixed(1)}s
                        {geomSeg
                          ? ` · ${geomSeg.label.content}·person ${geomSeg.label.person}·safe ${geomSeg.label.safe}`
                          : ""}
                        {dbgGeom.face ? "" : " · no face"}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <WorkSurfaceViews shell={surfaces} timeline={sheetTimeline} />
          <div data-studio-video-dock hidden={surfaceAway} inert={surfaceAway} className="contents">
          <WorkbenchDockPanel id="tools" side="right" visible={!libCollapsed} width={columnWidths.right} onResize={(width) => resizeColumn("right", width)}>
            {RIGHT_DOCK_TABS.map((tab) => {
              const visible = !contextDockVisible && libTab === tab;
              return <div key={tab} data-studio-tool-panel={tab} inert={manualEditingLocked} className={visible ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                {visible || tab === "assets" || tab === "caption-style" ? dockContent[tab] : null}
              </div>;
            })}
            {contextDockVisible && <div data-studio-tool-panel="context" inert={manualEditingLocked} className="flex min-h-0 flex-1 flex-col">{dockContextContent}</div>}
          </WorkbenchDockPanel>
          <div
            data-studio-tools
            className="bg-canvas flex shrink-0 flex-col overflow-hidden rounded-sm"
            style={{ width: RAIL_NAV_W }}
          >
            <div className="flex min-h-0 w-full flex-1 flex-col items-center gap-0.5 overflow-y-auto px-1 py-2">
              {(
                [
                  {
                    v: "assets",
                    icon: LayoutGrid,
                    label: "workbench.assets",
                  },
                  { v: "caption-style", icon: Captions, label: "panels.captions" },
                  { v: "transitions", icon: ArrowLeftRight, label: "workbench.transitionsTab" },
                  { v: "effects", icon: WandSparkles, label: "workbench.effectsTab" },
                  { v: "audio", icon: Music, label: "panels.music" },
                ] as {
                  v: RightDockTab;
                  icon: typeof LayoutGrid;
                  label: string;
                }[]
              ).map((n) => {
                const active = !libCollapsed && !floatWin && libTab === n.v;
                return <button
                  key={n.v}
                  type="button"
                  onClick={() => {
                    timelineFramePickAutoClosedChatRef.current = false;
                    setTimelineFramePickActive(false);
                    if (active) { setLibCollapsedManual(true); return; }
                    setFloatWin(null);
                    setLibTab(n.v);
                    setLibCollapsedManual(false);
                  }}
                  onMouseDown={(event) => event.preventDefault()}
                  aria-label={t(n.label)}
                  aria-pressed={active}
                  title={t(n.label)}
                  className={`relative flex w-full flex-col items-center gap-1 rounded-md py-1.5 transition ${
                    active
                      ? "bg-panel-2 text-ink"
                      : "text-ink-4 hover:text-ink-2"
                  }`}
                >
                  <n.icon size={15} />
                  <span className="max-w-full truncate px-0.5 text-[9px] leading-none">
                    {t(n.label)}
                  </span>
                </button>;
              })}
            </div>
          </div>
          </div>
        </div>

        <div hidden={surfaceAway} inert={surfaceAway} className="contents">
        <ProjectOutputSwitcher
          outputs={outputTabs}
          activeId={projectOutputs.outputs.active.id}
          label={t("workbench.outputSwitcher")}
          newLabel={t("workbench.newOutput")}
          deleteLabel={t("workbench.deleteOutput")}
          untitledLabel={t("workbench.untitledOutput")}
          switching={outputRuntime.switching}
          locked={bridgeToolsInFlight > 0}
          lockedHint={t("workbench.outputSwitchPausedByAgent")}
          onSwitch={switchOutput}
          onCreate={createOutput}
          onDelete={requestDeleteOutput}
          leading={
            <TooltipProvider delayDuration={200}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    data-timeline-collapse
                    onClick={toggleTimelineCollapsed}
                    aria-expanded={!timelineCollapsed}
                    aria-label={t(timelineCollapsed ? "workbench.expandTimeline" : "workbench.collapseTimeline")}
                    className="text-ink-3 hover:bg-panel-2 hover:text-ink shrink-0 rounded p-1.5"
                  >
                    {timelineCollapsed ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  {t(timelineCollapsed ? "workbench.expandTimeline" : "workbench.collapseTimeline")}
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          }
        />

        <TooltipProvider delayDuration={200}>
          <div className="bg-panel flex items-center gap-3 overflow-x-auto py-1 pl-2 whitespace-nowrap [&>button]:shrink-0">
            {(hasContent || projectCover) && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <TimelineCoverButton cover={projectCover} busy={coverApplying || coverScene?.phase === 'planning' || coverScene?.phase === 'starting' || coverScene?.phase === 'generating'} onOpen={openCoverScene} />
                </TooltipTrigger>
                <TooltipContent>{t(projectCover ? "ui.coverSceneDialog.currentCover" : "ui.coverSceneDialog.addCover")}</TooltipContent>
              </Tooltip>
            )}
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => jumpPlayhead("start")}
                  disabled={!hasContent}
                  aria-label={t("workbench.jumpToStart")}
                  className="text-ink-3 hover:text-ink hover:bg-panel-2 shrink-0 rounded p-1 disabled:opacity-40"
                >
                  <SkipBack size={14} />
                </button>
              </TooltipTrigger>
              <TooltipContent>{t("workbench.jumpToStartKey")}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={togglePlaybackFromUserGesture}
                  disabled={!hasContent}
                  className="bg-primary text-primary-foreground inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full disabled:opacity-40"
                  aria-label={
                    playing ? t("tools.pause.label") : t("tools.play.label")
                  }
                >
                  {playing ? (
                    <Pause size={15} />
                  ) : (
                    <Play size={15} className="ml-0.5" />
                  )}
                </button>
              </TooltipTrigger>
              <TooltipContent>
                {playing ? t("workbench.pauseSpace") : t("workbench.playSpace")}
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => jumpPlayhead("end")}
                  disabled={!hasContent}
                  aria-label={t("workbench.jumpToEnd")}
                  className="text-ink-3 hover:text-ink hover:bg-panel-2 shrink-0 rounded p-1 disabled:opacity-40"
                >
                  <SkipForward size={14} />
                </button>
              </TooltipTrigger>
              <TooltipContent>{t("workbench.jumpToEndKey")}</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => locateTimeline()}
                  disabled={!hasContent}
                  className="hover:bg-panel-2 shrink-0 rounded px-1 disabled:pointer-events-none"
                  aria-label={t("workbench.scrollPlayhead")}
                >
                  <TimeReadout duration={hasContent ? duration : 0} />
                </button>
              </TooltipTrigger>
              <TooltipContent>{t("workbench.scrollPlayhead")}</TooltipContent>
            </Tooltip>
            <div inert={manualEditingLocked} className={`text-ink-3 ml-1 flex shrink-0 items-center gap-0.5 ${manualEditingLocked ? 'opacity-40' : ''}`}>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={undoLast}
                    disabled={!canUndo}
                    aria-label={t("tools.undo.label")}
                    className="hover:text-ink hover:bg-panel-2 rounded p-1 disabled:opacity-40"
                  >
                    <Undo2 size={14} />
                  </button>
                </TooltipTrigger>
                <TooltipContent>{t("workbench.undoShortcut")}</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={redoLast}
                    disabled={!canRedo}
                    aria-label={t("workbench.redo")}
                    className="hover:text-ink hover:bg-panel-2 rounded p-1 disabled:opacity-40"
                  >
                    <Redo2 size={14} />
                  </button>
                </TooltipTrigger>
                <TooltipContent>{t("workbench.redoShortcut")}</TooltipContent>
              </Tooltip>
              <div className="bg-line mx-0.5 h-4 w-px shrink-0" />
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => insertDisplayText("clean")}
                    aria-label={t("displayText.add")}
                    className="text-ink-3 hover:text-ink hover:bg-panel-2 flex h-7 min-w-7 items-center justify-center rounded px-1.5 font-serif text-[15px] font-bold"
                  >
                    T
                  </button>
                </TooltipTrigger>
                <TooltipContent>{t("displayText.addAtPlayhead")}</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={splitAtPlayhead}
                    disabled={!hasSplitSelection}
                    aria-label={t("workbench.split")}
                    className="hover:text-ink hover:bg-panel-2 rounded p-1 disabled:opacity-40"
                  >
                    <BracketCutIcon />
                  </button>
                </TooltipTrigger>
                <TooltipContent>{t("workbench.split")}</TooltipContent>
              </Tooltip>
              <AtPlayhead>
                {(now) => (
                  <TrimButtons
                    left={canTrimAt("left", now)}
                    right={canTrimAt("right", now)}
                    onTrim={trimFromToolbar}
                    leftLabel={t("workbench.trimLeft")}
                    rightLabel={t("workbench.trimRight")}
                  />
                )}
              </AtPlayhead>
            </div>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={deleteSelection}
                  disabled={
                    !selectedTransitionId &&
                    !selectedAudioId &&
                    !selectedVisualClipId &&
                    !selectedId &&
                    selectedBlockIds.size === 0 &&
                    selectedShotIds.size === 0
                  }
                  aria-label={t("workbench.deleteSelection")}
                  className="text-ink-3 hover:bg-panel-2 ml-1 rounded p-1 hover:text-destructive disabled:opacity-40"
                >
                  <Trash2 size={14} />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                {selectedShotIds.size > 1
                  ? t("workbench.deleteNScenes", { n: selectedShotIds.size })
                  : t("workbench.deleteSelection")}
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => {
                    if (!selectedTimelineClip) return;
                    setTimelineClipEnabled(
                      selectedTimelineClip.trackId,
                      selectedTimelineClip.entry.clipId,
                      !selectedTimelineClip.entry.clip.enabled,
                    );
                  }}
                  disabled={!canToggleSelectedClip}
                  aria-label={
                    selectedTimelineClip?.entry.clip.enabled === false
                      ? t("panels.enableClip")
                      : t("panels.disableClip")
                  }
                  className={`rounded p-1 disabled:opacity-40 ${selectedTimelineClip?.entry.clip.enabled === false ? "text-accent-ink bg-panel-2/35" : "text-ink-3 hover:text-ink hover:bg-panel-2/20"}`}
                >
                  <Power size={14} />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                {selectedTimelineClip?.entry.clip.enabled === false
                  ? t("panels.enableClip")
                  : t("panels.disableClip")}
              </TooltipContent>
            </Tooltip>
            <div className="flex-1" />
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  role="switch"
                  aria-checked={timelineDensity === "compact"}
                  onClick={toggleTimelineDensity}
                  aria-label={t("workbench.timelineCompact")}
                  className={`mr-1 rounded p-1.5 ${timelineDensity === "compact" ? "bg-accent/12 text-accent-ink" : "text-ink-4 hover:bg-panel-2/20 hover:text-ink"}`}
                >
                  <Rows3 size={14} />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                {t(
                  timelineDensity === "compact"
                    ? "workbench.timelineCompactOn"
                    : "workbench.timelineCompactOff",
                )}
              </TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  role="switch"
                  aria-checked={timelineSnapEnabled}
                  onClick={togglePrimaryAutoSnap}
                  aria-label={t("workbench.timelineAutoSnap")}
                  className={`mr-1 rounded p-1.5 ${timelineSnapEnabled ? "bg-accent/12 text-accent-ink" : "text-ink-4 hover:bg-panel-2/20 hover:text-ink"}`}
                >
                  <Magnet size={14} />
                </button>
              </TooltipTrigger>
              <TooltipContent>
                {t(
                  timelineSnapEnabled
                    ? "workbench.timelineAutoSnapOn"
                    : "workbench.timelineAutoSnapOff",
                )}
              </TooltipContent>
            </Tooltip>
            <div className="text-ink-3 flex shrink-0 items-center gap-2">
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={fitTimeline}
                    disabled={timelineFitPps == null}
                    aria-label={t("workbench.fitTimeline")}
                    className="hover:text-ink hover:bg-panel-2 mr-0.5 flex items-center rounded p-1 disabled:opacity-40"
                  >
                    <FitWidthIcon />
                  </button>
                </TooltipTrigger>
                <TooltipContent>{t("workbench.fitTimeline")}</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setPps((p) => Math.max(minPps, p / 1.4))}
                    disabled={pps <= minPps * 1.001}
                    aria-label={t("workbench.zoomOutTimeline")}
                    className="hover:text-ink flex items-center disabled:opacity-40"
                  >
                    <Minus size={14} />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  {t("workbench.zoomOutTimelineLabel")}
                </TooltipContent>
              </Tooltip>
              <input
                type="range"
                min={Math.log(minPps)}
                max={Math.log(MAX_PPS)}
                step={0.01}
                value={Math.log(Math.max(minPps, Math.min(MAX_PPS, pps)))}
                onChange={(e) => setPps(Math.max(minPps, Math.min(MAX_PPS, Math.exp(Number(e.target.value)))))}
                className="zoom-range w-24"
                aria-label={t("workbench.timelineZoom")}
              />
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => setPps((p) => Math.min(MAX_PPS, p * 1.4))}
                    disabled={pps >= MAX_PPS}
                    aria-label={t("workbench.zoomInTimeline")}
                    className="hover:text-ink flex items-center disabled:opacity-40"
                  >
                    <Plus size={14} />
                  </button>
                </TooltipTrigger>
                <TooltipContent>
                  {t("workbench.zoomInTimelineLabel")}
                </TooltipContent>
              </Tooltip>
            </div>
            {isAdmin && (
              <div className="border-line flex shrink-0 items-center gap-0.5 border-l pl-2">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setShowDebug((s) => !s)}
                      aria-label={t("workbench.debugTranscriptVisualAnalysis")}
                      className={`rounded p-1.5 ${showDebug ? "text-ink bg-panel-2/35" : "text-ink-4 hover:text-ink"}`}
                    >
                      <FlaskConical size={14} />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>
                    {t("workbench.analysisDebug")}
                  </TooltipContent>
                </Tooltip>
              </div>
            )}

          </div>
        </TooltipProvider>

        <div ref={timelineHostRef} data-studio-timeline data-cap-keep aria-disabled={manualEditingLocked || undefined} hidden={timelineCollapsed} className="shrink-0 overflow-hidden rounded-b-sm">
          <StudioTimeline
            comp={comp}
            density={timelineDensity}
            directorScenes={showDebug ? directorTimelineScenes : undefined}
            videoPlacements={videoPlacements}
            timelineDurationSec={duration}
            playing={playing}
            locateSignal={locateSignal}
            locateNear={locateNear}
            minPps={minPps}
            fitSignal={fitSignal}
            selectedShotIds={selectedShotIds}
            selectedVisualClipId={selectedVisualClipId}
            selectedBlockIds={selectedBlockIds}
            filmstrip={filmstrip}
            clipStripsStore={clipStripsStore}
            onFilmstripDemandChange={demandFilmstrip}
            mainLive
            srcLive={srcLive}
            loadingSourceClipIds={loadingSourceClipIds}
            pps={pps}
            snapEnabled={timelineSnapEnabled}
            framePickActive={timelineFramePickActive}
            framePickFps={editorDocument.canvas.fps}
            onPickFrame={pickTimelineFrame}
            assetDragging={!!dragAsset}
            assetDragKind={dragAsset?.type ?? null}
            selectedAudioId={selectedAudioId}
            videoMuted={videoTrackMuted}
            videoHidden={videoTrackHidden}
            audioMuted={audioTrackMuted}
            trackStates={timelineTrackStates}
            disabledClipIds={disabledClipIds}
            motionClipIds={motionClipIds}
            audioPeaks={audioOps.audioPeaks}
            sourcePeaks={audioOps.sourcePeaks}
            shotSourceDurations={shotSourceDurations}
            clipPendingAt={clipPending}
            transitions={timelineTransitions}
            selectedTransitionId={selectedTransitionId}
            onSelectTransition={selectTransition}
            onChangeTransition={changeTransitionTiming}
            onClipContextMenu={manualEditingLocked ? undefined : setClipContextMenu}
            {...timelineCbs}
          />
          {clipMenuInfo && (
            <TimelineClipContextMenu
              target={clipContextMenu}
              enabled={clipMenuInfo.enabled}
              muted={clipMenuInfo.muted}
              canDuplicate={clipMenuInfo.canDuplicate}
              canSplit={clipMenuInfo.canSplit}
              canToggleEnabled={clipMenuInfo.canToggleEnabled}
              canToggleMute={clipMenuInfo.canToggleMute}
              canEffects={clipMenuInfo.canEffects}
              canSettings={clipMenuInfo.canSettings}
              canExport={clipMenuInfo.canExport}
              onClose={() => setClipContextMenu(null)}
              onDuplicate={() => clipContextMenu && duplicateContextClip(clipContextMenu)}
              onSplit={() => clipContextMenu && splitContextClip(clipContextMenu)}
              onEffects={() => clipContextMenu && openContextClipEffects(clipContextMenu)}
              onSettings={() => clipContextMenu && openContextClipSettings(clipContextMenu)}
              onToggleEnabled={() => clipContextMenu && toggleContextClipEnabled(clipContextMenu)}
              onToggleMute={() => clipContextMenu && toggleContextClipMute(clipContextMenu)}
              onExport={() => clipContextMenu && exportContextClip(clipContextMenu)}
              onDelete={() => clipContextMenu && deleteContextClip(clipContextMenu)}
            />
          )}
        </div>

        {showDebug && (
          <div className="border-line flex h-44 flex-col border-t">
            <div className="border-line text-ink-4 flex items-center gap-2 border-b px-3 py-1.5 text-[11px]">
              <span>{t("workbench.transcriptVisualAnalysisRead")}</span>
              <div className="ml-auto flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setShowGeom((s) => !s)}
                  disabled={!visual}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] disabled:opacity-40 ${showGeom ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-600" : "border-line text-ink-3 hover:text-ink hover:bg-panel-2/20"}`}
                >
                  <ScanFace size={11} /> {t("workbench.facesSafeZones")}
                </button>
                <button
                  type="button"
                  onClick={() => setShowCode((s) => !s)}
                  className={`inline-flex items-center gap-1 rounded border px-2 py-0.5 text-[11px] ${showCode ? "border-line bg-panel-2/35 text-ink" : "border-line text-ink-3 hover:text-ink hover:bg-panel-2/20"}`}
                >
                  <Code2 size={11} /> {t("workbench.source")}
                </button>
                <button
                  type="button"
                  onClick={() => void rerunVisual()}
                  disabled={!videoFile || !firstAssetDurationSec}
                  className="border-line text-ink-3 hover:text-ink hover:bg-panel-2 rounded border px-2 py-0.5 text-[11px] disabled:opacity-40"
                >
                  {t("workbench.clearCacheRerunVisual")}
                </button>
              </div>
            </div>
            <textarea
              value={debugText}
              readOnly
              spellCheck={false}
              className="bg-panel text-ink-3 min-h-0 flex-1 resize-none p-3 font-mono text-[11px] leading-[1.6] outline-none"
            />
          </div>
        )}

        {showCode && (
          <div className="border-line flex h-44 flex-col border-t">
            <div className="border-line text-ink-4 border-b px-3 py-1.5 text-[11px]">
              {t("workbench.assembledHtmlBuiltFrom")}
            </div>
            <textarea
              value={assembled}
              readOnly
              spellCheck={false}
              className="bg-panel text-ink-3 min-h-0 flex-1 resize-none p-3 font-mono text-[11px] leading-[1.5] outline-none"
            />
          </div>
        )}
        </div>
      </div>
      </div>
    </div>
  );
}
