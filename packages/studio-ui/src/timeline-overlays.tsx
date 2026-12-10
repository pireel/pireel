'use client';


import { usePlayheadT } from './playhead';
import { useSyncExternalStore, type PointerEvent as ReactPointerEvent } from 'react';

const PLAYHEAD_HIT_RADIUS_PX = 8;

export interface TimelineHover {
  get(): number | null;
  set(second: number | null): void;
  subscribe(listener: () => void): () => void;
}

export function createTimelineHover(): TimelineHover {
  let second: number | null = null;
  const listeners = new Set<() => void>();
  return {
    get: () => second,
    set(next) {
      if (next === second) return;
      second = next;
      listeners.forEach((listener) => listener());
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function TimelineHoverLine({ hover, pps, framePick }: { hover: TimelineHover; pps: number; framePick: boolean }) {
  const second = useSyncExternalStore(hover.subscribe, hover.get, () => null);
  if (second == null) return null;
  return framePick ? <FramePickCursor second={second} pps={pps} /> : <HoverCursor second={second} pps={pps} />;
}

export function HoverCursor({ second, pps }: { second: number; pps: number }) {
  const playheadSecond = usePlayheadT();
  if (Math.abs(second - playheadSecond) * pps <= PLAYHEAD_HIT_RADIUS_PX) return null;
  return (
    <div
      className="pointer-events-none absolute top-0 bottom-0 left-0 z-20 w-px bg-yellow-400/90 shadow-[0_0_4px_rgba(250,204,21,0.65)] will-change-transform"
      style={{ transform: `translateX(${second * pps}px)` }}
    />
  );
}

export function FramePickCursor({ second, pps }: { second: number; pps: number }) {
  return (
    <div
      data-frame-pick-cursor
      className="pointer-events-none absolute top-0 bottom-0 left-0 z-[48] w-px bg-accent shadow-[0_0_7px_color-mix(in_srgb,var(--color-accent)_55%,transparent)] will-change-transform"
      style={{ transform: `translateX(${second * pps}px)` }}
    >
      <span className="bg-panel-2 text-ink absolute top-1 left-1.5 rounded-sm px-1.5 py-0.5 font-mono text-[9px] leading-none whitespace-nowrap shadow-sm">
        {second.toFixed(2)}s
      </span>
    </div>
  );
}

export function PlayheadCursor({
  pps,
  onPointerDown,
}: {
  pps: number;
  onPointerDown: (event: ReactPointerEvent<HTMLDivElement>) => void;
}) {
  const t = usePlayheadT();
  return (
    <div className="pointer-events-none absolute top-0 bottom-0 left-0 z-[46] will-change-transform" style={{ transform: `translateX(${t * pps}px)` }}>
      <div
        data-playhead-drag
        className="pointer-events-auto absolute top-0 bottom-0 -left-2 w-4 cursor-ew-resize touch-none"
        onPointerDown={onPointerDown}
      />
      <div className="absolute top-0 bottom-0 -left-px w-0.5 bg-rose" />
      <div className="absolute top-0 -left-[4px] h-0 w-0 border-x-4 border-t-[6px] border-x-transparent border-t-rose drop-shadow" />
    </div>
  );
}
