'use client';
import { mediaAccept } from './media-formats';


import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Clapperboard, FolderOpen, Image as ImageIcon, Loader2, MoreHorizontal, Music, Search, SlidersHorizontal, Upload } from 'lucide-react';
import { toast } from '@pireel/ui/toast';
import { confirm } from '@pireel/ui/confirm';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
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
import { studioProviders } from '@pireel/studio-engine/providers';
import type { Composition, MediaRef } from '@pireel/studio-engine/composition';
import {
  sanitizeProjectContext,
  STUDIO_PROJECT_CONTEXT_SCHEMA_VERSION,
  type LocalAssetIndexEntry,
} from '@pireel/studio-engine/project-dto';
import {
  AssetCard,
  AssetCardMoreMenu,
  AssetLightbox,
  type LibraryItem,
  type PanelDragAsset,
  type PanelMediaAsset,
  RESPONSIVE_ASSET_CARD_GRID,
  dimsOf,
  dragPropsFor,
  useAudioPreview,
} from '@pireel/studio-ui/asset-card';
import { audioCoverUrl, fileMatchesSig, fileNameFromSig } from '@pireel/studio-ui/media';
import { resolveAssetBytes, resolveAssetPreview } from '@pireel/studio-ui/local-media';
import { useMediaDownload } from '@pireel/studio-ui/media-downloads';
import {
  localAssetIndexEntry,
  localAssetKindOf,
  runLocalImportSession,
  type BrowserLocalImportSource,
  type LocalAssetKind,
} from '@pireel/studio-ui/local-import-session';
import {
  folderImportTriggerProps,
  LOCAL_ASSET_LABEL_MAX_LENGTH,
  pendingLocalAssetEntries,
  reconcileLocalAssetRegistry,
  renameLocalAssetEntry,
  triggerFolderInput,
} from '@pireel/studio-ui/local-asset-folders';
import { t } from '@pireel/studio-ui/i18n';

type KindFilter = 'all' | 'image' | 'video' | 'audio';
const KIND_FILTERS: { value: KindFilter; label: string }[] = [
  { value: 'all', label: 'panels.all' },
  { value: 'image', label: 'panels.image' },
  { value: 'video', label: 'panels.video' },
  { value: 'audio', label: 'panels.music' },
];
const LOCAL_FILTER_ITEM_CLASS = 'pl-2 text-[10.5px] data-[state=checked]:bg-panel-2 data-[state=checked]:text-ink [&>span:first-child]:hidden';

type LocalKind = LocalAssetKind;

const sigName = (sig: string) => fileNameFromSig(sig);

type RegEntry = LocalAssetIndexEntry;
type AddEntry = Omit<BrowserLocalImportSource, 'type'>;
const newFolderId = () => globalThis.crypto?.randomUUID?.() ?? `folder-${Date.now()}-${Math.random().toString(36).slice(2)}`;
const regKey = (pid: string) => `studio.localAssets.${pid}`;
const normalizeReg = (value: unknown): RegEntry[] =>
  sanitizeProjectContext({ schemaVersion: STUDIO_PROJECT_CONTEXT_SCHEMA_VERSION, localAssets: value }).localAssets ?? [];
const sameReg = (a: RegEntry[], b: RegEntry[]) => JSON.stringify(a) === JSON.stringify(b);
const readReg = (pid?: string): RegEntry[] => {
  if (!pid || typeof window === 'undefined') return [];
  try {
    return normalizeReg(JSON.parse(window.localStorage.getItem(regKey(pid)) ?? '[]'));
  } catch {
    return [];
  }
};


