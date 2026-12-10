'use client';


import { GenerationDetails, generationJobOf } from './generation-details';
import { useEffect, useMemo, useRef, useState } from 'react';
import { AudioLines, Download, FolderInput, Image as ImageIcon, Loader2, MoreHorizontal, Pause, Pencil, Play, Plus, RotateCcw, Sparkles, Trash2 } from 'lucide-react';
import { imageThumb } from '@pireel/ui/image-url';
import { MediaViewer } from '@pireel/ui/media-viewer';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@pireel/ui/dropdown-menu';
import type { Composition, MediaRef } from '@pireel/studio-engine/composition';
import type { GenElementResult } from './element-history';
import { componentPreviewAspect, componentPreviewModel, LibraryComponentPreview } from './component-preview';
import { toast } from '@pireel/ui/toast';
import { t } from './i18n';
import { downloadLibraryMedia, useLibraryDownload, type LibraryDownloadState } from './library-downloads';
import { useMediaDownload } from './media-downloads';

export interface AssetMoveTargets {
  options: { value: string; label: string }[];
  onMove: (value: string) => void;
}

export const RESPONSIVE_ASSET_CARD_GRID = 'grid grid-cols-[repeat(auto-fill,minmax(min(88px,100%),1fr))] gap-1.5';

export const STATIC_ELEMENT_PREVIEW_COMP: Composition = { width: 1920, height: 1080, theme: 'general', video: null, blocks: [], shots: [] };
export interface LibraryItem {
  id: string;
  kind: 'image' | 'video' | 'audio' | 'element';
  origin: 'upload' | 'gen' | 'preset';
  category?: string;
  kit?: string;
  insertUrl?: string;
  thumbSrc?: string | null;
  label: string;
  createdAt: number;
  width?: number | null;
  height?: number | null;
  deletable: boolean;
  uploadId?: string;
  element?: GenElementResult;
  prompt?: string;
  sig?: string | null;
  localAssetId?: string | null;
}

export type PanelMediaAsset = MediaRef & { label?: string; dims?: { w: number; h: number }; sig?: string | null; localAssetId?: string | null; range?: [number, number] };

export type PanelDragAsset =
  | PanelMediaAsset
  | { type: 'audio'; url: string; label?: string; sig?: string | null; localAssetId?: string | null }
  | { type: 'element'; element: GenElementResult; prompt: string; label?: string };

export const arOf = (it: LibraryItem): number | undefined =>
  it.width && it.height && it.width > 0 && it.height > 0 ? it.width / it.height : undefined;
export const dimsOf = (it: LibraryItem): { w: number; h: number } | undefined =>
  it.width && it.height && it.width > 0 && it.height > 0 ? { w: it.width, h: it.height } : undefined;

export const fmtDur = (s: number) => {
  const v = Math.round(s);
  return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
};

export function dragPropsFor(it: LibraryItem, onDragAsset?: (asset: PanelDragAsset | null) => void) {
  if (it.kit) return {};
  if (it.kind === 'element') {
    if (!it.element) return {};
    return {
      draggable: true,
      onDragStart: (e: React.DragEvent) => {
        e.dataTransfer.effectAllowed = 'copy';
        onDragAsset?.({ type: 'element', element: it.element!, prompt: it.prompt ?? it.label, label: it.label });
      },
      onDragEnd: () => onDragAsset?.(null),
    };
  }
  if (!it.insertUrl) return {};
  if (it.kind === 'audio') {
    return {
      draggable: true,
      onDragStart: (e: React.DragEvent) => {
        e.dataTransfer.effectAllowed = 'copy';
        onDragAsset?.({ type: 'audio', url: it.insertUrl!, label: it.label, sig: it.sig, localAssetId: it.localAssetId });
      },
      onDragEnd: () => onDragAsset?.(null),
    };
  }
  return {
    draggable: true,
    onDragStart: (e: React.DragEvent) => {
      e.dataTransfer.effectAllowed = 'copy';
      onDragAsset?.({
        type: it.kind as 'image' | 'video',
        url: it.insertUrl!,
        label: it.label,
        dims: dimsOf(it),
        sig: it.sig,
        localAssetId: it.localAssetId,
      });
    },
    onDragEnd: () => onDragAsset?.(null),
  };
}

