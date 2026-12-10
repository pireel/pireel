'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUpRight, Check, Copy, Play, Search, WandSparkles } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@pireel/ui/dialog';
import { toast } from '@pireel/ui/toast';
import {
  EFFECT_CATEGORIES,
  effectMedia,
  filterVisualEffects,
  type EffectCategoryId,
  type VisualEffectItem,
} from './effects-catalog';
import { studioLocale, t } from './i18n';

export interface EffectsWallDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUsePrompt?: (prompt: string, item: VisualEffectItem) => void;
  useLabel?: string;
}

function renderSlots(text: string) {
  const parts = text.split(/(\[[^\]]+\])/g);
  return parts.map((part, idx) =>
    part.startsWith('[') && part.endsWith(']') ? (
      <span
        key={idx}
        className="bg-accent/15 text-accent-ink mx-0.5 inline-block rounded px-1 font-medium"
      >
        {part}
      </span>
    ) : (
      part
    ),
  );
}

async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

function WallTile({
  item,
  locale,
  selected,
  copied,
  onSelect,
  onCopy,
}: {
  item: VisualEffectItem;
  locale: 'zh' | 'en';
  selected: boolean;
  copied: boolean;
  onSelect: () => void;
  onCopy: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const media = effectMedia(item, locale);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    if (hovered) void video.play().catch(() => undefined);
    else video.pause();
  }, [hovered]);

  return (
    <div
      data-effects-wall-card={item.id}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      className={`group relative overflow-hidden rounded-xl border transition-all duration-200 ${
        selected
          ? 'border-accent ring-accent/30 shadow-md ring-1'
          : 'border-line hover:border-ink-4 hover:-translate-y-0.5 hover:shadow-lg'
      }`}
    >
      <button
        type="button"
        onClick={onSelect}
        className="bg-canvas relative block aspect-video w-full overflow-hidden text-left"
      >
        <img
          src={media.poster}
          alt=""
          loading="lazy"
          decoding="async"
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
        />
        {hovered && (
          <video
            ref={videoRef}
            src={media.thumbVideo}
            poster={media.poster}
            muted
            loop
            playsInline
            autoPlay
            preload="metadata"
            className="absolute inset-0 h-full w-full object-cover"
          />
        )}
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent"
        />
        {!hovered && (
          <span
            aria-hidden
            className="absolute right-2 top-2 inline-flex h-5 w-5 items-center justify-center rounded-full border border-white/15 bg-black/70 text-white/85"
          >
            <Play size={9} fill="currentColor" />
          </span>
        )}
        <span className="absolute inset-x-2.5 bottom-2 pr-14">
          <span className="block truncate text-[12px] font-medium text-white/75 drop-shadow transition-colors group-hover:text-white/95">
            {item.name[locale]}
          </span>
        </span>
      </button>

      <button
        type="button"
        data-effects-wall-copy={item.id}
        onClick={(event) => {
          event.stopPropagation();
          onCopy();
        }}
        className={`absolute bottom-1.5 right-1.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-medium transition-all ${
          copied
            ? 'border-emerald-400/60 bg-emerald-950/90 text-emerald-100 opacity-100'
            : 'border-white/20 bg-black/80 text-white/90 opacity-0 hover:border-amber-300/60 hover:bg-amber-950/85 group-hover:opacity-100 focus-visible:opacity-100'
        }`}
      >
        {copied ? <Check size={10} /> : <Copy size={10} />}
        <span>{t(copied ? 'chatGen.effectsWall.copied' : 'chatGen.effectsWall.copy')}</span>
      </button>
    </div>
  );
}

