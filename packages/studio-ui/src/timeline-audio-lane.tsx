'use client';


import { memo, useCallback, useMemo, useState } from 'react';
import { Music, Volume2, VolumeX } from 'lucide-react';
import {
  AUDIO_FADE_MAX_SEC,
  type AudioClip,
  audioClipDefaults,
  audioClipWindow,
  audioTrimPatch,
} from '@pireel/studio-engine/composition';
import { AUDIO_ROW_H, TIMELINE_ITEM_EDGE_RADIUS, TIMELINE_ITEM_RADIUS, trimHandleClass } from './timeline-utils';
import { fadeBodyPath, waveBars } from './timeline-wave';
import { t } from './i18n';

const chipHeight = (rowH: number) => rowH - 4;
const CHIP_LABEL_H = 14;
const KNEE_LANE_Y = 4;
const KNEE_SIZE = 10;
const KNEE_EDGE_INSET = 10;

const WAVE_UNITS_MAX = 4000;
function clipWavePath(peaks: Float32Array, volumeDb: number, bodyH: number): string {
  return waveBars(peaks, 0, peaks.length, peaks.length, bodyH, volumeDb, undefined, WAVE_UNITS_MAX);
}

function audioKneeX(fadeSec: number, edge: 'in' | 'out', widthPx: number, spanSec: number): number {
  const raw = (Math.max(0, fadeSec) / Math.max(0.05, spanSec)) * widthPx;
  const inset = Math.min(KNEE_EDGE_INSET, Math.max(0, widthPx / 2));
  const at = edge === 'in' ? raw : widthPx - raw;
  return Math.min(widthPx - inset, Math.max(inset, at));
}


export interface AudioLaneProps {
  trackId?: string;
  rowH?: number;
  clips: AudioClip[];
  disabledIds?: ReadonlySet<string>;
  dur: number;
  surfaceDur?: number;
  pps: number;
  top: number;
  peaks?: Map<string, Float32Array>;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  resolveMoveTarget?: (clientY: number) => AudioLaneMoveTarget | null;
  onMoveTargetChange?: (target: AudioLaneMoveTarget | null) => void;
  onMove?: (id: string, startSec: number, target?: AudioLaneMoveTarget) => void;
  onTrim?: (id: string, patch: { startSec?: number; inSec?: number; outSec?: number }) => void;
  onFade?: (id: string, edge: 'in' | 'out', sec: number) => void;
  onToggleMute?: (id: string, muted: boolean) => void;
  onOpenPanel?: () => void;
  secAt: (clientX: number) => number;
  endSecAt?: (clientX: number) => number;
  onEndResizePreview?: (second: number | null) => void;
  snap: (sec: number, exclude?: number[]) => number;
  drag: (e: React.PointerEvent, onMove: (clientX: number, clientY: number) => void, onUp?: (moved: boolean) => void) => void;
}

export type AudioLaneMoveTarget =
  | { kind: 'track'; trackId: string; newTrackIndex: number; top: number }
  | { kind: 'new-track'; newTrackIndex: number; lineTop: number; top: number };