export function useAudioPreview() {
  const [playingUrl, setPlayingUrl] = useState<string | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const toggle = (url: string) => {
    if (!audioElRef.current) {
      audioElRef.current = new Audio();
      audioElRef.current.onended = () => setPlayingUrl(null);
    }
    const a = audioElRef.current;
    if (playingUrl === url) {
      a.pause();
      setPlayingUrl(null);
      return;
    }
    a.src = url;
    a.play().catch(() => {});
    setPlayingUrl(url);
  };
  useEffect(
    () => () => {
      audioElRef.current?.pause();
      audioElRef.current = null;
    },
    [],
  );
  return { playingUrl, toggle };
}

export function DurBadge({ sec, menuOffset = false }: { sec: number | null; menuOffset?: boolean }) {
  if (sec == null || !Number.isFinite(sec) || sec <= 0) return null;
  return (
    <span className={`pointer-events-none absolute right-1 top-1 rounded bg-black/55 px-1 py-0.5 text-[9px] tabular-nums text-white ${menuOffset ? 'transition-opacity group-focus-within:opacity-0 group-hover:opacity-0' : ''}`}>{fmtDur(sec)}</span>
  );
}

export function TileThumb({ item: it, menuOffset = false }: { item: LibraryItem; menuOffset?: boolean }) {
  if (it.kind === 'video') {
    return <VideoTile item={it} menuOffset={menuOffset} />;
  }
  if (it.thumbSrc) {
    return (
      <div className="bg-panel-2 aspect-video w-full overflow-hidden">
        <img src={imageThumb(it.thumbSrc, 'strip')} alt={it.label} className="h-full w-full object-contain" loading="lazy" />
      </div>
    );
  }
  return (
    <div className="bg-panel-2 flex aspect-video items-center justify-center">
      <ImageIcon size={20} className="text-ink-4" />
    </div>
  );
}

function firstFrameUrl(url: string | undefined): string | undefined {
  return url && !url.includes('#') ? `${url}#t=0.001` : url;
}

function VideoTile({ item: it, menuOffset = false }: { item: LibraryItem; menuOffset?: boolean }) {
  const [dur, setDur] = useState<number | null>(null);
  const [unreadable, setUnreadable] = useState(false);
  const [posterShown, setPosterShown] = useState(false);
  const waiting = !unreadable && (it.thumbSrc ? !posterShown : dur == null);
  return (
    <div className="bg-panel-2 relative aspect-video w-full overflow-hidden">
      {it.thumbSrc ? (
        <img
          src={imageThumb(it.thumbSrc, 'strip')}
          alt={it.label}
          className="h-full w-full object-contain"
          loading="lazy"
          onLoad={() => setPosterShown(true)}
          onError={() => setUnreadable(true)}
        />
      ) : null}
      <video
        src={firstFrameUrl(it.insertUrl)}
        preload="metadata"
        muted
        playsInline
        onLoadedMetadata={(e) => setDur(e.currentTarget.duration)}
        onError={() => setUnreadable(true)}
        className={it.thumbSrc ? 'hidden' : 'h-full w-full object-contain'}
      />
      {waiting ? (
        <span className="absolute inset-0 flex items-center justify-center">
          <Loader2 size={16} className="text-ink-4 animate-spin" />
        </span>
      ) : null}
      <DurBadge sec={dur} menuOffset={menuOffset} />
    </div>
  );
}

function waveformPattern(seed: string, count = 28): number[] {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  const out: number[] = [];
  let prev = 0.5;
  for (let i = 0; i < count; i++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    const r = ((h >>> 0) % 1000) / 1000;
    prev = prev * 0.45 + r * 0.55;
    const envelope = 0.55 + 0.45 * Math.sin((Math.PI * (i + 0.5)) / count);
    out.push(Math.round(Math.max(0.18, prev * envelope) * 100));
  }
  return out;
}