export function EffectsWallDialog({
  open,
  onOpenChange,
  onUsePrompt,
  useLabel,
}: EffectsWallDialogProps) {
  const locale: 'zh' | 'en' = studioLocale() === 'zh' ? 'zh' : 'en';
  const [category, setCategory] = useState<EffectCategoryId>('all');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => () => {
    if (timerRef.current) window.clearTimeout(timerRef.current);
  }, []);

  const items = useMemo(() => filterVisualEffects(category, query), [category, query]);
  const active =
    (selectedId ? items.find((item) => item.id === selectedId) : null) ??
    items[0] ??
    null;

  const handleCopy = async (item: VisualEffectItem) => {
    const ok = await copyText(item.prompt[locale]);
    if (!ok) return;
    setCopiedId(item.id);
    toast.success(t('chatGen.effectsWall.copied'));
    if (timerRef.current) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setCopiedId(null), 1800);
  };

  const handleUse = (item: VisualEffectItem) => {
    if (!onUsePrompt) return;
    onUsePrompt(item.prompt[locale], item);
    onOpenChange(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-effects-wall-dialog=""
        aria-describedby={undefined}
        className="studio-scope flex h-[min(82vh,760px)] w-[min(1040px,calc(100vw-24px))] max-w-[1040px] flex-col gap-0 overflow-hidden p-0"
      >
        <DialogHeader className="border-line flex shrink-0 flex-row flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5 pr-12">
          <DialogTitle className="flex items-center gap-2 text-[15px] font-semibold">
            <WandSparkles size={15} className="text-accent-ink shrink-0" />
            <span>{t('chatGen.effectsWall.title')}</span>
          </DialogTitle>
          <div className="relative w-full max-w-[260px]">
            <Search
              size={13}
              className="text-ink-4 pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2"
            />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('chatGen.effectsWall.search')}
              aria-label={t('chatGen.effectsWall.search')}
              className="bg-canvas border-line text-ink placeholder:text-ink-4 focus:border-ink-4 h-8 w-full rounded-lg border pl-8 pr-2.5 text-[12.5px] outline-none"
            />
          </div>
        </DialogHeader>

        <div
          role="tablist"
          aria-label={t('chatGen.effectsWall.title')}
          className="border-line flex shrink-0 flex-wrap items-center gap-1 border-b px-5 py-2.5"
        >
          {EFFECT_CATEGORIES.map((id) => {
            const isActive = category === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setCategory(id)}
                className={`rounded-md border px-2.5 py-1 text-[12px] transition-colors ${
                  isActive
                    ? 'bg-panel-2 border-line text-ink font-semibold'
                    : 'text-ink-3 hover:text-ink border-transparent'
                }`}
              >
                {t(`chatGen.effectsWall.cat.${id}`)}
              </button>
            );
          })}
        </div>

        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-h-0 overflow-y-auto p-4">
            {items.length === 0 ? (
              <div className="text-ink-3 grid h-48 place-items-center text-[13px]">
                {t('chatGen.effectsWall.empty')}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
                {items.map((item) => (
                  <WallTile
                    key={item.id}
                    item={item}
                    locale={locale}
                    selected={active?.id === item.id}
                    copied={copiedId === item.id}
                    onSelect={() => setSelectedId(item.id)}
                    onCopy={() => void handleCopy(item)}
                  />
                ))}
              </div>
            )}
          </div>

          {active && (
            <aside
              data-effects-wall-inspector=""
              className="border-line bg-canvas/60 flex min-h-0 flex-col gap-3 overflow-y-auto border-t p-4 md:border-l md:border-t-0"
            >
              <div className="border-line relative aspect-video w-full shrink-0 overflow-hidden rounded-xl border bg-black">
                <video
                  key={active.id}
                  src={effectMedia(active, locale).video}
                  poster={effectMedia(active, locale).poster}
                  autoPlay
                  muted
                  loop
                  playsInline
                  className="h-full w-full object-cover"
                />
              </div>

              <div className="min-w-0">
                <div className="text-accent-ink font-mono text-[11px]">{active.enTerm}</div>
                <h3 className="text-ink mt-0.5 text-[15px] font-semibold">
                  {active.name[locale]}
                </h3>
              </div>

              <div className="border-line bg-panel text-ink-2 select-text rounded-xl border p-3 text-[12.5px] leading-relaxed">
                {renderSlots(active.prompt[locale])}
              </div>

              <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                {onUsePrompt && (
                  <button
                    type="button"
                    data-effects-wall-use=""
                    onClick={() => handleUse(active)}
                    className="bg-primary text-primary-foreground inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-lg px-3.5 text-[12.5px] font-semibold transition-opacity hover:opacity-90"
                  >
                    <span>{useLabel ?? t('chatGen.effectsWall.useInChat')}</span>
                    <ArrowUpRight size={14} />
                  </button>
                )}
                <button
                  type="button"
                  data-effects-wall-copy-active=""
                  onClick={() => void handleCopy(active)}
                  className={`inline-flex h-9 items-center justify-center gap-1.5 rounded-lg border px-3.5 text-[12.5px] font-medium transition-colors ${
                    onUsePrompt
                      ? 'border-line text-ink-2 hover:bg-panel-2 hover:text-ink'
                      : 'bg-primary text-primary-foreground flex-1 border-transparent hover:opacity-90'
                  }`}
                >
                  {copiedId === active.id ? <Check size={14} /> : <Copy size={14} />}
                  <span>
                    {t(
                      copiedId === active.id
                        ? 'chatGen.effectsWall.copied'
                        : 'chatGen.effectsWall.copyPrompt',
                    )}
                  </span>
                </button>
              </div>
            </aside>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
