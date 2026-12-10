'use client';

import { useEffect, useState } from 'react';
import { normalizeColor } from '@pireel/studio-engine/color-grade';
import type { ShotFilter } from '@pireel/studio-engine/composition';
import { PORTRAIT_KEYS, type PortraitKey, type PortraitLook } from '@pireel/studio-engine/portrait';
import { t } from './i18n';

const NAMES: Record<PortraitKey, string> = { blur: 'panels.portrait.blur', smooth: 'panels.portrait.smooth', blemish: 'panels.portrait.blemish' };

export function PortraitPanel({ color, onCommit, onPreview }: {
  color: ShotFilter | undefined;
  onCommit: (next: ShotFilter | null) => void;
  onPreview: (next: ShotFilter) => void;
}) {
  const [drag, setDrag] = useState<PortraitLook | null>(null);
  useEffect(() => setDrag(null), [color]);
  const look = drag ?? color?.portrait ?? {};
  const withLook = (next: PortraitLook): ShotFilter => {
    const { portrait: _old, ...grade } = color ?? {};
    return { ...grade, portrait: next };
  };
  const commit = (next: PortraitLook | null = drag) => {
    if (next) onCommit(normalizeColor(withLook(next)));
    setDrag(null);
  };
  return (
    <section className="flex flex-col gap-1.5">
      <div className="text-ink font-medium">{t('panels.portrait.title')}</div>
      {PORTRAIT_KEYS.map((key) => {
        const current = look[key] ?? 0;
        return (
          <div key={key} className="flex items-center gap-2">
            <span className="text-ink-3 w-12 shrink-0 truncate">{t(NAMES[key])}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={current}
              onChange={(e) => {
                const next = { ...look, [key]: Number(e.target.value) };
                setDrag(next);
                onPreview(withLook(next));
              }}
              onDoubleClick={() => commit({ ...look, [key]: 0 })}
              onPointerUp={() => commit()}
              onKeyUp={() => commit()}
              onBlur={() => commit()}
              className="zoom-range w-full"
              aria-label={t(NAMES[key])}
            />
            <span className="text-ink-4 w-10 shrink-0 text-right tabular-nums">{Math.round(current * 100)}</span>
          </div>
        );
      })}
    </section>
  );
}