export function AudioTile({ playing, url, coverSrc, menuOffset = false }: { playing: boolean; url?: string; coverSrc?: string | null; menuOffset?: boolean }) {
  const [dur, setDur] = useState<number | null>(null);
  const bars = useMemo(() => waveformPattern(url ?? ''), [url]);
  useEffect(() => {
    if (!url) return;
    const a = new Audio();
    a.preload = 'metadata';
    a.onloadedmetadata = () => setDur(a.duration);
    a.src = url;
    return () => {
      a.onloadedmetadata = null;
      a.removeAttribute('src');
    };
  }, [url]);
  return (
    <div className={`relative aspect-video overflow-hidden ${coverSrc ? 'bg-panel-2' : 'from-accent/15 via-panel-2 bg-gradient-to-br to-panel-2'}`}>
      {coverSrc ? <img src={coverSrc} alt="" className="absolute inset-0 h-full w-full object-cover" loading="lazy" /> : (
        <div aria-hidden className="absolute inset-x-3 inset-y-[28%] flex items-center gap-[2px]">
          {bars.map((height, index) => <span key={index} className={`flex-1 rounded-full transition-colors ${playing ? 'bg-accent' : 'bg-ink-4/55'}`} style={{ height: `${height}%` }} />)}
        </div>
      )}
      <span className="pointer-events-none absolute left-1 top-1 inline-flex items-center gap-0.5 rounded bg-black/45 px-1 py-0.5 text-[9px] text-white">
        <AudioLines size={9} />{t('panels.audioBadge')}
      </span>
      <span className={`absolute bottom-1 left-1 flex size-6 items-center justify-center rounded-full ${playing ? 'bg-black/75 text-white' : 'bg-black/55 text-white'}`}>
        {playing ? <Pause size={11} /> : <Play size={11} />}
      </span>
      <DurBadge sec={dur} menuOffset={menuOffset} />
    </div>
  );
}

export function ElementTile({ item, width, height }: { item: LibraryItem; width?: number; height?: number }) {
  const shellRef = useRef<HTMLDivElement | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState(width ?? 120);
  useEffect(() => {
    if (width != null) return;
    const shell = shellRef.current;
    if (!shell) return;
    const update = () => setMeasuredWidth(Math.max(1, Math.round(shell.getBoundingClientRect().width)));
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(shell);
    return () => observer.disconnect();
  }, [width]);
  const tileWidth = width ?? measuredWidth;
  const tileHeight = height ?? Math.round((tileWidth * 9) / 16);
  const model = useMemo(() => componentPreviewModel(item), [item]);
  return (
    <div ref={shellRef} className="bg-panel-2 w-full overflow-hidden">
      {item.thumbSrc ? (
        <img
          src={imageThumb(item.thumbSrc, 'strip')}
          alt={item.label}
          loading="lazy"
          className="w-full object-contain"
          style={{ height: tileHeight }}
        />
      ) : model ? (
        <LibraryComponentPreview model={model} width={tileWidth} height={tileHeight} />
      ) : (
        <div className="bg-panel-2" style={{ width: tileWidth, height: tileHeight }} />
      )}
    </div>
  );
}

export function RowThumb({ item: it, playing }: { item: LibraryItem; playing?: boolean }) {
  if (it.kind === 'audio') {
    return (
      <div className={`flex size-9 shrink-0 items-center justify-center overflow-hidden rounded ${playing ? 'bg-black/75 text-white' : 'bg-panel-2 text-ink-3'}`}>
        {playing ? <Pause size={13} /> : <AudioLines size={14} />}
      </div>
    );
  }
  if (it.kind === 'element' && it.thumbSrc) {
    return <img src={imageThumb(it.thumbSrc, 'thumb')} alt={it.label} className="size-9 shrink-0 rounded object-cover" loading="lazy" />;
  }
  if (it.kind === 'element') {
    return (
      <div className="bg-panel-2 flex size-9 shrink-0 items-center justify-center overflow-hidden rounded">
        <Sparkles size={14} className="text-ink-4" />
      </div>
    );
  }
  if (it.thumbSrc) {
    return <img src={imageThumb(it.thumbSrc, 'thumb')} alt={it.label} className="size-9 shrink-0 rounded object-cover" loading="lazy" />;
  }
  if (it.kind === 'video') {
    return <video src={firstFrameUrl(it.insertUrl)} preload="metadata" muted playsInline className="size-9 shrink-0 rounded object-cover" />;
  }
  return (
    <div className="bg-panel-2 flex size-9 shrink-0 items-center justify-center overflow-hidden rounded">
      <ImageIcon size={14} className="text-ink-4" />
    </div>
  );
}