function AudioLaneImpl({ trackId, rowH = AUDIO_ROW_H, clips, disabledIds, dur, surfaceDur = dur, pps, top, peaks, selectedId, onSelect, resolveMoveTarget, onMoveTargetChange, onMove, onTrim, onFade, onToggleMute, onOpenPanel, secAt, endSecAt = secAt, onEndResizePreview, snap, drag }: AudioLaneProps) {
  const [audioDrag, setAudioDrag] = useState<{
    id: string;
    patch: Partial<AudioClip>;
    offsetY?: number;
  } | null>(null);
  const px = useCallback((s: number) => s * pps, [pps]);
  const CHIP_H = chipHeight(rowH);
  const CHIP_BODY_H = CHIP_H - CHIP_LABEL_H;
  const waves = useMemo(() => {
    const out = new Map<string, string>();
    for (const c of clips) {
      const p = c.sig ? peaks?.get(c.sig) : undefined;
      if (p && p.length > 1) out.set(c.id, clipWavePath(p, audioClipDefaults(c).volumeDb, CHIP_BODY_H));
    }
    return out;
  }, [clips, peaks, CHIP_BODY_H]);
  return (
    <div className="absolute right-0 left-0" style={{ top, height: rowH }}>
      {clips.map((base) => {
        const clip = audioDrag?.id === base.id ? { ...base, ...audioDrag.patch } : base;
        const w = audioClipWindow(clip, dur);
        const end = Math.min(surfaceDur, w.end);
        const contentW = px(Math.max(0.05, w.end - w.start));
        const width = Math.max(14, px(Math.max(0.05, end - w.start)));
        const selected = selectedId === clip.id;
        const d = audioClipDefaults(clip);
        const span = Math.max(0.05, w.end - w.start);
        const knobs = width > 56;
        const wave = waves.get(base.id);
        const mediaSec = clip.durationSec != null ? clip.durationSec / d.speed : null;
        const fullW = mediaSec != null ? px(mediaSec) : contentW;
        const offsetPx = mediaSec != null ? px(d.inSec / d.speed) : 0;
        const units = wave ? (peaks?.get(clip.sig ?? '')?.length ?? contentW) : fullW;
        const uPerPx = units / Math.max(1, fullW);
        const silhouette = fadeBodyPath(contentW * uPerPx, CHIP_BODY_H, d.fadeInSec, d.fadeOutSec, span);
        const maskId = `audfade-${clip.id}`;
        return (
          <div
            key={clip.id}
            role="button"
            tabIndex={0}
            aria-disabled={disabledIds?.has(clip.id)}
            aria-label={clip.label || t('panels.musicBed')}
            className={`group/aud text-ink absolute top-0.5 cursor-grab overflow-hidden border active:cursor-grabbing ${TIMELINE_ITEM_RADIUS} ${disabledIds?.has(clip.id) ? 'opacity-45 grayscale ' : ''}${
              selected ? 'border-accent-ink z-10' : 'border-accent-ink/40'
            }`}
            style={{
              left: px(w.start),
              width,
              height: CHIP_H,
              transform: audioDrag?.id === base.id && audioDrag.offsetY
                ? `translateY(${audioDrag.offsetY}px)`
                : undefined,
            }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                onSelect?.(clip.id);
                onOpenPanel?.();
              }
            }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.stopPropagation();
              const grab = secAt(e.clientX) - w.start;
              let at = w.start;
              let moveTarget: AudioLaneMoveTarget | undefined;
              let previewTargetKey = '';
              drag(
                e,
                (cx, cy) => {
                  let ns = Math.max(0, Math.min(Math.max(0, dur - 0.2), snap(secAt(cx) - grab, [w.start, w.end])));
                  if (ns < 0.15) ns = 0;
                  at = ns;
                  const target = resolveMoveTarget?.(cy);
                  moveTarget = target ?? undefined;
                  const targetKey = target?.kind === 'track'
                    ? `track:${target.trackId}`
                    : target
                      ? `new:${target.newTrackIndex}`
                      : '';
                  if (targetKey !== previewTargetKey) {
                    previewTargetKey = targetKey;
                    onMoveTargetChange?.(target ?? null);
                  }
                  setAudioDrag({
                    id: base.id,
                    patch: { startSec: ns },
                    offsetY: target ? target.top - top : 0,
                  });
                },
                (moved) => {
                  setAudioDrag(null);
                  onMoveTargetChange?.(null);
                  onSelect?.(base.id);
                  if (moved) onMove?.(base.id, at, moveTarget);
                  else onOpenPanel?.();
                },
              );
            }}
          >
            {}
            <div
              className={`pointer-events-none absolute inset-x-0 top-0 flex items-center gap-1 px-1.5 pr-6 ${selected ? 'bg-accent/18' : 'bg-accent/10'}`}
              style={{ height: CHIP_LABEL_H }}
            >
              {clip.muted ? <VolumeX size={9} className="text-ink-4 shrink-0" /> : <Music size={9} className="text-accent-ink shrink-0" />}
              <span className={`truncate text-[9.5px] leading-none ${clip.muted ? 'text-ink-4 line-through' : 'text-ink-2'}`}>{clip.label || t('panels.musicBed')}</span>
              {d.speed !== 1 && (
                <span className="text-ink-3 bg-panel/70 shrink-0 rounded px-1 text-[9px] leading-[12px] tabular-nums">{d.speed.toFixed(2).replace(/0$/, '')}×</span>
              )}
            </div>
            {width >= 34 && onToggleMute && (
              <button
                type="button"
                aria-label={clip.muted ? t('workbench.audioUnmuted') : t('workbench.audioMuted')}
                aria-pressed={!!clip.muted}
                title={clip.muted ? t('workbench.audioUnmuted') : t('workbench.audioMuted')}
                onPointerDown={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onToggleMute(base.id, !clip.muted);
                }}
                className={`bg-panel/85 text-ink-3 hover:bg-panel hover:text-ink focus-visible:ring-ring absolute top-0.5 right-1 z-30 flex h-3 w-3 items-center justify-center rounded-sm shadow-sm backdrop-blur-sm transition-opacity focus-visible:ring-1 focus-visible:outline-none ${
                  clip.muted
                    ? 'opacity-100'
                    : 'opacity-0 group-hover/aud:opacity-100 focus-visible:opacity-100'
                }`}
              >
                {clip.muted ? <VolumeX size={9} /> : <Volume2 size={9} />}
              </button>
            )}
            <svg
              className="pointer-events-none absolute"
              style={{ top: CHIP_LABEL_H, left: -offsetPx, width: fullW, height: CHIP_BODY_H }}
              viewBox={`0 0 ${Math.round(units)} ${CHIP_BODY_H}`}
              preserveAspectRatio="none"
              aria-hidden
            >
              <defs>
                <clipPath id={maskId}>
                  <path d={silhouette} transform={`translate(${(offsetPx * uPerPx).toFixed(2)},0)`} />
                </clipPath>
              </defs>
              <g clipPath={`url(#${maskId})`}>
                <path d={silhouette} transform={`translate(${(offsetPx * uPerPx).toFixed(2)},0)`} className={selected ? 'text-accent-ink/18' : 'text-accent-ink/10'} fill="currentColor" />
                {wave && <path d={wave} className={clip.muted ? 'text-ink-4/40' : 'text-accent-ink/60'} fill="currentColor" />}
              </g>
            </svg>
            {(['left', 'right'] as const).map((edge) => (
              <span
                key={edge}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  let patch = audioTrimPatch(base, edge, edge === 'left' ? w.start : w.end);
                  if (edge === 'right') onEndResizePreview?.(w.end);
                  drag(
                    e,
                    (cx) => {
                      const atSec = edge === 'right' ? endSecAt(cx) : secAt(cx);
                      const at = Math.max(0, snap(atSec, [w.start, w.end]));
                      patch = audioTrimPatch(base, edge, at);
                      if (edge === 'right') {
                        onEndResizePreview?.(audioClipWindow({ ...base, ...patch }, dur).end);
                      }
                      setAudioDrag({ id: base.id, patch });
                    },
                    (moved) => {
                      setAudioDrag(null);
                      if (edge === 'right') onEndResizePreview?.(null);
                      onSelect?.(base.id);
                      if (moved) onTrim?.(base.id, patch);
                    },
                  );
                }}
                className={`absolute inset-y-0 w-1.5 cursor-ew-resize ${edge === 'left' ? `left-0 ${TIMELINE_ITEM_EDGE_RADIUS.left}` : `right-0 ${TIMELINE_ITEM_EDGE_RADIUS.right}`} ${
                  trimHandleClass(selected, 'bg-accent-ink', 'group-hover/aud')
                }`}
              />
            ))}
            {knobs &&
              (['in', 'out'] as const).map((edge) => {
                const kx = audioKneeX(edge === 'in' ? d.fadeInSec : d.fadeOutSec, edge, contentW, span);
                return (
                  <span
                    key={edge}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      let sec = edge === 'in' ? d.fadeInSec : d.fadeOutSec;
                      drag(
                        e,
                        (cx) => {
                          const raw = edge === 'in' ? secAt(cx) - w.start : w.end - secAt(cx);
                          sec = Math.round(Math.max(0, Math.min(span, AUDIO_FADE_MAX_SEC, raw)) * 10) / 10;
                          setAudioDrag({ id: base.id, patch: edge === 'in' ? { fadeInSec: sec } : { fadeOutSec: sec } });
                        },
                        (moved) => {
                          setAudioDrag(null);
                          onSelect?.(base.id);
                          if (moved) onFade?.(base.id, edge, sec);
                        },
                      );
                    }}
                    className={`absolute z-10 flex cursor-ew-resize items-center justify-center transition-opacity ${selected ? '' : 'opacity-0 group-hover/aud:opacity-100'}`}
                    style={{ left: kx - 7, top: CHIP_LABEL_H + KNEE_LANE_Y - 7, width: 14, height: 14 }}
                  >
                    <span
                      className="border-accent-ink bg-canvas block rounded-full border-2 shadow-[0_1px_3px_rgba(0,0,0,0.45)]"
                      style={{ width: KNEE_SIZE, height: KNEE_SIZE }}
                    />
                  </span>
                );
              })}
          </div>
        );
      })}
      {clips.length === 0 && (
        <div className={`border-accent/50 text-accent-ink absolute inset-x-0 top-0.5 bottom-0.5 flex items-center justify-center gap-1.5 border border-dashed text-[10px] ${TIMELINE_ITEM_RADIUS}`}>
          <Music size={11} /> {t('panels.dropAudioHere')}
        </div>
      )}
    </div>
  );
}

export const AudioLane = memo(AudioLaneImpl);
