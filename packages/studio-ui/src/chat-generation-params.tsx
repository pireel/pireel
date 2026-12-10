'use client';
import { nearestVideoDuration, videoDurations, videoModelSpec, videoResolutionName } from '@pireel/studio-engine/video-generation-settings';

import { pickImageModel, normalizeImageSettings, imageSizeChoices, imageSizeGroupsFor, imageSupportsTransparency, imageAnimationFor, qualityConfigFor, type ImageSettings } from '@pireel/studio-engine/image-generation-settings';
import { SceneSwitch } from '@pireel/studio-ui/scene-form-controls';

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, Lightbulb, Search } from 'lucide-react';
import { cn } from '@pireel/ui/cn';
import { dreaminaModelOf, type DreaminaModel } from '@pireel/studio-engine/dreamina';
import { defaultPireelSoundModel, isPireelSoundModel, localSpeechModelOf, SPEECH_TEXT_MAX, speechModelFamily, type SoundKind, type SpeechFamily } from '@pireel/studio-engine/agent-generation-models';
import { useDreamina, useDreaminaVoices } from '@pireel/studio-ui/dreamina-store';
import { useVoiceLibrary } from '@pireel/studio-ui/voice-library';
import { LocalVoicePanel, PireelVoicePanel, VoiceRow } from '@pireel/studio-ui/chat-generation-voices';
import { useLocalVoices } from '@pireel/studio-ui/local-speech-store';
import type { StudioElementRef } from '@pireel/studio-ui/chat-local-asset-mention';
import { Input } from '@pireel/ui/input';
import { useQuote } from '@pireel/studio-ui/use-quote';
import { imageThumb } from '@pireel/ui/image-url';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@pireel/ui/dialog';
import { studioLocale, t } from '@pireel/studio-ui/i18n';
import { generationRequest, type GenerationModel } from '@pireel/studio-ui/generation-settings';
import { generationTemplates, IMAGE_COUNT_OPTIONS, MUSIC_DURATION_OPTIONS, type GenerationIntent, type GenerationParams, type GenerationReferences } from '@pireel/studio-ui/chat-generation-intent';

const TOOL_BUTTON = 'text-ink-3 hover:bg-line hover:text-ink inline-flex h-7 w-7 items-center justify-center rounded-md disabled:pointer-events-none disabled:opacity-30';
const GENERATION_CHIP = 'text-ink-3 hover:bg-line hover:text-ink inline-flex h-7 shrink-0 items-center gap-0.5 whitespace-nowrap rounded-md px-1 text-[11px] disabled:pointer-events-none disabled:opacity-40';

