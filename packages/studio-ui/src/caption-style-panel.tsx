'use client';

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { Bold, Check, ChevronDown } from 'lucide-react';
import { BASE_CAPTION_FONT_PX,  getCaptionPreset, isDisplayTextFontId, type CaptionStyle, type DisplayTextFontId } from '@pireel/studio-engine/composition';
import { FontPicker } from './font-picker';
import { CaptionPresetCard, type CaptionStyleCtl } from './captions-panel';
import { t } from './i18n';
import { CaptionMotionSample } from './caption-stage-sample';
import { CAPTION_ART_PRESETS, CAPTION_STYLE_PRESETS, SUB_CAPTION_PRESET_IDS, type CaptionPreset } from '@pireel/studio-engine/caption-presets';
import { CAPTION_ANIMATIONS, captionAnimationId, animatedCaptionPreset } from '@pireel/studio-engine/caption-animations';
import { CaptionTemplateSection } from './caption-template-panel';

export type CaptionSection = 'script' | 'appearance' | 'animation' | 'sub';

export function CaptionStylePanel({ styleCtl, active, generating, onPickPreset, translationControls, showTranslation = true, script, section: chosen, onSection }: {
  styleCtl: CaptionStyleCtl;
  active: boolean;
  generating: boolean;
  onPickPreset: (preset: string, patch?: Partial<CaptionStyle>) => void;
  translationControls?: ReactNode;
  showTranslation?: boolean;
  script?: ReactNode;
  section?: CaptionSection;
  onSection?: (section: CaptionSection) => void;
}) {
  const [own, setOwn] = useState<CaptionSection>(script ? 'script' : 'appearance');
  const main = styleCtl.main;
  const templated = !!main.template;
  const picked = chosen ?? own;
  const section = templated && picked === 'animation' ? 'appearance' : picked;
  const setSection = (next: CaptionSection) => {
    setOwn(next);
    onSection?.(next);
  };
  const animation = captionAnimationId(main);
  const motionSampleText = [t('captions.samplePre'), t('captions.sampleWord'), t('captions.samplePost')].join('|');
  const reset = { color: undefined, bg: undefined, font: undefined, bold: undefined };
  const pickMain = (preset: string) => onPickPreset(preset, { animation, ...reset, template: undefined, templateProps: undefined });
  const pickSub = (preset: string) => styleCtl.onSubPatch({ preset, ...reset });
  const tabs = ([
    ['script', 'captions.scriptTab'],
    ['appearance', 'captions.appearanceTab'],
    ['animation', 'captions.animationTab'],
    ['sub', 'captions.subLine'],
  ] as const).filter(([part]) => (part === 'script' ? !!script : part === 'animation' ? !templated : showTranslation || part !== 'sub'));
  return <div data-cap-keep className="flex min-h-0 flex-1 flex-col">
    <div className="shrink-0 px-3 pt-3">
      <div className="border-line flex gap-4 overflow-x-auto border-b [scrollbar-width:none]" data-caption-sections>
        {tabs.map(([part, label]) => <button key={part} type="button" aria-pressed={section === part} data-caption-section={part} onClick={() => setSection(part)}
          className={`-mb-px shrink-0 whitespace-nowrap border-b-2 pb-2 text-[12px] ${section === part ? 'border-ink text-ink font-medium' : 'text-ink-4 border-transparent hover:text-ink'}`}>
          {t(label)}
        </button>)}
      </div>
    </div>
    {script ? <div className={section === 'script' ? 'flex min-h-0 flex-1 flex-col' : 'hidden'} data-caption-script>{script}</div> : null}
    <div className={section === 'script' ? 'hidden' : 'min-h-0 flex-1 overflow-auto p-3'}>
    <fieldset disabled={generating} className="min-w-0 space-y-3 disabled:opacity-60">
      {section === 'appearance' && <div data-caption-appearance className="space-y-3">
        <CaptionTemplateSection template={main.template} stored={main.templateProps}
          onApply={(template, templateProps) => onPickPreset(main.preset, { template, templateProps })}
          onProps={(templateProps) => styleCtl.onTemplateProps?.(templateProps)} />
        {!templated && <StyleControls key="main" style={main} onPatch={styleCtl.onMainPatch} highlight={animatedCaptionPreset(getCaptionPreset(main.preset), main.animation)} />}
        <PresetGroup title={t('captions.artGroup')} presets={CAPTION_ART_PRESETS} tall current={active && !templated ? main.preset : undefined} onPick={pickMain} />
        <PresetGroup title={t('captions.basicGroup')} presets={CAPTION_STYLE_PRESETS} current={active && !templated ? main.preset : undefined} onPick={pickMain} />
      </div>}
      {section === 'animation' && <div data-caption-animation>
        <div className="grid grid-cols-2 gap-2">
          {CAPTION_ANIMATIONS.map(effect => <button
            key={effect.id} type="button" title={t(effect.name)} aria-pressed={animation === effect.id}
            onClick={() => styleCtl.onMainPatch({ animation: effect.id })}
            className={`relative overflow-hidden rounded-lg text-left transition ${animation === effect.id ? 'ring-accent ring-2' : 'hover:ring-ink-4 hover:ring-1'}`}>
            <div className="flex h-[64px] items-center overflow-hidden bg-[#2b2b2e]" data-motion={effect.id}>
              <CaptionMotionSample id={effect.id} style={{ ...main, animation: effect.id }} text={motionSampleText} />
            </div>
            <div className="text-ink-3 flex items-center justify-between gap-1 px-2 py-1.5 text-[10.5px]">{t(effect.name)}{animation === effect.id && <Check size={11} className="text-accent-ink" />}</div>
          </button>)}
        </div>
      </div>}
      {section === 'sub' && <div data-caption-sub className="space-y-3">
        {translationControls}
        {styleCtl.bilingualOn ? <>
          <StyleControls key="sub" style={styleCtl.sub} onPatch={styleCtl.onSubPatch} />
          <PresetGroup title={t('captions.subPresets')} presets={SUB_PRESETS} current={styleCtl.sub.preset} onPick={pickSub} />
        </> : !translationControls && <p className="text-ink-4 py-6 text-center text-[12px] leading-relaxed">{t('captions.subEmpty')}</p>}
      </div>}
    </fieldset>
    {generating && <p role="status" className="text-ink-4 mt-3 text-[12px]">{t('captions.generatingCaptions')}</p>}
    </div>
  </div>;
}