export function AssetCard({
  item: it,
  playing = false,
  onActivate,
  onInsert,
  onRename,
  onDelete,
  onUseAsReference,
  moveTo,
  dragProps,
  insertLabel,
  loading = false,
  download,
}: {
  item: LibraryItem;
  moveTo?: AssetMoveTargets;
  playing?: boolean;
  download?: { state: LibraryDownloadState; sig?: string; start: () => void };
  loading?: boolean;
  onActivate: () => void;
  onInsert: () => void;
  onUseAsReference?: () => void;
  onRename?: () => void;
  onDelete?: () => void;
  dragProps: ReturnType<typeof dragPropsFor>;
  insertLabel: string;
}) {
  const audio = it.kind === 'audio';
  const hasOptionsMenu = Boolean(onRename || onUseAsReference || moveTo?.options.length);
  const arriving = useMediaDownload(it.sig ?? download?.sig);
  const coming = (!!arriving && !download) || loading;
  const placeable = !download;
  return (
    <div className="bg-panel ring-line hover:ring-line-2 group relative w-full overflow-hidden rounded-lg ring-1 transition-shadow hover:shadow-[0_4px_14px_rgb(0_0_0/0.08)]">
      <button
        type="button"
        title={audio ? it.label : t('panels.previewLabelDragOnto', { label: it.label })}
        aria-label={audio ? (playing ? t('panels.pauseAudio') : t('panels.playAudio')) : undefined}
        onClick={onActivate}
        {...(placeable ? dragProps : {})}
        className={`block w-full text-left ${audio ? 'cursor-pointer' : 'cursor-zoom-in'}`}
      >
        {it.kind === 'element' ? (
          <ElementTile item={it} />
        ) : audio ? (
          <AudioTile playing={playing} url={it.insertUrl} coverSrc={it.thumbSrc} menuOffset={hasOptionsMenu} />
        ) : (
          <TileThumb item={it} menuOffset={hasOptionsMenu} />
        )}
        <div className="text-ink-2 border-line h-6 truncate border-t px-2 py-1 text-[11px] leading-4">{it.label}</div>
      </button>
      {coming ? (
        <span className="pointer-events-none absolute inset-x-0 bottom-6 top-0 flex flex-col items-center justify-center gap-1 bg-black/45 text-[10px] text-white">
          <Loader2 size={15} className="animate-spin" />
          {arriving?.fraction != null ? t('panels.downloadingPct', { pct: Math.round(arriving.fraction * 100) }) : t('panels.downloading')}
          {arriving?.fraction != null ? (
            <span className="absolute inset-x-2 bottom-1.5 h-0.5 overflow-hidden rounded-full bg-white/30">
              <span className="block h-full rounded-full bg-white transition-[width] duration-300 ease-out" style={{ width: `${Math.round(arriving.fraction * 100)}%` }} />
            </span>
          ) : null}
        </span>
      ) : null}
      {hasOptionsMenu ? (
        <AssetCardMoreMenu onRename={onRename} onDelete={onDelete} onUseAsReference={onUseAsReference} moveTo={moveTo} />
      ) : onDelete ? (
        <button
          type="button"
          title={t('panels.deleteAsset')}
          aria-label={t('panels.deleteAsset')}
          onClick={onDelete}
          className="absolute left-1 top-1 hidden h-5 w-5 items-center justify-center rounded bg-black/55 text-white hover:bg-red-600 group-hover:inline-flex"
        >
          <Trash2 size={11} />
        </button>
      ) : null}
      {placeable ? (
        <button
          type="button"
          title={insertLabel}
          aria-label={insertLabel}
          onClick={onInsert}
          className="bg-accent absolute bottom-7 right-1 hidden h-5 w-5 items-center justify-center rounded text-ink group-hover:inline-flex"
        >
          <Plus size={12} />
        </button>
      ) : download.state === 'remote' ? (
        <button
          type="button"
          title={t('panels.download')}
          aria-label={t('panels.download')}
          onClick={download.start}
          className="absolute bottom-7 right-1 inline-flex h-5 w-5 items-center justify-center rounded bg-black/55 text-white hover:bg-black/75"
        >
          <Download size={12} />
        </button>
      ) : download.state === 'downloading' ? (
        <span
          role="progressbar"
          aria-label={downloadingLabel(arriving?.fraction)}
          title={downloadingLabel(arriving?.fraction)}
          className="absolute bottom-7 right-1 inline-flex h-5 w-5 items-center justify-center rounded bg-black/55 text-white"
        >
          <DownloadRing fraction={arriving?.fraction} />
        </span>
      ) : null}
    </div>
  );
}

