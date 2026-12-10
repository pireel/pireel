'use client';


import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { PREVIEW_STAGE_VERTICAL_GUTTER_PX } from './preview-stage-geometry';
import { RotateCw } from 'lucide-react';
import { type CaptionStyle, BASE_CAPTION_FONT_PX, getCaptionPreset } from '@pireel/studio-engine/composition';
import { t } from './i18n';
import { startPointerDrag } from './drag-shell';

export const BOX_SELECTION_OUTSET_PX = 6;

const ROTATE_ROOM_PX = 46;

export function boxSelectionRect(
  box: { x: number; y: number; w: number; h: number },
  stageW: number,
  stageH: number,
  outset = BOX_SELECTION_OUTSET_PX,
) {
  return {
    left: box.x * stageW - outset,
    top: box.y * stageH - outset,
    width: box.w * stageW + outset * 2,
    height: box.h * stageH + outset * 2,
  };
}

export function BoxEditOverlay({
  box,
  stageW,
  stageH,
  rotation,
  overlayRef,
  labelRef,
  onMovePointerDown,
  onEdgePointerDown,
  onScalePointerDown,
  onRotatePointerDown,
  bodyMove = false,
  outset,
  toolbar,
}: {
  box: { x: number; y: number; w: number; h: number };
  stageW: number;
  stageH: number;
  rotation?: number;
  overlayRef?: React.Ref<HTMLDivElement>;
  labelRef?: React.Ref<HTMLSpanElement>;
  onMovePointerDown: (e: React.PointerEvent) => void;
  onEdgePointerDown?: (e: React.PointerEvent, side: 'l' | 'r' | 't' | 'b') => void;
  onScalePointerDown: (e: React.PointerEvent, sgnX: 1 | -1, sgnY: 1 | -1) => void;
  onRotatePointerDown?: (e: React.PointerEvent) => void;
  bodyMove?: boolean;
  outset?: number;
  toolbar?: React.ReactNode;
}) {
  const edge = 'pointer-events-auto absolute';
  const knob = 'pointer-events-auto absolute rounded-full border-2 border-accent bg-white shadow';
  const selectionRect = boxSelectionRect(box, stageW, stageH, outset);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const setRoot = (element: HTMLDivElement | null) => {
    rootRef.current = element;
    if (typeof overlayRef === 'function') overlayRef(element);
    else if (overlayRef) (overlayRef as React.MutableRefObject<HTMLDivElement | null>).current = element;
  };
  const hasToolbar = !!toolbar;
  useEffect(() => {
    if (!hasToolbar) return;
    let frame = 0;
    const follow = () => {
      const root = rootRef.current;
      const bar = toolbarRef.current;
      if (root && bar) {
        const rect = root.getBoundingClientRect();
        bar.style.left = `${Math.round(rect.left + rect.width / 2 - bar.offsetWidth / 2)}px`;
        bar.style.top = `${Math.round(Math.max(4, rect.top - bar.offsetHeight - 8))}px`;
        bar.style.visibility = 'visible';
      }
      frame = requestAnimationFrame(follow);
    };
    frame = requestAnimationFrame(follow);
    return () => cancelAnimationFrame(frame);
  }, [hasToolbar]);
  const rotateInside = stageH - (selectionRect.top + selectionRect.height) < ROTATE_ROOM_PX - PREVIEW_STAGE_VERTICAL_GUTTER_PX;
  return (
    <div
      ref={setRoot}
      className="pointer-events-none absolute z-30"
      style={{
        ...selectionRect,
        transform: rotation ? `rotate(${rotation}deg)` : undefined,
        transformOrigin: 'center center',
      }}
    >
      <div className={`absolute inset-0 ring-2 ring-accent/80 ${outset === 0 ? '' : 'rounded-md'}`} />
      {bodyMove && <div className="pointer-events-auto absolute inset-0 cursor-move" onPointerDown={onMovePointerDown} />}
      {toolbar && createPortal(
        <div
          ref={toolbarRef}
          data-cap-keep
          data-block-selection-keep
          className="pointer-events-auto fixed z-[200]"
          style={{ left: 0, top: 0, visibility: 'hidden' }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {toolbar}
        </div>,
        document.body,
      )}
      {onRotatePointerDown && <div className={`pointer-events-none absolute left-1/2 flex -translate-x-1/2 flex-col items-center ${rotateInside ? 'bottom-1.5' : 'top-full'}`}>
        {!rotateInside && <div className="bg-accent w-px" style={{ height: 22 }} />}
        <button
          type="button"
          onPointerDown={onRotatePointerDown}
          title={t('workbench.dragRotateHoldShift')}
          aria-label={t('common.rotate')}
          className="border-accent text-accent-ink pointer-events-auto -mt-px flex h-5 w-5 cursor-grab items-center justify-center rounded-full border-2 bg-white shadow active:cursor-grabbing"
        >
          <RotateCw size={11} />
        </button>
        <span
          ref={labelRef}
          className="bg-accent mt-1 rounded px-1 py-0.5 font-mono text-[9px] leading-none text-accent-foreground whitespace-nowrap"
          style={{ display: rotation ? 'block' : 'none', transform: rotation ? `rotate(${-rotation}deg)` : undefined }}
        >
          {rotation ? `${Math.round(rotation)}°` : ''}
        </span>
      </div>}
      <div className={`${edge} -top-1 left-0 right-0 h-2.5 cursor-move`} onPointerDown={onMovePointerDown} />
      <div className={`${edge} -bottom-1 left-0 right-0 h-2.5 cursor-move`} onPointerDown={onMovePointerDown} />
      <div className={`${edge} -left-1 bottom-0 top-0 w-2.5 cursor-move`} onPointerDown={onMovePointerDown} />
      <div className={`${edge} -right-1 bottom-0 top-0 w-2.5 cursor-move`} onPointerDown={onMovePointerDown} />
      {onEdgePointerDown && <>
        <div className={`${knob} top-1/2 -right-[5px] h-5 w-2 -translate-y-1/2 cursor-ew-resize`} title={t('workbench.resizeWidth')} onPointerDown={(e) => onEdgePointerDown(e, 'r')} />
        <div className={`${knob} top-1/2 -left-[5px] h-5 w-2 -translate-y-1/2 cursor-ew-resize`} title={t('workbench.resizeWidth')} onPointerDown={(e) => onEdgePointerDown(e, 'l')} />
        <div className={`${knob} left-1/2 -bottom-[5px] h-2 w-5 -translate-x-1/2 cursor-ns-resize`} title={t('workbench.resizeHeight')} onPointerDown={(e) => onEdgePointerDown(e, 'b')} />
        <div className={`${knob} left-1/2 -top-[5px] h-2 w-5 -translate-x-1/2 cursor-ns-resize`} title={t('workbench.resizeHeight')} onPointerDown={(e) => onEdgePointerDown(e, 't')} />
      </>}
      <div className={`${knob} -top-[7px] -left-[7px] h-3.5 w-3.5 cursor-nwse-resize`} title={t('workbench.scaleProportionally')} onPointerDown={(e) => onScalePointerDown(e, -1, -1)} />
      <div className={`${knob} -top-[7px] -right-[7px] h-3.5 w-3.5 cursor-nesw-resize`} title={t('workbench.scaleProportionally')} onPointerDown={(e) => onScalePointerDown(e, 1, -1)} />
      <div className={`${knob} -bottom-[7px] -left-[7px] h-3.5 w-3.5 cursor-nesw-resize`} title={t('workbench.scaleProportionally')} onPointerDown={(e) => onScalePointerDown(e, -1, 1)} />
      <div className={`${knob} -bottom-[7px] -right-[7px] h-3.5 w-3.5 cursor-nwse-resize`} title={t('workbench.scaleProportionally')} onPointerDown={(e) => onScalePointerDown(e, 1, 1)} />
    </div>
  );
}

export function CaptionEditOverlay({
  style,
  compH,
  stageW,
  stageH,
  measured,
  lines,
  metrics,
  onChange,
  onLive,
}: {
  style: CaptionStyle;
  compH: number;
  stageW: number;
  stageH: number;
  measured: { w: number; h: number; scale: number } | null;
  lines?: number;
  metrics?: { line: number; padY: number; rowGap: number };
  onChange: (patch: Partial<CaptionStyle>) => void;
  onLive: (style: CaptionStyle) => void;
}) {
  const lineCount = Math.max(1, lines ?? 1);
  const [liveStyle, setLiveStyle] = useState<CaptionStyle | null>(null);
  const [ghost, setGhost] = useState(false);
  const [shield, setShield] = useState(false);
  const eff = liveStyle ?? style;
  const k = stageH / compH;
  const capPreset = getCaptionPreset(style.preset);
  const fontPx = BASE_CAPTION_FONT_PX;
  const M = { line: metrics?.line ?? 1.2, padY: metrics?.padY ?? 0.22, rowGap: metrics?.rowGap ?? 0.12 };
  const textHNorm = (s: CaptionStyle) => {
    const fsC = Math.max(10, Math.round(fontPx * s.scale));
    const hasPlate = s.bg !== undefined ? s.bg != null : !!capPreset.bg;
    const padC = hasPlate ? Math.round(fsC * M.padY) * 2 : 0;
    return ((fsC * M.line * lineCount + Math.round(fsC * M.rowGap) * (lineCount - 1) + padC) * k) / stageH;
  };
  const OUT = 6;
  const rectOf = (s: CaptionStyle) => {
    const w = Math.max(60, ((s.wPct ?? 56) / 100) * stageW) + OUT * 2;
    const h = Math.max(16, Math.max(textHNorm(s), (s.hPct ?? 0) / 100) * stageH) + OUT * 2;
    return { left: (stageW * (s.xPct ?? 50)) / 100 - w / 2, top: (stageH * s.yPct) / 100 - (h - OUT), w, h };
  };
  const baseR = rectOf(style);
  const liveR = rectOf(eff);
  const rootR = ghost ? baseR : liveR;
  const startRef = useRef(style);
  const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const drag = (e: React.PointerEvent, apply: (s: CaptionStyle, dx: number, dy: number) => Partial<CaptionStyle>, mode: 'live' | 'ghost' = 'live') => {
    startRef.current = style;
    let patch: Partial<CaptionStyle> = {};
    startPointerDrag(e, {
      onStart: () => {
        if (mode === 'ghost') setGhost(true);
        setShield(true);
      },
      onFrame: (dx, dy) => {
        patch = apply(startRef.current, dx / stageW, dy / stageH);
        const merged = { ...startRef.current, ...patch };
        setLiveStyle(merged);
        if (mode === 'live') onLive(merged);
      },
      onEnd: () => {
        setLiveStyle(null);
        setGhost(false);
        setShield(false);
        if (Object.keys(patch).length) onChange(patch);
      },
    });
  };
  const move = (s: CaptionStyle, dx: number, dy: number): Partial<CaptionStyle> => {
    let x = clamp((s.xPct ?? 50) + dx * 100, 10, 90);
    if (Math.abs(x - 50) < 1.5) x = 50;
    return { xPct: x, yPct: clamp(s.yPct + dy * 100, 15, 98) };
  };
  const snappedCenter = liveStyle != null && Math.abs((eff.xPct ?? 50) - 50) < 0.01;
  const edgeTop = (s: CaptionStyle, _dx: number, dy: number): Partial<CaptionStyle> => {
    const tH = textHNorm(s);
    const h0 = Math.max(tH, (s.hPct ?? 0) / 100);
    const h = clamp(h0 - dy, tH, Math.max(tH, s.yPct / 100));
    return { hPct: Math.round(h * 1000) / 10 };
  };
  const edgeBottom = (s: CaptionStyle, _dx: number, dy: number): Partial<CaptionStyle> => {
    const tH = textHNorm(s);
    const h0 = Math.max(tH, (s.hPct ?? 0) / 100);
    const yTop = s.yPct / 100 - h0;
    const y = clamp(s.yPct / 100 + dy, yTop + tH, 0.98);
    return { yPct: Math.round(y * 1000) / 10, hPct: Math.round((y - yTop) * 1000) / 10 };
  };
  const edgeWidth = (sgn: 1 | -1) => (s: CaptionStyle, dx: number): Partial<CaptionStyle> => {
    const w0 = (s.wPct ?? 56) / 100;
    const x0 = (s.xPct ?? 50) / 100;
    let l = x0 - w0 / 2;
    let r = x0 + w0 / 2;
    if (sgn > 0) r = clamp(r + dx, l + 0.16, 0.98);
    else l = clamp(l + dx, 0.02, r - 0.16);
    return { wPct: Math.round((r - l) * 1000) / 10, xPct: clamp(((l + r) / 2) * 100, 10, 90) };
  };
  const knob = 'pointer-events-auto absolute rounded-full border-2 border-accent bg-white shadow';
  return (
    <div className="pointer-events-none absolute z-30" style={{ left: rootR.left, top: rootR.top, width: rootR.w, height: rootR.h }}>
      {snappedCenter && (
        <div className="bg-accent/90 absolute w-px" style={{ left: stageW / 2 - rootR.left, top: -rootR.top, height: stageH, boxShadow: '0 0 6px color-mix(in srgb, var(--color-accent) 55%, transparent)' }} />
      )}
      <div className="ring-accent/80 absolute inset-0 rounded-md ring-2" />
      {ghost && (
        <div
          className="border-accent pointer-events-none absolute rounded-md border-2 border-dashed"
          style={{ left: liveR.left - baseR.left, top: liveR.top - baseR.top, width: liveR.w, height: liveR.h }}
        />
      )}
      <div className="pointer-events-auto absolute inset-0 cursor-move" onPointerDown={(e) => drag(e, move)} />
      <div className={`${knob} top-1/2 -left-[5px] h-5 w-2 -translate-y-1/2 cursor-ew-resize`} title={t('workbench.adjustLineWidth')} onPointerDown={(e) => drag(e, edgeWidth(-1), 'ghost')} />
      <div className={`${knob} top-1/2 -right-[5px] h-5 w-2 -translate-y-1/2 cursor-ew-resize`} title={t('workbench.adjustLineWidth')} onPointerDown={(e) => drag(e, edgeWidth(1), 'ghost')} />
      <div className={`${knob} left-1/2 -top-[5px] h-2 w-5 -translate-x-1/2 cursor-ns-resize`} title={t('workbench.adjustBoxHeight')} onPointerDown={(e) => drag(e, edgeTop)} />
      <div className={`${knob} left-1/2 -bottom-[5px] h-2 w-5 -translate-x-1/2 cursor-ns-resize`} title={t('workbench.adjustBoxHeight')} onPointerDown={(e) => drag(e, edgeBottom)} />
      <div className={`${knob} -top-[7px] -left-[7px] h-3.5 w-3.5 cursor-nwse-resize`} title={t('workbench.resize')} onPointerDown={(e) => drag(e, (s, dx, dy) => ({ ...edgeWidth(-1)(s, dx), ...edgeTop(s, dx, dy) }), 'ghost')} />
      <div className={`${knob} -top-[7px] -right-[7px] h-3.5 w-3.5 cursor-nesw-resize`} title={t('workbench.resize')} onPointerDown={(e) => drag(e, (s, dx, dy) => ({ ...edgeWidth(1)(s, dx), ...edgeTop(s, dx, dy) }), 'ghost')} />
      <div className={`${knob} -bottom-[7px] -left-[7px] h-3.5 w-3.5 cursor-nesw-resize`} title={t('workbench.resize')} onPointerDown={(e) => drag(e, (s, dx, dy) => ({ ...edgeWidth(-1)(s, dx), ...edgeBottom(s, dx, dy) }), 'ghost')} />
      <div className={`${knob} -bottom-[7px] -right-[7px] h-3.5 w-3.5 cursor-nwse-resize`} title={t('workbench.resize')} onPointerDown={(e) => drag(e, (s, dx, dy) => ({ ...edgeWidth(1)(s, dx), ...edgeBottom(s, dx, dy) }), 'ghost')} />
      {shield && (
        <div
          className="pointer-events-auto absolute"
          style={{ left: -rootR.left, top: -rootR.top, width: stageW, height: stageH, cursor: ghost ? 'ew-resize' : 'move' }}
        />
      )}
    </div>
  );
}
