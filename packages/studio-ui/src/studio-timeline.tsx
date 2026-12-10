'use client';


import { Fragment, memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeftRight, Clapperboard, Film, GalleryHorizontal, Loader2, Music, Plus, VideoOff, Volume2, WandSparkles } from 'lucide-react';
import { MuteToggle, VisibilityToggle } from './timeline-track-toggles';
import { StudioTimelineCanvas } from './studio-timeline-canvas';
import type { TimelineClipContextTarget } from './timeline-clip-menu';
export type { TimelineClipContextTarget } from './timeline-clip-menu';
import { laneDropIndex, stackBetween } from './timeline-canvas/targets';
import { useClipStrips, type ClipStripsStore } from '@pireel/studio-ui/clip-strips-store';
import { transitionIcon } from './transition-icons';
import {
  type Block,
  type BlockKind,
  type Composition,
  blockKind,
  MAX_TRANSITION_SEC,
  totalDuration,
  isSentenceCaption,
  videoShotTimelineSpans,
  videoTrackShots,
} from '@pireel/studio-engine/composition';
import { shotFadeAt } from '@pireel/studio-engine/composition';
import type { NarrativeTimelinePlacement } from './primary-render-plan';
import { KIND_META } from './kind-meta';
import { blockDisplayTitle } from './block-display-title';
import { t } from './i18n';
import { playhead } from './playhead';
import {
  type FilmstripFrame,
  type FilmstripSourceRange,
  filmstripSourceRangeForTimelineWindow,
} from '@pireel/studio-ui/media';
import {
  CAP_LANE,
  EDGE_PAD,
  GUTTER,
  KIND_CHIP,
  MAX_PPS,
  MIN_DUR,
  MIN_PPS,
  SHOT_GAP,
  TIMELINE_ITEM_EDGE_RADIUS,
  TIMELINE_ITEM_FRAME,
  trimHandleClass,
  TIMELINE_ITEM_RADIUS,
  TIMELINE_METRICS,
  type TimelineDensity,
  placementName,
  fmtTick,
  packedPrimaryPlacement,
  quantizeTimelineFrameSecond,
  rulerStep,
  stripTiles,
  timelinePointerSecond,
  timelineResizeSurfaceDuration,
  timelineSourceResizeEnd,
  visibleStripTiles,
} from './timeline-utils';
import { createTimelineHover, PlayheadCursor, TimelineHoverLine } from './timeline-overlays';
import { AudioLane, type AudioLaneMoveTarget } from './timeline-audio-lane';
import {
  timelineAudioLanes,
  timelineCompatibleTrackDropTarget,
  timelineTrackDisplayOrder,
  timelineTrackDropTarget,
  type TimelineTrackDropTarget,
} from './timeline-audio-tracks';
import { draggedPlayheadSecond, snapTimelineSecond, timelineSnapPoints } from './timeline-snap';
import { WAVE_FLOOR_DB, fadeBodyPath, waveBars } from './timeline-wave';
import { DirectorSceneStrip, DIRECTOR_SCENE_STRIP_H, type TimelineDirectorScene } from './director-scene-strip';
import type { TimelineInsertMode, TimelineMediaDropTarget, TimelineVisualDropTarget } from './timeline-asset-drop';

export { DEFAULT_PPS, MAX_PPS, MIN_PPS, fitPps } from './timeline-utils';

const VISUAL_TRACK_DROP_ZONE_H = 38;

export interface TimelineTransitionItem {
  id: string;
  startSec: number;
  endSec: number;
  label: string;
  effect?: string;
  cut?: { atSec: number; minSec: number; maxSec: number };
}

export interface TimelineTrackState {
  trackId: string;
  timelineIndex: number;
  type: 'visual' | 'graphics' | 'caption' | 'audio';
  role?: string;
  stackOrder: number;
  hidden: boolean;
  muted: boolean;
  ranges?: readonly { clipId: string; startSec: number; endSec: number }[];
  clips?: readonly TimelineVisualClipState[];
}

export interface TimelineVisualClipState {
  clipId: string;
  startSec: number;
  endSec: number;
  kind: 'image' | 'video';
  label?: string;
  source?: string;
  sourceInSec: number;
  sourceOutSec: number;
  sourceDurationSec?: number;
  usePrimaryFilmstrip?: boolean;
  enabled: boolean;
  effects?: boolean;
}

type TimelineLaneKey = number | `visual:${string}` | `audio:${string}`;
const visualLaneKey = (trackId: string): TimelineLaneKey => `visual:${trackId}`;

export type TimelinePendingLane = { kind: 'block'; trackIndex: number } | { kind: 'visual'; trackId: string } | { kind: 'new' };
export interface TimelinePendingRange { id: string; startSec: number; endSec: number; label: string; lane: TimelinePendingLane }
const visualTrackId = (lane: TimelineLaneKey): string | null => typeof lane === 'string' && lane.startsWith('visual:') ? lane.slice('visual:'.length) : null;
const audioLaneKey = (trackId: string): TimelineLaneKey => `audio:${trackId}`;
const audioTrackId = (lane: TimelineLaneKey): string | null => typeof lane === 'string' && lane.startsWith('audio:') ? lane.slice('audio:'.length) : null;

export interface TimelineBlockTrackTarget {
  trackId?: string;
  stackOrder: number;
}

export interface StudioTimelineProps {
  comp: Composition;
  density?: TimelineDensity;
  directorScenes?: readonly TimelineDirectorScene[];
  videoPlacements?: readonly NarrativeTimelinePlacement[];
  timelineDurationSec?: number;
  playing: boolean;
  locateSignal: number;
  locateNear?: boolean;
  selectedShotIds: Set<string>;
  selectedVisualClipId?: string | null;
  selectedBlockIds: Set<string>;
  filmstrip?: FilmstripFrame[];
  pps: number;
  onPps: React.Dispatch<React.SetStateAction<number>>;
  minPps?: number;
  fitSignal?: number;
  snapEnabled?: boolean;
  framePickActive?: boolean;
  framePickFps?: number;
  onPickFrame?: (atSec: number) => void;
  onSeek: (t: number) => void;
  onScrub: (t: number | null) => void;
  onSelect: (id: string | null) => void;
  onSelectShot: (id: string, additive?: boolean) => void;
  onBoxSelectShots: (ids: string[]) => void;
  onMoveShot?: (id: string, startSec: number, target: TimelineMediaDropTarget) => void;
  onResizeShot?: (id: string, edge: 'left' | 'right', atSec: number) => void;
  onSlipShot?: (id: string, sourceDeltaSec: number) => void;
  shotSourceDurations?: ReadonlyMap<string, number>;
  onSlipPreview?: (state: { shotId: string; startSec: number; endSec: number } | null) => void;
  onMoveBlockTrack?: (id: string, target: TimelineBlockTrackTarget, startSec: number) => void;
  onMoveBlockNewTrack?: (id: string, newTrackIndex: number, startSec: number) => void;
  onSelectBlock: (id: string, additive?: boolean) => void;
  onBoxSelectBlocks: (ids: string[]) => void;
  onDeselectAll: () => void;
  onMoveBlock: (id: string, newStartSec: number) => void;
  onResizeBlock: (id: string, newStartSec: number, newDurationSec: number) => void;
  onResizeCaption?: (id: string, edge: 'left' | 'right', atSec: number) => void;
  onReorderTracks: (topToBottom: TimelineBlockTrackTarget[]) => void;
  assetDragging?: boolean;
  assetDragKind?: 'image' | 'video' | 'audio' | 'element' | null;
  onDropAsset?: (t: number) => void;
  onDropAssetClip?: (t: number, target: TimelineMediaDropTarget, mode: TimelineInsertMode) => void;
  onMoveVisualClip?: (clipId: string, startSec: number, target: TimelineMediaDropTarget) => void;
  onResizeVisualClip?: (clipId: string, edge: 'left' | 'right', atSec: number) => void;
  onSelectVisualClip?: (clipId: string) => void;
  onDropAssetAudio?: (t: number) => void;
  onMoveAudio?: (id: string, startSec: number, target?: AudioLaneMoveTarget) => void;
  onTrimAudio?: (id: string, patch: { startSec?: number; inSec?: number; outSec?: number }) => void;
  onFadeAudio?: (id: string, edge: 'in' | 'out', sec: number) => void;
  onToggleAudioClipMute?: (id: string, muted: boolean) => void;
  audioPeaks?: Map<string, Float32Array>;
  sourcePeaks?: Map<string, { peaks: Float32Array; durationSec: number }>;
  videoMuted?: boolean;
  onToggleVideoMute?: () => void;
  videoHidden?: boolean;
  onToggleVideoHidden?: () => void;
  audioMuted?: boolean;
  onToggleAudioMute?: () => void;
  trackStates?: readonly TimelineTrackState[];
  onToggleTrackMute?: (trackId: string) => void;
  onToggleTrackHidden?: (trackId: string) => void;
  disabledClipIds?: ReadonlySet<string>;
  motionClipIds?: ReadonlySet<string>;
  onOpenClipMotion?: (clipId: string) => void;
  selectedAudioId?: string | null;
  onSelectAudio?: (id: string | null) => void;
  onOpenMusicPanel?: () => void;
  clipStrips?: Record<string, FilmstripFrame[]>;
  clipStripsStore?: ClipStripsStore;
  onFilmstripDemandChange?: (demand: Record<string, FilmstripSourceRange[]>) => void;
  mainLive?: boolean;
  srcLive?: (src: string) => boolean;
  loadingSourceClipIds?: ReadonlySet<string>;
  transitions?: ReadonlyArray<TimelineTransitionItem>;
  selectedTransitionId?: string | null;
  onSelectTransition?: (id: string | null) => void;
  onChangeTransition?: (id: string, next: { startSec: number; durationSec: number }) => void;
  clipPendingAt?: number | null;
  pendingRanges?: ReadonlyArray<TimelinePendingRange>;
  onClipContextMenu?: (target: TimelineClipContextTarget) => void;
}

const StudioTimelineDom = memo(StudioTimelineImpl);
const StudioTimelineOnCanvas = memo(StudioTimelineCanvas);

export const TIMELINE_RENDERER_STORAGE_KEY = 'pireel.studio.timelineRenderer';
export function timelineRenderer(): 'dom' | 'canvas' {
  if (typeof window === 'undefined') return 'canvas';
  const asked = new URLSearchParams(window.location.search).get('timeline');
  try {
    if (asked === 'canvas' || asked === 'dom') window.localStorage.setItem(TIMELINE_RENDERER_STORAGE_KEY, asked);
    else return window.localStorage.getItem(TIMELINE_RENDERER_STORAGE_KEY) === 'dom' ? 'dom' : 'canvas';
  } catch {
  }
  return asked === 'dom' ? 'dom' : 'canvas';
}

function StudioTimelineDomWithStrips(props: StudioTimelineProps) {
  const strips = useClipStrips(props.clipStripsStore);
  return <StudioTimelineDom {...props} clipStrips={props.clipStripsStore ? strips as Record<string, FilmstripFrame[]> : props.clipStrips} />;
}

export function StudioTimeline(props: StudioTimelineProps) {
  const [renderer] = useState(timelineRenderer);
  return renderer === 'canvas' ? <StudioTimelineOnCanvas {...props} /> : <StudioTimelineDomWithStrips {...props} />;
}

function MissingStrip({ loading = false }: { loading?: boolean }) {
  return (
    <div className="bg-panel-2 absolute inset-0 flex items-center justify-center gap-1 bg-[repeating-linear-gradient(45deg,rgba(148,163,184,0.14)_0_5px,transparent_5px_10px)]">
      {loading ? <Loader2 size={11} className="text-ink-4 shrink-0 animate-spin" /> : <VideoOff size={11} className="text-ink-4 shrink-0" />}
      <span className="text-ink-4 truncate text-[9px]">{t(loading ? 'workbench.srcLoading' : 'workbench.srcMissing')}</span>
    </div>
  );
}