function RestoreTile({ label, kind = 'video', sig, busy, loading, onRestore, onRename, onDelete }: { label: string; kind?: LocalKind; sig?: string | null; busy?: boolean; loading?: boolean; onRestore: () => void; onRename?: () => void; onDelete: () => void }) {
  const Icon = kind === 'image' ? ImageIcon : kind === 'audio' ? Music : Clapperboard;
  const download = useMediaDownload(sig);
  const coming = !!download || !!loading;
  const working = coming || !!busy;
  return (
    <div className={`border-line group relative w-full overflow-hidden rounded-md border border-dashed transition ${working ? '' : 'hover:border-accent'}`}>
      <button type="button" disabled={working} onClick={onRestore} title={working ? undefined : t('panels.localReconnect')} className="block w-full text-left disabled:opacity-70">
        <div className="bg-panel-2 relative flex aspect-video flex-col items-center justify-center gap-1">
          {working ? <Loader2 size={16} className="text-ink-4 animate-spin" /> : <Icon size={16} className="text-ink-4" />}
          <span className="text-ink-4 text-[10px]">
            {coming
              ? download?.fraction != null ? t('panels.downloadingPct', { pct: Math.round(download.fraction * 100) }) : t('panels.downloading')
              : busy ? t('panels.loading') : t('panels.needsReimport')}
          </span>
          {download?.fraction != null && (
            <span className="bg-line absolute inset-x-2 bottom-1.5 h-0.5 overflow-hidden rounded-full">
              <span className="bg-accent block h-full rounded-full transition-[width] duration-300 ease-out" style={{ width: `${Math.round(download.fraction * 100)}%` }} />
            </span>
          )}
        </div>
        <div className="text-ink-3 h-6 truncate px-1.5 py-1 text-[10px] leading-4">{label}</div>
      </button>
      <AssetCardMoreMenu onRename={onRename} onDelete={onDelete} />
    </div>
  );
}

const mediaDims = (url: string, kind: LocalKind): Promise<{ w: number; h: number } | null> =>
  new Promise((res) => {
    if (kind === 'audio') return res(null);
    if (kind === 'image') {
      const im = new Image();
      im.onload = () => res(im.naturalWidth > 0 && im.naturalHeight > 0 ? { w: im.naturalWidth, h: im.naturalHeight } : null);
      im.onerror = () => res(null);
      im.src = url;
      return;
    }
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.onloadedmetadata = () => res(v.videoWidth > 0 && v.videoHeight > 0 ? { w: v.videoWidth, h: v.videoHeight } : null);
    v.onerror = () => res(null);
    v.src = url;
  });

