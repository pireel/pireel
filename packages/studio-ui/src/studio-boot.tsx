'use client';


import { useEffect, useRef, useState } from 'react';
import { PiGlyph } from '@pireel/ui/brand-mark';
import { studioProviders } from '@pireel/studio-engine/providers';
import { t } from './i18n';

const MIN_HOLD_MS = 1_800;
let introPlayed = false;
const FADE_MS = 450;
const SWITCH_FADE_MS = 150;
const PROGRESS_RAMP_MS = 1_400;

export function StudioBootOverlay({ dataReady }: { dataReady: boolean }) {
  const [hold] = useState(() => (introPlayed ? 0 : MIN_HOLD_MS));
  const [minHoldDone, setMinHoldDone] = useState(hold === 0);
  const fade = hold ? FADE_MS : SWITCH_FADE_MS;
  const mountedAt = useRef(performance.now());
  useEffect(() => {
    if (!dataReady) return;
    studioProviders().log('studio', `project data ready in ${Math.round(performance.now() - mountedAt.current)} ms${hold ? ' (first open, intro held)' : ''}`);
  }, [dataReady, hold]);
  const [ramp, setRamp] = useState(0);
  const [leaving, setLeaving] = useState(false);
  const [gone, setGone] = useState(false);

  useEffect(() => {
    introPlayed = true;
    const holdTimer = hold ? window.setTimeout(() => setMinHoldDone(true), hold) : undefined;
    const t0 = performance.now();
    const tick = window.setInterval(() => {
      const r = Math.min(1, (performance.now() - t0) / PROGRESS_RAMP_MS);
      setRamp(r);
      if (r >= 1) window.clearInterval(tick);
    }, 80);
    return () => {
      if (holdTimer !== undefined) window.clearTimeout(holdTimer);
      window.clearInterval(tick);
    };
  }, [hold]);

  const shown = dataReady ? ramp : Math.min(0.9, ramp * 0.9);
  const ready = dataReady && minHoldDone;
  useEffect(() => {
    if (!ready) return;
    setLeaving(true);
    const t = window.setTimeout(() => setGone(true), fade);
    return () => window.clearTimeout(t);
  }, [ready, fade]);

  if (gone) return null;

  const pct = Math.round(shown * 100);
  const status = dataReady ? t('common.enteringWorkspace') : t('common.syncingProject');

  return (
    <div
      className={`bg-canvas absolute inset-0 z-[120] overflow-hidden rounded-lg bg-[radial-gradient(circle_at_center,var(--color-line)_0_1px,transparent_1.5px)] bg-[length:14px_14px] transition-opacity ${leaving ? 'pointer-events-none opacity-0' : 'opacity-100'}`}
      style={{ transitionDuration: `${fade}ms` }}
      aria-busy={!ready}
      aria-label={t('common.enteringWorkspaceNow')}
    >
      {}
      <div className="absolute inset-0 flex flex-col items-center justify-center gap-4">
        <svg viewBox="0 0 100 100" width={56} height={56} className="sb-pi" aria-hidden>
          <PiGlyph stroke="var(--color-ink)" strokeWidth={12} />
        </svg>
        <div className="bg-line h-1 w-56 overflow-hidden rounded-full">
          <div className="bg-accent h-full rounded-full transition-[width] duration-300 ease-out" style={{ width: `${pct}%` }} />
        </div>
        <div className="flex items-baseline gap-2">
          <span className="text-ink-2 text-[12px]">{status}</span>
          <span className="text-ink-4 font-mono text-[11px] tabular-nums">{pct}%</span>
        </div>
      </div>
    </div>
  );
}
