'use client';
import { editorRequest } from '@pireel/studio-ui/host-request';


import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, Search, SlidersHorizontal, Upload } from 'lucide-react';
import { imageThumb } from '@pireel/ui/image-url';
import { studioProviders } from '@pireel/studio-engine/providers';
import { toast } from '@pireel/ui/toast';
import { downloadLibraryMedia, keptLibrarySig, libraryNeedsDownload } from './library-downloads';
import { confirm } from '@pireel/ui/confirm';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@pireel/ui/dropdown-menu';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@pireel/ui/dialog';
import type { Composition, MediaRef } from '@pireel/studio-engine/composition';
import {
  addElementEntry,
  type ElementEntry,
  type GenElementResult,
  loadElementEntries,
  removeElementEntry,
  syncElementEntries,
} from '@pireel/studio-ui/element-history';
import {
  LibraryAssetCard,
  AssetLightbox,
  type LibraryItem,
  type PanelDragAsset,
  type PanelMediaAsset,
  RESPONSIVE_ASSET_CARD_GRID,
  dimsOf,
  dragPropsFor,
  useAudioPreview,
} from '@pireel/studio-ui/asset-card';
import { t } from '@pireel/studio-ui/i18n';
import { storeVideoPoster } from '@pireel/studio-ui/video-poster';

interface MaterialItem {
  id: string;
  url: string;
  thumb_url: string | null;
  label: string | null;
  kind: 'image' | 'video' | 'audio';
  source: string;
  width?: number | null;
  height?: number | null;
  created_at?: number;
}

type KindFilter = 'all' | 'image' | 'video' | 'audio' | 'element';
type UploadKind = 'image' | 'video' | 'audio';
const UPLOAD_KINDS: readonly UploadKind[] = ['image', 'video', 'audio'];
const UPLOAD_PAGE = 200;

async function fetchUploadPage(kind: UploadKind, before?: { before: number; beforeId: string }): Promise<{ items: LibraryItem[]; next?: { before: number; beforeId: string } } | null> {
  const cursor = before ? `&before=${before.before}&before_id=${encodeURIComponent(before.beforeId)}` : '';
  try {
    const response = await editorRequest(`/api/me/materials?tab=global&kind=${kind}&limit=${UPLOAD_PAGE}${cursor}`);
    if (!response.ok) return null;
    const body = (await response.json()) as { items?: MaterialItem[]; has_more?: boolean };
    const rows = body.items ?? [];
    const last = rows.at(-1);
    return {
      items: rows.map(materialToItem).filter((x): x is LibraryItem => !!x),
      ...(body.has_more && last?.created_at ? { next: { before: last.created_at, beforeId: last.id } } : {}),
    };
  } catch {
    return null;
  }
}
const KIND_FILTERS: { value: KindFilter; label: string }[] = [
  { value: 'all', label: 'panels.all' },
  { value: 'image', label: 'panels.image' },
  { value: 'video', label: 'panels.video' },
  { value: 'element', label: 'panels.element' },
  { value: 'audio', label: 'panels.music' },
];
const CLOUD_FILTER_ITEM_CLASS = 'pl-2 text-[10.5px] data-[state=checked]:bg-panel-2 data-[state=checked]:text-ink [&>span:first-child]:hidden';
const CLOUD_ASSET_LABEL_MAX_LENGTH = 80;

const fileDims = (f: File, kind: 'image' | 'video'): Promise<{ w: number; h: number } | null> =>
  new Promise((res) => {
    const url = URL.createObjectURL(f);
    const done = (d: { w: number; h: number } | null) => {
      URL.revokeObjectURL(url);
      res(d);
    };
    if (kind === 'video') {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.muted = true;
      v.onloadedmetadata = () => done(v.videoWidth > 0 && v.videoHeight > 0 ? { w: v.videoWidth, h: v.videoHeight } : null);
      v.onerror = () => done(null);
      v.src = url;
    } else {
      const im = new Image();
      im.onload = () => done(im.naturalWidth > 0 && im.naturalHeight > 0 ? { w: im.naturalWidth, h: im.naturalHeight } : null);
      im.onerror = () => done(null);
      im.src = url;
    }
  });

