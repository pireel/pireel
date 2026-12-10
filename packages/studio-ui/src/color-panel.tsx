'use client';

import { useEffect, useRef, useState } from 'react';
import { SimpleSelect } from '@pireel/ui/simple-select';
import { gradeIsNeutral, normalizeColor } from '@pireel/studio-engine/color-grade';
import { BUILTIN_LUTS, builtinRef } from '@pireel/studio-engine/color-luts';
import type { ColorTriple, ShotFilter } from '@pireel/studio-engine/composition';
import type { EditorLut } from '@pireel/studio-engine/editor-document/types';
import { t } from './i18n';

type Scalar = 'exposure' | 'temperature' | 'tint' | 'brightness' | 'contrast' | 'saturate';
type Master = 'lift' | 'gamma' | 'gain';

interface SliderSpec { name: string; min: number; max: number; step: number; neutral: number; shown: (v: number) => string }
const pct = (v: number) => String(Math.round(v * 100));
const signed = (digits: number) => (v: number) => `${v > 0 ? '+' : ''}${v.toFixed(digits)}`;

const SCALARS: Array<{ key: Scalar } & SliderSpec> = [
  { key: 'exposure', name: 'panels.color.exposure', min: -2, max: 2, step: 0.05, neutral: 0, shown: signed(2) },
  { key: 'contrast', name: 'panels.contrast', min: 0.5, max: 1.5, step: 0.01, neutral: 1, shown: pct },
  { key: 'saturate', name: 'panels.saturation', min: 0, max: 2, step: 0.01, neutral: 1, shown: pct },
  { key: 'brightness', name: 'panels.brightness', min: 0.5, max: 1.5, step: 0.01, neutral: 1, shown: pct },
  { key: 'temperature', name: 'panels.color.temperature', min: -100, max: 100, step: 1, neutral: 0, shown: signed(0) },
  { key: 'tint', name: 'panels.color.tint', min: -100, max: 100, step: 1, neutral: 0, shown: signed(0) },
];
const MASTERS: Array<{ key: Master } & SliderSpec> = [
  { key: 'lift', name: 'panels.color.lift', min: -0.2, max: 0.2, step: 0.005, neutral: 0, shown: signed(3) },
  { key: 'gamma', name: 'panels.color.gamma', min: 0.5, max: 2, step: 0.01, neutral: 1, shown: (v) => v.toFixed(2) },
  { key: 'gain', name: 'panels.color.gain', min: 0.5, max: 1.5, step: 0.01, neutral: 1, shown: pct },
];

const NONE = 'none';
const lookKey = (id: string) => id.replace(/^look-/, '').replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());
const cameraOptions = (luts: readonly EditorLut[]) => [
  { value: NONE, label: t('panels.color.none') },
  ...BUILTIN_LUTS.filter((lut) => lut.kind === 'camera').map((lut) => ({ value: builtinRef(lut.id), label: lut.name ?? lut.id })),
  ...luts.map((lut) => ({ value: `lut:${lut.id}`, label: lut.label })),
];
const lookOptions = (luts: readonly EditorLut[]) => [
  { value: NONE, label: t('panels.color.none') },
  ...BUILTIN_LUTS.filter((lut) => lut.kind === 'look').map((lut) => ({ value: builtinRef(lut.id), label: t(`panels.color.looks.${lookKey(lut.id)}`) })),
  ...luts.map((lut) => ({ value: `lut:${lut.id}`, label: lut.label })),
];

const masterOf = (value: ColorTriple | undefined, neutral: number) => (value ? (value[0] + value[1] + value[2]) / 3 : neutral);

export function ColorPanel({ color, luts, onCommit, onPreview, onAddLut }: {
  color: ShotFilter | undefined;
  luts: readonly EditorLut[];
  onCommit: (next: ShotFilter | null) => void;
  onPreview: (next: ShotFilter) => void;
  onAddLut?: (file: File) => Promise<string | null>;
}) {
  const [drag, setDrag] = useState<ShotFilter | null>(null);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => setDrag(null), [color]);
  const value = drag ?? color ?? {};
  const neutral = gradeIsNeutral(value);
  const set = (next: ShotFilter) => {
    setDrag(next);
    onPreview(next);
  };
  const commit = () => {
    if (drag) onCommit(normalizeColor(drag));
    setDrag(null);
  };
  const choose = (key: 'input' | 'lut', ref: string) => {
    const { [key]: _drop, ...rest } = value;
    onCommit(normalizeColor(ref === NONE ? rest : { ...rest, [key]: ref }));
  };
  const slider = (spec: SliderSpec, current: number, apply: (v: number) => ShotFilter) => (
    <div key={spec.name} className="flex items-center gap-2">
      <span className="text-ink-3 w-12 shrink-0 truncate">{t(spec.name)}</span>
      <input
        type="range"
        min={spec.min}
        max={spec.max}
        step={spec.step}
        value={current}
        onChange={(e) => set(apply(Number(e.target.value)))}
        onDoubleClick={() => onCommit(normalizeColor(apply(spec.neutral)))}
        onPointerUp={commit}
        onKeyUp={commit}
        onBlur={commit}
        className="zoom-range w-full"
        aria-label={t(spec.name)}
      />
      <span className="text-ink-4 w-10 shrink-0 text-right tabular-nums">{spec.shown(current)}</span>
    </div>
  );
  return (
    <section className="flex flex-col gap-1.5">
      <div className="text-ink flex items-center justify-between font-medium">
        <span>{t('panels.filters')}</span>
        {!neutral && (
          <button type="button" className="text-ink-4 hover:text-ink text-[10.5px]" onClick={() => { setDrag(null); onCommit(normalizeColor({ portrait: value.portrait, effects: value.effects })); }}>
            {t('panels.reset')}
          </button>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className="text-ink-3 w-12 shrink-0 truncate">{t('panels.color.camera')}</span>
        <SimpleSelect value={value.input ?? NONE} options={cameraOptions(luts)} ariaLabel={t('panels.color.camera')} onValueChange={(ref) => choose('input', ref)} className="w-full py-1 text-[11.5px]" />
      </div>
      <div className="flex items-center gap-2">
        <span className="text-ink-3 w-12 shrink-0 truncate">{t('panels.color.look')}</span>
        <SimpleSelect value={value.lut ?? NONE} options={lookOptions(luts)} ariaLabel={t('panels.color.look')} onValueChange={(ref) => choose('lut', ref)} className="w-full py-1 text-[11.5px]" />
      </div>
      {value.lut && slider({ name: 'panels.color.strength', min: 0, max: 1, step: 0.01, neutral: 1, shown: pct }, value.lutMix ?? 1, (v) => ({ ...value, lutMix: v }))}
      {onAddLut && (
        <>
          <button type="button" className="text-ink-4 hover:text-ink self-start text-[10.5px]" onClick={() => file.current?.click()}>
            {t('panels.color.addLut')}
          </button>
          <input
            ref={file}
            type="file"
            accept=".cube"
            className="hidden"
            onChange={(e) => {
              const picked = e.target.files?.[0];
              e.target.value = '';
              if (!picked) return;
              void onAddLut(picked).then((ref) => { if (ref) choose('lut', ref); });
            }}
          />
        </>
      )}
      {SCALARS.map((spec) => slider(spec, value[spec.key] ?? spec.neutral, (v) => ({ ...value, [spec.key]: v })))}
      {MASTERS.map((spec) => slider(spec, masterOf(value[spec.key], spec.neutral), (v) => ({ ...value, [spec.key]: [v, v, v] as ColorTriple })))}
    </section>
  );
}
