'use client';


import { memo, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Crown, Loader2, Squircle } from 'lucide-react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@pireel/ui/tooltip';
import type { Block } from '@pireel/studio-engine/composition';
import { t } from './i18n';
import { usePlayheadT } from './playhead';
import { mediaDownloads } from './media-downloads';

export function CardShapeControls({ block, onRadius }: { block: Block; onRadius: (v: number) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);
  const radius = Math.round(block.radius ?? 0);
  return (
    <span ref={ref} className="relative inline-flex">
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-label={t('workbench.cornerRadius')}
            className={`rounded p-1 ${open ? 'text-ink bg-panel-2/35' : 'text-ink-3 hover:text-ink'}`}
          >
            <Squircle size={13} />
          </button>
        </TooltipTrigger>
        <TooltipContent>{t('workbench.cornerRadius')}</TooltipContent>
      </Tooltip>
      {open && (
        <div className="border-popup-line bg-panel absolute left-1/2 top-full z-50 mt-1.5 flex -translate-x-1/2 items-center gap-1.5 rounded-lg border px-2.5 py-2 shadow-xl">
          <span className="text-ink-4 w-8 shrink-0 text-[10px]">{t('workbench.cornerRadius')}</span>
          <input type="range" min={0} max={120} step={2} value={radius} onChange={(e) => onRadius(Number(e.target.value))} className="zoom-range w-32" aria-label={t('workbench.cornerRadius')} />
          <span className="text-ink-3 w-9 shrink-0 text-right font-mono text-[10px] tabular-nums">{radius}px</span>
        </div>
      )}
    </span>
  );
}

export function SourceDownloadNotice({ sigs }: { sigs: ReadonlySet<string> }) {
  const percent = useSyncExternalStore(mediaDownloads.subscribe, () => {
    if (sigs.size !== 1) return -1;
    const [sig] = sigs;
    const fraction = mediaDownloads.get(sig!)?.fraction;
    return fraction != null ? Math.round(fraction * 100) : -1;
  }, () => -1);
  if (!sigs.size) return null;
  return (
    <div className="pointer-events-none absolute left-1/2 top-1/2 z-[60] flex -translate-x-1/2 -translate-y-1/2 items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-[12px] text-white">
      <Loader2 size={13} className="animate-spin" />
      {percent >= 0 ? t('workbench.srcDownloadingPct', { pct: percent }) : t('workbench.srcLoading')}
    </div>
  );
}

export function FitWidthIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M1.5 2.5 V11.5" />
      <path d="M12.5 2.5 V11.5" />
      <path d="M4 7 H10" />
      <path d="M5.8 5.2 L4 7 L5.8 8.8" />
      <path d="M8.2 5.2 L10 7 L8.2 8.8" />
    </svg>
  );
}

export function AtPlayhead({ children }: { children: (seconds: number) => ReactNode }) {
  return <>{children(usePlayheadT())}</>;
}

export const TrimButtons = memo(function TrimButtons({ left, right, onTrim, leftLabel, rightLabel }: {
  left: boolean;
  right: boolean;
  onTrim: (side: 'left' | 'right') => void;
  leftLabel: string;
  rightLabel: string;
}) {
  return (
    <>
      {(['left', 'right'] as const).map((side) => (
        <Tooltip key={side}>
          <TooltipTrigger asChild>
            <button
              type="button"
              onClick={() => onTrim(side)}
              disabled={side === 'left' ? !left : !right}
              aria-label={side === 'left' ? leftLabel : rightLabel}
              className="hover:text-ink hover:bg-panel-2 rounded p-1 disabled:opacity-40"
            >
              <BracketCutIcon dashed={side} />
            </button>
          </TooltipTrigger>
          <TooltipContent>{side === 'left' ? leftLabel : rightLabel}</TooltipContent>
        </Tooltip>
      ))}
    </>
  );
});

export function TimeReadout({ duration }: { duration: number }) {
  const t = usePlayheadT();
  return (
    <span className="text-ink-3 shrink-0 font-mono text-[11px] tabular-nums">
      {t.toFixed(1)} / {duration.toFixed(1)}s
    </span>
  );
}

export function ExportOptRow<T extends string | number>({
  label,
  value,
  options,
  onPick,
  locked,
  onLocked,
}: {
  label: string;
  value: T;
  options: [T, string][];
  onPick: (v: T) => void;
  locked?: (v: T) => boolean;
  onLocked?: (v: T, text: string) => void;
}) {
  return (
    <div className="flex items-start gap-2">
      <span className="text-ink-3 w-12 shrink-0 text-[12px]">{label}</span>
      <div className="flex min-w-0 flex-1 flex-wrap gap-1.5">
        {options.map(([v, text]) => {
          const closed = !!locked?.(v);
          return (
            <button
              key={String(v)}
              type="button"
              onClick={() => (closed ? onLocked?.(v, text) : onPick(v))}
              className={`inline-flex items-center gap-1 rounded-md border px-2.5 py-1 text-[12px] ${v === value ? 'border-accent bg-accent/10 text-accent-ink' : 'border-line text-ink-3 hover:text-ink'}`}
            >
              {text}
              {closed && <Crown size={11} className="text-amber-500" aria-label={t('workbench.membershipFeature')} />}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function BracketCutIcon({ dashed }: { dashed?: 'left' | 'right' }) {
  const half = (outer: number, bar: number, isDashed: boolean) =>
    isDashed ? (
      <g strokeDasharray="1.8 1.8">
        <path d={`M${outer} 2.5 H${bar}`} />
        <path d={`M${bar} 2.5 V11.5`} />
        <path d={`M${outer} 11.5 H${bar}`} />
      </g>
    ) : (
      <path d={`M${outer} 2.5 H${bar} V11.5 H${outer}`} />
    );
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      {half(2.5, 5.5, dashed === 'left')}
      {half(11.5, 8.5, dashed === 'right')}
    </svg>
  );
}