function materialToItem(it: MaterialItem): LibraryItem | null {
  if (it.kind !== 'image' && it.kind !== 'video' && it.kind !== 'audio') return null;
  return {
    id: `up:${it.id}`,
    kind: it.kind,
    origin: 'upload',
    insertUrl: imageThumb(it.url, 'original'),
    thumbSrc: it.thumb_url ?? (it.kind === 'image' ? it.url : null),
    label: it.label ?? t(it.kind === 'video' ? 'panels.untitledVideo' : it.kind === 'audio' ? 'panels.untitledAudio' : 'panels.untitledImage'),
    createdAt: it.created_at ?? 0,
    width: it.width,
    height: it.height,
    deletable: true,
    uploadId: it.id,
  };
}

function elementToItem(e: ElementEntry): LibraryItem {
  return {
    id: `el:${e.id}`,
    kind: 'element',
    origin: 'gen',
    label: e.element.label || e.prompt.slice(0, 60) || t('panels.element'),
    createdAt: e.createdAt,
    deletable: true,
    element: e.element,
    prompt: e.prompt,
  };
}

export function CloudAssetsPanel({
  comp,
  projectId,
  onInsert,
  onInsertClip,
  onInsertElement,
  onDragAsset,
  onUseAudio,
  genRefreshTick = 0,
}: {
  comp: Composition;
  projectId: string;
  onInsert: (asset: MediaRef, label?: string, dims?: { w: number; h: number }) => void;
  onInsertClip?: (asset: PanelMediaAsset) => void;
  onInsertElement: (el: GenElementResult, prompt: string) => void;
  onDragAsset?: (asset: PanelDragAsset | null) => void;
  onUseAudio?: (url: string, label?: string, sig?: string | null) => void;
  genRefreshTick?: number;
}) {
  const [kind, setKind] = useState<KindFilter>('all');
  const { playingUrl: audioPlaying, toggle: toggleAudio } = useAudioPreview();
  const [q, setQ] = useState('');
  const [uploads, setUploads] = useState<LibraryItem[]>([]);
  const [elements, setElements] = useState<ElementEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [preview, setPreview] = useState<LibraryItem | null>(null);
  const [renaming, setRenaming] = useState<LibraryItem | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const [more, setMore] = useState<Partial<Record<UploadKind, { before: number; beforeId: string }>>>({});
  const [loadingMore, setLoadingMore] = useState(false);

  const reqSeq = useRef(0);
  const loadUploads = useCallback((silent = false) => {
    const seq = ++reqSeq.current;
    if (!silent) setLoading(true);
    return Promise.all(UPLOAD_KINDS.map((k) => fetchUploadPage(k))).then((results) => {
      if (seq !== reqSeq.current) return;
      setUploads((current) => UPLOAD_KINDS.flatMap((k, index) => {
        const page = results[index];
        return page ? page.items : current.filter((it) => it.kind === k);
      }));
      setMore((current) => Object.fromEntries(UPLOAD_KINDS.flatMap((k, index) => {
        const page = results[index];
        const next = page ? page.next : current[k];
        return next ? [[k, next]] : [];
      })));
      if (!silent) setLoading(false);
    });
  }, []);

  useEffect(() => {
    void loadUploads();
  }, [reloadTick, loadUploads]);
  const loadMore = async () => {
    if (loadingMore) return;
    const seq = reqSeq.current;
    setLoadingMore(true);
    try {
      const kinds = UPLOAD_KINDS.filter((k) => more[k]);
      const results = await Promise.all(kinds.map((k) => fetchUploadPage(k, more[k])));
      if (seq !== reqSeq.current || !mountedRef.current) return;
      const seen = new Set(uploads.map((it) => it.id));
      setUploads((current) => [...current, ...results.flatMap((page) => page?.items ?? []).filter((it) => !seen.has(it.id))]);
      setMore((current) => {
        const next = { ...current };
        kinds.forEach((k, index) => {
          const page = results[index];
          if (!page) return;
          if (page.next) next[k] = page.next;
          else delete next[k];
        });
        return next;
      });
    } finally {
      if (mountedRef.current) setLoadingMore(false);
    }
  };

  const posterTriedRef = useRef(new Set<string>());
  const posterBusyRef = useRef(false);
  const [posterTick, setPosterTick] = useState(0);
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);
  useEffect(() => {
    if (posterBusyRef.current) return;
    const item = uploads.find((it) => it.kind === 'video' && !it.thumbSrc && it.uploadId && it.insertUrl && !posterTriedRef.current.has(it.uploadId));
    if (!item) return;
    const uploadId = item.uploadId!;
    posterBusyRef.current = true;
    posterTriedRef.current.add(uploadId);
    void storeVideoPoster(item.insertUrl!, item.label)
      .then(async (thumbKey) => {
        if (!thumbKey) return;
        const saved = await editorRequest(`/api/me/uploads/${encodeURIComponent(uploadId)}`, {
          method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ thumb_url: thumbKey }),
        });
        if (saved.ok && mountedRef.current) setUploads((current) => current.map((it) => (it.uploadId === uploadId ? { ...it, thumbSrc: thumbKey } : it)));
      })
      .catch((error) => console.warn('[studio-library] poster extraction failed', uploadId, error))
      .finally(() => {
        posterBusyRef.current = false;
        if (mountedRef.current) setPosterTick((n) => n + 1);
      });
  }, [uploads, posterTick]);

  useEffect(() => {
    const refresh = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') void loadUploads(true);
    };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    const timer = setInterval(refresh, 20_000);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
      clearInterval(timer);
    };
  }, [loadUploads]);

  useEffect(() => {
    let gone = false;
    setElements(loadElementEntries(projectId));
    void syncElementEntries(projectId).then((merged) => {
      if (merged && !gone) setElements(merged);
    });
    return () => {
      gone = true;
    };
  }, [genRefreshTick, projectId]);

  const items = useMemo(
    () => [...uploads, ...elements.map(elementToItem)].sort((a, b) => b.createdAt - a.createdAt),
    [uploads, elements],
  );

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter((it) => (kind === 'all' || it.kind === kind) && (!needle || it.label.toLowerCase().includes(needle)));
  }, [items, kind, q]);


  const activate = (it: LibraryItem) => {
    if (it.kind === 'audio') {
      if (it.insertUrl) toggleAudio(it.insertUrl);
      return;
    }
    setPreview(it);
  };
  const insertLabel = (it: LibraryItem) => (it.kind === 'audio' ? t('panels.useAsBgm') : t('panels.insert'));

  const doUpload = async () => {
    if (uploading) return;
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*,video/*,audio/*';
    input.onchange = async () => {
      const f = input.files?.[0];
      if (!f) return;
      const k = f.type.startsWith('video/') ? 'video' : f.type.startsWith('audio/') ? 'audio' : 'image';
      setUploading(true);
      try {
        const dims = k === 'audio' ? null : await fileDims(f, k);
        const { url } = await studioProviders().uploads.upload(f, { contentType: f.type || 'application/octet-stream', filename: f.name });
        const thumbKey = k === 'video' ? await storeVideoPoster(f, f.name).catch(() => null) : null;
        await editorRequest('/api/me/uploads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kind: k, url, label: f.name, role: 'general', mime: f.type, byte_size: f.size, ...(dims ? { width: dims.w, height: dims.h } : {}), ...(thumbKey ? { thumb_url: thumbKey } : {}) }),
        });
        setReloadTick((n) => n + 1);
        setQ('');
        toast.success(t('panels.uploadedAssets'));
      } catch {
        toast.error(t('panels.uploadFailedTryAgain'));
      } finally {
        setUploading(false);
      }
    };
    input.click();
  };

  const doDelete = async (it: LibraryItem) => {
    if (it.kind === 'element') {
      const ok = await confirm({
        title: t('panels.deleteElement'),
        description: t('panels.removedFromElementHistory'),
        tone: 'danger',
        confirmLabel: t('tools.delete_block.label'),
      });
      if (!ok) return;
      removeElementEntry(projectId, it.id.slice(3));
      setElements(loadElementEntries(projectId));
      toast.success(t('panels.deleted'));
      return;
    }
    if (!it.uploadId) return;
    const ok = await confirm({
      title: t('panels.deleteAssetConfirm'),
      description: t('panels.removedFromAssetsCopies'),
      tone: 'danger',
      confirmLabel: t('tools.delete_block.label'),
    });
    if (!ok) return;
    const prev = uploads;
    setUploads((cur) => cur.filter((x) => x.id !== it.id));
    if (preview?.id === it.id) setPreview(null);
    try {
      const r = await editorRequest(`/api/me/uploads/${encodeURIComponent(it.uploadId)}`, { method: 'DELETE' });
      if (!r.ok) throw new Error(String(r.status));
      toast.success(t('panels.deleted'));
    } catch {
      setUploads(prev);
      toast.error(t('panels.deleteFailedTryAgain'));
    }
  };

  const beginRename = (it: LibraryItem) => {
    setRenaming(it);
    setRenameDraft(it.label);
  };

  const commitRename = async () => {
    if (!renaming) return;
    const label = renameDraft.trim().slice(0, CLOUD_ASSET_LABEL_MAX_LENGTH);
    if (!label || label === renaming.label) return;

    if (renaming.kind === 'element') {
      const id = renaming.id.slice(3);
      const entry = elements.find((candidate) => candidate.id === id);
      if (!entry) return;
      addElementEntry(projectId, {
        ...entry,
        element: { ...entry.element, label },
      });
      setElements(loadElementEntries(projectId));
      setPreview((current) => (current?.id === renaming.id ? { ...current, label } : current));
      setRenaming(null);
      setRenameDraft('');
      toast.success(t('panels.assetRenamed'));
      return;
    }

    if (!renaming.uploadId) return;
    const uploadId = renaming.uploadId;
    setUploads((current) => current.map((item) => (item.uploadId === uploadId ? { ...item, label } : item)));
    setPreview((current) => (current?.uploadId === uploadId ? { ...current, label } : current));
    setRenaming(null);
    setRenameDraft('');
    try {
      const response = await editorRequest(`/api/me/uploads/${encodeURIComponent(uploadId)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ label }),
      });
      if (!response.ok) throw new Error(String(response.status));
      toast.success(t('panels.assetRenamed'));
    } catch {
      setUploads((current) =>
        current.map((item) => (item.uploadId === uploadId ? { ...item, label: renaming.label } : item)),
      );
      setPreview((current) => (current?.uploadId === uploadId ? renaming : current));
      toast.error(t('panels.renameAssetFailed'));
    }
  };

  const insertOf = (it: LibraryItem) => {
    if (it.kind === 'element') {
      if (it.element) onInsertElement(it.element, it.prompt ?? it.label);
      return;
    }
    if (!it.insertUrl) return;
    if (libraryNeedsDownload(it.insertUrl)) {
      void downloadLibraryMedia(it.insertUrl, { name: it.label, type: it.kind === 'video' ? 'video/mp4' : it.kind === 'audio' ? 'audio/mpeg' : 'image/png' });
      return;
    }
    const sig = keptLibrarySig(it.insertUrl);
    if (it.kind === 'audio') {
      onUseAudio?.(it.insertUrl, it.label, sig);
      return;
    }
    if (onInsertClip) onInsertClip({ type: it.kind as 'image' | 'video', url: it.insertUrl, label: it.label, dims: dimsOf(it), ...(sig ? { sig } : {}) });
    else onInsert({ type: it.kind as 'image' | 'video', url: it.insertUrl }, it.label, dimsOf(it));
  };

  const gridCard = (it: LibraryItem) => (
    <LibraryAssetCard
      key={it.id}
      item={it}
      playing={it.kind === 'audio' && audioPlaying === it.insertUrl}
      onActivate={() => activate(it)}
      onInsert={() => insertOf(it)}
      onRename={it.deletable && (it.uploadId || it.kind === 'element') ? () => beginRename(it) : undefined}
      onDelete={it.deletable ? () => void doDelete(it) : undefined}
      dragProps={dragPropsFor(it, onDragAsset)}
      insertLabel={insertLabel(it)}
    />
  );

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center px-2.5">
        <div className="flex w-full items-center gap-1.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                title={t('panels.filterAssets')}
                aria-label={t('panels.filterAssets')}
                className={`border-line hover:text-ink inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border transition ${
                  kind === 'all' ? 'text-ink-3' : 'bg-panel-2/35 text-ink'
                }`}
              >
                <SlidersHorizontal size={12} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={5} className="min-w-[128px]">
              <DropdownMenuRadioGroup value={kind} onValueChange={(value) => setKind(value as KindFilter)}>
                {KIND_FILTERS.map((option) => (
                  <DropdownMenuRadioItem key={option.value} value={option.value} className={CLOUD_FILTER_ITEM_CLASS}>
                    {t(option.label)}
                    {kind === option.value && <Check size={10} className="ml-auto shrink-0" />}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>

          <label className="border-line focus-within:border-accent relative min-w-0 flex-1 rounded-md border transition">
            <Search size={11} className="text-ink-4 pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('panels.searchAssets')}
              aria-label={t('panels.searchAssetsLabel')}
              className="text-ink placeholder:text-ink-4 h-[24px] w-full bg-transparent pl-5.5 pr-1.5 text-[11px] outline-none"
            />
          </label>

          <button
            type="button"
            onClick={() => void doUpload()}
            disabled={uploading}
            title={t('panels.uploadAsset')}
            aria-label={t('panels.uploadAsset')}
            className="border-line text-ink-2 hover:text-ink inline-flex h-[24px] shrink-0 items-center gap-1 whitespace-nowrap rounded-md border px-2 text-[11px] disabled:opacity-40"
          >
            {uploading ? <Loader2 size={11} className="animate-spin" /> : <Upload size={11} />}
            {t('panels.upload')}
          </button>
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-auto p-2">
        {loading && items.length === 0 ? (
          <div className="text-ink-4 flex items-center justify-center gap-2 pt-10 text-[11.5px]">
            <Loader2 size={13} className="animate-spin" /> {t('panels.loadingAssets')}
          </div>
        ) : shown.length === 0 ? (
          <div className="text-ink-4 pt-10 text-center text-[11.5px]">
            {items.length === 0 ? (
              <>
                {t('panels.noAssetsYet')}
                <br />
                {t('panels.uploadImageVideoClick')}
              </>
            ) : (
              t('panels.noMatchingAssetsTry')
            )}
          </div>
        ) : (
          <div className={RESPONSIVE_ASSET_CARD_GRID}>{shown.map(gridCard)}</div>
        )}
        {!loading && Object.keys(more).length > 0 && (
          <button
            type="button"
            onClick={() => void loadMore()}
            disabled={loadingMore}
            className="border-line text-ink-3 hover:text-ink hover:bg-panel-2/20 mt-2 inline-flex h-7 w-full items-center justify-center gap-1.5 rounded-md border text-[11px] disabled:opacity-50"
          >
            {loadingMore && <Loader2 size={11} className="animate-spin" />}
            {t('panels.loadMoreAssets')}
          </button>
        )}
      </div>

      {preview && (
        <AssetLightbox
          item={preview}
          comp={comp}
          onClose={() => setPreview(null)}
          onInsert={() => {
            insertOf(preview);
            setPreview(null);
          }}
        />
      )}
      <Dialog
        open={Boolean(renaming)}
        onOpenChange={(open) => {
          if (!open) {
            setRenaming(null);
            setRenameDraft('');
          }
        }}
      >
        <DialogContent className="bg-panel border-popup-line w-[min(420px,calc(100vw-2rem))] gap-3 p-4">
          <DialogHeader className="pr-7">
            <DialogTitle className="text-ink text-[14px]">{t('panels.renameAsset')}</DialogTitle>
          </DialogHeader>
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void commitRename();
            }}
            className="grid gap-3"
          >
            <label className="grid gap-1.5">
              <span className="text-ink-2 text-[11px] font-medium">{t('panels.assetName')}</span>
              <input
                autoFocus
                value={renameDraft}
                maxLength={CLOUD_ASSET_LABEL_MAX_LENGTH}
                onChange={(event) => setRenameDraft(event.target.value)}
                placeholder={t('panels.assetNamePlaceholder')}
                className="border-line bg-panel-2 text-ink placeholder:text-ink-4 focus:border-accent h-8 w-full rounded-md border px-2.5 text-[12px] outline-none transition-colors"
              />
            </label>
            <DialogFooter className="mt-1 flex-row justify-end gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setRenaming(null);
                  setRenameDraft('');
                }}
                className="border-line text-ink-2 hover:bg-panel-2 h-7 rounded-md border px-3 text-[11px]"
              >
                {t('panels.cancel')}
              </button>
              <button
                type="submit"
                disabled={!renameDraft.trim() || renameDraft.trim() === renaming?.label}
                className="bg-primary text-primary-foreground h-7 rounded-md px-3 text-[11px] font-medium disabled:pointer-events-none disabled:opacity-35"
              >
                {t('panels.saveName')}
              </button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