function PopButton({ icon, label, title, active, disabled, chevron, attrs, panelClassName, children }: {
  icon?: ReactNode; label?: ReactNode; title: string; active?: boolean; disabled?: boolean; chevron?: boolean; attrs?: Record<string, string>; panelClassName?: string; children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<{ left: number; bottom: number } | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const place = () => {
      const rect = triggerRef.current?.getBoundingClientRect();
      if (rect) setAnchor({ left: Math.max(8, Math.min(rect.left, window.innerWidth - 328)), bottom: window.innerHeight - rect.top + 6 });
    };
    place();
    const ownsMenu = (element: Element | null) => {
      const owner = element?.closest('[data-scene-select-owner]')?.getAttribute('data-scene-select-owner');
      return !!owner && Array.from(panelRef.current?.querySelectorAll('[data-scene-select-scope]') ?? []).some((scope) => scope.getAttribute('data-scene-select-scope') === owner);
    };
    const onDoc = (event: MouseEvent) => {
      const target = event.target as HTMLElement;
      if (!ownsMenu(target) && !triggerRef.current?.contains(target) && !panelRef.current?.contains(target)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !Array.from(document.querySelectorAll('[data-scene-select-owner]')).some(ownsMenu)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);
  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        title={title}
        aria-label={title}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((value) => !value)}
        {...attrs}
        className={chevron
          ? cn(GENERATION_CHIP, open && 'bg-panel-2 text-ink')
          : `${label ? 'text-ink-3 hover:bg-line hover:text-ink inline-flex h-7 min-w-0 items-center gap-1 rounded-md px-1.5 text-[11px] disabled:opacity-40' : TOOL_BUTTON} ${active || open ? 'bg-accent/15 text-accent-ink hover:bg-accent/25' : ''}`}
      >
        {icon}
        {label ? <span className={chevron ? 'tabular-nums' : 'max-w-28 truncate tabular-nums'}>{label}</span> : null}
        {chevron ? <ChevronDown className={cn('h-3 w-3 shrink-0 transition-transform', open && 'rotate-180')} /> : null}
      </button>
      {open && anchor && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={panelRef}
              data-floating-layer
              style={{ position: 'fixed', left: anchor.left, bottom: anchor.bottom }}
              className={cn('border-popup-line bg-panel z-[130] rounded-lg border shadow-lg', panelClassName ?? 'min-w-[260px] max-w-[min(420px,calc(100vw-16px))] p-2')}
            >
              {typeof children === 'function' ? children(() => setOpen(false)) : children}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}

export interface MakerChoices {
  modes: readonly string[];
  ratios: readonly string[];
  durations: readonly number[];
  resolutions: readonly string[];
}

const MAX_LENGTHS = 12;
const SPREAD_LENGTHS = 8;
const PREFERRED_LENGTH = 5;

export function dreaminaLengths(durations: DreaminaModel['durations']): number[] {
  if (!durations || !(durations.max >= durations.min)) return [];
  const { min, max } = durations;
  const step = durations.step && durations.step > 0 ? durations.step : 1;
  const all = Math.floor((max - min) / step) + 1;
  if (all <= MAX_LENGTHS) return Array.from({ length: all }, (_, k) => min + k * step);
  const steps = Math.floor((max - min) / step);
  const spread = Array.from({ length: SPREAD_LENGTHS }, (_, k) => k === SPREAD_LENGTHS - 1 ? max : Math.round(min + Math.round((k * steps) / (SPREAD_LENGTHS - 1)) * step));
  return [...new Set(spread)].sort((a, b) => a - b);
}

export const dreaminaChoices = (model: DreaminaModel): MakerChoices => ({ modes: model.modes, ratios: model.ratios, durations: dreaminaLengths(model.durations), resolutions: model.resolutions });

export function useMakerChoices(intent: 'image' | 'video' | null, maker: string | undefined): MakerChoices | null {
  const modelId = dreaminaModelOf(maker);
  const kind = modelId && intent ? intent : null;
  const dreamina = useDreamina(kind);
  const model = kind ? dreamina.models(kind)?.find((item) => item.id === modelId) : undefined;
  return useMemo(() => (model ? dreaminaChoices(model) : null), [model]);
}

export function fitGenerationParams(intent: GenerationIntent, params: GenerationParams, choices: MakerChoices): GenerationParams {
  const video = intent === 'video';
  const ratio = choices.ratios.length ? (choices.ratios.includes(params.ratio ?? '') ? params.ratio : choices.ratios[0]) : undefined;
  const durationSec = video && choices.durations.length
    ? (params.durationSec !== undefined && choices.durations.includes(params.durationSec) ? params.durationSec : choices.durations.find((n) => n >= PREFERRED_LENGTH) ?? choices.durations[0])
    : undefined;
  const resolution = choices.resolutions.length
    ? (choices.resolutions.includes(params.resolution ?? '') ? params.resolution : (video ? undefined : choices.resolutions.find((item) => item.toLowerCase() === '2k')) ?? choices.resolutions[0])
    : undefined;
  return {
    ...(ratio ? { ratio: ratio as GenerationParams['ratio'] } : {}),
    ...(durationSec !== undefined ? { durationSec } : {}),
    ...(resolution ? { resolution } : {}),
  };
}

const RATIO = /^\s*(\d+(?:\.\d+)?)\s*:\s*(\d+(?:\.\d+)?)\s*$/;

export function resolutionLabel(value: string): string {
  return /^\d+(?:\.\d+)?[pk]$/i.test(value) ? value.toUpperCase() : value;
}

export function pixelSize(ratio: string | undefined, resolution: string | undefined): string | undefined {
  const shape = RATIO.exec(ratio ?? '');
  const k = /^\s*(\d+(?:\.\d+)?)\s*k\s*$/i.exec(resolution ?? '');
  const p = /^\s*(\d+)\s*p\s*$/i.exec(resolution ?? '');
  const edge = k ? Number(k[1]) * 1024 : p ? Number(p[1]) : Number.NaN;
  if (!shape || !Number.isFinite(edge)) return undefined;
  const width = Number(shape[1]);
  const height = Number(shape[2]);
  if (!(width > 0 && height > 0)) return undefined;
  return width >= height ? `${Math.round(edge)}x${Math.round((edge * height) / width)}` : `${Math.round((edge * width) / height)}x${Math.round(edge)}`;
}

export interface GenerationChoice { value: string; label: string; title?: string }
export interface GenerationChoiceSet { options: GenerationChoice[]; value: string | undefined; pick(value: string): void }
export interface GenerationSwitch { id: 'transparent' | 'gif' | 'sound'; label: string; checked: boolean; set(on: boolean): void }

export interface PicturedSettings {
  intent: 'image' | 'video';
  ratio: GenerationChoiceSet | null;
  resolution: GenerationChoiceSet | null;
  quality: GenerationChoiceSet | null;
  count: GenerationChoiceSet | null;
  duration: GenerationChoiceSet | null;
  gifFrames: GenerationChoiceSet | null;
  gifSpeed: GenerationChoiceSet | null;
  switches: GenerationSwitch[];
  summary: string;
  line: GenerationParams;
}

const GIF_SPEED_LABELS: Record<number, string> = { 100: 'chatGen.gifSpeedFast', 200: 'chatGen.gifSpeedNormal', 400: 'chatGen.gifSpeedSlow' };
const QUALITY_NAMED = new Set(['low', 'medium', 'high', 'xhigh', 'max']);

const choicesOf = (values: readonly string[], label: (value: string) => string = (value) => value): GenerationChoice[] => values.map((value) => ({ value, label: label(value) }));
const summaryOf = (parts: readonly (string | null | undefined)[]) => parts.filter(Boolean).join(' · ');

export function usePicturedSettings(
  intent: 'image' | 'video' | null,
  params: GenerationParams,
  models: readonly GenerationModel[],
  choices: MakerChoices | null,
  onChange: (next: GenerationParams) => void,
): PicturedSettings | null {
  const fitted = !!choices;
  const imageModel = intent === 'image' ? pickImageModel(models, params.modelId) : '';
  const videoModel = intent === 'video' ? params.modelId ?? models[0]?.id ?? '' : '';
  const image = intent === 'image'
    ? normalizeImageSettings({ modelId: imageModel, size: params.imageSize || params.ratio, quality: params.quality, ...(params.gif ? { animation: { frames: params.gifFrames, frameMs: params.gifFrameMs } } : {}) })
    : null;
  const spec = intent === 'video' ? videoModelSpec(videoModel) : null;
  const modelId = intent === 'image' ? imageModel : videoModel;

  useEffect(() => {
    if (fitted) return;
    if (intent === 'image' && image) {
      const ratio = imageSizeChoices(modelId, !!image.animation).find((choice) => choice.value === image.size)!.aspect as GenerationParams['ratio'];
      if (ratio !== params.ratio || image.quality !== (params.quality ?? '') || image.size !== params.imageSize || modelId !== params.modelId) onChange({ ...params, modelId, ratio, quality: image.quality, imageSize: image.size });
    } else if (intent === 'video' && spec) {
      const resolutions: readonly string[] = spec.resolutions;
      const resolution = resolutions.includes(params.resolution ?? '') ? params.resolution : resolutions.includes('720p') ? '720p' : resolutions[0];
      const duration = nearestVideoDuration(spec, params.durationSec, 5);
      const ratio = params.ratio && (spec.ratios as readonly string[]).includes(params.ratio) ? params.ratio : (spec.ratios.includes('9:16') ? '9:16' : spec.ratios[0]!);
      const generateAudio = spec.sound === 'toggle' ? params.generateAudio ?? false : undefined;
      if (resolution !== params.resolution || duration !== params.durationSec || modelId !== params.modelId || ratio !== params.ratio || generateAudio !== params.generateAudio) onChange({ ...params, ...(modelId ? { modelId } : {}), resolution, durationSec: duration, ratio, generateAudio });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [intent, modelId, fitted]);

  if (!intent) return null;
  const none = { quality: null, count: null, duration: null, gifFrames: null, gifSpeed: null, switches: [] };

  if (choices) {
    const shown = fitGenerationParams(intent, params, choices);
    const size = intent === 'image' ? pixelSize(shown.ratio, shown.resolution) : undefined;
    return {
      ...none,
      intent,
      ratio: choices.ratios.length ? { options: choicesOf(choices.ratios), value: shown.ratio, pick: (ratio) => onChange({ ...params, ratio: ratio as GenerationParams['ratio'] }) } : null,
      resolution: choices.resolutions.length > 1 ? { options: choicesOf(choices.resolutions, resolutionLabel), value: shown.resolution, pick: (resolution) => onChange({ ...params, resolution }) } : null,
      duration: intent === 'video' && choices.durations.length ? { options: choicesOf(choices.durations.map(String), (value) => `${value}s`), value: shown.durationSec === undefined ? undefined : String(shown.durationSec), pick: (value) => onChange({ ...params, durationSec: Number(value) }) } : null,
      summary: summaryOf([shown.ratio, shown.resolution && resolutionLabel(shown.resolution)]),
      line: intent === 'image' ? { ...(shown.ratio ? { ratio: shown.ratio } : {}), ...(size ? { imageSize: size } : {}) } : shown,
    };
  }

  if (intent === 'image' && image) {
    const animated = !!image.animation;
    const sizes = imageSizeChoices(imageModel, animated);
    const selected = sizes.find((choice) => choice.value === image.size)!;
    const update = (patch: Partial<ImageSettings>) => {
      const next = normalizeImageSettings({ ...image, ...patch });
      onChange({ ...params, modelId: next.modelId, imageSize: next.size, quality: next.quality, ratio: imageSizeChoices(next.modelId, !!next.animation).find((choice) => choice.value === next.size)?.aspect as GenerationParams['ratio'] });
    };
    const quality = qualityConfigFor(imageModel, animated);
    const sized = !!imageSizeGroupsFor(imageModel);
    const tiers = sized && !animated ? sizes.filter((choice) => choice.aspect === selected.aspect) : [];
    const tierLabel = (choice: (typeof sizes)[number]) => (tiers.filter((other) => other.tier === choice.tier).length > 1 ? choice.resolution : choice.tier);
    const qualityAsTier = !sized && !animated && !!quality;
    const tierShown = sized ? (animated ? null : selected.tier) : qualityAsTier ? quality!.options.find((option) => option.value === image.quality)?.label : null;
    const animation = imageAnimationFor(imageModel);
    const count = String(params.count ?? 1);
    return {
      ...none,
      intent,
      ratio: { options: choicesOf([...new Set(sizes.map((choice) => choice.aspect))]), value: selected.aspect, pick: (aspect) => update({ size: (sizes.find((choice) => choice.aspect === aspect && choice.tier === selected.tier) ?? sizes.find((choice) => choice.aspect === aspect))!.value }) },
      resolution: tiers.length > 1
        ? { options: tiers.map((choice) => ({ value: choice.value, label: tierLabel(choice), title: `${choice.tier} · ${choice.resolution}` })), value: image.size, pick: (size) => update({ size }) }
        : qualityAsTier && quality!.options.length > 1 ? { options: quality!.options.map((option) => ({ value: option.value, label: option.label })), value: image.quality, pick: (value) => update({ quality: value }) } : null,
      quality: sized && quality && quality.options.length > 1
        ? { options: quality.options.map((option) => ({ value: option.value, label: QUALITY_NAMED.has(option.value) ? t(`ui.quality.${option.value}`) : option.label })), value: image.quality, pick: (value) => update({ quality: value }) }
        : null,
      count: { options: choicesOf(IMAGE_COUNT_OPTIONS.map(String)), value: count, pick: (value) => onChange({ ...params, count: Number(value) }) },
      gifFrames: animation && image.animation ? { options: choicesOf(animation.frames.map(String)), value: String(image.animation.frames), pick: (value) => onChange({ ...params, gifFrames: Number(value) }) } : null,
      gifSpeed: animation && image.animation ? { options: animation.frameMs.map((ms) => ({ value: String(ms), label: t(GIF_SPEED_LABELS[ms] ?? 'chatGen.gifSpeedNormal') })), value: String(image.animation.frameMs), pick: (value) => onChange({ ...params, gifFrameMs: Number(value) }) } : null,
      switches: [
        ...(animation ? [{ id: 'gif' as const, label: t('chatGen.animatedGif'), checked: animated, set: (gif: boolean) => onChange({ ...params, gif }) }] : []),
        ...(imageSupportsTransparency(imageModel) && !animated ? [{ id: 'transparent' as const, label: t('chatGen.transparentBackground'), checked: !!params.transparent, set: (transparent: boolean) => onChange({ ...params, transparent }) }] : []),
      ],
      summary: summaryOf([selected.aspect, tierShown, count]),
      line: { ...params, resolution: undefined },
    };
  }

  const video = spec!;
  const named = (value: string) => resolutionLabel(videoResolutionName(video, value));
  return {
    ...none,
    intent,
    ratio: { options: choicesOf(video.ratios), value: params.ratio, pick: (ratio) => onChange({ ...params, ratio: ratio as GenerationParams['ratio'] }) },
    resolution: video.resolutions.length > 1 ? { options: choicesOf(video.resolutions, named), value: params.resolution, pick: (resolution) => onChange({ ...params, resolution }) } : null,
    duration: { options: choicesOf(videoDurations(video).map(String), (value) => `${value}s`), value: params.durationSec === undefined ? undefined : String(params.durationSec), pick: (value) => onChange({ ...params, durationSec: Number(value) }) },
    switches: video.sound === 'toggle' ? [{ id: 'sound', label: t('chatGen.paramSound'), checked: !!params.generateAudio, set: (generateAudio: boolean) => onChange({ ...params, generateAudio }) }] : [],
    summary: summaryOf([params.ratio, params.resolution && named(params.resolution)]),
    line: params,
  };
}

function Section({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <section data-generation-section={id} aria-label={label}>
      <div className="text-ink-4 mb-1.5 text-[11px]">{label}</div>
      {children}
    </section>
  );
}

function Segmented({ set, label }: { set: GenerationChoiceSet; label: string }) {
  const grid = set.options.length > 6;
  return (
    <div role="group" aria-label={label} className={cn('bg-panel-2/35 gap-0.5 rounded-md p-0.5', grid ? 'grid grid-cols-6' : 'flex')}>
      {set.options.map((option) => {
        const on = option.value === set.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            title={option.title}
            onClick={() => set.pick(option.value)}
            className={cn('h-7 min-w-0 flex-1 truncate rounded-md px-1.5 text-[11.5px] tabular-nums transition-colors', on ? 'bg-panel-2 text-ink font-medium' : 'text-ink-3 hover:text-ink')}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

function RatioGlyph({ ratio }: { ratio: string }) {
  const shape = RATIO.exec(ratio);
  if (!shape) return <span aria-hidden className="flex size-[18px] items-center justify-center"><span className="size-3.5 rounded-sm border border-dashed border-current" /></span>;
  const width = Number(shape[1]);
  const height = Number(shape[2]);
  const scale = 14 / Math.max(width, height);
  return (
    <span aria-hidden className="flex size-[18px] items-center justify-center">
      <span data-ratio-glyph="" className="rounded-sm border-[1.5px] border-current" style={{ width: Math.max(4, Math.round(width * scale)), height: Math.max(4, Math.round(height * scale)) }} />
    </span>
  );
}

function RatioRow({ set, label }: { set: GenerationChoiceSet; label: string }) {
  const grid = set.options.length > 7;
  return (
    <div role="group" aria-label={label} className={cn('bg-panel-2/35 gap-0.5 rounded-md p-0.5', grid ? 'grid grid-cols-7' : 'flex')}>
      {set.options.map((option) => {
        const on = option.value === set.value;
        return (
          <button
            key={option.value}
            type="button"
            aria-pressed={on}
            aria-label={option.label}
            onClick={() => set.pick(option.value)}
            className={cn('flex h-12 min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-md transition-colors', on ? 'bg-panel-2 text-ink' : 'text-ink-3 hover:text-ink')}
          >
            <RatioGlyph ratio={option.value} />
            <span className="max-w-full truncate text-[10.5px] tabular-nums">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

function IdeasDialog({ intent, open, onClose, onUse }: { intent: GenerationIntent; open: boolean; onClose: () => void; onUse: (prompt: string) => void }) {
  const templates = useMemo(() => generationTemplates(intent, studioLocale(), 60), [intent]);
  const [query, setQuery] = useState('');
  const shown = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase();
    return needle ? templates.filter((template) => `${template.title} ${template.prompt}`.toLocaleLowerCase().includes(needle)) : templates;
  }, [templates, query]);
  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="bg-panel border-popup-line w-[min(1120px,calc(100vw-2rem))] gap-3 p-4">
        <DialogHeader className="pr-7">
          <DialogTitle className="text-ink text-[14px]">{t('chatGen.templates')}</DialogTitle>
        </DialogHeader>
        <label className="border-line focus-within:border-accent relative block rounded-md border">
          <Search size={12} className="text-ink-4 pointer-events-none absolute left-2 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('chatGen.searchIdeas')}
            aria-label={t('chatGen.searchIdeas')}
            className="text-ink placeholder:text-ink-4 h-7 w-full bg-transparent pl-7 pr-2 text-[12px] outline-none"
          />
        </label>
        <div className="grid max-h-[78vh] grid-cols-3 gap-2 overflow-y-auto sm:grid-cols-4 lg:grid-cols-6">
          {shown.map((template) => (
            <button
              key={template.id}
              type="button"
              title={template.prompt}
              onClick={() => {
                onUse(template.prompt);
                onClose();
              }}
              className="border-line hover:border-accent group overflow-hidden rounded-lg border text-left transition"
            >
              {template.video ? (
                <video
                  src={imageThumb(template.video, 'original')}
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  className="aspect-[4/5] w-full bg-black object-cover"
                  onMouseEnter={(event) => void event.currentTarget.play().catch(() => {})}
                  onMouseLeave={(event) => {
                    event.currentTarget.pause();
                    event.currentTarget.currentTime = 0;
                  }}
                />
              ) : template.image ? (
                <img src={imageThumb(template.image, 'list')} alt="" loading="lazy" className="aspect-[4/5] w-full bg-[#f3f3f0] object-cover" />
              ) : (
                <div className="bg-panel-2 flex aspect-[4/5] flex-col justify-end p-2.5">
                  <div className="text-ink-2 line-clamp-6 text-[11px] leading-snug">{template.prompt}</div>
                </div>
              )}
            </button>
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function TemplatesLink({ intent, onUse }: { intent: GenerationIntent; onUse: (prompt: string) => void }) {
  const [open, setOpen] = useState(false);
  if (!generationTemplates(intent, studioLocale(), 1).length) return null;
  return (
    <>
      <button type="button" data-generation-templates="" onClick={() => setOpen(true)} className="text-ink-4 hover:text-ink inline-flex h-6 items-center gap-1 rounded-md text-[11px]">
        <Lightbulb className="h-3 w-3" strokeWidth={2.2} /> {t('chatGen.templates')}
      </button>
      <IdeasDialog intent={intent} open={open} onClose={() => setOpen(false)} onUse={onUse} />
    </>
  );
}

export function GenerationSettingsChip({ settings, disabled, onUseTemplate }: { settings: PicturedSettings; disabled?: boolean; onUseTemplate: (prompt: string) => void }) {
  return (
    <PopButton
      chevron
      label={settings.summary || t('chatGen.generationSettings')}
      title={t('chatGen.generationSettings')}
      disabled={disabled}
      attrs={{ 'data-generation-settings': '' }}
      panelClassName="w-[min(320px,calc(100vw-16px))] space-y-3 p-3"
    >
      {settings.ratio ? <Section id="ratio" label={t('chatGen.paramRatio')}><RatioRow set={settings.ratio} label={t('chatGen.paramRatio')} /></Section> : null}
      {settings.resolution ? <Section id="resolution" label={t('chatGen.paramResolution')}><Segmented set={settings.resolution} label={t('chatGen.paramResolution')} /></Section> : null}
      {settings.quality ? <Section id="quality" label={t('chatGen.paramQuality')}><Segmented set={settings.quality} label={t('chatGen.paramQuality')} /></Section> : null}
      {settings.count ? <Section id="count" label={t('chatGen.paramCount')}><Segmented set={settings.count} label={t('chatGen.paramCount')} /></Section> : null}
      {settings.gifFrames ? <Section id="gif-frames" label={t('chatGen.gifFrames')}><Segmented set={settings.gifFrames} label={t('chatGen.gifFrames')} /></Section> : null}
      {settings.gifSpeed ? <Section id="gif-speed" label={t('chatGen.gifSpeed')}><Segmented set={settings.gifSpeed} label={t('chatGen.gifSpeed')} /></Section> : null}
      {settings.switches.length ? (
        <div className="space-y-2">
          {settings.switches.map((item) => <div key={item.id} data-generation-switch={item.id}><SceneSwitch label={item.label} checked={item.checked} disabled={disabled} onChange={item.set} /></div>)}
        </div>
      ) : null}
      <TemplatesLink intent={settings.intent} onUse={onUseTemplate} />
    </PopButton>
  );
}

export function GenerationDurationChip({ duration, disabled, templates }: { duration: GenerationChoiceSet; disabled?: boolean; templates?: { intent: GenerationIntent; onUse: (prompt: string) => void } }) {
  return (
    <PopButton
      chevron
      label={duration.value ? `${duration.value}s` : t('chatGen.paramDuration')}
      title={t('chatGen.paramDuration')}
      disabled={disabled}
      attrs={{ 'data-generation-duration': '' }}
      panelClassName="w-[min(300px,calc(100vw-16px))] space-y-2 p-2"
    >
      <Segmented set={duration} label={t('chatGen.paramDuration')} />
      {templates ? <TemplatesLink intent={templates.intent} onUse={templates.onUse} /> : null}
    </PopButton>
  );
}

export interface SoundVoice { id: string; name: string; mine?: boolean; detail?: string }

export interface SoundSettings {
  kind: SoundKind;
  maker: string;
  pireel: boolean;
  local: boolean;
  voice: { voices: readonly SoundVoice[] | undefined; chosen: SoundVoice | undefined; pick(id: string): void; family?: SpeechFamily } | null;
  textMax: number | undefined;
  duration: GenerationChoiceSet | null;
  line: GenerationParams;
}

const soundMaker = (kind: SoundKind, saved: string | null | undefined): string => (dreaminaModelOf(saved) || isPireelSoundModel(kind, saved) || (kind === 'speech' && localSpeechModelOf(saved)) ? saved! : defaultPireelSoundModel(kind));

const LOCAL_VOICE_LANGUAGES = new Set(['zh', 'en', 'ja', 'ko', 'beijing', 'sichuan']);

const localVoiceDetail = (voice: { mine?: boolean; language?: string; dialect?: string }): string | undefined => {
  const key = voice.mine ? undefined : voice.dialect ?? voice.language;
  return key && LOCAL_VOICE_LANGUAGES.has(key) ? t(`chatGen.local.voiceLang.${key}`) : undefined;
};

const VOICE_PICKS_KEY = 'pireel:studio:gen-voices';

function loadVoicePicks(): Record<string, string> {
  try {
    const parsed = JSON.parse(localStorage.getItem(VOICE_PICKS_KEY) ?? 'null') as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

function saveVoicePicks(picks: Record<string, string>): void {
  try { localStorage.setItem(VOICE_PICKS_KEY, JSON.stringify(picks)); } catch {}
}

function usePireelVoices(wanted: boolean, family: SpeechFamily): SoundVoice[] | undefined {
  const { voices } = useVoiceLibrary(wanted);
  return useMemo(() => voices?.filter((voice) => voice.status === 'ready' && voice.family === family).map((voice) => ({ id: voice.id, name: voice.label })), [voices, family]);
}

const MUSIC_LENGTH = 60;

const nearest = (lengths: readonly number[], wanted: number) => lengths.reduce((best, length) => (Math.abs(length - wanted) < Math.abs(best - wanted) ? length : best), lengths[0]!);

export function useSoundSettings(kind: SoundKind | null, saved: string | null | undefined, params: GenerationParams, onChange: (next: GenerationParams) => void): SoundSettings | null {
  const active = kind !== null;
  const picked = soundMaker(kind ?? 'speech', saved);
  const pickedDreamina = dreaminaModelOf(picked);
  const dreamina = useDreamina(active && pickedDreamina ? 'audio' : null);
  const listed = pickedDreamina ? dreamina.models('audio')?.find((item) => item.id === pickedDreamina) : undefined;
  const otherKind = !!listed && listed.audio !== kind;
  const maker = otherKind ? defaultPireelSoundModel(kind ?? 'speech') : picked;
  const dreaminaId = otherKind ? null : pickedDreamina;
  const model = dreaminaId ? listed : undefined;
  const speech = kind === 'speech';
  const local = speech && !!localSpeechModelOf(maker);
  const family = speechModelFamily(maker);
  const pireelVoices = usePireelVoices(speech && !dreaminaId && !local, family);
  const dreaminaVoices = useDreaminaVoices(speech && dreaminaId && model?.voices ? dreaminaId : null);
  const localListed = useLocalVoices(local).voices;
  const localVoices = useMemo(() => localListed?.map((voice) => {
    const detail = localVoiceDetail(voice);
    return { id: voice.id, name: voice.name, ...(voice.mine ? { mine: true } : {}), ...(detail ? { detail } : {}) };
  }), [localListed]);
  const [picks, setPicks] = useState(loadVoicePicks);
  if (!kind) return null;
  const voices = !speech ? null : dreaminaId ? (model?.voices ? dreaminaVoices : null) : local ? localVoices : pireelVoices;
  const voiceKey = dreaminaId || local ? maker : family === 'elevenlabs' ? 'pireel:elevenlabs' : 'pireel';
  const chosen = voices ? voices.find((voice) => voice.id === picks[voiceKey]) ?? voices[0] : undefined;
  const pick = (id: string) => setPicks((current) => {
    const next = { ...current, [voiceKey]: id };
    saveVoicePicks(next);
    return next;
  });
  const lengths: readonly number[] = speech ? [] : dreaminaId ? dreaminaLengths(model?.durations) : MUSIC_DURATION_OPTIONS;
  const length = lengths.length ? (params.durationSec !== undefined && lengths.includes(params.durationSec) ? params.durationSec : nearest(lengths, MUSIC_LENGTH)) : undefined;
  const namedModel = speech && !dreaminaId && !local && maker !== defaultPireelSoundModel('speech') ? maker : undefined;
  return {
    kind,
    maker,
    pireel: !dreaminaId && !local,
    local,
    voice: voices === null ? null : { voices, chosen, pick, ...(!dreaminaId && !local ? { family } : {}) },
    textMax: dreaminaId && speech ? model?.textMax : speech && !local ? SPEECH_TEXT_MAX[maker] : undefined,
    duration: length === undefined ? null : { options: choicesOf(lengths.map(String), (value) => `${value}s`), value: String(length), pick: (value) => onChange({ ...params, durationSec: Number(value) }) },
    line: { ...(namedModel ? { modelId: namedModel } : {}), ...(chosen ? { voiceId: chosen.id } : {}), ...(length !== undefined ? { durationSec: length } : {}) },
  };
}

function VoiceList({ voice, textMax, close }: { voice: NonNullable<SoundSettings['voice']>; textMax: number | undefined; close: () => void }) {
  const [query, setQuery] = useState('');
  const needle = query.trim().toLocaleLowerCase();
  const shown = voice.voices && needle ? voice.voices.filter((item) => item.name.toLocaleLowerCase().includes(needle)) : voice.voices;
  return (
    <>
      <Input autoFocus data-voice-search="" value={query} onChange={(event) => setQuery(event.target.value)} aria-label={t('chatGen.voice.search')} placeholder={t('chatGen.voice.search')}
        className="h-7 rounded-md px-2 text-[12px] md:text-[12px]" />
      <div role="group" aria-label={t('chatGen.paramVoice')} className="mt-1.5 max-h-64 overflow-y-auto">
        {!shown
          ? <div className="text-ink-4 px-2 py-1.5 text-[11.5px]">{t('chatGen.voice.loading')}</div>
          : shown.length
            ? shown.map((item) => <VoiceRow key={item.id} id={item.id} name={item.name} on={item.id === voice.chosen?.id} onPick={() => { voice.pick(item.id); close(); }} />)
            : <div className="text-ink-4 px-2 py-1.5 text-[11.5px]">{t('chatGen.voice.noMatch')}</div>}
      </div>
      {textMax ? <div data-voice-text-max="" className="text-ink-4 border-line mt-1.5 border-t px-2 pt-1.5 text-[10.5px]">{t('chatGen.voice.textMax', { max: textMax })}</div> : null}
    </>
  );
}

export function GenerationVoiceChip({ voice, textMax, disabled, pireel, local }: { voice: NonNullable<SoundSettings['voice']>; textMax: number | undefined; disabled?: boolean; pireel?: { elements: readonly StudioElementRef[] }; local?: { elements: readonly StudioElementRef[] } }) {
  return (
    <PopButton
      chevron
      label={<span className="inline-block max-w-28 truncate align-bottom">{voice.chosen?.name ?? t('chatGen.paramVoice')}</span>}
      title={t('chatGen.paramVoice')}
      disabled={disabled}
      attrs={{ 'data-generation-voice': voice.chosen?.id ?? '' }}
      panelClassName={cn('p-2', pireel || local ? 'w-[min(300px,calc(100vw-16px))]' : 'w-[min(280px,calc(100vw-16px))]')}
    >
      {(close) => (pireel ? <PireelVoicePanel voice={voice} textMax={textMax} elements={pireel.elements} close={close} /> : local ? <LocalVoicePanel voice={voice} elements={local.elements} close={close} /> : <VoiceList voice={voice} textMax={textMax} close={close} />)}
    </PopButton>
  );
}

export function GenerationCreditsBadge({ intent, params, models, references, compact = false }: { intent: GenerationIntent; params: GenerationParams; models: readonly GenerationModel[]; references?: GenerationReferences; compact?: boolean }) {
  const images = intent === 'image' ? references?.images?.length ?? 0 : 0;
  const unknown = intent === 'video' && (!!references?.videoTask || !!references?.sourceVideo || !!references?.videos?.length);
  const request = useMemo(() => {
    const asked = generationRequest(intent, params, [...models]);
    return images ? { ...asked, params: { ...asked.params, reference_count: images } } : asked;
  }, [intent, params, models, images]);
  const credits = useQuote({ toolId: request.toolId, modelId: unknown ? '' : request.modelId, params: request.params });
  if (unknown) return null;
  if (intent === 'speech') return null;
  if (credits == null) return null;
  const words = t('chatGen.estimatedCredits', { n: credits });
  if (compact) return <span className="text-ink-3 inline-flex shrink-0 items-center whitespace-nowrap text-[11px] tabular-nums" title={words} aria-label={words} data-generation-cost>✦ {credits}</span>;
  return <span className="text-ink-4 shrink-0 whitespace-nowrap text-[10.5px] tabular-nums" data-generation-cost>{words}</span>;
}