const SUB_PRESETS = SUB_CAPTION_PRESET_IDS.map((id) => getCaptionPreset(id));

function PresetGroup({ title, presets, current, tall, onPick }: {
  title: string;
  presets: readonly CaptionPreset[];
  current: string | undefined;
  tall?: boolean;
  onPick: (id: string) => void;
}) {
  return <section>
    <h3 className="text-ink-3 mb-2 text-[11px] font-medium">{title}</h3>
    <div className="grid grid-cols-2 gap-2" data-caption-preset-gallery>
      {presets.map(preset => <CaptionPresetCard key={preset.id} preset={preset} tall={tall} active={current === preset.id} onPick={onPick} />)}
    </div>
  </section>;
}

const TEXT_SWATCHES = ['#FFFFFF', '#101114', '#FFD24D', '#FF4D4D', '#3F6DF6', '#7CF29C'];
const HIGHLIGHT_SWATCHES = ['#FFE34F', '#5AFFB6', '#FF4D6D', '#72D7FF', '#C9A6FF'];
const BG_SWATCHES = ['#101114', '#FFFFFF', '#FF2E4D', '#FFD24D', '#3F6DF6'];

type StylePatch = { scale?: number; emphasis?: string | undefined; color?: string | undefined; bg?: string | null | undefined; bold?: boolean | undefined; font?: string | undefined };