const downloadingLabel = (fraction: number | null | undefined) =>
  fraction != null ? t('panels.downloadingPct', { pct: Math.round(fraction * 100) }) : t('panels.downloading');

export function DownloadRing({ fraction, size = 13 }: { fraction: number | null | undefined; size?: number }) {
  const radius = 6;
  const around = 2 * Math.PI * radius;
  const known = fraction != null;
  const filled = known ? Math.max(0.04, Math.min(1, fraction)) : 0.25;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" aria-hidden className={known ? undefined : 'animate-spin'}>
      <circle cx="8" cy="8" r={radius} fill="none" stroke="currentColor" strokeOpacity={0.3} strokeWidth={2.5} />
      <circle
        cx="8"
        cy="8"
        r={radius}
        fill="none"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeDasharray={around}
        strokeDashoffset={around * (1 - filled)}
        transform="rotate(-90 8 8)"
        className="stroke-accent transition-[stroke-dashoffset] duration-300 ease-out"
      />
    </svg>
  );
}

export function LibraryAssetCard({
  item,
  onInsert,
  ...card
}: Omit<Parameters<typeof AssetCard>[0], 'download' | 'onInsert'> & {
  onInsert: (sig: string | undefined) => void;
}) {
  const download = useLibraryDownload(item.kind === 'image' || item.kind === 'video' || item.kind === 'audio' ? item.insertUrl : null);
  const kept = download.state === 'ready' && download.sig ? { ...item, sig: download.sig } : item;
  const start = () => {
    if (!item.insertUrl) return;
    void downloadLibraryMedia(item.insertUrl, { name: item.label, type: mediaTypeOf(item.kind) }).then((sig) => {
      if (!sig) toast.error(t('panels.downloadFailed'));
    });
  };
  return (
    <AssetCard
      {...card}
      item={kept}
      onInsert={() => onInsert(download.sig)}
      download={download.state === 'ready' ? undefined : { state: download.state, sig: download.sig, start }}
    />
  );
}

const mediaTypeOf = (kind: LibraryItem['kind']) => (kind === 'video' ? 'video/mp4' : kind === 'audio' ? 'audio/mpeg' : 'image/png');