function StudioTimelineImpl({
  comp,
  density = 'comfortable',
  directorScenes,
  videoPlacements,
  timelineDurationSec,
  playing,
  locateSignal,
  locateNear,
  selectedShotIds,
  selectedVisualClipId,
  selectedBlockIds,
  filmstrip,
  minPps = MIN_PPS,
  fitSignal = 0,
  pps,
  onPps,
  snapEnabled = true,
  framePickActive = false,
  framePickFps = 30,
  onPickFrame,
  onSeek,
  onScrub,
  onSelect,
  onSelectShot,
  onBoxSelectShots,
  onMoveShot,
  onResizeShot,
  onSlipShot,
  shotSourceDurations,
  onSlipPreview,
  onMoveBlockTrack,
  onMoveBlockNewTrack,
  onSelectBlock,
  onBoxSelectBlocks,
  onDeselectAll,
  onMoveBlock,
  onResizeBlock,
  onResizeCaption,
  onReorderTracks,
  assetDragging,
  assetDragKind,
  onDropAsset,
  onDropAssetClip,
  onMoveVisualClip,
  onResizeVisualClip,
  onSelectVisualClip,
  onDropAssetAudio,
  onMoveAudio,
  onTrimAudio,
  onFadeAudio,
  onToggleAudioClipMute,
  audioPeaks,
  sourcePeaks,
  videoMuted,
  onToggleVideoMute,
  videoHidden,
  onToggleVideoHidden,
  audioMuted,
  onToggleAudioMute,
  trackStates,
  onToggleTrackMute,
  onToggleTrackHidden,
  disabledClipIds,
  selectedAudioId,
  onSelectAudio,
  onOpenMusicPanel,
  clipPendingAt,
  pendingRanges,
  transitions,
  selectedTransitionId,
  onSelectTransition,
  onChangeTransition,
  clipStrips,
  onFilmstripDemandChange,
  mainLive = true,
  srcLive,
  loadingSourceClipIds,
}: StudioTimelineProps) {
  const M = TIMELINE_METRICS[density];
  const ROW_H = M.rowH;
  const AUDIO_ROW_H = M.audioRowH;
  const SCENE_H = M.sceneH;
  const VISUAL_SCENE_H = M.visualSceneH;
  const SCENE_PAD_T = M.scenePadT;
  const SCENE_PAD_B = M.scenePadB;
  const VISUAL_SCENE_PAD_T = M.visualScenePadT;
  const VISUAL_SCENE_PAD_B = M.visualScenePadB;
  const ROW_GAP = M.rowGap;
  const RULER_H = M.rulerH;
  const SCENE_WAVE_H = M.sceneWaveH;
  const VIDEO_CLIP_H = SCENE_H - SCENE_PAD_T - SCENE_PAD_B;
  const VISUAL_VIDEO_CLIP_H = VISUAL_SCENE_H - VISUAL_SCENE_PAD_T - VISUAL_SCENE_PAD_B;
  const dur = timelineDurationSec ?? totalDuration(comp);
  const hasDirectorScenes = !!directorScenes?.length;
  const shots = useMemo(() => videoTrackShots(comp), [comp]);
  const placementEnabled = useMemo(
    () => new Map(videoPlacements?.map((placement) => [placement.shotId, placement.enabled] as const) ?? []),
    [videoPlacements],
  );
  const activeVideoPlacements = useMemo(
    () => videoPlacements?.filter((placement) => placement.enabled),
    [videoPlacements],
  );
  const sceneSpans = useMemo(
    () => videoShotTimelineSpans(shots, videoPlacements).map((sp) => ({ shot: sp.clip, start: sp.editedStart, end: sp.editedEnd })),
    [shots, videoPlacements],
  );
  const hasVideoLane = sceneSpans.length > 0;
  const sceneWaves = useMemo(() => {
    const out = new Map<string, { body: string; wave: string }>();
    if (!sourcePeaks?.size) return out;
    for (let i = 0; i < sceneSpans.length; i++) {
      const { shot, start, end } = sceneSpans[i]!;
      const sp = sourcePeaks.get(shot.src ?? 'main');
      const w = Math.max(8, (end - start) * pps - (i < sceneSpans.length - 1 ? SHOT_GAP : 0));
      if (!sp || sp.durationSec <= 0 || w < 6) continue;
      const per = sp.peaks.length / sp.durationSec;
      const len = Math.max(0.01, shot.srcEnd - shot.srcStart);
      const faded = !!(shot.audioFadeInSec || shot.audioFadeOutSec);
      out.set(shot.id, {
        body: fadeBodyPath(w, SCENE_WAVE_H, shot.audioFadeInSec ?? 0, shot.audioFadeOutSec ?? 0, len),
        wave: waveBars(
          sp.peaks,
          Math.floor(shot.srcStart * per),
          Math.ceil(shot.srcEnd * per),
          w,
          SCENE_WAVE_H,
          shot.audioMuted ? WAVE_FLOOR_DB : (shot.volumeDb ?? 0),
          faded ? (f) => shotFadeAt(shot, f * len, len) : undefined,
        ),
      });
    }
    return out;
  }, [sceneSpans, sourcePeaks, pps]);
  const filmH = SCENE_H - SCENE_PAD_T - SCENE_PAD_B - SCENE_WAVE_H;
  const thumbW = filmH;
  const tileDur = thumbW / pps;
  const visualFilmH = VISUAL_VIDEO_CLIP_H - SCENE_WAVE_H;
  const visualThumbW = visualFilmH;
  const visualTileDur = visualThumbW / pps;
  const [guide, setGuide] = useState<number | null>(null);
  const [dropHint, setDropHint] = useState<{
    t: number;
    target: 'audio' | 'block' | TimelineMediaDropTarget;
    mode: TimelineInsertMode;
  } | null>(null);
  const [audioDropTarget, setAudioDropTarget] = useState<AudioLaneMoveTarget | null>(null);
  const [shotResize, setShotResize] = useState<{
    shotId: string;
    edge: 'left' | 'right';
    atSec: number;
  } | null>(null);
  const [shotSlip, setShotSlip] = useState<{ shotId: string; deltaSec: number } | null>(null);
  const [slipPanel, setSlipPanel] = useState<string | null>(null);
  const slipPanelRef = useRef<HTMLDivElement | null>(null);
  const [slipView, setSlipView] = useState<{ zoom: number; startSec: number } | null>(null);
  const slipStripRef = useRef<HTMLDivElement | null>(null);
  const slipPanelGeomRef = useRef<{
    dur: number;
    W: number;
    zoom: number;
    viewStart: number;
    viewLen: number;
  } | null>(null);
  useEffect(() => {
    const el = slipPanelRef.current;
    if (!slipPanel || !el) return;
    const zoomAt = (clientX: number, factor: number) => {
      const geom = slipPanelGeomRef.current;
      if (!geom) return;
      const zoom = Math.min(16, Math.max(1, geom.zoom * factor));
      if (Math.abs(zoom - geom.zoom) < 1e-4) return;
      const len = geom.dur / zoom;
      const box = (slipStripRef.current ?? el).getBoundingClientRect();
      const frac = Math.min(1, Math.max(0, (clientX - box.left) / geom.W));
      const anchor = geom.viewStart + frac * geom.viewLen;
      setSlipView({
        zoom,
        startSec: Math.min(Math.max(anchor - frac * len, 0), Math.max(0, geom.dur - len)),
      });
    };
    const onWheel = (ev: WheelEvent) => {
      ev.preventDefault();
      ev.stopPropagation();
      if (ev.ctrlKey || ev.metaKey) {
        zoomAt(ev.clientX, ev.deltaY < 0 ? 1.1 : 0.9);
        return;
      }
      const geom = slipPanelGeomRef.current;
      if (!geom || geom.zoom <= 1 + 1e-4) return;
      const dominant = Math.abs(ev.deltaX) > Math.abs(ev.deltaY) ? ev.deltaX : ev.deltaY;
      const startSec = Math.min(
        Math.max(geom.viewStart + (dominant / geom.W) * geom.viewLen, 0),
        Math.max(0, geom.dur - geom.viewLen),
      );
      setSlipView({ zoom: geom.zoom, startSec });
    };
    const touches = new Map<number, number>();
    let pinchBase: { dist: number; zoom: number } | null = null;
    const onPointerDown = (ev: PointerEvent) => {
      if (ev.pointerType !== 'touch') return;
      touches.set(ev.pointerId, ev.clientX);
      if (touches.size === 2) {
        const [a, b] = [...touches.values()];
        pinchBase = {
          dist: Math.max(8, Math.abs(a - b)),
          zoom: slipPanelGeomRef.current?.zoom ?? 1,
        };
      }
    };
    const onPointerMove = (ev: PointerEvent) => {
      if (!touches.has(ev.pointerId)) return;
      touches.set(ev.pointerId, ev.clientX);
      if (touches.size !== 2 || !pinchBase) return;
      const [a, b] = [...touches.values()];
      const zoomNow = slipPanelGeomRef.current?.zoom ?? 1;
      const target = Math.min(16, Math.max(1, pinchBase.zoom * (Math.max(8, Math.abs(a - b)) / pinchBase.dist)));
      if (Math.abs(target - zoomNow) > 0.01) zoomAt((a + b) / 2, target / zoomNow);
    };
    const onPointerEnd = (ev: PointerEvent) => {
      touches.delete(ev.pointerId);
      if (touches.size < 2) pinchBase = null;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerEnd);
    window.addEventListener('pointercancel', onPointerEnd);
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerEnd);
      window.removeEventListener('pointercancel', onPointerEnd);
    };
  }, [slipPanel]);
  useEffect(() => {
    if (!slipPanel) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (slipPanelRef.current?.contains(target)) return;
      if (target?.closest?.('[data-slip-trigger]')) return;
      setSlipPanel(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSlipPanel(null);
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey);
    };
  }, [slipPanel]);
  const onSlipPreviewRef = useRef(onSlipPreview);
  onSlipPreviewRef.current = onSlipPreview;
  useEffect(() => {
    const publish = onSlipPreviewRef.current;
    if (!publish) return;
    const activeShotId = shotSlip?.shotId ?? shotResize?.shotId;
    if (!activeShotId) {
      publish(null);
      return;
    }
    const span = sceneSpans.find((candidate) => candidate.shot.id === activeShotId);
    if (!span) return;
    let startSec = span.shot.srcStart;
    let endSec = span.shot.srcEnd;
    if (shotSlip) {
      startSec += shotSlip.deltaSec;
      endSec += shotSlip.deltaSec;
    } else if (shotResize) {
      const rate = (span.shot.srcEnd - span.shot.srcStart) / Math.max(0.001, span.end - span.start);
      if (shotResize.edge === 'left') {
        startSec = Math.min(Math.max(0, span.shot.srcStart + (shotResize.atSec - span.start) * rate), endSec - 0.05);
      } else {
        endSec = Math.max(span.shot.srcEnd + (shotResize.atSec - span.end) * rate, startSec + 0.05);
      }
    }
    publish({ shotId: span.shot.id, startSec, endSec });
  }, [shotSlip, shotResize, sceneSpans]);
  useEffect(() => () => onSlipPreviewRef.current?.(null), []);
  const [captionResize, setCaptionResize] = useState<{
    id: string;
    startSec: number;
    durationSec: number;
  } | null>(null);
  const [blockResize, setBlockResize] = useState<{ id: string; startSec: number; durationSec: number } | null>(null);
  const [visualClipResize, setVisualClipResize] = useState<{
    clipId: string;
    edge: 'left' | 'right';
    atSec: number;
  } | null>(null);
  const [endResizeSec, setEndResizeSec] = useState<number | null>(null);
  const [marquee, setMarquee] = useState<{ l: number; r: number } | null>(null);
  const laneRef = useRef<HTMLDivElement | null>(null);
  const marqueeDraggedRef = useRef(false);
  const shotResizeMovedRef = useRef(false);
  const [blockMarquee, setBlockMarquee] = useState<{ l: number; r: number; t: number; b: number } | null>(null);
  const tracksRef = useRef<HTMLDivElement | null>(null);
  const blockMarqueeDraggedRef = useRef(false);
  const marqueeRafRef = useRef(0);
  const [hover] = useState(createTimelineHover);
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);
  const [visibleRange, setVisibleRange] = useState({ startSec: 0, endSec: 30 });
  const filmstripDemandKeyRef = useRef('');
  const draggingRef = useRef(false);
  const framePickConsumedRef = useRef(false);
  const hoverRaf = useRef(0);
  const hoverXRef = useRef(0);
  const scrubGuardCleanupRef = useRef<(() => void) | null>(null);
  const endScrubRef = useRef<() => void>(() => {});
  endScrubRef.current = () => {
    scrubGuardCleanupRef.current?.();
    scrubGuardCleanupRef.current = null;
    if (hoverRaf.current) {
      cancelAnimationFrame(hoverRaf.current);
      hoverRaf.current = 0;
    }
    const armed = scrubArmedRef.current;
    scrubEnterRef.current = null;
    scrubArmedRef.current = false;
    hover.set(null);
    if (armed) onScrub(null);
  };
  useEffect(() => () => scrubGuardCleanupRef.current?.(), []);
  const scrubEnterRef = useRef<{ x: number; y: number; ts: number } | null>(null);
  const scrubArmedRef = useRef(false);
  useEffect(() => {
    endScrubRef.current();
  }, [framePickActive]);

  const surfaceDur = timelineResizeSurfaceDuration(
    dur,
    pps,
    endResizeSec ?? undefined,
  );
  const [viewportPx, setViewportPx] = useState(0);
  const W = Math.max(320, surfaceDur * pps, dur > 0 ? 0 : viewportPx - GUTTER - EDGE_PAD * 2);
  const x = useCallback((s: number) => s * pps, [pps]);
  const updateVisibleRange = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    setViewportPx(el.clientWidth);
    const contentLeft = GUTTER + EDGE_PAD;
    const viewportSec = Math.max(1, (el.clientWidth - GUTTER) / pps);
    const rawStart = Math.max(0, (el.scrollLeft - contentLeft) / pps);
    const rawEnd = Math.min(dur, (el.scrollLeft + el.clientWidth - contentLeft) / pps);
    const bucket = Math.max(1, viewportSec / 2);
    const startSec = Math.max(0, Math.floor(rawStart / bucket) * bucket - viewportSec);
    const endSec = Math.min(dur, Math.ceil(rawEnd / bucket) * bucket + viewportSec);
    setVisibleRange((current) => current.startSec === startSec && current.endSec === endSec ? current : { startSec, endSec });
  }, [dur, pps]);
  useEffect(() => {
    updateVisibleRange();
    const el = scrollRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateVisibleRange);
    observer.observe(el);
    return () => observer.disconnect();
  }, [updateVisibleRange]);
  useEffect(() => {
    if (!onFilmstripDemandChange) return;
    const demand: Record<string, FilmstripSourceRange[]> = {};
    const addVisibleSourceRange = (
      source: string | undefined,
      timelineStartSec: number,
      timelineEndSec: number,
      sourceInSec: number,
      sourceOutSec: number,
    ) => {
      if (!source) return;
      const range = filmstripSourceRangeForTimelineWindow(
        timelineStartSec,
        timelineEndSec,
        sourceInSec,
        sourceOutSec,
        visibleRange.startSec,
        visibleRange.endSec,
      );
      if (range) (demand[source] ??= []).push(range);
    };
    for (const span of sceneSpans) {
      addVisibleSourceRange(span.shot.src, span.start, span.end, span.shot.srcStart, span.shot.srcEnd);
      if (shotSlip?.shotId === span.shot.id && span.shot.src) {
        const pad = 8;
        (demand[span.shot.src] ??= []).push({
          startSec: Math.max(0, span.shot.srcStart + shotSlip.deltaSec - pad),
          endSec: span.shot.srcEnd + shotSlip.deltaSec + pad,
        });
      }
      if (slipPanel === span.shot.id && span.shot.src) {
        const dur = shotSourceDurations?.get(span.shot.id);
        if (dur) {
          (demand[span.shot.src] ??= []).push({ startSec: 0, endSec: dur });
          const geom = slipPanelGeomRef.current;
          if (geom && geom.zoom > 1) {
            (demand[span.shot.src] ??= []).push({
              startSec: geom.viewStart,
              endSec: geom.viewStart + geom.viewLen,
            });
          }
        }
      }
    }
    for (const track of trackStates ?? []) {
      for (const clip of track.clips ?? []) {
        if (clip.kind !== 'video' || clip.usePrimaryFilmstrip) continue;
        addVisibleSourceRange(clip.source, clip.startSec, clip.endSec, clip.sourceInSec, clip.sourceOutSec);
      }
    }
    const key = JSON.stringify(demand);
    if (key === filmstripDemandKeyRef.current) return;
    filmstripDemandKeyRef.current = key;
    onFilmstripDemandChange(demand);
  }, [onFilmstripDemandChange, sceneSpans, shotSlip, slipPanel, slipView, shotSourceDurations, trackStates, visibleRange]);
  const snapPoints = useMemo(() => {
    const nativeVisualSpans = (trackStates ?? []).flatMap((track) =>
      (track.clips ?? []).map((clip) => ({ start: clip.startSec, end: clip.endSec })));
    return timelineSnapPoints(dur, [...sceneSpans, ...nativeVisualSpans], comp.blocks, comp.audioTracks ?? []);
  }, [dur, sceneSpans, comp.blocks, comp.audioTracks, trackStates]);
  const snap = useCallback(
    (sec: number, exclude?: number[]) => {
      if (!snapEnabled) {
        setGuide(null);
        return Math.round(sec * 100) / 100;
      }
      const result = snapTimelineSecond(sec, snapPoints, { pps, dynamicPoints: [playhead.get()], exclude });
      setGuide(result.hit);
      return result.second;
    },
    [snapEnabled, snapPoints, pps],
  );
  const snapPlayhead = useCallback((second: number, lockedPoint: number | null) => {
    if (!snapEnabled) {
      setGuide(null);
      return { second: Math.round(second * 100) / 100, hit: null };
    }
    const result = snapTimelineSecond(second, snapPoints, { pps, lockedPoint });
    setGuide(result.hit);
    return result;
  }, [pps, snapEnabled, snapPoints]);
  const snapClipStart = useCallback((
    rawStart: number,
    durationSec: number,
    exclude: readonly number[],
    locked: { edge: 'start' | 'end'; point: number } | null,
  ): { startSec: number; lock: { edge: 'start' | 'end'; point: number } | null } => {
    if (!snapEnabled) {
      setGuide(null);
      return { startSec: Math.round(rawStart * 100) / 100, lock: null };
    }
    const candidate = (edge: 'start' | 'end') => {
      const offset = edge === 'start' ? 0 : durationSec;
      const result = snapTimelineSecond(rawStart + offset, snapPoints, {
        pps,
        dynamicPoints: [playhead.get()],
        exclude,
        lockedPoint: locked?.edge === edge ? locked.point : null,
      });
      return { edge, offset, result, distance: Math.abs(result.second - (rawStart + offset)) };
    };
    const start = candidate('start');
    const end = candidate('end');
    const best = start.result.hit != null && (end.result.hit == null || start.distance <= end.distance) ? start : end;
    if (best.result.hit == null) {
      setGuide(null);
      return { startSec: Math.round(rawStart * 100) / 100, lock: null };
    }
    setGuide(best.result.hit);
    return {
      startSec: Math.max(0, Math.round((best.result.second - best.offset) * 100) / 100),
      lock: { edge: best.edge, point: best.result.hit },
    };
  }, [pps, snapEnabled, snapPoints]);

  const rawSecAt = useCallback((clientX: number) => (clientX - (contentRef.current?.getBoundingClientRect().left ?? 0)) / pps, [pps]);
  const secAt = useCallback((clientX: number) => timelinePointerSecond(rawSecAt(clientX), dur), [dur, rawSecAt]);
  const frameSecAt = useCallback((clientX: number) => {
    return quantizeTimelineFrameSecond(secAt(clientX), dur, framePickFps);
  }, [dur, framePickFps, secAt]);
  const startMarquee = (
    e: React.PointerEvent,
    baseRef: React.MutableRefObject<HTMLDivElement | null>,
    draggedRef: React.MutableRefObject<boolean>,
    onDrag: (x0: number, y0: number, x1: number, y1: number) => void,
    onCommit: (x0: number, y0: number, x1: number, y1: number) => void,
    onEnd: () => void,
    onClick?: (clientX: number) => void,
  ) => {
    if (e.button !== 0) return;
    const base = baseRef.current;
    if (!base) return;
    const rect0 = base.getBoundingClientRect();
    const x0 = e.clientX - rect0.left;
    const y0 = e.clientY - rect0.top;
    draggedRef.current = false;
    let lastX = e.clientX;
    let lastY = e.clientY;
    let px1 = NaN;
    let py1 = NaN;
    const EDGE = 44;
    const frame = () => {
      const sc = scrollRef.current;
      if (sc) {
        const sr = sc.getBoundingClientRect();
        let dx = 0;
        if (lastX < sr.left + EDGE) dx = -Math.ceil(((sr.left + EDGE - lastX) / EDGE) * 20);
        else if (lastX > sr.right - EDGE) dx = Math.ceil(((lastX - (sr.right - EDGE)) / EDGE) * 20);
        if (dx) sc.scrollLeft += dx;
      }
      const r = base.getBoundingClientRect();
      const x1 = lastX - r.left;
      const y1 = lastY - r.top;
      if (!draggedRef.current && (Math.abs(x1 - x0) > 4 || Math.abs(y1 - y0) > 4)) draggedRef.current = true;
      if (draggedRef.current && (x1 !== px1 || y1 !== py1)) {
        px1 = x1;
        py1 = y1;
        onDrag(x0, y0, x1, y1);
      }
      marqueeRafRef.current = requestAnimationFrame(frame);
    };
    marqueeRafRef.current = requestAnimationFrame(frame);
    const move = (ev: PointerEvent) => {
      if (ev.buttons === 0) { up(); return; }
      lastX = ev.clientX;
      lastY = ev.clientY;
    };
    const up = () => {
      cancelAnimationFrame(marqueeRafRef.current);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      const r = base.getBoundingClientRect();
      const x1 = lastX - r.left;
      const y1 = lastY - r.top;
      if (draggedRef.current) onCommit(x0, y0, x1, y1);
      else onClick?.(lastX);
      onEnd();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };
  const onLanePointerDown = (e: React.PointerEvent) => {
    startMarquee(
      e,
      laneRef,
      marqueeDraggedRef,
      (x0, _y0, x1) => setMarquee({ l: Math.min(x0, x1), r: Math.max(x0, x1) }),
      (x0, _y0, x1) => {
        const lo = Math.min(x0, x1);
        const hi = Math.max(x0, x1);
        onBoxSelectShots(sceneSpans.filter(({ start, end }) => x(start) < hi && x(end) > lo).map(({ shot }) => shot.id));
      },
      () => setMarquee(null),
    );
  };
  const dropActive = !!assetDragging && !!assetDragKind;
  useEffect(() => {
    if (!assetDragging) {
      setDropHint(null);
      setGuide(null);
    }
  }, [assetDragging]);

  const drag = useCallback((e: React.PointerEvent, onMove: (clientX: number, clientY: number) => void, onUp?: (moved: boolean) => void) => {
    e.preventDefault();
    endScrubRef.current();
    try {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    } catch {
    }
    const sx = e.clientX;
    const sy = e.clientY;
    let moved = false;
    let lastX = e.clientX;
    let lastY = e.clientY;
    let dirty = false;
    let raf = 0;
    draggingRef.current = true;
    const EDGE = 44;
    const frame = () => {
      const sc = scrollRef.current;
      let scrolled = false;
      if (sc && moved) {
        const sr = sc.getBoundingClientRect();
        const leftEdge = sr.left + GUTTER + EDGE;
        let d = 0;
        if (lastX < leftEdge) d = -Math.ceil(((leftEdge - lastX) / EDGE) * 44);
        else if (lastX > sr.right - EDGE) d = Math.ceil(((lastX - (sr.right - EDGE)) / EDGE) * 44);
        if (d) {
          const before = sc.scrollLeft;
          sc.scrollLeft += d;
          scrolled = sc.scrollLeft !== before;
        }
      }
      if (moved && (dirty || scrolled)) {
        dirty = false;
        onMove(lastX, lastY);
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const mv = (ev: PointerEvent) => {
      if (ev.buttons === 0) { up(); return; }
      if (Math.abs(ev.clientX - sx) > 3 || Math.abs(ev.clientY - sy) > 3) moved = true;
      lastX = ev.clientX;
      lastY = ev.clientY;
      dirty = true;
    };
    const up = () => {
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      if (raf) cancelAnimationFrame(raf);
      if (moved && dirty) onMove(lastX, lastY);
      setGuide(null);
      draggingRef.current = false;
      onUp?.(moved);
    };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  }, []);

  const onRulerPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    let snapLock: number | null = null;
    const seek = (clientX: number) => {
      const result = snapPlayhead(secAt(clientX), snapLock);
      snapLock = result.hit;
      onSeek(result.second);
    };
    seek(e.clientX);
    drag(e, (clientX) => seek(clientX));
  }, [drag, onSeek, secAt, snapPlayhead]);
  const onPlayheadPointerDown = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    const grabOffset = rawSecAt(e.clientX) - playhead.get();
    let snapLock: number | null = null;
    drag(e, (clientX) => {
      const result = snapPlayhead(draggedPlayheadSecond(rawSecAt(clientX), grabOffset, dur), snapLock);
      snapLock = result.hit;
      onSeek(result.second);
    });
  }, [drag, dur, onSeek, rawSecAt, snapPlayhead]);

  const minPpsRef = useRef(minPps);
  minPpsRef.current = minPps;
  const firstFitRef = useRef(true);
  useLayoutEffect(() => {
    if (firstFitRef.current) { firstFitRef.current = false; return; }
    if (scrollRef.current) scrollRef.current.scrollLeft = 0;
  }, [fitSignal]);
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onWheel = (ev: WheelEvent) => {
      if (!ev.ctrlKey && !ev.metaKey) return;
      ev.preventDefault();
      onPps((p) => Math.max(minPpsRef.current, Math.min(MAX_PPS, p * (ev.deltaY < 0 ? 1.1 : 0.9))));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [onPps]);

  const followRef = useRef(true);
  const progScrollUntilRef = useRef(0);
  const scrollToPlayhead = useCallback(
    (leadFrac: number) => {
      const el = scrollRef.current;
      const content = contentRef.current;
      if (!el || !content) return;
      const contentX = content.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
      const px = contentX + playhead.get() * pps;
      const target = px - GUTTER - (el.clientWidth - GUTTER) * leadFrac;
      progScrollUntilRef.current = performance.now() + 150;
      el.scrollLeft = Math.max(0, target);
    },
    [pps],
  );
  useEffect(() => {
    if (playing) followRef.current = true;
  }, [playing]);
  const playheadOnScreen = useCallback(() => {
    const el = scrollRef.current;
    const content = contentRef.current;
    if (!el || !content) return true;
    const contentX = content.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
    const px = contentX + playhead.get() * pps;
    return px >= el.scrollLeft + GUTTER && px <= el.scrollLeft + el.clientWidth - 8;
  }, [pps]);
  useEffect(() => {
    if (!playing) return;
    let lastCheck = 0;
    const follow = () => {
      if (!followRef.current) return;
      const now = performance.now();
      if (now - lastCheck < 250) return;
      lastCheck = now;
      if (!playheadOnScreen()) scrollToPlayhead(0.1);
    };
    const unsub = playhead.subscribe(follow);
    follow();
    return unsub;
  }, [playing, scrollToPlayhead, playheadOnScreen]);
  const scrollToPlayheadRef = useRef(scrollToPlayhead);
  scrollToPlayheadRef.current = scrollToPlayhead;
  const locateNearRef = useRef(locateNear);
  locateNearRef.current = locateNear;
  const onScreenRef = useRef(playheadOnScreen);
  onScreenRef.current = playheadOnScreen;
  const firstLocateRef = useRef(true);
  useEffect(() => {
    if (firstLocateRef.current) {
      firstLocateRef.current = false;
      return;
    }
    if (locateNearRef.current && onScreenRef.current()) return;
    scrollToPlayheadRef.current(0.5);
  }, [locateSignal]);
  const lastScrollLeftRef = useRef(0);
  const onScrollFollow = () => {
    const el = scrollRef.current;
    if (!el) return;
    updateVisibleRange();
    const moved = el.scrollLeft !== lastScrollLeftRef.current;
    lastScrollLeftRef.current = el.scrollLeft;
    if (performance.now() < progScrollUntilRef.current) return;
    if (playing && moved) followRef.current = false;
  };

  const trackKind = (track: TimelineLaneKey): BlockKind | 'video' => {
    if (track === 0) return 'video';
    const nativeId = visualTrackId(track);
    if (nativeId) {
      const native = trackStates?.find((candidate) => candidate.trackId === nativeId);
      if ((native?.clips?.length ?? 0) > 0) return 'video';
      if (native?.role === 'managedCaptions' || native?.type === 'caption') return 'caption';
      const block = comp.blocks.find((candidate) => native?.ranges?.some((range) => range.clipId === candidate.id));
      return block ? blockKind(block) : 'custom';
    }
    const b = comp.blocks.find((bk) => bk.trackIndex === track);
    return b ? blockKind(b) : 'custom';
  };

  const step = rulerStep(pps);
  const firstTick = Math.max(0, Math.floor(visibleRange.startSec / step));
  const lastTick = Math.min(Math.floor(dur / step), Math.ceil(visibleRange.endSec / step));

  const visualTracks = useMemo(
    () => (trackStates ?? []).filter((track) =>
      track.type !== 'audio'
      && track.role !== 'primaryNarrative'),
    [trackStates],
  );
  const representedStackOrders = useMemo(
    () => new Set(visualTracks.map((track) => track.stackOrder)),
    [visualTracks],
  );
  const sceneRail = hasVideoLane || visualTracks.some((track) => (track.clips?.length ?? 0) > 0);
  const H0 = sceneRail ? SCENE_H : ROW_H;
  const overlayTracks = useMemo(() => {
    const set = new Set<number>();
    for (const track of trackStates ?? []) {
      if (track.type === 'graphics' && !representedStackOrders.has(track.stackOrder)) set.add(track.stackOrder);
    }
    for (const b of comp.blocks) {
      if (b.trackIndex > 0 && !isSentenceCaption(b) && !representedStackOrders.has(b.trackIndex)) set.add(b.trackIndex);
    }
    return [...set].sort((a, b) => b - a);
  }, [comp.blocks, representedStackOrders, trackStates]);
  const visualWaves = useMemo(() => {
    const out = new Map<string, { body: string; wave: string }>();
    if (!sourcePeaks?.size) return out;
    for (const track of visualTracks) {
      for (const clip of track.clips ?? []) {
        if (clip.kind !== 'video') continue;
        const key = clip.usePrimaryFilmstrip ? 'main' : clip.source;
        const peaks = key ? sourcePeaks.get(key) : undefined;
        const width = Math.max(20, (clip.endSec - clip.startSec) * pps);
        if (!peaks || peaks.durationSec <= 0 || width < 6) continue;
        const per = peaks.peaks.length / peaks.durationSec;
        out.set(clip.clipId, {
          body: fadeBodyPath(width, SCENE_WAVE_H, 0, 0, clip.endSec - clip.startSec),
          wave: waveBars(
            peaks.peaks,
            Math.floor(clip.sourceInSec * per),
            Math.ceil(clip.sourceOutSec * per),
            width,
            SCENE_WAVE_H,
            0,
          ),
        });
      }
    }
    return out;
  }, [pps, sourcePeaks, visualTracks]);
  const captionBlocks = useMemo(
    () => comp.blocks.filter(isSentenceCaption).sort((a, b) => a.startSec - b.startSec),
    [comp.blocks],
  );
  const hasCaptions = captionBlocks.length > 0;
  const captionTrack = trackStates?.find(
    (track) => track.type === 'caption' && track.role === 'managedCaptions',
  );
  const captionStackOrder = captionTrack?.stackOrder ?? 1;
  const captionLane = captionTrack && representedStackOrders.has(captionTrack.stackOrder)
    ? visualLaneKey(captionTrack.trackId)
    : CAP_LANE;
  const audioClips = useMemo(() => comp.audioTracks ?? [], [comp.audioTracks]);
  const nativeAudioTracks = useMemo(
    () => (trackStates ?? []).filter((track) => track.type === 'audio'),
    [trackStates],
  );
  const audioLanes = useMemo(
    () => timelineAudioLanes(
      audioClips,
      nativeAudioTracks.map((track) => ({
        trackId: track.trackId,
        clipIds: (track.ranges ?? []).map((range) => range.clipId),
      })),
    ),
    [audioClips, nativeAudioTracks],
  );
  const visibleAudioLanes = audioLanes.length
    ? audioLanes
    : assetDragKind === 'audio'
      ? [{ trackId: undefined, clips: [] }]
      : [];
  const musicLane = visibleAudioLanes.length > 0;
  const primaryTrack = trackStates?.find((track) => track.role === 'primaryNarrative');
  const protectedTrackIds = new Set(primaryTrack ? [primaryTrack.trackId] : []);
  const layerTracks = useMemo<TimelineLaneKey[]>(() => [
    ...overlayTracks,
    ...visualTracks.map((track) => visualLaneKey(track.trackId)),
    ...(hasCaptions && captionLane === CAP_LANE ? [CAP_LANE] : []),
  ].sort((left, right) => {
    const stackOf = (lane: TimelineLaneKey) => {
      if (lane === CAP_LANE) return captionStackOrder;
      const visualId = visualTrackId(lane);
      if (visualId) return visualTracks.find((track) => track.trackId === visualId)?.stackOrder ?? 0;
      return lane as number;
    };
    return stackOf(right) - stackOf(left);
  }), [overlayTracks, visualTracks, hasCaptions, captionLane, captionStackOrder]);
  const audioLaneTracks = useMemo<TimelineLaneKey[]>(
    () => visibleAudioLanes.map((lane) => audioLaneKey(lane.trackId ?? '__fallback__')),
    [visibleAudioLanes],
  );
  const displayTracks = useMemo<TimelineLaneKey[]>(() => {
    const lanes = [0, ...layerTracks, ...audioLaneTracks] as TimelineLaneKey[];
    const orderedTrackIds = timelineTrackDisplayOrder(
      (trackStates ?? []).filter((track) => track.timelineIndex >= 0),
    );
    const order = new Map(orderedTrackIds.map((trackId, index) => [trackId, index] as const));
    const fallback = new Map(lanes.map((lane, index) => [lane, index] as const));
    const trackIdForLane = (lane: TimelineLaneKey) => {
      if (lane === 0) return primaryTrack?.trackId;
      if (lane === CAP_LANE) return captionTrack?.trackId;
      return visualTrackId(lane) ?? audioTrackId(lane) ?? undefined;
    };
    return [...lanes].sort((left, right) => {
      const leftOrder = order.get(trackIdForLane(left) ?? '') ?? orderedTrackIds.length + fallback.get(left)!;
      const rightOrder = order.get(trackIdForLane(right) ?? '') ?? orderedTrackIds.length + fallback.get(right)!;
      return leftOrder - rightOrder;
    });
  }, [audioLaneTracks, captionTrack?.trackId, layerTracks, primaryTrack?.trackId, trackStates]);
  const dispIdx = useMemo(() => new Map(displayTracks.map((tk, i) => [tk, i])), [displayTracks]);
  const rowH = (track: TimelineLaneKey) => {
    if (audioTrackId(track)) return AUDIO_ROW_H;
    if (track === 0) return H0;
    const visualId = visualTrackId(track);
    return visualId && (visualTracks.find((candidate) => candidate.trackId === visualId)?.clips?.length ?? 0) > 0
      ? VISUAL_SCENE_H
      : ROW_H;
  };
  const rowTops = new Map<TimelineLaneKey, number>();
  let rowCursor = 0;
  const showTransitionLane = !!onChangeTransition && !!transitions?.length && displayTracks.includes(0) && dur > 0;
  const TRANSITION_ROW_H = Math.max(18, Math.round(ROW_H * 0.62));
  let transitionLaneTop = 0;
  displayTracks.forEach((track, index) => {
    rowTops.set(track, rowCursor);
    const last = index === displayTracks.length - 1;
    rowCursor += rowH(track) + (last ? 0 : ROW_GAP);
    if (track === 0 && showTransitionLane) {
      transitionLaneTop = rowCursor + (last ? ROW_GAP : 0);
      rowCursor = transitionLaneTop + TRANSITION_ROW_H + (last ? 0 : ROW_GAP);
    }
  });
  const rowTop = (track: TimelineLaneKey) => rowTops.get(track) ?? 0;
  const nativeTrackIdForLane = (lane: TimelineLaneKey): string | null => {
    if (lane === 0) return primaryTrack?.trackId ?? null;
    if (lane === CAP_LANE) return captionTrack?.trackId ?? null;
    return visualTrackId(lane) ?? audioTrackId(lane);
  };
  const nativeDisplayTracks = displayTracks.filter((lane) => nativeTrackIdForLane(lane) != null);
  const nativeDropRows = nativeDisplayTracks.flatMap((lane) => {
    const trackId = nativeTrackIdForLane(lane);
    const trackIndex = trackStates?.find((track) => track.trackId === trackId)?.timelineIndex;
    return trackId != null && trackIndex != null && trackIndex >= 0
      ? [{ trackId, trackIndex, top: rowTop(lane), height: rowH(lane) }]
      : [];
  });
  const graphicsTrackIds = new Set((trackStates ?? [])
    .filter((track) => track.type === 'graphics')
    .map((track) => track.trackId));
  const laneForStackOrder = (stackOrder: number): TimelineLaneKey => {
    const native = visualTracks.find((track) => track.stackOrder === stackOrder);
    return native ? visualLaneKey(native.trackId) : stackOrder;
  };
  const nativeLaneByClipId = new Map<string, TimelineLaneKey>();
  for (const track of visualTracks) {
    const lane = visualLaneKey(track.trackId);
    for (const range of track.ranges ?? []) nativeLaneByClipId.set(range.clipId, lane);
  }
  const laneForBlock = (block: Block): TimelineLaneKey => nativeLaneByClipId.get(block.id) ?? laneForStackOrder(block.trackIndex);
  const tracksH = rowCursor;

  const resolveAudioMoveTarget = (clientY: number): AudioLaneMoveTarget | null => {
    const bounds = tracksRef.current?.getBoundingClientRect();
    if (!bounds) return null;
    const y = clientY - bounds.top;
    const audioTrackIds = new Set(visibleAudioLanes.flatMap((lane) => lane.trackId ? [lane.trackId] : []));
    const target = timelineCompatibleTrackDropTarget(
      nativeDropRows,
      y,
      AUDIO_ROW_H,
      audioTrackIds,
      protectedTrackIds,
    );
    if (!target) return null;
    if (target.kind === 'new-track') return target;

    const audioTarget = visibleAudioLanes.find((lane) => lane.trackId === target.trackId);
    if (audioTarget?.trackId) {
      return {
        kind: 'track',
        trackId: audioTarget.trackId,
        newTrackIndex: target.trackIndex + 1,
        top: target.top,
      };
    }

    return null;
  };

  const layerStackOrder = (lane: TimelineLaneKey) => {
    if (lane === CAP_LANE) return captionStackOrder;
    const visualId = visualTrackId(lane);
    if (visualId) return visualTracks.find((track) => track.trackId === visualId)?.stackOrder ?? 0;
    return lane as number;
  };
  const newVisualTargetForDocumentIndex = (indexWish: number): Extract<TimelineVisualDropTarget, { kind: 'visual-new' }> => {
    const slot = Math.max(0, Math.min(nativeDropRows.length, indexWish));
    const stacked = [...layerTracks, 0 as TimelineLaneKey];
    const visualRows = nativeDropRows.filter((row) => stacked.some((lane) => nativeTrackIdForLane(lane) === row.trackId));
    const visualSlot = visualRows.filter((row) => row.trackIndex < slot).length;
    const aboveId = visualRows[visualSlot - 1]?.trackId;
    const belowId = visualRows[visualSlot]?.trackId;
    const above = stacked.find((lane) => nativeTrackIdForLane(lane) === aboveId);
    const below = stacked.find((lane) => nativeTrackIdForLane(lane) === belowId);
    const stackOf = (lane: TimelineLaneKey) => (lane === 0 ? primaryTrack?.stackOrder ?? 0 : layerStackOrder(lane));
    return { kind: 'visual-new', stackOrder: stackBetween(above == null ? undefined : stackOf(above), below == null ? undefined : stackOf(below)), slot };
  };
  const visualInsertionLineTop = (indexWish: number) => {
    const index = Math.max(0, Math.min(nativeDropRows.length, indexWish));
    const below = nativeDropRows.find((row) => row.trackIndex >= index);
    const above = [...nativeDropRows].reverse().find((row) => row.trackIndex < index);
    if (below && above) return (above.top + above.height + below.top) / 2;
    if (below) return below.top;
    return above ? above.top + above.height : 0;
  };
  const primarySpans = sceneSpans.map((span) => ({ id: span.shot.id, startSec: span.start, endSec: span.end }));
  const visualMoveTargetAt = (
    clientY: number,
    allowPrimary: boolean,
  ): TimelineMediaDropTarget => {
    const bounds = tracksRef.current?.getBoundingClientRect();
    const y = bounds ? clientY - bounds.top : rowTop(0) + H0 / 2;
    const compatibleIds = new Set([
      ...visualTracks.filter((track) => track.type === 'visual').map((track) => track.trackId),
      ...(allowPrimary && primaryTrack ? [primaryTrack.trackId] : []),
    ]);
    const target = timelineCompatibleTrackDropTarget(
      nativeDropRows,
      y,
      VISUAL_SCENE_H,
      compatibleIds,
    );
    if (target?.kind === 'new-track') return newVisualTargetForDocumentIndex(target.newTrackIndex);
    if (target?.kind === 'existing-track') {
      if (target.trackId === primaryTrack?.trackId && allowPrimary) return { kind: 'primary' };
      if (visualTracks.some((track) => track.type === 'visual' && track.trackId === target.trackId)) {
        return { kind: 'visual', trackId: target.trackId };
      }
    }

    const physical = timelineTrackDropTarget(nativeDropRows, y, VISUAL_SCENE_H);
    return newVisualTargetForDocumentIndex(
      physical?.kind === 'new-track' ? physical.newTrackIndex : physical?.trackIndex ?? nativeDropRows.length,
    );
  };
  const resolveAssetDropTarget = (
    event: { target: EventTarget | null; clientY: number },
    atSec: number,
  ): 'audio' | 'block' | TimelineMediaDropTarget | null => {
    if (assetDragKind === 'audio') return 'audio';
    if (assetDragKind === 'element') return (event.target as Element | null)?.closest?.('[data-main-track]') ? null : 'block';
    if (assetDragKind !== 'image' && assetDragKind !== 'video') return null;
    return visualMoveTargetAt(event.clientY, assetDragKind === 'video');
  };

  const onOverlayPointerDown = (e: React.PointerEvent) => {
    startMarquee(
      e,
      tracksRef,
      blockMarqueeDraggedRef,
      (x0, y0, x1, y1) => setBlockMarquee({ l: Math.min(x0, x1), r: Math.max(x0, x1), t: Math.min(y0, y1), b: Math.max(y0, y1) }),
      (x0, y0, x1, y1) => {
        const lo = Math.min(x0, x1);
        const hi = Math.max(x0, x1);
        const top = Math.min(y0, y1);
        const bot = Math.max(y0, y1);
        const hit = comp.blocks
          .filter((b) => b.trackIndex > 0 && !isSentenceCaption(b))
          .filter((b) => {
            const bl = x(b.startSec);
            const br = x(b.startSec + b.durationSec);
            const bt = rowTop(laneForBlock(b)) + 4;
            const bb = bt + (ROW_H - 8);
            return bl < hi && br > lo && bt < bot && bb > top;
          })
          .map((b) => b.id);
        onBoxSelectBlocks(hit);
      },
      () => setBlockMarquee(null),
      (clientX) => {
        onSelect(null);
        onSeek(secAt(clientX));
      },
    );
  };

  const [trackDrag, setTrackDrag] = useState<{
    track: TimelineLaneKey;
    fromSlot: number;
    toSlot: number;
    fromIndex: number;
    toIndex: number;
    dy: number;
  } | null>(null);
  const trackDragRef = useRef(trackDrag);
  trackDragRef.current = trackDrag;
  const reorderableTracks = nativeDisplayTracks;
  const trackInsertionLineTop = (drag: NonNullable<typeof trackDrag>) => {
    const others = reorderableTracks.filter((candidate) => candidate !== drag.track);
    const before = others[drag.toIndex];
    if (before != null) return rowTop(before) - ROW_GAP / 2;
    const last = others.at(-1);
    return last == null ? rowTop(drag.track) : rowTop(last) + rowH(last) + ROW_GAP / 2;
  };
  const startTrackDrag = (e: React.PointerEvent, track: TimelineLaneKey) => {
    if (reorderableTracks.length <= 1) return;
    e.preventDefault();
    const fromSlot = dispIdx.get(track)!;
    const fromIndex = reorderableTracks.indexOf(track);
    const sy = e.clientY;
    const mv = (ev: PointerEvent) => {
      if (ev.buttons === 0) { up(); return; }
      const dy = ev.clientY - sy;
      const center = rowTop(track) + rowH(track) / 2 + dy;
      const others = reorderableTracks.filter((candidate) => candidate !== track);
      const laneOf = (candidate: TimelineLaneKey) => ({ key: candidate, track: trackStates?.find((state) => state.trackId === nativeTrackIdForLane(candidate)), audio: audioTrackId(candidate) != null });
      const toIndex = laneDropIndex(others.map(laneOf), others.filter((candidate) => center > rowTop(candidate) + rowH(candidate) / 2).length, laneOf(track).audio);
      const before = others[toIndex];
      const after = others[toIndex - 1];
      const toSlot = before != null ? dispIdx.get(before)! : after != null ? dispIdx.get(after)! + 1 : fromSlot;
      setTrackDrag({ track, fromSlot, toSlot, fromIndex, toIndex, dy });
    };
    const up = () => {
      window.removeEventListener('pointermove', mv);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      const td = trackDragRef.current;
      setTrackDrag(null);
      if (td && td.toIndex !== td.fromIndex) {
        const order = reorderableTracks.slice();
        const [moved] = order.splice(td.fromIndex, 1);
        order.splice(td.toIndex, 0, moved!);
        onReorderTracks(order.map((lane) => {
          const trackId = nativeTrackIdForLane(lane)!;
          const nativeTrack = trackStates?.find((candidate) => candidate.trackId === trackId);
          return {
            trackId,
            stackOrder: nativeTrack?.stackOrder ?? 0,
          };
        }));
      }
    };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  const [shotDrag, setShotDrag] = useState<{
    from: number;
    startSec: number;
    ghostTop: number;
    target: TimelineMediaDropTarget;
  } | null>(null);
  const shotDragRef = useRef(shotDrag);
  shotDragRef.current = shotDrag;
  const shotDragMovedRef = useRef(false);
  const startShotDrag = (e: React.PointerEvent, from: number) => {
    if (e.button !== 0 || !onMoveShot) return;
    const span = sceneSpans[from];
    if (!span) return;
    const grab = secAt(e.clientX) - span.start;
    const grabY = e.clientY - e.currentTarget.getBoundingClientRect().top;
    const durationSec = span.end - span.start;
    let snapLock: { edge: 'start' | 'end'; point: number } | null = null;
    shotDragMovedRef.current = false;
    drag(
      e,
      (clientX, clientY) => {
        shotDragMovedRef.current = true;
        const snapped = snapClipStart(Math.max(0, secAt(clientX) - grab), durationSec, [span.start, span.end], snapLock);
        snapLock = snapped.lock;
        let startSec = snapped.startSec;
        let target = visualMoveTargetAt(clientY, true);
        if (target.kind === 'primary' && snapEnabled) {
          const packed = packedPrimaryPlacement(primarySpans, span.shot.id, startSec, durationSec);
          target = { kind: 'primary', insertIndex: packed.index };
          setGuide(packed.startSec);
        }
        const bounds = tracksRef.current?.getBoundingClientRect();
        const ghostTop = clientY - (bounds?.top ?? 0) - grabY;
        const next = { from, startSec, ghostTop, target };
        shotDragRef.current = next;
        setShotDrag(next);
      },
      (moved) => {
        const current = shotDragRef.current;
        setShotDrag(null);
        if (moved && current?.from === from) {
          onMoveShot(span.shot.id, current.startSec, current.target);
        }
        setTimeout(() => { shotDragMovedRef.current = false; }, 0);
      },
    );
  };

  const shotSlipRef = useRef(shotSlip);
  shotSlipRef.current = shotSlip;
  const shotSlipMovedRef = useRef(false);
  const startShotSlip = (e: React.PointerEvent, from: number) => {
    if (e.button !== 0 || !onSlipShot) return;
    const span = sceneSpans[from];
    if (!span) return;
    const sourceRate = (span.shot.srcEnd - span.shot.srcStart) / Math.max(0.001, span.end - span.start);
    const sourceDurationSec = shotSourceDurations?.get(span.shot.id)
      ?? sourcePeaks?.get(span.shot.src ?? 'main')?.durationSec;
    const grabSec = secAt(e.clientX);
    shotSlipMovedRef.current = false;
    drag(
      e,
      (clientX) => {
        shotSlipMovedRef.current = true;
        let deltaSec = -(secAt(clientX) - grabSec) * sourceRate;
        deltaSec = Math.max(-span.shot.srcStart, deltaSec);
        if (sourceDurationSec != null && sourceDurationSec > 0) {
          deltaSec = Math.min(deltaSec, Math.max(0, sourceDurationSec - span.shot.srcEnd));
        }
        const next = { shotId: span.shot.id, deltaSec };
        shotSlipRef.current = next;
        setShotSlip(next);
      },
      (moved) => {
        const current = shotSlipRef.current;
        setShotSlip(null);
        if (moved && current?.shotId === span.shot.id && Math.abs(current.deltaSec) > 0.001) {
          onSlipShot(span.shot.id, current.deltaSec);
        }
        setTimeout(() => { shotSlipMovedRef.current = false; }, 0);
      },
    );
  };

  const [blockTrackDrag, setBlockTrackDrag] = useState<{
    id: string;
    startSec: number;
    to: TimelineLaneKey | null;
    gap: Extract<TimelineTrackDropTarget, { kind: 'new-track' }> | null;
  } | null>(null);
  const blockTrackDragRef = useRef(blockTrackDrag);
  blockTrackDragRef.current = blockTrackDrag;
  const previewBlockTrackDrag = (next: NonNullable<typeof blockTrackDrag>) => {
    blockTrackDragRef.current = next;
    setBlockTrackDrag(next);
  };
  const [visualClipDrag, setVisualClipDrag] = useState<{
    clipId: string;
    startSec: number;
    ghostTop: number;
    target: TimelineMediaDropTarget;
  } | null>(null);
  const visualClipDragRef = useRef(visualClipDrag);
  visualClipDragRef.current = visualClipDrag;
  const visualTargetTop = (target: TimelineMediaDropTarget) => {
    if (target.kind === 'primary') return rowTop(0) + SCENE_PAD_T;
    if (target.kind === 'visual') return rowTop(visualLaneKey(target.trackId)) + VISUAL_SCENE_PAD_T;
    return visualInsertionLineTop(target.slot) + VISUAL_SCENE_PAD_T;
  };
  const laneDropActive = dropActive || !!trackDrag || !!shotDrag || !!blockTrackDrag || !!visualClipDrag;
  const [transitionDrag, setTransitionDrag] = useState<{ id: string; startSec: number; durationSec: number } | null>(null);
  const beginTransitionDrag = (event: React.PointerEvent, item: TimelineTransitionItem, mode: 'move' | 'l' | 'r') => {
    if (event.button !== 0) return;
    event.stopPropagation();
    event.preventDefault();
    onSelectTransition?.(item.id);
    const x0 = event.clientX;
    const s0 = item.startSec;
    const d0 = item.endSec - item.startSec;
    const others = (transitions ?? []).filter((other) => other.id !== item.id);
    const floor = Math.max(0, ...others.filter((other) => other.endSec <= s0 + 1e-6).map((other) => other.endSec));
    const ceiling = Math.min(Number.POSITIVE_INFINITY, ...others.filter((other) => other.startSec >= s0 + d0 - 1e-6).map((other) => other.startSec));
    const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
    let next = { startSec: s0, durationSec: d0 };
    let moved = false;
    const onMove = (move: PointerEvent) => {
      const dt = (move.clientX - x0) / pps;
      if (Math.abs(move.clientX - x0) > 2) moved = true;
      if (mode === 'move') next = { startSec: clamp(s0 + dt, floor, ceiling - d0), durationSec: d0 };
      else if (item.cut) {
        const at = item.cut.atSec;
        const edge = mode === 'l' ? s0 + dt : s0 + d0 + dt;
        const room = Math.min(MAX_TRANSITION_SEC / 2, at - Math.max(floor, item.cut.minSec), Math.min(ceiling, item.cut.maxSec) - at);
        const half = clamp(Math.abs(edge - at), Math.min(0.05, room), room);
        next = { startSec: at - half, durationSec: half * 2 };
      } else if (mode === 'r') next = { startSec: s0, durationSec: clamp(d0 + dt, 0.1, Math.min(MAX_TRANSITION_SEC, ceiling - s0)) };
      else {
        const start = clamp(s0 + dt, Math.max(floor, s0 + d0 - MAX_TRANSITION_SEC), s0 + d0 - 0.1);
        next = { startSec: start, durationSec: s0 + d0 - start };
      }
      setTransitionDrag({ id: item.id, ...next });
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      setTransitionDrag(null);
      if (moved) onChangeTransition?.(item.id, next);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  const pendingPlacements = (pendingRanges ?? []).map((range) => {
    const lane = range.lane.kind === 'block' ? laneForStackOrder(range.lane.trackIndex) : range.lane.kind === 'visual' ? visualLaneKey(range.lane.trackId) : null;
    return lane != null && dispIdx.has(lane)
      ? { ...range, top: rowTop(lane) + 2, height: rowH(lane) - 4 }
      : { ...range, top: tracksH + ROW_GAP + 2, height: ROW_H - 4 };
  });
  const pendingRowH = pendingPlacements.some((range) => range.top >= tracksH) ? ROW_GAP + ROW_H : 0;
  const tracksHeight = (musicLane || !laneDropActive ? tracksH : tracksH + VISUAL_TRACK_DROP_ZONE_H) + pendingRowH;
  const activeVisualGhost = (() => {
    if (shotDrag) {
      const span = sceneSpans[shotDrag.from];
      if (!span) return null;
      return {
        clipId: span.shot.id,
        kind: 'video' as const,
        label: t('panels.video'),
        source: span.shot.src,
        sourceInSec: span.shot.srcStart,
        sourceOutSec: span.shot.srcEnd,
        usePrimaryFilmstrip: !span.shot.src,
        startSec: shotDrag.startSec,
        ghostTop: shotDrag.ghostTop,
        ghostHeight: VIDEO_CLIP_H,
        durationSec: span.end - span.start,
        target: shotDrag.target,
      };
    }
    if (visualClipDrag) {
      for (const track of visualTracks) {
        const clip = track.clips?.find((candidate) => candidate.clipId === visualClipDrag.clipId);
        if (!clip) continue;
        return {
          clipId: clip.clipId,
          kind: clip.kind,
          label: clip.label || t(clip.kind === 'video' ? 'panels.video' : 'panels.image'),
          source: clip.source,
          sourceInSec: clip.sourceInSec,
          sourceOutSec: clip.sourceOutSec,
          usePrimaryFilmstrip: !!clip.usePrimaryFilmstrip,
          startSec: visualClipDrag.startSec,
          ghostTop: visualClipDrag.ghostTop,
          ghostHeight: VISUAL_VIDEO_CLIP_H,
          durationSec: clip.endSec - clip.startSec,
          target: visualClipDrag.target,
        };
      }
    }
    return null;
  })();

  return (
    <div className="bg-panel flex max-h-96 min-h-0 flex-col">
      <div
        ref={scrollRef}
        className={`min-h-0 flex-1 overflow-auto ${dropActive ? 'ring-accent/60 ring-2 ring-inset' : framePickActive ? 'ring-accent/45 ring-1 ring-inset' : ''}`}
        onScroll={onScrollFollow}
        onDragOver={
          dropActive
            ? (e) => {
                e.preventDefault();
                const at = snap(secAt(e.clientX));
                const target = resolveAssetDropTarget(e, at);
                if (!target) {
                  e.dataTransfer.dropEffect = 'none';
                  setDropHint(null);
                  return;
                }
                e.dataTransfer.dropEffect = 'copy';
                const mode: TimelineInsertMode = e.metaKey || e.ctrlKey ? 'ripple' : 'overwrite';
                const placement = typeof target === 'object' && target.kind === 'primary' && snapEnabled
                  ? packedPrimaryPlacement(primarySpans, '__external_asset__', at, assetDragKind === 'image' ? 5 : 3)
                  : null;
                setDropHint({
                  t: placement?.startSec ?? at,
                  target: placement ? { kind: 'primary', insertIndex: placement.index } : target,
                  mode: placement ? 'ripple' : mode,
                });
              }
            : undefined
        }
        onDragLeave={
          dropActive
            ? (e) => {
                if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node | null)) {
                  setDropHint(null);
                  setGuide(null);
                }
              }
            : undefined
        }
        onDrop={
          dropActive
            ? (e) => {
                e.preventDefault();
                const rawAt = snap(secAt(e.clientX));
                const target = resolveAssetDropTarget(e, rawAt);
                setDropHint(null);
                if (!target) return;
                const placement = typeof target === 'object' && target.kind === 'primary' && snapEnabled
                  ? packedPrimaryPlacement(primarySpans, '__external_asset__', rawAt, assetDragKind === 'image' ? 5 : 3)
                  : null;
                const at = placement?.startSec ?? rawAt;
                const plannedTarget: TimelineMediaDropTarget | 'audio' | 'block' = placement
                  ? { kind: 'primary', insertIndex: placement.index }
                  : target;
                setGuide(null);
                if (plannedTarget === 'audio') onDropAssetAudio?.(at);
                else if (plannedTarget === 'block') onDropAsset?.(at);
                else onDropAssetClip?.(at, plannedTarget, placement != null || e.metaKey || e.ctrlKey ? 'ripple' : 'overwrite');
              }
            : undefined
        }
      >
        <div className="flex" style={{ minWidth: GUTTER + EDGE_PAD * 2 + W }}>
          <div className="bg-panel sticky left-0 z-50 shrink-0" style={{ width: GUTTER }}>
            <div className="border-line bg-panel sticky top-0 z-10 border-b" style={{ height: RULER_H }} />
            {hasDirectorScenes && (
              <div className="border-line text-ink-4 flex items-center gap-1 border-b px-2 text-[9px]" style={{ height: DIRECTOR_SCENE_STRIP_H }} title={t('panels.directorPlan')}>
                <Clapperboard size={12} className="text-accent-ink shrink-0" />
                <span className="truncate">{t('panels.directorPlan')}</span>
              </div>
            )}
            <div style={{ paddingTop: 0 }}>
              {displayTracks.map((track, displayIndex) => {
                const k = trackKind(track);
                const visualId = visualTrackId(track);
                const audioId = audioTrackId(track);
                const nativeTrack = track === CAP_LANE
                  ? trackStates?.find((candidate) => candidate.type === 'caption' && candidate.role === 'managedCaptions')
                  : track === 0
                    ? primaryTrack
                    : audioId && audioId !== '__fallback__'
                      ? nativeAudioTracks.find((candidate) => candidate.trackId === audioId)
                  : visualId
                    ? visualTracks.find((candidate) => candidate.trackId === visualId)
                    : typeof track === 'number' && track > 0
                    ? trackStates?.find((candidate) => candidate.type === 'graphics' && candidate.stackOrder === track)
                    : undefined;
                const meta =
                  track === CAP_LANE
                    ? KIND_META.caption
                    : audioId
                      ? nativeTrack?.role === 'sfx'
                        ? { label: 'panels.sfxTrack', icon: Volume2, dot: 'text-accent-ink' }
                        : nativeTrack?.role === 'narration'
                          ? { label: 'panels.narrationTrack', icon: Volume2, dot: 'text-accent-ink' }
                          : { label: nativeTrack?.role === 'music' ? 'panels.musicTrack' : 'panels.musicBed', icon: Music, dot: 'text-accent-ink' }
                    : visualId && k === 'video'
                      ? { label: 'panels.multimediaTrack', icon: Film, dot: 'text-accent-ink' }
                    : k === 'video'
                      ? { label: sceneRail ? t('panels.scene') : t('panels.video'), icon: Film, dot: 'text-accent-ink' }
                      : KIND_META[k];
                const Icon = meta.icon;
                const dragging = trackDrag?.track === track;
                const draggable = nativeTrack != null && track !== CAP_LANE;
                return (
                  <Fragment key={track}>
                  <div
                    data-audio-track-id={audioId && audioId !== '__fallback__' ? audioId : undefined}
                    onPointerDown={draggable ? (e) => startTrackDrag(e, track) : undefined}
                    title={t(meta.label)}
                    className={`grid grid-cols-[16px_16px_16px] items-center gap-0.5 px-2 text-[11px] ${draggable ? 'cursor-grab active:cursor-grabbing' : ''} ${dragging ? 'bg-panel-2 relative z-10 rounded' : ''}`}
                    style={{ height: rowH(track), marginTop: displayIndex === 0 ? 0 : ROW_GAP, transform: dragging ? `translateY(${trackDrag!.dy}px)` : undefined }}
                  >
                    <span className="flex h-4 w-4 items-center justify-center" aria-hidden>
                      <Icon size={13} className={meta.dot} />
                    </span>
                    {track === 0 && dur <= 0 ? (
                      <span className="h-4 w-4" aria-hidden />
                    ) : track === 0 && onToggleVideoMute ? (
                      <MuteToggle muted={!!videoMuted} onToggle={onToggleVideoMute} />
                    ) : audioId && nativeTrack && onToggleTrackMute ? (
                      <MuteToggle muted={nativeTrack.muted} onToggle={() => onToggleTrackMute(nativeTrack.trackId)} />
                    ) : audioId && onToggleAudioMute ? (
                      <MuteToggle muted={!!audioMuted} onToggle={onToggleAudioMute} />
                    ) : nativeTrack?.clips?.some((clip) => clip.kind === 'video') && onToggleTrackMute ? (
                      <MuteToggle muted={nativeTrack.muted} onToggle={() => onToggleTrackMute(nativeTrack.trackId)} />
                    ) : (
                      <span className="h-4 w-4" aria-hidden />
                    )}
                    {track === 0 && dur <= 0 ? (
                      <span className="h-4 w-4" aria-hidden />
                    ) : track === 0 && onToggleVideoHidden ? (
                      <VisibilityToggle hidden={!!videoHidden} onToggle={onToggleVideoHidden} />
                    ) : nativeTrack && onToggleTrackHidden ? (
                      <VisibilityToggle hidden={nativeTrack.hidden} onToggle={() => onToggleTrackHidden(nativeTrack.trackId)} />
                    ) : (
                      <span className="h-4 w-4" aria-hidden />
                    )}
                  </div>
                  {track === 0 && showTransitionLane && (
                    <div data-transition-lane-header title={t('workbench.transitionLane')} className="text-ink-4 flex items-center gap-1 px-2 text-[10px]" style={{ height: TRANSITION_ROW_H, marginTop: ROW_GAP }}>
                      <ArrowLeftRight size={12} className="shrink-0" aria-hidden />
                    </div>
                  )}
                  </Fragment>
                );
              })}
            </div>
          </div>

          <div className="shrink-0" style={{ width: EDGE_PAD }} />

          <div
            ref={contentRef}
            data-timeline-content
            data-frame-pick-active={framePickActive ? '' : undefined}
            className={`relative select-none ${framePickActive ? 'cursor-crosshair [&_*]:cursor-crosshair' : ''}`}
            style={{ width: W }}
            onPointerDownCapture={(e) => {
              if (!framePickActive || e.button !== 0) return;
              e.preventDefault();
              e.stopPropagation();
              const atSec = frameSecAt(e.clientX);
              framePickConsumedRef.current = true;
              hover.set(atSec);
              onSeek(atSec);
              onScrub(null);
              onPickFrame?.(atSec);
            }}
            onClickCapture={(e) => {
              if (!framePickActive && !framePickConsumedRef.current) return;
              framePickConsumedRef.current = false;
              e.preventDefault();
              e.stopPropagation();
            }}
            onClick={() => {
              if (framePickActive) return;
              if (marqueeDraggedRef.current || blockMarqueeDraggedRef.current) {
                marqueeDraggedRef.current = false;
                blockMarqueeDraggedRef.current = false;
                return;
              }
              onDeselectAll();
            }}
            onMouseMove={(e) => {
              if (draggingRef.current) return;
              if (slipPanelRef.current?.contains(e.target as Node)) {
                endScrubRef.current();
                return;
              }
              hoverXRef.current = e.clientX;
              if (framePickActive) {
                scrubArmedRef.current = true;
                if (!hoverRaf.current)
                  hoverRaf.current = requestAnimationFrame(() => {
                    hoverRaf.current = 0;
                    const tt = frameSecAt(hoverXRef.current);
                    hover.set(tt);
                    onScrub(tt);
                  });
                return;
              }
              if (!scrubArmedRef.current) {
                const a = scrubEnterRef.current;
                if (!a) scrubEnterRef.current = { x: e.clientX, y: e.clientY, ts: performance.now() };
                else if (performance.now() - a.ts >= 160 && Math.hypot(e.clientX - a.x, e.clientY - a.y) >= 6) {
                  scrubArmedRef.current = true;
                  const host = e.currentTarget as HTMLElement;
                  const guard = (ev: MouseEvent) => {
                    const r = host.getBoundingClientRect();
                    if (ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom) return;
                    endScrubRef.current();
                  };
                  const end = () => endScrubRef.current();
                  document.addEventListener('mousemove', guard);
                  window.addEventListener('blur', end);
                  document.documentElement.addEventListener('mouseleave', end);
                  scrubGuardCleanupRef.current = () => {
                    document.removeEventListener('mousemove', guard);
                    window.removeEventListener('blur', end);
                    document.documentElement.removeEventListener('mouseleave', end);
                  };
                }
              }
              if (!hoverRaf.current)
                hoverRaf.current = requestAnimationFrame(() => {
                  hoverRaf.current = 0;
                  const tt = secAt(hoverXRef.current);
                  hover.set(tt);
                  if (scrubArmedRef.current) onScrub(tt);
                });
            }}
            onMouseLeave={() => endScrubRef.current()}
          >
            {}
            <div
              className="border-line bg-panel text-ink-4 sticky top-0 z-[45] cursor-ew-resize select-none border-b text-[9px]"
              style={{ height: RULER_H }}
              onClick={(e) => e.stopPropagation()}
              onPointerDown={onRulerPointerDown}
            >
              {framePickActive && (
                <div
                  data-frame-pick-hint
                  className="bg-panel-2 text-ink pointer-events-none sticky top-1 left-2 z-[49] inline-flex w-fit items-center gap-2 rounded-sm px-2 py-1 text-[10px] shadow-md"
                >
                  <span>{t('chatGen.pickFrameOnTimeline')}</span>
                  <kbd className="border-bg/25 border-l pl-2 font-mono text-[9px] opacity-70">Esc</kbd>
                </div>
              )}
              {Array.from({ length: Math.max(0, lastTick - firstTick + 1) }, (_, k) => {
                const i = firstTick + k;
                const s = i * step;
                return (
                  <div key={i} className="absolute bottom-0 top-0" style={{ left: x(s) }}>
                    <div className="bg-line absolute bottom-0 left-0 w-px" style={{ height: 6 }} />
                    <span className="text-ink-4 absolute left-1 top-0.5 tabular-nums">{fmtTick(s)}</span>
                    {x(step) >= 40 && <div className="bg-line/60 absolute bottom-0 w-px" style={{ left: x(step) / 2, height: 3 }} />}
                  </div>
                );
              })}
            </div>

            {hasDirectorScenes && <DirectorSceneStrip scenes={directorScenes} pps={pps} onSeek={onSeek} />}

            <div ref={tracksRef} className="relative" style={{ height: tracksHeight }}>
              {displayTracks.map((track) => (
                <div
                  key={`bg${track}`}
                  data-track-row
                  data-visual-track-id={visualTrackId(track) ?? undefined}
                  data-graphics-track={typeof track === 'number' && track > 0 && track !== CAP_LANE ? '' : undefined}
                  className="bg-panel-2/40 absolute left-0 right-0 rounded"
                  style={{ top: rowTop(track), height: rowH(track) }}
                  onPointerDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (audioTrackId(track)) {
                      onSelectAudio?.(null);
                      onSeek(secAt(e.clientX));
                    } else if (track !== 0) onOverlayPointerDown(e);
                    else {
                      onSelect(null);
                      onSeek(secAt(e.clientX));
                    }
                  }}
                />
              ))}
              {blockMarquee && (
                <div
                  className="pointer-events-none absolute z-40 rounded-sm border border-sky-400 bg-sky-400/15"
                  style={{ left: blockMarquee.l, top: blockMarquee.t, width: Math.max(1, blockMarquee.r - blockMarquee.l), height: Math.max(1, blockMarquee.b - blockMarquee.t) }}
                />
              )}
              {trackDrag && trackDrag.toSlot !== trackDrag.fromSlot && (
                <div
                  className="bg-accent/90 pointer-events-none absolute left-0 right-0 z-40 h-0.5 rounded"
                  style={{ top: trackInsertionLineTop(trackDrag) }}
                />
              )}

              <div ref={laneRef} data-main-track onPointerDown={onLanePointerDown} className="absolute left-0 right-0" style={{ top: rowTop(0), height: H0 }}>
                  {sceneSpans.length === 0 && (
                    <div
                      data-empty-main-track-placeholder
                      className={`pointer-events-none absolute ${sceneRail ? 'top-3 bottom-2' : 'inset-y-1'} left-2 flex items-center justify-center overflow-hidden border border-dashed px-3 transition-colors ${TIMELINE_ITEM_RADIUS} ${assetDragging && assetDragKind === 'video' ? 'border-accent/70 bg-accent/10 text-accent-ink' : 'border-line/80 bg-panel/45 text-ink-4'}`}
                      style={{ width: Math.max(220, W - 16) }}
                    >
                      {}
                      <span className="relative mr-2 flex aspect-square h-full max-h-7 shrink-0 items-center justify-center rounded-sm bg-ink/6">
                        <Film size={sceneRail ? 14 : 12} />
                        <Plus size={8} strokeWidth={2.5} className="bg-panel absolute -right-0.5 -bottom-0.5 rounded-full" />
                      </span>
                      <span className="truncate text-[10px] font-medium tracking-wide">
                        {t(assetDragging && assetDragKind === 'video' ? 'panels.releaseVideoOnPrimaryTrack' : 'panels.emptyPrimaryTrackDropVideo')}
                      </span>
                    </div>
                  )}
                  {marquee && (
                    <div
                      className="pointer-events-none absolute top-3 bottom-2 z-40 rounded-sm border border-sky-400 bg-sky-400/15"
                      style={{ left: marquee.l, width: Math.max(1, marquee.r - marquee.l) }}
                    />
                  )}
                  {sceneSpans.map(({ shot, start, end }, i) => {
                    const sel = selectedShotIds.has(shot.id);
                    const enabled = placementEnabled.get(shot.id) ?? true;
                    const liveResize = shotResize?.shotId === shot.id ? shotResize : null;
                    const sourceRate = (shot.srcEnd - shot.srcStart) / Math.max(0.001, end - start);
                    const sourceFloor = sourceRate > 0 ? start - shot.srcStart / sourceRate : start;
                    const previousEnd = sceneSpans[i - 1]?.end ?? 0;
                    const packedAtStart = Math.abs(previousEnd - start) < 0.001;
                    const liveHeadRipple = liveResize?.edge === 'left' && packedAtStart && liveResize.atSec < start;
                    const displayStart = liveResize?.edge === 'left'
                      ? liveHeadRipple
                        ? start
                        : Math.max(0, sourceFloor, previousEnd, Math.min(liveResize.atSec, end - 0.2))
                      : start;
                    const displayEnd = liveHeadRipple
                      ? end + start - liveResize.atSec
                      : liveResize?.edge === 'right'
                        ? Math.max(start + 0.2, liveResize.atSec)
                        : end;
                    const liveSlip = shotSlip?.shotId === shot.id ? shotSlip : null;
                    const displaySourceStart = liveSlip
                      ? shot.srcStart + liveSlip.deltaSec
                      : liveResize?.edge === 'left'
                        ? shot.srcStart + (liveResize.atSec - start) * sourceRate
                        : shot.srcStart;
                    const displaySourceEnd = liveSlip
                      ? shot.srcEnd + liveSlip.deltaSec
                      : liveResize?.edge === 'right'
                        ? shot.srcEnd + (displayEnd - end) * sourceRate
                        : shot.srcEnd;
                    const shotLen = displayEnd - displayStart;
                    const gapR = i < sceneSpans.length - 1 ? SHOT_GAP : 0;
                    const w = Math.max(8, x(shotLen) - gapR);
                    const dragged = shotDrag?.from === i;
                    return (
                      <div key={shot.id}>
                        <button
                          type="button"
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            if (e.altKey && onSlipShot) {
                              startShotSlip(e, i);
                              return;
                            }
                            startShotDrag(e, i);
                          }}
                          onClick={(e) => {
                            e.stopPropagation();
                            if (shotResizeMovedRef.current) {
                              shotResizeMovedRef.current = false;
                              return;
                            }
                            if (shotSlipMovedRef.current) {
                              shotSlipMovedRef.current = false;
                              return;
                            }
                            if (shotDragMovedRef.current) {
                              shotDragMovedRef.current = false;
                              return;
                            }
                            if (marqueeDraggedRef.current) {
                              marqueeDraggedRef.current = false;
                              return;
                            }
                            const additive = e.metaKey || e.ctrlKey;
                            if (!additive) onSeek(secAt(e.clientX));
                            onSelectShot(shot.id, additive);
                          }}
                          onDoubleClick={(e) => e.stopPropagation()}
                          aria-label={t('panels.sceneNShotName', { n: i + 1, name: t(placementName(shot)) })}
                          aria-disabled={!enabled}
                          className={`group/shot bg-ink/10 absolute overflow-hidden text-left ${TIMELINE_ITEM_RADIUS} ${TIMELINE_ITEM_FRAME} ${!enabled ? 'opacity-45 grayscale ' : ''}${
                            dragged ? 'opacity-30 after:outline-1 after:-outline-offset-1 after:outline-white/10' : sel ? 'transition after:outline-1 after:-outline-offset-1 after:outline-accent-ink' : 'transition after:outline-1 after:-outline-offset-1 after:outline-white/10 hover:after:outline-accent/40'
                          }`}
                          style={{ left: x(displayStart), width: w, top: SCENE_PAD_T, height: H0 - SCENE_PAD_T - SCENE_PAD_B }}
                        >
                          {liveSlip ? (
                            <div className="pointer-events-none absolute left-1 top-1 z-10 rounded bg-black/70 px-1.5 py-0.5 text-[10px] tabular-nums text-white">
                              {`${displaySourceStart.toFixed(1)}s – ${displaySourceEnd.toFixed(1)}s`}
                            </div>
                          ) : null}
                          {onSlipShot && (shotSourceDurations?.get(shot.id) ?? 0) > 0 ? (
                            <span
                              role="button"
                              tabIndex={-1}
                              data-slip-trigger
                              title={t('panels.slipWindowOpen')}
                              aria-label={t('panels.slipWindowOpen')}
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                onSelectShot(shot.id, false);
                                setSlipView(null);
                                setSlipPanel((current) => (current === shot.id ? null : shot.id));
                              }}
                              className={`absolute right-3 top-0.5 z-30 h-4 w-4 items-center justify-center rounded bg-black/60 text-white/90 hover:bg-black/85 ${slipPanel === shot.id ? 'flex' : 'hidden group-hover/shot:flex'}`}
                            >
                              <GalleryHorizontal size={10} />
                            </span>
                          ) : null}
                          {shot.src ? (
                            <div className="pointer-events-none absolute inset-0">
                              {(() => {
                                if (srcLive && !srcLive(shot.src)) return <MissingStrip loading={loadingSourceClipIds?.has(shot.id)} />;
                                const strip = (shot.src ? clipStrips?.[shot.src] : null) ?? [];
                                if (!strip.length) return <div className="absolute inset-0 bg-gradient-to-r from-sky-500/35 to-sky-500/15" />;
                                if (end < visibleRange.startSec || start > visibleRange.endSec) return null;
                                return visibleStripTiles(strip, displaySourceStart, displaySourceEnd, tileDur, pps, displayStart, visibleRange.startSec, visibleRange.endSec, displayEnd).map((tl, ti) => (
                                  <img key={ti} data-film-tile src={tl.url} aria-hidden="true" loading="lazy" decoding="async" draggable={false} className="max-w-none absolute top-0 object-cover" style={{ left: tl.left, width: tl.width, height: filmH }} />
                                ));
                              })()}
                            </div>
                          ) : !mainLive ? (
                            <div className="pointer-events-none absolute inset-0">
                              <MissingStrip />
                            </div>
                          ) : (
                            <>
                              {displayEnd >= visibleRange.startSec && displayStart <= visibleRange.endSec && visibleStripTiles(filmstrip ?? [], displaySourceStart, displaySourceEnd, tileDur, pps, displayStart, visibleRange.startSec, visibleRange.endSec, displayEnd).map((tl, ti) => (
                                <img key={ti} data-film-tile src={tl.url} aria-hidden="true" loading="lazy" decoding="async" draggable={false} className="max-w-none pointer-events-none absolute top-0 object-cover" style={{ left: tl.left, width: tl.width, height: filmH }} />
                              ))}
                              {(filmstrip ?? []).length === 0 && <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-accent/20 to-accent/8" />}
                            </>
                          )}
                          {(() => {
                            const band = sceneWaves.get(shot.id);
                            if (!band) return null;
                            return (
                              <svg
                                className={`pointer-events-none absolute inset-x-0 bottom-0 ${shot.audioMuted ? 'text-accent-ink/25' : 'text-accent-ink/60'}`}
                                style={{ height: SCENE_WAVE_H }}
                                viewBox={`0 0 ${Math.round(w)} ${SCENE_WAVE_H}`}
                                preserveAspectRatio="none"
                                aria-hidden
                              >
                                {}
                                <path d={band.body} className="fill-accent/8" />
                                <path
                                  d={band.wave}
                                  fill="currentColor"
                                />
                              </svg>
                            );
                          })()}
                          <span className="absolute left-1 top-1 flex items-center gap-0.5">
                            <span className="rounded bg-black/55 px-1 text-[9px] font-semibold leading-[14px] text-white">{i + 1}</span>
                            {shot.filter?.effects?.length ? <span data-clip-effects className="flex size-3.5 items-center justify-center rounded-sm bg-black/55 text-white"><WandSparkles size={9} /></span> : null}
                          </span>
                          {(['left', 'right'] as const).map((edge) => (
                            <span
                              key={edge}
                              role="none"
                              data-shot-trim-edge={edge}
                              onPointerDown={(event) => {
                                event.stopPropagation();
                                if (!onResizeShot || event.button !== 0) return;
                                onSelectShot(shot.id, false);
                                let latest = edge === 'left' ? start : end;
                                setShotResize({ shotId: shot.id, edge, atSec: latest });
                                setEndResizeSec(end);
                                drag(
                                  event,
                                  (clientX) => {
                                    const requested = snap(edge === 'left'
                                      ? rawSecAt(clientX)
                                      : timelinePointerSecond(rawSecAt(clientX), dur, true));
                                    latest = edge === 'left'
                                      ? Math.max(
                                          packedAtStart ? sourceFloor : Math.max(0, sourceFloor, previousEnd),
                                          Math.min(requested, end - 0.2),
                                        )
                                      : Math.max(start + 0.2, requested);
                                    setShotResize({ shotId: shot.id, edge, atSec: latest });
                                    setEndResizeSec(edge === 'left' && packedAtStart && latest < start
                                      ? end + start - latest
                                      : edge === 'right'
                                        ? latest
                                        : end);
                                    setGuide(latest);
                                  },
                                  (moved) => {
                                    setShotResize(null);
                                    setEndResizeSec(null);
                                    if (moved) {
                                      shotResizeMovedRef.current = true;
                                      onResizeShot(shot.id, edge, latest);
                                    }
                                  },
                                );
                              }}
                              className={`absolute inset-y-0 z-20 w-2 cursor-ew-resize transition-colors ${edge === 'left' ? `left-0 ${TIMELINE_ITEM_EDGE_RADIUS.left}` : `right-0 ${TIMELINE_ITEM_EDGE_RADIUS.right}`} ${trimHandleClass(sel, 'bg-accent-ink', 'group-hover/shot')}`}
                            />
                          ))}
                        </button>
                      </div>
                    );
                  })}
                  {slipPanel ? (() => {
                    const span = sceneSpans.find((candidate) => candidate.shot.id === slipPanel);
                    const dur = span ? shotSourceDurations?.get(span.shot.id) : undefined;
                    if (!span || !dur || !onSlipShot) return null;
                    const strip = (span.shot.src ? clipStrips?.[span.shot.src] : filmstrip) ?? [];
                    const rate = (span.shot.srcEnd - span.shot.srcStart) / Math.max(0.001, span.end - span.start);
                    const minSpanSrc = Math.max(0.05, 0.2 * rate);
                    const live = shotSlip?.shotId === span.shot.id ? shotSlip.deltaSec : 0;
                    const liveTrim = shotResize?.shotId === span.shot.id ? shotResize : null;
                    const winLen0 = span.shot.srcEnd - span.shot.srcStart;
                    let winStart = span.shot.srcStart + live;
                    let winEnd = span.shot.srcEnd + live;
                    if (liveTrim?.edge === 'left') {
                      winStart = Math.min(Math.max(0, span.shot.srcStart + (liveTrim.atSec - span.start) * rate), winEnd - minSpanSrc);
                    } else if (liveTrim?.edge === 'right') {
                      winEnd = Math.max(Math.min(dur, span.shot.srcEnd + (liveTrim.atSec - span.end) * rate), winStart + minSpanSrc);
                    }
                    winStart = Math.max(0, winStart);
                    winEnd = Math.min(dur, Math.max(winEnd, winStart + minSpanSrc));
                    const W = Math.max(240, Math.min(960, x(visibleRange.endSec - visibleRange.startSec) - 24));
                    let zoom: number;
                    let viewStart: number;
                    if (slipView) {
                      zoom = Math.min(16, Math.max(1, slipView.zoom));
                      viewStart = Math.min(Math.max(slipView.startSec, 0), Math.max(0, dur - dur / zoom));
                    } else {
                      zoom = Math.min(16, Math.max(1, (dur * pps) / W));
                      const viewLenDefault = dur / zoom;
                      viewStart = Math.min(
                        Math.max((winStart + winEnd) / 2 - viewLenDefault / 2, 0),
                        Math.max(0, dur - viewLenDefault),
                      );
                    }
                    const viewLen = dur / zoom;
                    const viewEnd = viewStart + viewLen;
                    slipPanelGeomRef.current = { dur, W, zoom, viewStart, viewLen };
                    const hostRect = scrollRef.current?.getBoundingClientRect();
                    if (!hostRect) return null;
                    const SLIP_PANEL_H = 100;
                    const panelLeft = Math.min(
                      Math.max(hostRect.left + hostRect.width / 2 - (W + 16) / 2, 8),
                      Math.max(8, window.innerWidth - W - 24),
                    );
                    const panelTop = Math.max(8, hostRect.top - SLIP_PANEL_H - 6);
                    const panelPps = W / viewLen;
                    const tileW = 40;
                    const tiles = stripTiles(strip, viewStart, viewEnd, Math.max(0.05, tileW / panelPps), panelPps);
                    const viewNow = () => {
                      const geom = slipPanelGeomRef.current;
                      return geom
                        ? { start: geom.viewStart, len: geom.viewLen, z: geom.zoom }
                        : { start: viewStart, len: viewLen, z: zoom };
                    };
                    const secAtPanel = (clientX: number, box: DOMRect) => {
                      const v = viewNow();
                      return v.start + ((clientX - box.left) / W) * v.len;
                    };
                    const pxOf = (sec: number) => ((sec - viewStart) / viewLen) * W;
                    const clampDelta = (deltaSec: number) => Math.min(
                      Math.max(deltaSec, -span.shot.srcStart),
                      Math.max(0, dur - span.shot.srcEnd),
                    );
                    const applyZoom = (nextZoom: number) => {
                      const z = Math.min(16, Math.max(1, nextZoom));
                      const nextLen = dur / z;
                      const center = (winStart + winEnd) / 2;
                      setSlipView({
                        zoom: z,
                        startSec: Math.min(Math.max(center - nextLen / 2, 0), Math.max(0, dur - nextLen)),
                      });
                    };
                    const followView = (nextStart: number, nextEnd: number) => {
                      const v = viewNow();
                      if (v.z <= 1) return;
                      if (nextStart < v.start) setSlipView({ zoom: v.z, startSec: Math.max(0, nextStart) });
                      else if (nextEnd > v.start + v.len) {
                        setSlipView({ zoom: v.z, startSec: Math.min(Math.max(0, dur - v.len), nextEnd - v.len) });
                      }
                    };
                    const startTrimDrag = (e: React.PointerEvent, edge: 'left' | 'right') => {
                      if (!onResizeShot || e.button !== 0) return;
                      e.stopPropagation();
                      const box = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
                      let latest = edge === 'left' ? span.start : span.end;
                      drag(e, (clientX) => {
                        const sec = secAtPanel(clientX, box);
                        if (edge === 'left') {
                          const nextSrcStart = Math.min(Math.max(0, sec), span.shot.srcEnd - minSpanSrc);
                          latest = span.start + (nextSrcStart - span.shot.srcStart) / rate;
                          followView(nextSrcStart, span.shot.srcEnd);
                        } else {
                          const nextSrcEnd = Math.max(Math.min(dur, sec), span.shot.srcStart + minSpanSrc);
                          latest = span.end + (nextSrcEnd - span.shot.srcEnd) / rate;
                          followView(span.shot.srcStart, nextSrcEnd);
                        }
                        setShotResize({ shotId: span.shot.id, edge, atSec: latest });
                      }, (moved) => {
                        setShotResize(null);
                        if (moved) onResizeShot(span.shot.id, edge, latest);
                      });
                    };
                    return (
                      <div
                        ref={slipPanelRef}
                        className="fixed z-[70] rounded-lg border border-white/10 bg-black/85 p-2 shadow-xl backdrop-blur"
                        style={{ left: panelLeft, top: panelTop, width: W + 16 }}
                        onPointerDown={(e) => e.stopPropagation()}
                      >
                        <div className="mb-1 flex items-center gap-2 text-[10px] text-white/70">
                          <span className="shrink-0">{t('panels.slipWindow')}</span>
                          <span className="min-w-0 flex-1 truncate text-right tabular-nums">
                            {`${winStart.toFixed(1)}s – ${winEnd.toFixed(1)}s (${(winEnd - winStart).toFixed(1)}s) / ${dur.toFixed(1)}s`}
                          </span>
                          <span className="flex shrink-0 items-center gap-1.5">
                            <button
                              type="button"
                              aria-label={t('panels.zoomOut')}
                              className="h-4 w-4 rounded bg-white/10 leading-none hover:bg-white/20"
                              onClick={() => applyZoom(zoom / 1.25)}
                            >
                              −
                            </button>
                            <input
                              type="range"
                              min={1}
                              max={16}
                              step={0.1}
                              value={zoom}
                              onChange={(e) => applyZoom(Number(e.target.value))}
                              className="zoom-range w-24"
                              aria-label={t('panels.slipWindow')}
                            />
                            <button
                              type="button"
                              aria-label={t('common.zoomIn')}
                              className="h-4 w-4 rounded bg-white/10 leading-none hover:bg-white/20"
                              onClick={() => applyZoom(zoom * 1.25)}
                            >
                              +
                            </button>
                          </span>
                          <button
                            type="button"
                            aria-label={t('workbench.close')}
                            className="shrink-0 text-white/60 hover:text-white"
                            onClick={() => setSlipPanel(null)}
                          >
                            ✕
                          </button>
                        </div>
                        <div className="relative" style={{ width: W }}>
                        <div
                          ref={slipStripRef}
                          className="relative h-14 cursor-crosshair overflow-hidden rounded bg-white/5"
                          style={{ width: W, touchAction: 'none' }}
                          onPointerDown={(e) => {
                            const box = e.currentTarget.getBoundingClientRect();
                            const pressSec = secAtPanel(e.clientX, box);
                            const winStartNow = span.shot.srcStart
                              + (shotSlipRef.current?.shotId === span.shot.id ? shotSlipRef.current.deltaSec : 0);
                            const grabOffset = pressSec >= winStartNow && pressSec <= winStartNow + winLen0
                              ? pressSec - winStartNow
                              : winLen0 / 2;
                            const apply = (clientX: number) => {
                              const sec = secAtPanel(clientX, box);
                              const deltaSec = clampDelta(sec - grabOffset - span.shot.srcStart);
                              const next = { shotId: span.shot.id, deltaSec };
                              shotSlipRef.current = next;
                              setShotSlip(next);
                              followView(span.shot.srcStart + deltaSec, span.shot.srcEnd + deltaSec);
                            };
                            apply(e.clientX);
                            drag(e, (clientX) => apply(clientX), () => {
                              const current = shotSlipRef.current;
                              setShotSlip(null);
                              if (current?.shotId === span.shot.id && Math.abs(current.deltaSec) > 0.001) {
                                onSlipShot(span.shot.id, current.deltaSec);
                              }
                            });
                          }}
                        >
                          {tiles.length ? tiles.map((tile, k) => (
                            <img key={k} src={tile.url} alt="" draggable={false} className="absolute top-0 h-full object-cover" style={{ left: tile.left, width: tileW + 1 }} />
                          )) : <div className="absolute inset-0 bg-gradient-to-r from-sky-500/25 to-sky-500/10" />}
                          <div className="pointer-events-none absolute inset-y-0 left-0 bg-black/50" style={{ width: Math.min(W, Math.max(0, pxOf(winStart))) }} />
                          <div className="pointer-events-none absolute inset-y-0 right-0 bg-black/50" style={{ width: Math.min(W, Math.max(0, W - pxOf(winEnd))) }} />
                          <div className="ring-accent absolute inset-y-0 cursor-grab rounded ring-2 active:cursor-grabbing" style={{ left: pxOf(winStart), width: Math.max(6, pxOf(winEnd) - pxOf(winStart)) }} />
                        </div>
                        {onResizeShot ? (
                          <>
                            {pxOf(winStart) >= -4 && pxOf(winStart) <= W + 4 ? (
                              <div
                                role="none"
                                onPointerDown={(e) => startTrimDrag(e, 'left')}
                                className="bg-accent absolute inset-y-0 z-10 w-1.5 cursor-ew-resize rounded-full opacity-80 hover:opacity-100"
                                style={{ left: pxOf(winStart) - 3 }}
                              />
                            ) : null}
                            {pxOf(winEnd) >= -4 && pxOf(winEnd) <= W + 4 ? (
                              <div
                                role="none"
                                onPointerDown={(e) => startTrimDrag(e, 'right')}
                                className="bg-accent absolute inset-y-0 z-10 w-1.5 cursor-ew-resize rounded-full opacity-80 hover:opacity-100"
                                style={{ left: pxOf(winEnd) - 3 }}
                              />
                            ) : null}
                          </>
                        ) : null}
                        </div>
                      </div>
                    );
                  })() : null}
              </div>

              {visualTracks.flatMap((track) => (track.clips ?? []).map((clip) => {
                const live = visualClipDrag?.clipId === clip.clipId ? visualClipDrag : null;
                const liveResize = visualClipResize?.clipId === clip.clipId ? visualClipResize : null;
                const selected = selectedVisualClipId === clip.clipId;
                const top = rowTop(visualLaneKey(track.trackId)) + VISUAL_SCENE_PAD_T;
                const displayStart = liveResize?.edge === 'left'
                  ? Math.max(0, Math.min(liveResize.atSec, clip.endSec - 0.2))
                  : clip.startSec;
                const displayEnd = liveResize?.edge === 'right'
                  ? Math.max(clip.startSec + 0.2, liveResize.atSec)
                  : clip.endSec;
                const left = x(displayStart);
                const width = Math.max(20, x(displayEnd - displayStart));
                const visualStrip = clip.kind === 'video'
                  ? clip.usePrimaryFilmstrip ? filmstrip ?? [] : clip.source ? clipStrips?.[clip.source] ?? [] : []
                  : [];
                const liveSource = clip.usePrimaryFilmstrip ? mainLive !== false : !clip.source || !srcLive || srcLive(clip.source);
                const waveBand = visualWaves.get(clip.clipId);
                return (
                  <div
                    key={clip.clipId}
                    data-visual-track-id={track.trackId}
                    data-visual-clip-id={clip.clipId}
                    aria-disabled={!clip.enabled}
                    className={`bg-ink/10 group absolute overflow-hidden text-left ${TIMELINE_ITEM_RADIUS} ${TIMELINE_ITEM_FRAME} ${!clip.enabled ? 'opacity-45 grayscale ' : ''}${live ? 'opacity-30 after:outline-1 after:-outline-offset-1 after:outline-white/10' : selected ? 'transition after:outline-1 after:-outline-offset-1 after:outline-accent-ink' : 'transition after:outline-1 after:-outline-offset-1 after:outline-white/10 hover:after:outline-accent/40'}`}
                    style={{ left, width, top, height: VISUAL_VIDEO_CLIP_H }}
                    onClick={(event) => {
                      event.stopPropagation();
                      onSeek(secAt(event.clientX));
                    }}
                    onPointerDown={(event) => {
                      event.stopPropagation();
                      onSelectVisualClip?.(clip.clipId);
                      if (!onMoveVisualClip) return;
                      const grab = secAt(event.clientX) - clip.startSec;
                      const grabY = event.clientY - event.currentTarget.getBoundingClientRect().top;
                      const durationSec = clip.endSec - clip.startSec;
                      let snapLock: { edge: 'start' | 'end'; point: number } | null = null;
                      drag(
                        event,
                        (clientX, clientY) => {
                          const snapped = snapClipStart(Math.max(0, secAt(clientX) - grab), durationSec, [clip.startSec, clip.endSec], snapLock);
                          snapLock = snapped.lock;
                          let startSec = snapped.startSec;
                          let target = visualMoveTargetAt(clientY, clip.kind === 'video');
                          if (target.kind === 'primary' && snapEnabled) {
                            const packed = packedPrimaryPlacement(primarySpans, clip.clipId, startSec, durationSec);
                            target = { kind: 'primary', insertIndex: packed.index };
                            setGuide(packed.startSec);
                          }
                          const bounds = tracksRef.current?.getBoundingClientRect();
                          const next = {
                            clipId: clip.clipId,
                            startSec,
                            ghostTop: clientY - (bounds?.top ?? 0) - grabY,
                            target,
                          };
                          visualClipDragRef.current = next;
                          setVisualClipDrag(next);
                        },
                        (moved) => {
                          const current = visualClipDragRef.current;
                          setVisualClipDrag(null);
                          if (moved && current?.clipId === clip.clipId) onMoveVisualClip(clip.clipId, current.startSec, current.target);
                        },
                      );
                    }}
                  >
                    {clip.kind === 'image' && clip.source && clip.endSec >= visibleRange.startSec && clip.startSec <= visibleRange.endSec && (
                      <img src={clip.source} alt="" draggable={false} className="pointer-events-none absolute inset-0 h-full w-full object-cover" />
                    )}
                    {clip.kind === 'video' && (
                      <div className="pointer-events-none absolute inset-0">
                        {!liveSource ? <MissingStrip loading={loadingSourceClipIds?.has(clip.clipId)} /> : visualStrip.length > 0 ? visibleStripTiles(
                          visualStrip,
                          clip.sourceInSec,
                          clip.sourceOutSec,
                          visualTileDur,
                          pps,
                          clip.startSec,
                          visibleRange.startSec,
                          visibleRange.endSec,
                          clip.endSec,
                        ).map((tile, index) => (
                          <img
                            key={index}
                            src={tile.url}
                            alt=""
                            draggable={false}
                            className="absolute top-0 max-w-none object-cover"
                            style={{ left: tile.left, width: tile.width, height: visualFilmH }}
                          />
                        )) : (
                          <div className="absolute inset-0 bg-gradient-to-r from-accent/20 to-accent/8" />
                        )}
                      </div>
                    )}
                    {waveBand && (
                      <svg
                        className="text-accent-ink/60 pointer-events-none absolute inset-x-0 bottom-0"
                        style={{ height: SCENE_WAVE_H }}
                        viewBox={`0 0 ${Math.round(width)} ${SCENE_WAVE_H}`}
                        preserveAspectRatio="none"
                        aria-hidden
                      >
                        <path d={waveBand.body} className="fill-accent/8" />
                        <path d={waveBand.wave} fill="currentColor" />
                      </svg>
                    )}
                    {clip.effects && width > 22 && (
                      <span data-clip-effects className="pointer-events-none absolute left-1 top-1 flex size-3.5 items-center justify-center rounded-sm bg-black/55 text-white"><WandSparkles size={9} /></span>
                    )}
                    {clip.kind === 'image' && width > 46 && (
                      <span className="pointer-events-none absolute bottom-1 left-1 max-w-[calc(100%-8px)] truncate rounded bg-black/55 px-1 text-[9px] text-white">
                        {clip.label || t('panels.image')}
                      </span>
                    )}
                    {(['left', 'right'] as const).map((edge) => (
                      <div
                        key={edge}
                        role="none"
                        onPointerDown={(event) => {
                          event.stopPropagation();
                          if (!onResizeVisualClip) return;
                          let latest = edge === 'left' ? clip.startSec : clip.endSec;
                          const maximumEndSec = clip.kind === 'video'
                            ? timelineSourceResizeEnd(
                                clip.startSec,
                                clip.endSec,
                                clip.sourceInSec,
                                clip.sourceOutSec,
                                clip.sourceDurationSec,
                              )
                            : Number.POSITIVE_INFINITY;
                          setVisualClipResize({ clipId: clip.clipId, edge, atSec: latest });
                          if (edge === 'right') setEndResizeSec(latest);
                          drag(
                            event,
                            (clientX) => {
                              latest = Math.min(
                                maximumEndSec,
                                snap(timelinePointerSecond(rawSecAt(clientX), dur, edge === 'right')),
                              );
                              setVisualClipResize({ clipId: clip.clipId, edge, atSec: latest });
                              if (edge === 'right') setEndResizeSec(latest);
                              setGuide(latest);
                            },
                            (moved) => {
                              setVisualClipResize(null);
                              setEndResizeSec(null);
                              if (moved) onResizeVisualClip(clip.clipId, edge, latest);
                            },
                          );
                        }}
                        className={`absolute inset-y-0 z-10 w-1.5 cursor-ew-resize transition-colors ${edge === 'left' ? `left-0 ${TIMELINE_ITEM_EDGE_RADIUS.left}` : `right-0 ${TIMELINE_ITEM_EDGE_RADIUS.right}`} ${trimHandleClass(selected, 'bg-accent-ink')}`}
                      />
                    ))}
                  </div>
                );
              }))}

              {activeVisualGhost?.target.kind === 'visual-new' && (
                <div
                  className="bg-amber-400 pointer-events-none absolute left-0 right-0 z-50 h-0.5 -translate-y-1/2 rounded-full shadow-[0_0_6px_rgba(251,191,36,0.65)]"
                  style={{ top: visualInsertionLineTop(activeVisualGhost.target.slot) }}
                />
              )}
              {activeVisualGhost && (() => {
                const ghostHeight = activeVisualGhost.ghostHeight;
                const ghostFilmHeight = activeVisualGhost.kind === 'video' ? ghostHeight - SCENE_WAVE_H : ghostHeight;
                const ghostWidth = Math.max(20, x(activeVisualGhost.durationSec));
                const ghostStrip = activeVisualGhost.kind === 'video'
                  ? activeVisualGhost.usePrimaryFilmstrip
                    ? filmstrip ?? []
                    : activeVisualGhost.source
                      ? clipStrips?.[activeVisualGhost.source] ?? []
                      : []
                  : [];
                const ghostBand = activeVisualGhost.kind === 'video'
                  ? sceneWaves.get(activeVisualGhost.clipId) ?? visualWaves.get(activeVisualGhost.clipId)
                  : undefined;
                return (
                  <div
                    className={`bg-ink/10 pointer-events-none absolute z-[60] overflow-hidden shadow-xl ring-2 ring-accent ${TIMELINE_ITEM_RADIUS}`}
                    style={{
                      left: x(activeVisualGhost.startSec),
                      top: activeVisualGhost.ghostTop,
                      width: ghostWidth,
                      height: ghostHeight,
                      opacity: 0.82,
                    }}
                  >
                    {activeVisualGhost.kind === 'image' && activeVisualGhost.source && (
                      <img src={activeVisualGhost.source} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover opacity-70" />
                    )}
                    {ghostStrip.length > 0 && stripTiles(
                      ghostStrip,
                      activeVisualGhost.sourceInSec,
                      activeVisualGhost.sourceOutSec,
                      ghostFilmHeight / pps,
                      pps,
                    ).map((tile, index) => (
                      <img
                        key={index}
                        src={tile.url}
                        alt=""
                        draggable={false}
                        className="absolute top-0 max-w-none object-cover"
                        style={{ left: tile.left, width: ghostFilmHeight, height: ghostFilmHeight }}
                      />
                    ))}
                    {activeVisualGhost.kind === 'video' && ghostStrip.length === 0 && (
                      <div className="absolute inset-0 bg-gradient-to-r from-accent/20 to-accent/8" />
                    )}
                    {ghostBand && (
                      <svg
                        className="text-accent-ink/60 absolute inset-x-0 bottom-0"
                        style={{ height: SCENE_WAVE_H }}
                        viewBox={`0 0 ${Math.round(ghostWidth)} ${SCENE_WAVE_H}`}
                        preserveAspectRatio="none"
                        aria-hidden
                      >
                        <path d={ghostBand.body} className="fill-accent/8" />
                        <path d={ghostBand.wave} fill="currentColor" />
                      </svg>
                    )}
                    {activeVisualGhost.kind === 'image' && ghostWidth > 46 && (
                      <span className="absolute bottom-1 left-1 max-w-[calc(100%-8px)] truncate rounded bg-black/55 px-1 text-[9px] text-white">
                        {activeVisualGhost.label}
                      </span>
                    )}
                  </div>
                );
              })()}

              {comp.blocks.map((b) => {
                const track = laneForBlock(b);
                const btd = blockTrackDrag?.id === b.id ? blockTrackDrag : null;
                const sel = selectedBlockIds.has(b.id);
                const k = blockKind(b);
                const meta = { ...KIND_META[k], ...KIND_CHIP[k] };
                const Icon = meta.icon;
                const trim = blockResize?.id === b.id ? blockResize : null;
                const displayStartSec = btd?.startSec ?? trim?.startSec ?? b.startSec;
                const displayDurationSec = Math.max(0, Math.min(trim?.durationSec ?? b.durationSec, surfaceDur - displayStartSec));
                const left = x(displayStartSec);
                const width = Math.max(16, x(displayDurationSec));
                if (isSentenceCaption(b)) return null;
                if (displayDurationSec <= 0) return null;
                const crossing = !!btd && (btd.gap != null || btd.to !== track);
                const top = btd?.gap != null
                  ? btd.gap.top + 4
                  : rowTop(btd?.to ?? track) + 4;
                return (
                  <div
                    key={b.id}
                    aria-disabled={disabledClipIds?.has(b.id)}
                    data-block-selection-keep={sel ? '' : undefined}
                    className={`group absolute overflow-hidden ${TIMELINE_ITEM_RADIUS} ${TIMELINE_ITEM_FRAME} ${disabledClipIds?.has(b.id) ? 'opacity-45 grayscale ' : ''}${crossing ? 'z-40 shadow-lg brightness-110' : 'transition'} after:outline-1 after:-outline-offset-1 ${sel ? meta.chipSel : meta.chip}`}
                    style={{ left, width, top, height: ROW_H - 8 }}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => {
                      e.stopPropagation();
                      onSelect(b.id);
                    }}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      const additive = e.metaKey || e.ctrlKey;
                      const at = secAt(e.clientX);
                      const grab = at - b.startSec;
                      drag(
                        e,
                        (cx, cy) => {
                          if (additive) return;
                          const startSec = snap(Math.max(0, secAt(cx) - grab), [b.startSec, b.startSec + b.durationSec]);
                          if (!onMoveBlockTrack) {
                            previewBlockTrackDrag({ id: b.id, startSec, to: track, gap: null });
                            return;
                          }
                          const base = tracksRef.current?.getBoundingClientRect();
                          if (!base) return;
                          const y = cy - base.top;
                          const target = timelineCompatibleTrackDropTarget(
                            nativeDropRows,
                            y,
                            ROW_H,
                            graphicsTrackIds,
                          );
                          if (!target || (!onMoveBlockNewTrack && target.kind === 'new-track')) {
                            const prev = blockTrackDragRef.current?.id === b.id ? blockTrackDragRef.current : null;
                            previewBlockTrackDrag({ id: b.id, startSec, to: prev?.to ?? track, gap: null });
                          } else if (target.kind === 'new-track') {
                            previewBlockTrackDrag({ id: b.id, startSec, to: null, gap: target });
                          } else {
                            const to = nativeDisplayTracks.find((lane) => nativeTrackIdForLane(lane) === target.trackId) ?? track;
                            previewBlockTrackDrag({ id: b.id, startSec, to, gap: null });
                          }
                        },
                        (moved) => {
                          const td = blockTrackDragRef.current;
                          blockTrackDragRef.current = null;
                          setBlockTrackDrag(null);
                          if (moved) {
                            if (td?.id === b.id) {
                              if (td.gap != null) onMoveBlockNewTrack?.(b.id, td.gap.newTrackIndex, td.startSec);
                              else if (td.to != null && td.to !== track) {
                                const targetTrackId = visualTrackId(td.to);
                                const stackOrder = targetTrackId
                                  ? visualTracks.find((candidate) => candidate.trackId === targetTrackId)?.stackOrder
                                  : td.to;
                                if (typeof stackOrder === 'number') {
                                  onMoveBlockTrack?.(b.id, {
                                    ...(targetTrackId ? { trackId: targetTrackId } : {}),
                                    stackOrder,
                                  }, td.startSec);
                                }
                              } else onMoveBlock(b.id, td.startSec);
                            }
                            return;
                          }
                          if (additive) {
                            onSelectBlock(b.id, true);
                            return;
                          }
                          onSeek(at);
                          onSelectBlock(b.id, false);
                        },
                      );
                    }}
                  >
                    <div className="pointer-events-none flex h-full items-center gap-1 px-2">
                      <Icon size={11} className={`${meta.dot} shrink-0`} />
                      <span className="text-ink truncate text-[10px] font-medium">{blockDisplayTitle(b)}</span>
                      {sel && width > 92 && (
                        <span className="text-ink-3 ml-auto shrink-0 font-mono text-[9px] tabular-nums">
                          {displayStartSec.toFixed(1)}–{(displayStartSec + displayDurationSec).toFixed(1)}
                        </span>
                      )}
                    </div>
                    <span
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        const end = b.startSec + b.durationSec;
                        let latest = { id: b.id, startSec: b.startSec, durationSec: b.durationSec };
                        drag(
                          e,
                          (cx) => {
                            const ns = Math.max(0, Math.min(end - MIN_DUR, snap(secAt(cx), [b.startSec])));
                            latest = { id: b.id, startSec: ns, durationSec: end - ns };
                            setBlockResize(latest);
                          },
                          (moved) => {
                            setBlockResize(null);
                            if (moved) onResizeBlock(b.id, latest.startSec, latest.durationSec);
                          },
                        );
                      }}
                      className={`absolute inset-y-0 left-0 w-1.5 cursor-ew-resize ${TIMELINE_ITEM_EDGE_RADIUS.left} ${trimHandleClass(sel, meta.handle)}`}
                    />
                    <span
                      onPointerDown={(e) => {
                        e.stopPropagation();
                        setEndResizeSec(b.startSec + b.durationSec);
                        let latest = { id: b.id, startSec: b.startSec, durationSec: b.durationSec };
                        drag(
                          e,
                          (cx) => {
                            const ne = Math.max(
                              b.startSec + MIN_DUR,
                              snap(timelinePointerSecond(rawSecAt(cx), dur, true), [b.startSec + b.durationSec]),
                            );
                            setEndResizeSec(ne);
                            latest = { id: b.id, startSec: b.startSec, durationSec: ne - b.startSec };
                            setBlockResize(latest);
                          },
                          (moved) => {
                            setEndResizeSec(null);
                            setBlockResize(null);
                            if (moved) onResizeBlock(b.id, latest.startSec, latest.durationSec);
                          },
                        );
                      }}
                      className={`absolute inset-y-0 right-0 w-1.5 cursor-ew-resize ${TIMELINE_ITEM_EDGE_RADIUS.right} ${trimHandleClass(sel, meta.handle)}`}
                    />
                  </div>
                );
              })}

              {blockTrackDrag?.gap != null && (
                <div
                  className="bg-accent pointer-events-none absolute left-0 z-40 h-0.5 rounded-full shadow"
                  style={{ top: blockTrackDrag.gap.lineTop - 1, width: x(dur) }}
                />
              )}

              {hasCaptions &&
                captionBlocks.map((b) => {
                  const preview = captionResize?.id === b.id ? captionResize : b;
                  const selected = selectedBlockIds.has(b.id);
                  const displayDurationSec = Math.max(0, Math.min(preview.durationSec, dur - preview.startSec));
                  if (displayDurationSec <= 0) return null;
                  const width = Math.max(10, x(displayDurationSec));
                  const precisionControls = width >= 18;
                  const end = b.startSec + b.durationSec;
                  const minDurationSec = 1 / Math.max(1, framePickFps);
                  return (
                    <div
                      key={b.id}
                      aria-disabled={disabledClipIds?.has(b.id)}
                      className={`group absolute overflow-hidden bg-rose-500/12 ${TIMELINE_ITEM_FRAME} transition hover:bg-rose-500/20 ${selected ? 'after:outline-1 after:-outline-offset-1 after:outline-rose-600 dark:after:outline-rose-400' : 'after:outline-1 after:-outline-offset-1 after:outline-rose-400/25'} ${TIMELINE_ITEM_RADIUS} ${disabledClipIds?.has(b.id) ? 'opacity-45 grayscale' : ''}`}
                      style={{ left: x(preview.startSec), width, top: rowTop(captionLane) + 4, height: ROW_H - 8 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onSelectBlock(b.id, false);
                        onSeek(secAt(e.clientX));
                      }}
                    >
                      <div className="pointer-events-none flex h-full items-center gap-1.5 px-2">
                        <span className="text-ink-2 truncate text-[10px]">{b.label || t('panels.captions')}</span>
                        {selected && width > 82 && (
                          <span className="text-ink-3 ml-auto shrink-0 font-mono text-[9px] tabular-nums">
                            {preview.durationSec.toFixed(1)}s
                          </span>
                        )}
                      </div>
                      {onResizeCaption && precisionControls && !disabledClipIds?.has(b.id) && (
                        <>
                          <span
                            aria-label={t('panels.trimCaptionStart')}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              onSelectBlock(b.id, false);
                              let latest = b.startSec;
                              drag(
                                e,
                                (cx) => {
                                  const snapped = snap(secAt(cx), [b.startSec, end]);
                                  latest = Math.max(0, Math.min(end - minDurationSec, quantizeTimelineFrameSecond(snapped, dur, framePickFps)));
                                  setCaptionResize({ id: b.id, startSec: latest, durationSec: end - latest });
                                },
                                (moved) => {
                                  setCaptionResize(null);
                                  if (moved) onResizeCaption(b.id, 'left', latest);
                                },
                              );
                            }}
                            className={`absolute inset-y-0 left-0 w-1.5 cursor-ew-resize ${TIMELINE_ITEM_EDGE_RADIUS.left} ${trimHandleClass(selected, 'bg-rose-600 dark:bg-rose-400')}`}
                          />
                          <span
                            aria-label={t('panels.trimCaptionEnd')}
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              onSelectBlock(b.id, false);
                              let latest = end;
                              setEndResizeSec(latest);
                              drag(
                                e,
                                (cx) => {
                                  const snapped = snap(timelinePointerSecond(rawSecAt(cx), dur, true), [b.startSec, end]);
                                  latest = Math.max(
                                    b.startSec + minDurationSec,
                                    Math.round(snapped * Math.max(1, framePickFps)) / Math.max(1, framePickFps),
                                  );
                                  setEndResizeSec(latest);
                                  setCaptionResize({ id: b.id, startSec: b.startSec, durationSec: latest - b.startSec });
                                },
                                (moved) => {
                                  setCaptionResize(null);
                                  setEndResizeSec(null);
                                  if (moved) onResizeCaption(b.id, 'right', latest);
                                },
                              );
                            }}
                            className={`absolute inset-y-0 right-0 w-1.5 cursor-ew-resize ${TIMELINE_ITEM_EDGE_RADIUS.right} ${trimHandleClass(selected, 'bg-rose-600 dark:bg-rose-400')}`}
                          />
                        </>
                      )}
                    </div>
                  );
                })}

              {audioDropTarget?.kind === 'new-track' && (
                <div
                  className="bg-amber-400 pointer-events-none absolute left-0 right-0 z-50 h-0.5 -translate-y-1/2 rounded-full shadow-[0_0_6px_rgba(251,191,36,0.65)]"
                  style={{ top: audioDropTarget.lineTop }}
                />
              )}
              {visibleAudioLanes.map((lane, index) => (
                <AudioLane
                  key={lane.trackId ?? `audio-fallback-${index}`}
                  trackId={lane.trackId}
                  rowH={AUDIO_ROW_H}
                  clips={lane.clips}
                  disabledIds={disabledClipIds}
                  dur={dur}
                  surfaceDur={surfaceDur}
                  pps={pps}
                  top={rowTop(audioLaneTracks[index]!)}
                  peaks={audioPeaks}
                  selectedId={selectedAudioId}
                  onSelect={onSelectAudio}
                  resolveMoveTarget={resolveAudioMoveTarget}
                  onMoveTargetChange={setAudioDropTarget}
                  onMove={onMoveAudio}
                  onTrim={onTrimAudio}
                  onFade={onFadeAudio}
                  onToggleMute={onToggleAudioClipMute}
                  onOpenPanel={onOpenMusicPanel}
                  secAt={secAt}
                  endSecAt={(clientX) => timelinePointerSecond(rawSecAt(clientX), dur, true)}
                  onEndResizePreview={setEndResizeSec}
                  snap={snap}
                  drag={drag}
                />
              ))}

              {guide != null && (
                <div className="pointer-events-none absolute top-0 bottom-0 z-40" style={{ left: x(guide) }}>
                  <div className="absolute top-0 bottom-0 w-px bg-accent/90" style={{ boxShadow: '0 0 6px color-mix(in srgb, var(--color-accent) 55%, transparent)' }} />
                </div>
              )}

              {dropActive && dropHint != null && (() => {
                const mediaTarget = typeof dropHint.target === 'object' ? dropHint.target : null;
                const newLane = mediaTarget?.kind === 'visual-new' ? mediaTarget : null;
                const targetTop = mediaTarget?.kind === 'primary'
                  ? rowTop(0) + SCENE_PAD_T
                  : mediaTarget?.kind === 'visual'
                    ? rowTop(visualLaneKey(mediaTarget.trackId)) + VISUAL_SCENE_PAD_T
                    : newLane
                      ? visualTargetTop(newLane)
                      : 0;
                const ghostDuration = assetDragKind === 'image' ? 5 : 3;
                return (
                  <>
                    {newLane && (
                      <div
                        className="bg-amber-400 pointer-events-none absolute left-0 z-40 h-0.5 rounded-full shadow"
                        style={{ top: visualInsertionLineTop(newLane.slot), width: x(dur) }}
                      />
                    )}
                    {mediaTarget && (
                      <div
                        className={`pointer-events-none absolute z-40 border-2 border-dashed border-accent/80 bg-accent/15 ${TIMELINE_ITEM_RADIUS}`}
                        style={{
                          left: x(dropHint.t),
                          top: targetTop,
                          width: Math.max(28, x(ghostDuration)),
                          height: mediaTarget.kind === 'primary' ? VIDEO_CLIP_H : VISUAL_VIDEO_CLIP_H,
                        }}
                      />
                    )}
                    <div className="pointer-events-none absolute top-0 bottom-0 z-40" style={{ left: x(dropHint.t) }}>
                      <div className="bg-accent absolute top-0 bottom-0 w-0.5 -translate-x-1/2" style={{ boxShadow: '0 0 8px color-mix(in srgb, var(--color-accent) 70%, transparent)' }} />
                      <div className="bg-accent absolute -top-0.5 left-1.5 rounded px-1 text-[9px] leading-[13px] whitespace-nowrap text-accent-foreground">
                        {mediaTarget
                          ? `${t(dropHint.mode === 'ripple' ? 'panels.rippleInsert' : 'panels.overwritePlace')} · ${dropHint.t.toFixed(1)}s${newLane ? ` · ${t('panels.newVisualTrack')}` : ''}`
                          : t('panels.insertSecS', { sec: dropHint.t.toFixed(1) })}
                      </div>
                    </div>
                  </>
                );
              })()}

              {showTransitionLane && (
                <div data-transition-lane className="absolute left-0 right-0" style={{ top: transitionLaneTop, height: TRANSITION_ROW_H }}>
                  {(transitions ?? []).map((item) => {
                    const live = transitionDrag?.id === item.id ? transitionDrag : { startSec: item.startSec, durationSec: item.endSec - item.startSec };
                    const selected = selectedTransitionId === item.id;
                    const width = x(live.startSec + live.durationSec) - x(live.startSec);
                    const roomy = width >= 56;
                    const TransitionGlyph = transitionIcon(item.effect);
                    return (
                      <div
                        key={item.id}
                        data-transition-id={item.id}
                        title={item.label}
                        onPointerDown={(event) => beginTransitionDrag(event, item, 'move')}
                        onClick={(event) => event.stopPropagation()}
                        className={`group absolute top-0 flex h-full cursor-grab items-center overflow-hidden rounded-md ${TIMELINE_ITEM_FRAME} text-[10px] font-medium text-accent-foreground shadow-sm active:cursor-grabbing ${selected ? 'bg-accent after:outline-ink after:outline-1 after:-outline-offset-1' : 'bg-accent/70 hover:bg-accent/90'}`}
                        style={{ left: x(live.startSec), width: Math.max(6, width) }}
                      >
                        <span className={`pointer-events-none flex min-w-0 flex-1 items-center gap-1 ${roomy ? 'px-2.5' : 'justify-center px-0.5'}`}>
                          {width >= 16 && <TransitionGlyph size={11} className="shrink-0" aria-hidden />}
                          {roomy && <span className="min-w-0 truncate">{item.label}</span>}
                        </span>
                        {(['l', 'r'] as const).map((side) => (
                          <span
                            key={side}
                            data-transition-grip={side}
                            onPointerDown={(event) => beginTransitionDrag(event, item, side)}
                            className={`absolute inset-y-0 ${side === 'l' ? 'left-0' : 'right-0'} flex w-2 cursor-ew-resize items-center justify-center bg-black/15 transition-opacity ${selected ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'}`}
                          >
                            <span className="h-1/2 max-h-2.5 w-0.5 rounded-full bg-current opacity-80" />
                          </span>
                        ))}
                      </div>
                    );
                  })}
                </div>
              )}
              {pendingPlacements.map((range) => (
                <div key={range.id} data-timeline-pending-range className="pointer-events-none absolute z-40 flex items-center overflow-hidden rounded border border-dashed border-white/40 px-1.5"
                  style={{ left: x(range.startSec), width: Math.max(28, x(range.endSec) - x(range.startSec)), top: range.top, height: range.height,
                    backgroundImage: 'repeating-linear-gradient(135deg,rgba(0,0,0,0.55) 0 6px,rgba(0,0,0,0.35) 6px 12px)' }}>
                  <span className="inline-flex min-w-0 items-center gap-1 truncate text-[10px] whitespace-nowrap text-white">
                    <Loader2 size={10} className="shrink-0 animate-spin" /> {range.label}
                  </span>
                </div>
              ))}
              {clipPendingAt != null && (
                <div className="pointer-events-none absolute z-40 -translate-x-1/2" style={{ left: x(clipPendingAt), top: 8 }}>
                  <span className="inline-flex items-center gap-1 rounded bg-black/70 px-1.5 py-0.5 text-[10px] whitespace-nowrap text-white">
                    <Loader2 size={10} className="animate-spin" /> {t('common.inserting')}
                  </span>
                </div>
              )}

            </div>

            <TimelineHoverLine hover={hover} pps={pps} framePick={framePickActive} />

            {(hasVideoLane || comp.blocks.length > 0 || audioClips.length > 0) && <PlayheadCursor pps={pps} onPointerDown={onPlayheadPointerDown} />}
          </div>
          <div className="shrink-0" style={{ width: EDGE_PAD }} />

        </div>
      </div>
    </div>
  );
}