function StyleControls({ style, onPatch, highlight }: { style: CaptionStyle; onPatch: (patch: StylePatch) => void; highlight?: CaptionPreset }) {
  const [pop, setPop] = useState<null | 'size'>(null);
  const fontId: DisplayTextFontId = isDisplayTextFontId(style.font) ? style.font : 'preset';
  const rootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!pop) return;
    const onDoc = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setPop(null);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [pop]);
  const preset = getCaptionPreset(style.preset);
  const fs = Math.max(9, Math.round(BASE_CAPTION_FONT_PX * style.scale));
  const effColor = style.color ?? preset.text;
  const effBg = style.bg === null ? null : (style.bg ?? preset.bg ?? null);
  const effBold = style.bold === true;
  const sizeOpts = [16, 20, 24, 28, 32, 36, 40, 44, 48, 56, 64, 72, 80, 96].filter((px) => {
    const k = px / BASE_CAPTION_FONT_PX;
    return k >= 0.4 && k <= 4;
  });
  const label = 'text-ink-3 w-12 shrink-0 text-[11px]';
  return (
    <div ref={rootRef} className="bg-panel-2/40 relative space-y-2.5 rounded-lg p-2.5">
      <div className="flex items-center gap-2">
        <span className={label}>{t('captions.fontFamily')}</span>
        <div className="min-w-0 flex-1">
          <FontPicker
            value={fontId}
            onChoose={(font) => onPatch({ font: font === 'preset' ? undefined : font })}
          />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <span className={label}>{t('captions.fontSize')}</span>
        <div className="relative">
          <button
            type="button"
            title={t('captions.fontSize')}
            onClick={() => setPop(pop === 'size' ? null : 'size')}
            className={`hover:border-accent flex h-7 w-16 items-center justify-between rounded-md border px-2 ${pop === 'size' ? 'border-accent' : 'border-line'}`}
          >
            <span className="text-ink-2 font-mono text-[11px] tabular-nums">{fs}</span>
            <ChevronDown size={11} className="text-ink-4" />
          </button>
          {pop === 'size' && (
            <div className="border-popup-line bg-panel absolute left-0 top-full z-30 mt-1 max-h-56 w-20 overflow-auto rounded-lg border p-1 shadow-xl">
              {sizeOpts.map((px) => (
                <button
                  key={px}
                  type="button"
                  onClick={() => { setPop(null); onPatch({ scale: Math.round((px / BASE_CAPTION_FONT_PX) * 100) / 100 }); }}
                  className={`flex w-full items-center justify-center gap-1 rounded px-2 py-1 font-mono text-[11px] tabular-nums ${px === fs ? 'text-ink bg-panel-2/35' : 'text-ink-3 hover:bg-panel-2/20'}`}
                >
                  {px} {px === fs && <Check size={10} className="text-accent-ink" />}
                </button>
              ))}
            </div>
          )}
        </div>
        <button
          type="button"
          title={t('captions.bold')}
          aria-pressed={effBold}
          onClick={() => onPatch({ bold: !effBold })}
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-md border ${effBold ? 'border-accent text-ink bg-panel-2/60' : 'border-line text-ink-3 hover:border-accent'}`}
        >
          <Bold size={12} strokeWidth={2.6} />
        </button>
      </div>
      <div className="flex items-center gap-2">
        <span className={label}>{t('captions.textColor')}</span>
        <SwatchRow swatches={TEXT_SWATCHES} value={style.color} current={effColor} onPick={(c) => onPatch({ color: c })} />
      </div>
      {highlight && (() => {
        const own = highlight.emphasis ?? highlight.decoColor ?? '#ffe34f';
        return <div className="flex items-center gap-2">
          <span className={label}>{t('captions.highlightRow')}</span>
          <SwatchRow swatches={HIGHLIGHT_SWATCHES} value={style.emphasis} current={style.emphasis ?? own}
            auto={{ color: own, active: style.emphasis == null, onPick: () => onPatch({ emphasis: undefined }) }}
            onPick={(c) => onPatch({ emphasis: c })} />
        </div>;
      })()}
      <div className="flex items-center gap-2">
        <span className={label}>{t('captions.plate')}</span>
        <SwatchRow swatches={BG_SWATCHES} value={style.bg === null ? undefined : style.bg} current={effBg ?? '#000000'}
          none={{ active: style.bg === null, onPick: () => onPatch({ bg: null }) }} onPick={(c) => onPatch({ bg: c })} />
      </div>
    </div>
  );
}

const NO_COLOR_CHECKER: CSSProperties = {
  backgroundColor: '#ffffff',
  backgroundImage:
    'linear-gradient(45deg,#d7dbe0 25%,transparent 25%,transparent 75%,#d7dbe0 75%),linear-gradient(45deg,#d7dbe0 25%,transparent 25%,transparent 75%,#d7dbe0 75%)',
  backgroundSize: '8px 8px',
  backgroundPosition: '0 0,4px 4px',
};

function SwatchRow({ swatches, value, current, none, auto, onPick }: {
  swatches: string[];
  value?: string | undefined;
  current: string;
  none?: { active: boolean; onPick: () => void };
  auto?: { color: string; active: boolean; onPick: () => void };
  onPick: (color: string) => void;
}) {
  const cell = 'h-5 w-5 shrink-0 rounded border';
  return (
    <div className="flex min-w-0 flex-1 flex-nowrap items-center gap-1">
      {auto && (
        <button type="button" title={t('captions.highlightFollow')} aria-pressed={auto.active} onClick={auto.onPick}
          className={`${cell} text-[9px] font-bold leading-none ${auto.active ? 'border-accent ring-accent/40 ring-1' : 'border-line hover:border-accent'}`}
          style={{ background: auto.color, color: '#111' }}>A</button>
      )}
      {none && (
        <button type="button" title={t('captions.noPlate')} aria-pressed={none.active} onClick={none.onPick}
          className={`${cell} ${none.active ? 'border-accent ring-accent/40 ring-1' : 'border-line hover:border-accent'}`} style={NO_COLOR_CHECKER} />
      )}
      {swatches.map((c) => (
        <button
          key={c}
          type="button"
          title={c}
          aria-pressed={value?.toLowerCase() === c.toLowerCase()}
          onClick={() => onPick(c)}
          className={`${cell} ${value?.toLowerCase() === c.toLowerCase() ? 'border-accent ring-accent/40 ring-1' : 'border-line hover:border-accent'}`}
          style={{ background: c }}
        />
      ))}
      <label title={t('captions.customColor')} className={`${cell} border-line hover:border-accent relative cursor-pointer overflow-hidden`}>
        <span className="absolute inset-0" style={{ background: 'conic-gradient(#f66,#fd4,#6f6,#4df,#66f,#f6f,#f66)' }} />
        <input
          type="color"
          value={/^#[0-9a-f]{6}$/i.test(value ?? current) ? (value ?? current) : '#ffffff'}
          onChange={(e) => onPick(e.target.value)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        />
      </label>
    </div>
  );
}