export function MyAssetsPanel({
  comp,
  projectId,
  cloudRegistry,
  registrySyncReady,
  onRegistryChange,
  onLocalAssetAvailable,
  videoSig,
  mainSourceUrl,
  hasMainSource,
  onDeleteAsset,
  isSrcLive,
  loadingSigs,
  onReconnectSource,
  onInsert,
  onInsertClip,
  onUseAudio,
  onDragAsset,
  onUseAsReference,
}: {
  onUseAsReference?: (entry: LocalAssetIndexEntry) => void;
  comp: Composition;
  projectId?: string;
  cloudRegistry?: LocalAssetIndexEntry[];
  registrySyncReady?: boolean;
  onRegistryChange?: (entries: LocalAssetIndexEntry[]) => void;
  onLocalAssetAvailable?: (asset: { sig: string; kind: LocalKind; file: File }) => void;
  videoSig?: string | null;
  mainSourceUrl?: string | null;
  hasMainSource?: boolean;
  onDeleteAsset?: (src: string | null, sig?: string | null) => boolean | void;
  isSrcLive?: (url: string) => boolean;
  loadingSigs?: ReadonlySet<string>;
  onReconnectSource?: (src: string | null, sig?: string | null) => void;
  onInsert: (asset: MediaRef, label?: string, dims?: { w: number; h: number }) => void;
  onInsertClip?: (asset: PanelMediaAsset) => void;
  onUseAudio?: (url: string, label?: string, sig?: string | null) => void;
  onDragAsset?: (asset: PanelDragAsset | null) => void;
}) {
  const [kind, setKind] = useState<KindFilter>('all');
  const [query, setQuery] = useState('');
  const [reg, setReg] = useState<RegEntry[]>(() => readReg(projectId));
  const [links, setLinks] = useState<ReadonlyMap<string, string>>(new Map());
  const linksRef = useRef<ReadonlyMap<string, string>>(new Map());
  const [covers, setCovers] = useState<ReadonlyMap<string, string>>(new Map());
  const coversRef = useRef<ReadonlyMap<string, string>>(new Map());
  const linkedFilesRef = useRef(new Map<string, File>());
  const [resolving, setResolving] = useState<ReadonlySet<string>>(new Set());
  const objectUrlsAliveRef = useRef(true);
  const coverGenerationRef = useRef(0);
  const [importing, setImporting] = useState(false);
  const [preview, setPreview] = useState<LibraryItem | null>(null);
  const [renaming, setRenaming] = useState<{ assetId: string; contentSig: string; label: string; kind: LocalKind } | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const { playingUrl: audioPlaying, toggle: toggleAudio } = useAudioPreview();
  const inputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const restoreInputRef = useRef<HTMLInputElement>(null);
  const restoreTargetRef = useRef<RegEntry | null>(null);
  const loadedProjectRef = useRef<string | undefined>(undefined);
  const normalizedCloudRegistry = useMemo(() => normalizeReg(cloudRegistry), [cloudRegistry]);
  const cloudRegistryKnown = cloudRegistry !== undefined;

  useEffect(() => {
    objectUrlsAliveRef.current = true;
    return () => {
      objectUrlsAliveRef.current = false;
      coverGenerationRef.current += 1;
      for (const url of linksRef.current.values()) URL.revokeObjectURL(url);
      for (const url of coversRef.current.values()) URL.revokeObjectURL(url);
      linksRef.current = new Map();
      coversRef.current = new Map();
      linkedFilesRef.current = new Map();
    };
  }, []);

  const regRef = useRef(reg);
  const updateReg = (fn: (r: RegEntry[]) => RegEntry[]) => {
    const next = fn(regRef.current);
    regRef.current = next;
    if (projectId) {
      try {
        window.localStorage.setItem(regKey(projectId), JSON.stringify(next));
      } catch {
      }
    }
    setReg(next);
    if (registrySyncReady) onRegistryChange?.(next);
  };

  const link = (assetId: string, url: string, file?: File) => {
    if (!objectUrlsAliveRef.current) {
      URL.revokeObjectURL(url);
      return;
    }
    if (file) linkedFilesRef.current.set(assetId, file);
    else linkedFilesRef.current.delete(assetId);
    const previous = linksRef.current.get(assetId);
    if (previous && previous !== url) URL.revokeObjectURL(previous);
    const next = new Map(linksRef.current).set(assetId, url);
    linksRef.current = next;
    setLinks(next);
  };
  const noteCover = (assetId: string, f: File, k: LocalKind) => {
    if (k !== 'audio') return;
    const generation = coverGenerationRef.current;
    void audioCoverUrl(f).then((url) => {
      if (!url) return;
      if (!objectUrlsAliveRef.current || generation !== coverGenerationRef.current) {
        URL.revokeObjectURL(url);
        return;
      }
      const previous = coversRef.current.get(assetId);
      if (previous && previous !== url) URL.revokeObjectURL(previous);
      const next = new Map(coversRef.current).set(assetId, url);
      coversRef.current = next;
      setCovers(next);
    });
  };
  const unlink = (assetId: string) => {
    const url = linksRef.current.get(assetId);
    if (!url) return;
    URL.revokeObjectURL(url);
    linkedFilesRef.current.delete(assetId);
    const next = new Map(linksRef.current);
    next.delete(assetId);
    linksRef.current = next;
    setLinks(next);
  };

  useEffect(() => {
    let dead = false;
    const projectChanged = loadedProjectRef.current !== projectId;
    loadedProjectRef.current = projectId;
    const previous = projectChanged ? [] : regRef.current;
    const entries = reconcileLocalAssetRegistry(
      projectChanged ? readReg(projectId) : previous,
      cloudRegistryKnown ? normalizedCloudRegistry : undefined,
      Boolean(registrySyncReady),
    );
    if (projectChanged || !sameReg(entries, previous)) {
      regRef.current = entries;
      setReg(entries);
      if (projectId) {
        try {
          window.localStorage.setItem(regKey(projectId), JSON.stringify(entries));
        } catch {
        }
      }
    }
    if (projectChanged) {
      coverGenerationRef.current += 1;
      for (const url of linksRef.current.values()) URL.revokeObjectURL(url);
      for (const url of coversRef.current.values()) URL.revokeObjectURL(url);
      linksRef.current = new Map();
      coversRef.current = new Map();
      linkedFilesRef.current = new Map();
      setLinks(linksRef.current);
      setCovers(coversRef.current);
    }
    void (async () => {
      const pending = pendingLocalAssetEntries(entries, new Set(linksRef.current.keys()));
      if (pending.length) setResolving(new Set(pending.map((e) => e.assetId)));
      for (const e of pending) {
        const { file: f, url: remoteUrl } = await resolveAssetPreview(e, { projectId });
        if (dead) return;
        setResolving((current) => {
          const next = new Set(current);
          next.delete(e.assetId);
          return next;
        });
        if (f) {
          link(e.assetId, URL.createObjectURL(f), f);
          noteCover(e.assetId, f, e.kind ?? 'video');
          onLocalAssetAvailable?.({ sig: e.contentSig, kind: e.kind ?? 'video', file: f });
        } else if (remoteUrl) {
          link(e.assetId, remoteUrl);
        }
      }
    })();
    return () => {
      dead = true;
    };
  }, [projectId, normalizedCloudRegistry, cloudRegistryKnown, registrySyncReady, onLocalAssetAvailable]);

  useEffect(() => {
    if (!registrySyncReady || cloudRegistryKnown) return;
    onRegistryChange?.(regRef.current);
  }, [projectId, registrySyncReady, cloudRegistryKnown, onRegistryChange]);


  interface TrackCard {
    it: LibraryItem;
    src: string | null;
    live: boolean;
  }
  const trackCards = useMemo<TrackCard[]>(() => {
    const out: TrackCard[] = [];
    const semanticLabel = (sig: string | null | undefined, fallback: string) =>
      (sig ? reg.find((entry) => entry.contentSig === sig)?.label : undefined) ?? fallback;
    if (hasMainSource || (videoSig && (comp.shots ?? []).some((s) => !s.src))) {
      const url = mainSourceUrl ?? undefined;
      out.push({
        src: null,
        live: url ? (isSrcLive?.(url) ?? true) : false,
        it: {
          id: 'src:main',
          kind: 'video',
          origin: 'upload',
          insertUrl: url,
          thumbSrc: null,
          label: semanticLabel(videoSig, (videoSig && sigName(videoSig)) || t('panels.video')),
          createdAt: 0,
          deletable: true,
          sig: videoSig,
        },
      });
    }
    const seen = new Set<string>();
    for (const s of comp.shots ?? []) {
      if (!s.src) continue;
      const key = s.srcSig ?? s.src;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push({
        src: s.src,
        live: isSrcLive?.(s.src) ?? true,
        it: {
          id: `src:${s.src}`,
          kind: 'video',
          origin: 'upload',
          insertUrl: s.src,
          thumbSrc: null,
          label: semanticLabel(s.srcSig, (s.srcSig && sigName(s.srcSig)) || t('panels.video')),
          createdAt: 0,
          deletable: true,
          sig: s.srcSig,
        },
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comp.shots, videoSig, mainSourceUrl, hasMainSource, reg]);

  const trackSrcBySig = useMemo(() => {
    const m = new Map<string, string | null>();
    for (const c of trackCards) if (c.it.sig) m.set(c.it.sig, c.src);
    return m;
  }, [trackCards]);
  const trackCardBySig = useMemo(() => {
    const m = new Map<string, TrackCard>();
    for (const card of trackCards) if (card.it.sig) m.set(card.it.sig, card);
    return m;
  }, [trackCards]);
  const registryCountByContent = useMemo(() => {
    const counts = new Map<string, number>();
    for (const entry of reg) counts.set(entry.contentSig, (counts.get(entry.contentSig) ?? 0) + 1);
    return counts;
  }, [reg]);
  const { liveImports, restoreCards } = useMemo(() => {
    const live: LibraryItem[] = [];
    const restore: RegEntry[] = [];
    for (const e of reg) {
      const trackCard = registryCountByContent.get(e.contentSig) === 1
        ? trackCardBySig.get(e.contentSig)
        : undefined;
      const url = links.get(e.assetId) ?? (trackCard?.live ? trackCard.it.insertUrl : undefined);
      if (url)
        live.push({
          id: `import:${e.assetId}`,
          kind: e.kind ?? 'video',
          origin: 'upload',
          insertUrl: url,
          thumbSrc: (e.kind ?? 'video') === 'image' ? url : (e.kind === 'audio' ? (covers.get(e.assetId) ?? null) : (e.posterKey ?? null)),
          label: e.label,
          createdAt: e.createdAt,
          width: e.w ?? null,
          height: e.h ?? null,
          deletable: true,
          sig: e.contentSig,
          localAssetId: e.assetId,
        });
      else restore.push(e);
    }
    return { liveImports: live, restoreCards: restore };
  }, [reg, links, covers, registryCountByContent, trackCardBySig]);

  const kindShows = (k: LocalKind) => kind === 'all' || kind === k;
  const hasAny = liveImports.length > 0 || trackCards.length > 0 || restoreCards.length > 0;
  const needle = query.trim().toLocaleLowerCase();
  const matchesQuery = (label: string) => !needle || label.toLocaleLowerCase().includes(needle);
  const registrySigs = useMemo(() => new Set(reg.map((entry) => entry.contentSig)), [reg]);
  const visibleImports = liveImports.filter((it) => kindShows(it.kind as LocalKind) && matchesQuery(it.label));
  const visibleTrackCards = kindShows('video')
    ? trackCards.filter((c) => !(c.it.sig && registrySigs.has(c.it.sig)) && matchesQuery(c.it.label))
    : [];
  const visibleRestoreCards = restoreCards.filter((e) => kindShows(e.kind ?? 'video') && matchesQuery(e.label));
  const hasVisible = visibleImports.length > 0 || visibleTrackCards.length > 0 || visibleRestoreCards.length > 0;


  const addEntries = async (entries: AddEntry[]) => {
    if (!entries.length || importing) return;
    setImporting(true);
    try {
      const session = await runLocalImportSession(
        entries.map((entry) => ({ type: 'browser' as const, ...entry })),
        projectId,
      );
      if (session.rejected.length) toast.error(t('panels.localVideoOnly'));
      let duplicates = 0;
      for (const asset of session.imported) {
        const existing = regRef.current.find(
          (x) => x.contentSig === asset.contentSig,
        );
        if (existing) {
          duplicates += 1;
          const url = URL.createObjectURL(asset.file);
          link(existing.assetId, url, asset.file);
          noteCover(existing.assetId, asset.file, existing.kind ?? asset.kind);
          onLocalAssetAvailable?.({ sig: asset.contentSig, kind: asset.kind, file: asset.file });
          continue;
        }
        const url = URL.createObjectURL(asset.file);
        const dims = asset.width && asset.height ? { w: asset.width, h: asset.height } : await mediaDims(url, asset.kind);
        updateReg((r) => [
          localAssetIndexEntry(asset, { width: dims?.w, height: dims?.h }),
          ...r.filter((x) => x.assetId !== asset.assetId),
        ]);
        link(asset.assetId, url, asset.file);
        noteCover(asset.assetId, asset.file, asset.kind);
        onLocalAssetAvailable?.({ sig: asset.contentSig, kind: asset.kind, file: asset.file });
      }
      if (duplicates) toast.info(t('panels.duplicateImportsSkipped', { n: duplicates }));
    } finally {
      setImporting(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const pickImport = () => inputRef.current?.click();

  const FOLDER_CAP = 500;
  const pickFolder = () => triggerFolderInput(folderInputRef.current);

  const finishReconnect = async (e: RegEntry, f: File) => {
    if (!(await fileMatchesSig(f, e.contentSig))) {
      toast.error(t('workbench.checksumMismatch'));
      return false;
    }
    const session = await runLocalImportSession([{
      type: 'browser',
      file: f,
      folder: e.folder,
      assetId: e.assetId,
    }], projectId);
    const asset = session.imported[0];
    if (!asset) return false;
    link(e.assetId, URL.createObjectURL(asset.file), asset.file);
    noteCover(e.assetId, asset.file, asset.kind);
    onLocalAssetAvailable?.({ sig: e.contentSig, kind: asset.kind, file: asset.file });
    const sameContentCount = regRef.current.filter((entry) => entry.contentSig === e.contentSig).length;
    if (sameContentCount === 1 && trackSrcBySig.has(e.contentSig)) {
      onReconnectSource?.(trackSrcBySig.get(e.contentSig) ?? null, e.contentSig);
    }
    return true;
  };

  const importFolderInputFiles = async (files: File[]) => {
    const supported = files.filter((file) => localAssetKindOf(file)).slice(0, FOLDER_CAP);
    if (!supported.length) {
      toast.info(t('panels.folderNoMedia'));
      return;
    }
    if (files.filter((file) => localAssetKindOf(file)).length > FOLDER_CAP) toast.info(t('panels.folderCapped', { n: FOLDER_CAP }));
    const folderId = newFolderId();
    const firstParts = supported[0]!.webkitRelativePath.split('/').filter(Boolean);
    const folderName = firstParts.length > 1 ? firstParts[0]! : supported[0]!.name;
    await addEntries(
      supported.map((file) => {
        const parts = file.webkitRelativePath.split('/').filter(Boolean);
        return {
          file,
          folder: {
            id: folderId,
            name: folderName,
            path: parts.length > 1 ? parts.slice(1).join('/') : file.name,
          },
        };
      }),
    );
  };

  const reconnect = async (e: RegEntry) => {
    const cached = await resolveAssetBytes(e, { projectId });
    if (cached) {
      await finishReconnect(e, cached);
      return;
    }
    restoreTargetRef.current = e;
    restoreInputRef.current?.click();
  };


  const evict = (entry: RegEntry) => {
    updateReg((r) => r.filter((x) => x.assetId !== entry.assetId));
    unlink(entry.assetId);
    const u = coversRef.current.get(entry.assetId);
    if (u) {
      URL.revokeObjectURL(u);
      const next = new Map(coversRef.current);
      next.delete(entry.assetId);
      coversRef.current = next;
      setCovers(next);
    }
  };

  const evictRestoreEntry = (entry: RegEntry) => {
    if (
      regRef.current.filter((candidate) => candidate.contentSig === entry.contentSig).length === 1 &&
      trackSrcBySig.has(entry.contentSig) &&
      onDeleteAsset?.(trackSrcBySig.get(entry.contentSig) ?? null, entry.contentSig) === false
    ) return;
    evict(entry);
  };

  const doDelete = async (it: LibraryItem, src?: string | null) => {
    const ok = await confirm({
      title: t('panels.deleteAssetConfirm'),
      description: t('panels.localDeleteBody'),
      tone: 'danger',
      confirmLabel: t('tools.delete_block.label'),
    });
    if (!ok) return;
    if (src !== undefined && onDeleteAsset?.(src, it.sig) === false) return;
    const entry = it.localAssetId
      ? regRef.current.find((candidate) => candidate.assetId === it.localAssetId)
      : it.sig
        ? regRef.current.find((candidate) => candidate.contentSig === it.sig)
        : undefined;
    if (entry) evict(entry);
    toast.success(t('panels.deleted'));
  };

  const beginRename = (assetId: string, contentSig: string, label: string, kind: LocalKind) => {
    setRenaming({ assetId, contentSig, label, kind });
    setRenameDraft(label);
  };

  const commitRename = () => {
    if (!renaming || !renameDraft.trim()) return;
    updateReg((entries) => {
      if (entries.some((entry) => entry.assetId === renaming.assetId))
        return renameLocalAssetEntry(entries, renaming.assetId, renameDraft);
      return [
        {
          assetId: renaming.assetId,
          contentSig: renaming.contentSig,
          sig: renaming.contentSig,
          label: renameDraft.trim().slice(0, LOCAL_ASSET_LABEL_MAX_LENGTH),
          kind: renaming.kind,
          createdAt: Date.now(),
        },
        ...entries,
      ];
    });
    setRenaming(null);
    setRenameDraft('');
    toast.success(t('panels.assetRenamed'));
  };


  const mediaOf = (it: LibraryItem): PanelMediaAsset => ({
    type: it.kind as 'image' | 'video',
    url: it.insertUrl!,
    label: it.label,
    dims: dimsOf(it),
    sig: it.sig,
    localAssetId: it.localAssetId,
  });
  const freshItem = async (it: LibraryItem): Promise<LibraryItem> => {
    const entry = regRef.current.find((candidate) => candidate.assetId === it.localAssetId);
    if (!it.insertUrl?.startsWith('blob:') && entry?.cloudKey) {
      const url = await studioProviders().accountMedia.previewUrl(entry.contentSig, { cloudKey: entry.cloudKey });
      if (url) { link(entry.assetId, url); return { ...it, insertUrl: url, ...(it.kind === 'image' ? { thumbSrc: url } : {}) }; }
    }
    return it;
  };
  const insertOf = async (item: LibraryItem) => {
    const it = await freshItem(item);
    if (!it.insertUrl) return;
    if (it.kind === 'audio') {
      onUseAudio?.(it.insertUrl, it.label, it.sig);
      return;
    }
    if (onInsertClip) onInsertClip(mediaOf(it));
    else onInsert({ type: it.kind as 'image' | 'video', url: it.insertUrl }, it.label, dimsOf(it));
  };
  const activate = async (item: LibraryItem) => {
    const it = await freshItem(item);
    if (it.kind === 'audio') {
      if (it.insertUrl) toggleAudio(it.insertUrl);
    } else setPreview(it);
  };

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
                  <DropdownMenuRadioItem key={option.value} value={option.value} className={LOCAL_FILTER_ITEM_CLASS}>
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
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t('panels.searchAssets')}
              aria-label={t('panels.searchAssetsLabel')}
              className="text-ink placeholder:text-ink-4 h-[24px] w-full bg-transparent pl-5.5 pr-1.5 text-[11px] outline-none"
            />
          </label>

          <div className="flex shrink-0 items-center">
            <button
              type="button"
              onClick={pickImport}
              disabled={importing}
              className="border-line text-ink-2 hover:text-ink inline-flex h-[24px] shrink-0 items-center gap-1 whitespace-nowrap rounded-l-md border px-2 text-[11px] disabled:opacity-40"
            >
              {importing ? <Loader2 size={11} className="animate-spin" /> : <Upload size={11} />}
              {t('panels.import')}
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  disabled={importing}
                  title={t('panels.moreImportOptions')}
                  aria-label={t('panels.moreImportOptions')}
                  className="border-line text-ink-3 hover:text-ink -ml-px inline-flex h-[24px] w-[25px] shrink-0 items-center justify-center rounded-r-md border disabled:opacity-40"
                >
                  <MoreHorizontal size={12} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" sideOffset={5} className="min-w-[132px]">
                <DropdownMenuItem {...folderImportTriggerProps(() => void pickFolder())}>
                  <FolderOpen size={13} /> {t('panels.importFolder')}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto p-2">
        {!hasAny ? (
          <div className="border-line text-ink-4 flex w-full flex-col items-center justify-center gap-3 rounded-md border border-dashed px-3 py-9">
            {importing ? <Loader2 size={18} className="animate-spin" /> : <Upload size={18} />}
            <span className="text-[11.5px]">{t('panels.noLocalAssets')}</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={pickImport}
                disabled={importing}
                className="bg-accent text-accent-foreground inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[11px] font-medium transition-opacity hover:opacity-90 disabled:cursor-wait disabled:opacity-50"
              >
                <Upload size={11} />
                {t('panels.uploadFile')}
              </button>
              <button
                type="button"
                onClick={() => void pickFolder()}
                disabled={importing}
                className="border-line text-ink-2 hover:bg-panel inline-flex h-7 items-center gap-1.5 rounded-md border px-2.5 text-[11px] font-medium transition-colors disabled:cursor-wait disabled:opacity-50"
              >
                <FolderOpen size={11} />
                {t('panels.chooseFolder')}
              </button>
            </div>
          </div>
        ) : !hasVisible ? (
          <div className="text-ink-4 flex h-24 items-center justify-center px-4 text-center text-[11px]">{t('panels.noMatchingAssetsTry')}</div>
        ) : (
          <div className={RESPONSIVE_ASSET_CARD_GRID}>
            {visibleImports.map((it) => (
                <div key={it.id} className="group relative">
                  <AssetCard
                    item={it}
                    loading={!!it.sig && loadingSigs?.has(it.sig)}
                    playing={it.kind === 'audio' && audioPlaying === it.insertUrl}
                    onActivate={() => activate(it)}
                    onInsert={() => insertOf(it)}
                    onRename={it.localAssetId && it.sig
                      ? () => beginRename(it.localAssetId!, it.sig!, it.label, it.kind as LocalKind)
                      : undefined}
                    onUseAsReference={onUseAsReference && it.localAssetId && it.kind !== 'audio'
                      ? () => {
                          const entry = regRef.current.find((candidate) => candidate.assetId === it.localAssetId);
                          if (entry) onUseAsReference(entry);
                        }
                      : undefined}
                    onDelete={() => void doDelete(
                      it,
                      it.sig && registryCountByContent.get(it.sig) === 1 && trackSrcBySig.has(it.sig)
                        ? trackSrcBySig.get(it.sig)!
                        : undefined,
                    )}
                    dragProps={dragPropsFor(it, onDragAsset)}
                    insertLabel={it.kind === 'audio' ? t('panels.useAsBgm') : t('panels.insert')}
                  />
                </div>
              ))}
            {visibleTrackCards.map((c) =>
                c.live ? (
                  <AssetCard
                    key={c.it.id}
                    item={c.it}
                    loading={!!c.it.sig && loadingSigs?.has(c.it.sig)}
                    onActivate={() => activate(c.it)}
                    onInsert={() => insertOf(c.it)}
                    onRename={c.it.sig && registryCountByContent.get(c.it.sig) === 1
                      ? (() => {
                          const entry = reg.find((candidate) => candidate.contentSig === c.it.sig);
                          return entry ? () => beginRename(entry.assetId, entry.contentSig, c.it.label, 'video') : undefined;
                        })()
                      : undefined}
                    onDelete={() => void doDelete(c.it, c.src)}
                    dragProps={dragPropsFor(c.it, onDragAsset)}
                    insertLabel={t('panels.insert')}
                  />
                ) : (
                  <RestoreTile
                    key={c.it.id}
                    label={c.it.label}
                    sig={c.it.sig}
                    loading={!!c.it.sig && loadingSigs?.has(c.it.sig)}
                    onRestore={() => onReconnectSource?.(c.src, c.it.sig)}
                    onRename={c.it.sig && registryCountByContent.get(c.it.sig) === 1
                      ? (() => {
                          const entry = reg.find((candidate) => candidate.contentSig === c.it.sig);
                          return entry ? () => beginRename(entry.assetId, entry.contentSig, c.it.label, 'video') : undefined;
                        })()
                      : undefined}
                    onDelete={() => void doDelete(c.it, c.src)}
                  />
                ),
              )}
            {visibleRestoreCards.map((e) => (
                <RestoreTile
                  key={`restore:${e.assetId}`}
                  label={e.label}
                  kind={e.kind ?? 'video'}
                  sig={e.contentSig}
                  loading={loadingSigs?.has(e.contentSig)}
                  busy={resolving.has(e.assetId)}
                  onRestore={() => void reconnect(e)}
                  onRename={() => beginRename(e.assetId, e.contentSig, e.label, e.kind ?? 'video')}
                  onDelete={() => evictRestoreEntry(e)}
                />
              ))}
          </div>
        )}
        <input
          ref={inputRef}
          data-media-import
          type="file"
          accept={mediaAccept('video', 'image', 'audio')}
          multiple
          className="hidden"
          onChange={(e) => void addEntries(Array.from(e.target.files ?? []).map((file) => ({ file })))}
        />
        <input
          ref={folderInputRef}
          type="file"
          multiple
          className="hidden"
          {...({ webkitdirectory: '' } as Record<string, string>)}
          onChange={(event) => {
            const files = Array.from(event.target.files ?? []);
            event.target.value = '';
            void importFolderInputFiles(files);
          }}
        />
        <input
          ref={restoreInputRef}
          type="file"
          accept={mediaAccept('video', 'image', 'audio')}
          className="hidden"
          onChange={(event) => {
            const target = restoreTargetRef.current;
            const file = event.target.files?.[0];
            restoreTargetRef.current = null;
            event.target.value = '';
            if (target && file) void finishReconnect(target, file);
          }}
        />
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
              commitRename();
            }}
            className="grid gap-3"
          >
            <label className="grid gap-1.5">
              <span className="text-ink-2 text-[11px] font-medium">{t('panels.assetName')}</span>
              <input
                autoFocus
                value={renameDraft}
                maxLength={LOCAL_ASSET_LABEL_MAX_LENGTH}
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