export function AssetCardMoreMenu({
  onRename,
  onDelete,
  onUseAsReference,
  moveTo,
  optionsLabel,
  renameLabel,
  deleteLabel,
}: {
  onRename?: () => void;
  onDelete?: () => void;
  onUseAsReference?: () => void;
  moveTo?: AssetMoveTargets;
  optionsLabel?: string;
  renameLabel?: string;
  deleteLabel?: string;
}) {
  const movable = !!moveTo?.options.length;
  if (!onRename && !onDelete && !onUseAsReference && !movable) return null;
  const resolvedOptionsLabel = optionsLabel ?? t('panels.assetOptions');
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={resolvedOptionsLabel}
          aria-label={resolvedOptionsLabel}
          onClick={(event) => event.stopPropagation()}
          className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded bg-black/55 text-white/90 opacity-0 transition-opacity hover:bg-black/75 hover:text-white focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-white/80 group-focus-within:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100"
        >
          <MoreHorizontal size={12} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={4} className="min-w-[132px] text-[11px]">
        {onUseAsReference ? (
          <DropdownMenuItem onSelect={onUseAsReference}>
            <Sparkles size={13} /> {t('panels.useAsReference')}
          </DropdownMenuItem>
        ) : null}
        {onRename ? (
          <DropdownMenuItem onSelect={onRename} className="text-[11px]">
            <Pencil size={12} />
            {renameLabel ?? t('panels.renameAsset')}
          </DropdownMenuItem>
        ) : null}
        {moveTo && movable ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="text-[11px]">
              <FolderInput size={12} />
              {t('panels.moveToGroup')}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="min-w-[132px] text-[11px]">
              {moveTo.options.map((option) => (
                <DropdownMenuItem key={option.value || '\u0000root'} onSelect={() => moveTo.onMove(option.value)} className="text-[11px]">
                  {option.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : null}
        {onDelete ? (
          <DropdownMenuItem onSelect={onDelete} variant="destructive" className="text-[11px]">
            <Trash2 size={12} />
            {deleteLabel ?? t('panels.deleteAsset')}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const COMPONENT_LIGHTBOX_MAX_W = 760;

export function AssetLightbox({
  item,
  comp,
  onClose,
  onInsert,
}: {
  item: LibraryItem;
  comp: Composition;
  onClose: () => void;
  onInsert: (kitProps?: Record<string, unknown>) => void;
}) {
  const [replayKey, setReplayKey] = useState(0);
  const componentModel = useMemo(
    () => (item.kind === 'element' ? componentPreviewModel(item, comp) : null),
    [comp, item],
  );
  const [ready, setReady] = useState(false);
  const ar = componentModel ? componentPreviewAspect(componentModel) : (arOf(item) ?? 16 / 9);
  const componentWidth = componentModel
    ? Math.max(240, Math.min(COMPONENT_LIGHTBOX_MAX_W, window.innerWidth - 96, Math.round(window.innerHeight * 0.78 * ar)))
    : 0;
  useEffect(() => {
    setReady(false);
  }, [item.id]);
  return (
    <MediaViewer
      label={item.label}
      onClose={onClose}
      footer={
        <>
          {componentModel && (
            <button
              type="button"
              onClick={() => setReplayKey((k) => k + 1)}
              className="inline-flex items-center gap-1 rounded-md bg-white/15 px-3 py-1.5 text-[12px] font-medium text-white hover:bg-white/25"
            >
              <RotateCcw size={13} /> {t('panels.replayAnimation')}
            </button>
          )}
          <button
            type="button"
            onClick={() => onInsert(componentModel?.insertProps)}
            className="bg-accent inline-flex items-center gap-1 rounded-md px-3 py-1.5 text-[12px] font-medium text-accent-foreground"
          >
            <Plus size={13} /> {t('panels.insertOntoCanvas')}
          </button>
        </>
      }
    >
      <div className="flex max-h-full min-w-0 flex-col items-center overflow-y-auto">
      <div
        className="relative shrink-0 overflow-hidden rounded-lg bg-black/60 shadow-2xl"
        style={{ aspectRatio: ar, width: componentModel ? componentWidth : `min(calc(100vw - 6rem), calc(${generationJobOf(item.localAssetId) ? 62 : 78}vh * ${ar}))` }}
      >
        {!ready && (
          <div className={`absolute inset-0 z-20 flex items-center justify-center ${item.thumbSrc ? 'bg-black/10' : ''}`}>
            <div className="flex items-center gap-2 rounded-md bg-black/60 px-3 py-2 text-white/90 shadow-lg backdrop-blur-sm">
              <Loader2 size={16} className="animate-spin" />
              <span className="text-[11px]">{t('panels.loading')}</span>
            </div>
          </div>
        )}
        {componentModel ? (
          <>
            {item.thumbSrc && (
              <img
                src={imageThumb(item.thumbSrc, 'preview')}
                alt={item.label}
                fetchPriority="high"
                className={`absolute inset-0 h-full w-full object-contain transition-opacity duration-150 ${ready ? 'pointer-events-none opacity-0' : 'opacity-100'}`}
              />
            )}
            <div className={`transition-opacity duration-150 ${ready ? 'opacity-100' : 'opacity-0'}`}>
              <LibraryComponentPreview
                model={componentModel}
                width={componentWidth}
                height={Math.round(componentWidth / ar)}
                animate="manual"
                replayKey={replayKey}
                playOnReady
                onReady={() => setReady(true)}
              />
            </div>
          </>
        ) : item.kind === 'video' ? (
          <video
            src={item.insertUrl}
            controls
            autoPlay
            playsInline
            onLoadedData={() => setReady(true)}
            className={`h-full w-full object-contain ${ready ? '' : 'invisible'}`}
          />
        ) : (
          <img
            src={item.thumbSrc ? imageThumb(item.thumbSrc, 'preview') : item.insertUrl}
            alt={item.label}
            onLoad={() => setReady(true)}
            onError={() => setReady(true)}
            className={`h-full w-full object-contain ${ready ? '' : 'invisible'}`}
          />
        )}
      </div>
      <GenerationDetails assetId={item.localAssetId} />
      </div>
    </MediaViewer>
  );
}
