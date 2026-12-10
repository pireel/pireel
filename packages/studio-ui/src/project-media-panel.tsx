'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent, type ReactNode } from 'react';
import {
  AlertTriangle,
  AudioLines,
  Check,
  ChevronRight,
  ExternalLink,
  File as FileIcon,
  FileText,
  Folder,
  FolderOpen,
  FolderPen,
  FolderPlus,
  FolderX,
  Clapperboard,
  Layers,
  Library,
  LayoutGrid,
  Link2Off,
  List,
  Loader2,
  MoreHorizontal,
  Palette,
  Pencil,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload,
  FolderInput,
  MinusCircle,
} from 'lucide-react';
import { toast } from '@pireel/ui/toast';
import { confirm } from '@pireel/ui/confirm';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@pireel/ui/dropdown-menu';
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@pireel/ui/dialog';
import { studioProviders, type ProjectFolderFile, type ProjectFolderProvider, type ProjectFolderView } from '@pireel/studio-engine/providers';
import type { Composition, MediaRef } from '@pireel/studio-engine/composition';
import { sanitizeProjectContext, STUDIO_PROJECT_CONTEXT_SCHEMA_VERSION, type LocalAssetIndexEntry } from '@pireel/studio-engine/project-dto';
import {
  AssetLightbox,
  AudioTile,
  RESPONSIVE_ASSET_CARD_GRID,
  RowThumb,
  TileThumb,
  dimsOf,
  dragPropsFor,
  fmtDur,
  useAudioPreview,
  type LibraryItem,
  type PanelDragAsset,
  type PanelMediaAsset,
} from './asset-card';
import { audioCoverUrl } from './media';
import { extractVideoPoster } from './video-poster';
import { resolveAssetPreview } from './local-media';
import { localAssetIndexEntry, localAssetKindOf, runLocalImportSession } from './local-import-session';
import { indexProgress, libraryPictureKey, pictureMoments, type PictureMoment } from './frame-search';
import { PeopleStrip, PersonBar, PersonChips, personPieces, useProjectPeople } from './media-people';
import { t } from './i18n';

export const MEDIA_FOLDER = 'media';
const GENERATED_FOLDER = 'generated';
const PROJECT_TAB = 'project';
const LAYOUT_KEY = 'studio-media-layout';
const BROWSE_KEY = 'studio-media-browse';
const LABEL_MAX = 80;
const SEARCH_DELAY_MS = 250;
const PERSON_PIECES_PAGE = 24;
const CJK = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/;
const WAIT_RETRY_MS = 1_500;

type KindFilter = 'all' | 'video' | 'image' | 'audio';
type UseFilter = 'all' | 'used' | 'unused';
type Layout = 'grid' | 'list';

export interface ProjectMediaElsewhere {
  id: string;
  label: string;
  render: () => ReactNode;
}

const SIG_KEYS = new Set(['localSig', 'contentSig', 'videoSig', 'srcSig']);

export function usedSigsOf(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const item of value) usedSigsOf(item, found);
  else if (value && typeof value === 'object') {
    for (const [key, item] of Object.entries(value)) {
      if (SIG_KEYS.has(key) && typeof item === 'string' && item) found.add(item);
      else if (item && typeof item === 'object') usedSigsOf(item, found);
    }
  }
  return found;
}

export const folderName = (path: string) => path.split('/').pop() ?? path;
const APP_FOLDERS = ['docs', 'generated', 'library', 'renders', 'luts'];
const isPlain = (item: Pick<ProjectFolderFile, 'kind'>) => item.kind === 'file' || item.kind === 'doc';
export const isMediaFolder = (path: string, root = MEDIA_FOLDER) => (root ? path === root || path.startsWith(`${root}/`) : !APP_FOLDERS.includes(path.split('/')[0]!));
export const groupOfFolder = (path: string, root = MEDIA_FOLDER) => (path === root ? '' : root ? path.slice(root.length + 1) : path);
const folderOfGroup = (group: string, root: string) => [root, group].filter(Boolean).join('/');
const depthOf = (path: string, root: string) => (!path ? 0 : !root && isMediaFolder(path, root) ? path.split('/').length : path.split('/').length - 1);
const childOf = (path: string, parent: string, root: string) => path !== parent && (parent ? path.startsWith(`${parent}/`) : isMediaFolder(path, root)) && depthOf(path, root) === depthOf(parent, root) + 1;
const parentOf = (path: string) => path.split('/').slice(0, -1).join('/');
const byName = (a: ProjectFolderFile, b: ProjectFolderFile) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' });
const sizeText = (bytes: number) => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : bytes >= 1e6 ? `${Math.round(bytes / 1e6)} MB` : bytes >= 1e3 ? `${Math.round(bytes / 1e3)} KB` : `${bytes} B`);
const extensionOf = (name: string) => {
  const dot = name.lastIndexOf('.');
  return dot > 0 && name.length - dot <= 6 ? name.slice(dot + 1).toUpperCase() : '';
};
const kept = (key: string): string | null => {
  try { return window.localStorage.getItem(key); } catch { return null; }
};
const keep = (key: string, value: string) => {
  try { window.localStorage.setItem(key, value); } catch {}
};
const TOOL_BUTTON = 'hover:bg-panel-2/50 hover:text-ink inline-flex size-6 shrink-0 items-center justify-center rounded-md transition-colors';
const TOP_FOLDER_KEYS: Record<string, string> = { media: 'panels.folderMedia', generated: 'panels.folderGenerated', library: 'panels.folderLibrary', renders: 'panels.folderRenders', luts: 'panels.folderLuts' };
const folderTitle = (path: string) => (!path ? t('panels.folderMedia') : TOP_FOLDER_KEYS[path] ? t(TOP_FOLDER_KEYS[path]) : folderName(path));

interface FolderNews {
  added: NonNullable<ProjectFolderView['added']>;
  removed: string[];
  renamed: Record<string, string>;
}

export function useProjectFolder(projectId: string | undefined, given?: ProjectFolderProvider): {
  provider: ProjectFolderProvider;
  view: ProjectFolderView | null | undefined;
  setView: (view: ProjectFolderView | null) => void;
  refresh: () => Promise<void>;
  taken: () => void;
} {
  const provider = given ?? studioProviders().projectFolder;
  const [view, setView] = useState<ProjectFolderView | null | undefined>(projectId ? undefined : null);
  const ticket = useRef(0);
  const news = useRef<FolderNews>({ added: [], removed: [], renamed: {} });
  const withNews = useCallback(<T extends ProjectFolderView | null | undefined>(seen: T): T => {
    if (!seen) return seen;
    const { added, removed, renamed } = news.current;
    const { added: _added, removed: _removed, renamed: _renamed, ...rest } = seen;
    return { ...rest, ...(added.length ? { added } : {}), ...(removed.length ? { removed } : {}), ...(Object.keys(renamed).length ? { renamed } : {}) } as T;
  }, []);
  const refresh = useCallback(async () => {
    if (!projectId) {
      setView(null);
      return;
    }
    const mine = ++ticket.current;
    const next = await provider.view(projectId).catch(() => null);
    const told = !!next && !!(next.added?.length || next.removed?.length || Object.keys(next.renamed ?? {}).length);
    if (next && told) {
      const came = new Set((next.added ?? []).map((entry) => entry.assetId));
      const gone = new Set(next.removed ?? []);
      news.current = {
        added: [...news.current.added.filter((entry) => !came.has(entry.assetId) && !gone.has(entry.assetId)), ...(next.added ?? [])],
        removed: [...new Set([...news.current.removed.filter((id) => !came.has(id)), ...gone])],
        renamed: { ...news.current.renamed, ...(next.renamed ?? {}) },
      };
    }
    if (mine === ticket.current) setView(withNews(next));
    else if (told) setView((current) => withNews(current));
  }, [provider, projectId, withNews]);
  const taken = useCallback(() => {
    news.current = { added: [], removed: [], renamed: {} };
  }, []);
  useEffect(() => {
    void refresh();
    if (!projectId) return;
    const again = () => void refresh();
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, [provider, projectId, refresh]);
  const real = !!view && !view.waiting;
  const waiting = !!view?.waiting;
  useEffect(() => {
    if (!projectId || !real) return;
    return provider.watch(projectId, () => void refresh());
  }, [provider, projectId, real, refresh]);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => void refresh(), WAIT_RETRY_MS);
    return () => clearTimeout(timer);
  }, [waiting, view, refresh]);
  return { provider, view, setView, refresh, taken };
}

const normalizeIndex = (value: unknown): LocalAssetIndexEntry[] =>
  sanitizeProjectContext({ schemaVersion: STUDIO_PROJECT_CONTEXT_SCHEMA_VERSION, localAssets: value }).localAssets ?? [];

interface Resolved {
  url: string;
  file?: File;
  thumb?: string | null;
}

export function ProjectMediaPanel({
  comp,
  projectId,
  folder,
  localAssetIndex,
  localAssetIndexSyncReady,
  onLocalAssetIndexChange,
  onLocalAssetAvailable,
  onInsert,
  onInsertClip,
  onUseAudio,
  onDragAsset,
  onUseAsReference,
  onMediaReplaced,
  elsewhere = [],
  manage = true,
  onOpenFile,
}: {
  comp: Composition;
  manage?: boolean;
  onOpenFile?: (file: ProjectFolderFile) => void;
  projectId: string;
  folder: ReturnType<typeof useProjectFolder>;
  onMediaReplaced?: (swaps: ReadonlyArray<{ from: string; to: string }>) => void;
  localAssetIndex?: LocalAssetIndexEntry[];
  localAssetIndexSyncReady?: boolean;
  onLocalAssetIndexChange?: (entries: LocalAssetIndexEntry[]) => void;
  onLocalAssetAvailable?: (asset: { sig: string; kind: 'video' | 'image' | 'audio'; file: File }) => void;
  onInsert: (asset: MediaRef, label?: string, dims?: { w: number; h: number }) => void;
  onInsertClip?: (asset: PanelMediaAsset) => void;
  onUseAudio?: (url: string, label?: string, sig?: string | null) => void;
  onDragAsset?: (asset: PanelDragAsset | null) => void;
  onUseAsReference?: (entry: LocalAssetIndexEntry) => void;
  elsewhere?: ProjectMediaElsewhere[];
}) {
  const { provider, view, setView, refresh, taken } = folder;
  const [tab, setTab] = useState<string>(PROJECT_TAB);
  const [place, setPlace] = useState<string | null>(null);
  const [kind, setKind] = useState<KindFilter>('all');
  const [use, setUse] = useState<UseFilter>('all');
  const [layout, setLayout] = useState<Layout>(() => (kept(LAYOUT_KEY) === 'list' ? 'list' : 'grid'));
  const [browse, setBrowse] = useState<'folders' | 'flat'>(() => (kept(BROWSE_KEY) === 'flat' ? 'flat' : 'folders'));
  const moving = useRef<string | null>(null);
  const [dropOn, setDropOn] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [spoken, setSpoken] = useState<ReadonlyArray<{ path: string; at: number; to?: number; text: string }>>([]);
  const [moments, setMoments] = useState<ReadonlyArray<PictureMoment>>([]);
  const [looking, setLooking] = useState(false);
  const [hoverOpen, setHoverOpen] = useState(false);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const indexing = useSyncExternalStore(indexProgress.subscribe, indexProgress.get, indexProgress.get);
  const [searchModel] = useState(() => studioProviders().frameSearchModel);
  const [modelState, setModelState] = useState(() => searchModel?.state() ?? null);
  useEffect(() => {
    if (!searchModel) return;
    const read = () => setModelState((before) => {
      const now = searchModel.state();
      return before && before.status === now.status && before.bytes === now.bytes && before.received === now.received ? before : now;
    });
    read();
    return searchModel.subscribe(read);
  }, [searchModel]);
  const [importing, setImporting] = useState(false);
  const [preview, setPreview] = useState<LibraryItem | null>(null);
  const [renaming, setRenaming] = useState<ProjectFolderFile | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [folderDialog, setFolderDialog] = useState<{ mode: 'create' | 'rename'; folder: string } | null>(null);
  const [folderDraft, setFolderDraft] = useState('');
  const [resolved, setResolved] = useState<ReadonlyMap<string, Resolved>>(new Map());
  const resolvedRef = useRef(new Map<string, Resolved>());
  const triedRef = useRef(new Set<string>());
  const aliveRef = useRef(true);
  const inputRef = useRef<HTMLInputElement>(null);
  const indexRef = useRef<LocalAssetIndexEntry[]>(normalizeIndex(localAssetIndex ?? []));
  const [index, setIndex] = useState(indexRef.current);
  const { playingUrl, toggle: toggleAudio } = useAudioPreview();

  useEffect(() => {
    if (localAssetIndex === undefined) return;
    const next = normalizeIndex(localAssetIndex);
    indexRef.current = next;
    setIndex(next);
  }, [localAssetIndex]);

  const updateIndex = useCallback((change: (entries: LocalAssetIndexEntry[]) => LocalAssetIndexEntry[]) => {
    const next = change(indexRef.current);
    if (next === indexRef.current) return;
    indexRef.current = next;
    setIndex(next);
    if (localAssetIndexSyncReady) onLocalAssetIndexChange?.(next);
  }, [localAssetIndexSyncReady, onLocalAssetIndexChange]);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      for (const item of resolvedRef.current.values()) {
        if (item.url.startsWith('blob:')) URL.revokeObjectURL(item.url);
        if (item.thumb?.startsWith('blob:')) URL.revokeObjectURL(item.thumb);
      }
      resolvedRef.current = new Map();
    };
  }, []);

  useEffect(() => {
    if (!view || !localAssetIndexSyncReady) return;
    const removed = new Set(view.removed ?? []);
    const renamed = view.renamed ?? {};
    const added = normalizeIndex(view.added ?? []);
    if (!removed.size && !Object.keys(renamed).length && !added.length) return;
    updateIndex((entries) => {
      const kept = entries.filter((entry) => !removed.has(entry.assetId)).map((entry) => (renamed[entry.assetId] ? { ...entry, label: renamed[entry.assetId]! } : entry));
      const fresh = added.filter((entry) => !kept.some((known) => known.assetId === entry.assetId || known.contentSig === entry.contentSig));
      const changed = fresh.length || kept.length !== entries.length || Object.keys(renamed).some((id) => entries.some((entry) => entry.assetId === id && entry.label !== renamed[id]));
      return changed ? [...fresh, ...kept] : entries;
    });
    taken();
  }, [view, localAssetIndexSyncReady, updateIndex, taken]);

  const replacedRef = useRef(onMediaReplaced);
  replacedRef.current = onMediaReplaced;
  useEffect(() => {
    if (view?.replaced?.length && localAssetIndexSyncReady) replacedRef.current?.(view.replaced);
  }, [view, localAssetIndexSyncReady]);

  const byAsset = useMemo(() => new Map(index.map((entry) => [entry.assetId, entry])), [index]);
  const bySig = useMemo(() => new Map(index.map((entry) => [entry.contentSig, entry])), [index]);
  const used = useMemo(() => usedSigsOf(comp), [comp]);
  const files = useMemo(() => view?.files ?? [], [view]);
  const folders = useMemo(() => view?.folders ?? [], [view]);
  const root = view?.root ?? MEDIA_FOLDER;
  const inMedia = (path: string) => isMediaFolder(path, root);
  const groupOf = (path: string) => groupOfFolder(path, root);
  const placeIsFolder = place !== null && place !== root && folders.some((item) => item.path === place);
  const other = elsewhere.find((item) => item.id === tab);

  useEffect(() => {
    if (view && place !== null && !placeIsFolder) setPlace(null);
  }, [view, place, placeIsFolder]);
  useEffect(() => {
    if (tab !== PROJECT_TAB && !other) setTab(PROJECT_TAB);
  }, [tab, other]);

  const remember = useCallback((sig: string, value: Resolved) => {
    const previous = resolvedRef.current.get(sig);
    if (previous?.url.startsWith('blob:') && previous.url !== value.url) URL.revokeObjectURL(previous.url);
    const next = new Map(resolvedRef.current).set(sig, value);
    resolvedRef.current = next;
    setResolved(next);
  }, []);

  useEffect(() => {
    let dead = false;
    const wanted = files.filter((item): item is ProjectFolderFile & { kind: 'video' | 'image' | 'audio' } => !!item.sig && item.kind !== 'lut' && !isPlain(item) && !triedRef.current.has(item.sig));
    if (!wanted.length) return;
    void (async () => {
      for (const item of wanted) {
        if (dead || !aliveRef.current) return;
        const sig = item.sig!;
        if (triedRef.current.has(sig)) continue;
        triedRef.current.add(sig);
        const entry = (item.assetId && byAsset.get(item.assetId)) || bySig.get(sig);
        const found = await resolveAssetPreview({ assetId: entry?.assetId ?? item.assetId ?? sig, contentSig: sig, label: item.name, cloudKey: entry?.cloudKey }, { projectId }).catch(() => ({ file: null, url: null }));
        if (!aliveRef.current) return;
        if (found.file) {
          const url = URL.createObjectURL(found.file);
          remember(sig, { url, file: found.file, thumb: item.kind === 'image' ? url : entry?.posterKey ?? null });
          onLocalAssetAvailable?.({ sig, kind: item.kind, file: found.file });
          if (item.kind === 'audio') {
            const cover = await audioCoverUrl(found.file).catch(() => null);
            if (cover && aliveRef.current) remember(sig, { ...resolvedRef.current.get(sig)!, thumb: cover });
          } else if (item.kind === 'video' && !entry?.posterKey) {
            const poster = await extractVideoPoster(found.file).catch(() => null);
            if (poster && aliveRef.current) remember(sig, { ...resolvedRef.current.get(sig)!, thumb: URL.createObjectURL(poster) });
          }
        } else if (found.url) {
          remember(sig, { url: found.url, thumb: item.kind === 'image' ? found.url : entry?.posterKey ?? null });
        }
      }
    })();
    return () => {
      dead = true;
    };
  }, [files, byAsset, bySig, projectId, remember, onLocalAssetAvailable]);

  const needle = query.trim().toLocaleLowerCase();
  useEffect(() => {
    if (!needle) {
      setSpoken([]);
      setMoments([]);
      setLooking(false);
      return;
    }
    let dead = false;
    setLooking(true);
    const timer = setTimeout(() => {
      const sources = studioProviders().frameSearch && needle.length >= (CJK.test(needle) ? 2 : 3) ? files.filter((item) => item.sig && (item.kind === 'video' || item.kind === 'image')).map((item) => ({ id: item.path, keys: [item.sig!, libraryPictureKey(item.sig!)] })) : [];
      void Promise.all([
        provider.search(projectId, needle).catch(() => []),
        sources.length ? pictureMoments(needle, sources).catch(() => []) : [],
      ]).then(([hits, found]) => {
        if (dead) return;
        setSpoken(hits);
        setMoments(found);
        setLooking(false);
      });
    }, SEARCH_DELAY_MS);
    return () => {
      dead = true;
      clearTimeout(timer);
    };
  }, [needle, provider, projectId, files, indexing.total]);

  const filterOn = kind !== 'all' || use !== 'all';
  const finding = !!needle || filterOn;
  const cast = useProjectPeople(projectId, index, indexing.total <= indexing.done);
  const [personId, setPersonId] = useState<string | null>(null);
  const [piecesShown, setPiecesShown] = useState(PERSON_PIECES_PAGE);
  const person = needle ? null : cast.people.find((one) => one.id === personId) ?? null;
  const pickPerson = (id: string | null) => {
    setPersonId(id);
    setPiecesShown(PERSON_PIECES_PAGE);
    if (id) setQuery('');
  };
  const isUsed = (item: ProjectFolderFile) => !!item.sig && used.has(item.sig);
  const fits = (item: ProjectFolderFile) => (kind === 'all' || item.kind === kind) && (use === 'all' || (!!item.sig && isUsed(item) === (use === 'used')));
  const found = finding ? files.filter((item) => fits(item) && (!needle || item.name.toLocaleLowerCase().includes(needle))).sort(byName) : [];
  const byPath = new Map(files.map((item) => [item.path, item] as const));
  const seen = needle ? moments.flatMap((moment) => { const file = byPath.get(moment.id); return file && fits(file) ? [{ moment, file }] : []; }) : [];
  const named = needle ? cast.people.filter((one) => one.name?.toLocaleLowerCase().includes(needle)) : [];
  const fileOfAsset = useMemo(() => {
    const out = new Map<string, ProjectFolderFile>();
    for (const item of files) {
      const entry = item.sig ? bySig.get(item.sig) : undefined;
      if (entry) out.set(entry.assetId, item);
    }
    return out;
  }, [files, bySig]);
  const pieces = person ? personPieces(person).flatMap((piece) => {
    const file = fileOfAsset.get(piece.assetId);
    return file && fits(file) ? [{ moment: { id: file.path, at: piece.to > piece.from ? piece.from + Math.min(1, (piece.to - piece.from) / 2) : piece.from, from: piece.from, to: piece.to, score: 1 }, file }] : [];
  }) : [];
  const said = needle ? spoken.flatMap((hit) => { const file = byPath.get(hit.path); return file && fits(file) ? [{ hit, file }] : []; }) : [];
  const filesIn = (path: string) => {
    const own = files.filter((item) => item.folder === path);
    return inMedia(path) ? own.sort((a, b) => Number(isPlain(a)) - Number(isPlain(b)) || byName(a, b)) : own.sort((a, b) => b.modifiedAt - a.modifiedAt || byName(a, b));
  };
  const foldersIn = (path: string) => folders.filter((item) => childOf(item.path, path, root));
  const mediaFolders = folders.filter((item) => inMedia(item.path));
  const listed = folders.filter((item) => depthOf(item.path, root) === 0);
  const appFolders = listed.filter((item) => item.path !== root && item.count > 0);
  const bare = !files.length && !folders.some((item) => depthOf(item.path, root) > 0);
  const crumbs = place === null ? [] : (() => {
    const inside = root !== '' && place.startsWith(`${root}/`);
    const names = (inside ? place.slice(root.length + 1) : place).split('/');
    return names.map((name, index) => {
      const path = [inside ? root : '', ...names.slice(0, index + 1)].filter(Boolean).join('/');
      return { name: index === 0 && !inMedia(path) ? folderTitle(path) : name, path };
    });
  })();
  const chooseBrowse = (next: 'folders' | 'flat') => {
    setBrowse(next);
    setPlace(null);
    keep(BROWSE_KEY, next);
  };
  const chooseLayout = (next: Layout) => {
    setLayout(next);
    keep(LAYOUT_KEY, next);
  };
  const metaOf = (item: ProjectFolderFile) => {
    const entry = item.assetId ? byAsset.get(item.assetId) : undefined;
    return [
      entry?.durationSec ? fmtDur(entry.durationSec) : null,
      entry?.w && entry.h ? `${entry.w}×${entry.h}` : null,
      item.offline || !item.size ? null : sizeText(item.size),
    ].filter(Boolean).join(' · ');
  };

  const itemOf = (item: ProjectFolderFile): LibraryItem => {
    const entry = item.assetId ? byAsset.get(item.assetId) : undefined;
    const media = item.sig ? resolved.get(item.sig) : undefined;
    return {
      id: item.path,
      kind: item.kind === 'lut' || item.kind === 'file' || item.kind === 'doc' ? 'image' : item.kind,
      origin: 'upload',
      insertUrl: media?.url ?? item.url,
      thumbSrc: media?.thumb ?? (item.kind === 'image' ? item.url ?? null : null),
      label: item.name,
      createdAt: item.modifiedAt,
      width: entry?.w ?? null,
      height: entry?.h ?? null,
      deletable: true,
      sig: item.sig,
      localAssetId: entry ? entry.assetId : null,
    };
  };

  const insert = (item: ProjectFolderFile) => {
    const it = itemOf(item);
    if (!it.insertUrl) return;
    if (it.kind === 'audio') onUseAudio?.(it.insertUrl, it.label, it.sig);
    else if (onInsertClip) onInsertClip({ type: it.kind as 'image' | 'video', url: it.insertUrl, label: it.label, dims: dimsOf(it), sig: it.sig, localAssetId: it.localAssetId });
    else onInsert({ type: it.kind as 'image' | 'video', url: it.insertUrl }, it.label, dimsOf(it));
  };

  const open = (item: ProjectFolderFile) => {
    void provider.open(projectId, item.path).then((opened) => { if (!opened) toast.error(t('panels.openFailed')); }, (error) => fail(error, 'panels.openFailed'));
  };

  const activate = (item: ProjectFolderFile) => {
    if (onOpenFile) {
      onOpenFile(item);
      return;
    }
    if (isPlain(item)) {
      open(item);
      return;
    }
    if (item.offline && item.source === 'link') {
      void relink(item);
      return;
    }
    const it = itemOf(item);
    if (it.kind === 'audio') {
      if (it.insertUrl) toggleAudio(it.insertUrl);
    } else if (it.insertUrl) setPreview(it);
  };

  const evict = (ids: readonly string[]) => {
    if (!ids.length) return;
    const gone = new Set(ids);
    updateIndex((entries) => (entries.some((entry) => gone.has(entry.assetId)) ? entries.filter((entry) => !gone.has(entry.assetId)) : entries));
  };

  const fail = (error: unknown, message: string) => {
    console.warn('[studio-assets] the project folder could not be changed', error);
    toast.error(t(message));
  };

  const addFiles = async (picked: File[], into: string) => {
    if (!picked.length || importing) return;
    setImporting(true);
    try {
      if (!manage) {
        await provider.add(projectId, picked, inMedia(into) ? into : root);
        await refresh();
        return;
      }
      const plain = picked.filter((file) => !localAssetKindOf(file));
      if (plain.length) await provider.add(projectId, plain, inMedia(into) ? into : root);
      const session = await runLocalImportSession(picked.filter((file) => localAssetKindOf(file)).map((file) => ({ type: 'browser' as const, file })), projectId);
      if (session.rejected.length) toast.error(t('panels.filesNotAdded', { n: session.rejected.length }));
      const fresh = session.imported.filter((asset) => !indexRef.current.some((entry) => entry.contentSig === asset.contentSig));
      for (const asset of session.imported) onLocalAssetAvailable?.({ sig: asset.contentSig, kind: asset.kind, file: asset.file });
      if (fresh.length) updateIndex((entries) => [...fresh.map((asset) => localAssetIndexEntry(asset)), ...entries]);
      if (session.imported.length > fresh.length) toast.info(t('panels.duplicateImportsSkipped', { n: session.imported.length - fresh.length }));
      const group = inMedia(into) ? groupOf(into) : '';
      if (fresh.length) await provider.place(projectId, fresh.map((asset) => ({ assetId: asset.assetId, sig: asset.contentSig, label: asset.label, group })));
      await refresh();
    } catch (error) {
      fail(error, 'panels.importFailed');
    } finally {
      setImporting(false);
      if (inputRef.current) inputRef.current.value = '';
    }
  };

  const dropTarget = place !== null && inMedia(place) ? place : root;
  const hoverMenu = (open: boolean) => {
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setHoverOpen(open), open ? 80 : 200);
  };
  const importFiles = (folders = false) => {
    const pick = provider.pick;
    if (!pick) {
      inputRef.current?.click();
      return;
    }
    if (importing) return;
    void (async () => {
      const picked = await pick(projectId, dropTarget, folders).catch((error: unknown) => {
        console.warn('[studio-assets] the app could not open its file picker, using the page\'s own', error);
        return undefined;
      });
      if (picked === undefined) inputRef.current?.click();
      else if (picked?.files.length) await addFiles(picked.files, dropTarget);
      else if (picked) await refresh();
    })();
  };
  const dropProps = (into: string) => ({
    onDragOver: (event: DragEvent) => {
      if (!event.dataTransfer.types.includes('Files')) return;
      event.preventDefault();
      event.stopPropagation();
      if (dropOn !== into) setDropOn(into);
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropOn((current) => (current === into ? null : current));
    },
    onDrop: (event: DragEvent) => {
      setDropOn(null);
      const dropped = Array.from(event.dataTransfer.files ?? []);
      if (!dropped.length) return;
      event.preventDefault();
      event.stopPropagation();
      void addFiles(dropped, into);
    },
  });

  const commitRename = async () => {
    const target = renaming;
    const name = nameDraft.trim();
    if (!target || !name) return;
    try {
      const done = await provider.rename(projectId, target.path, name);
      if (done.assetId) updateIndex((entries) => entries.map((entry) => (entry.assetId === done.assetId ? { ...entry, label: done.label } : entry)));
      setRenaming(null);
      await refresh();
    } catch (error) {
      fail(error, 'panels.nameTaken');
    }
  };

  const moveTo = async (item: ProjectFolderFile, into: string) => {
    try {
      setView(await provider.move(projectId, [item.path], into));
    } catch (error) {
      fail(error, 'panels.moveFailed');
    }
  };

  const remove = async (item: ProjectFolderFile) => {
    const isUsed = !!item.sig && used.has(item.sig);
    const description = item.source === 'link'
      ? t('panels.removeLinkBody')
      : item.source === 'file' || item.source === 'render'
        ? t('panels.removeKeptBody')
        : isUsed ? t('panels.removeUsedBody') : t('panels.removeCopyBody');
    const ok = await confirm({ title: t('panels.removeConfirm', { name: item.name }), description, tone: 'danger', confirmLabel: t('panels.removeFromProject') });
    if (!ok) return;
    try {
      const { view: next, removed } = await provider.remove(projectId, [item.path], [...used]);
      evict(removed);
      setView(next);
      toast.success(t('panels.removed'));
    } catch (error) {
      fail(error, 'panels.removeFailed');
    }
  };

  const binIt = async (item: ProjectFolderFile) => {
    const ok = await confirm({
      title: t('panels.trashConfirm', { name: item.name }),
      description: item.sig && used.has(item.sig) ? t('panels.trashUsedBody') : t('panels.trashBody'),
      tone: 'danger',
      confirmLabel: t('panels.moveToTrash'),
    });
    if (!ok) return;
    try {
      const { view: next, removed } = await provider.trash(projectId, [item.path]);
      evict(removed);
      setView(next);
      toast.success(t('panels.movedToTrash'));
    } catch (error) {
      fail(error, 'panels.trashFailed');
    }
  };

  const relink = async (item: ProjectFolderFile) => {
    try {
      const result = await provider.relink(projectId, item.path);
      if (result === 'relinked') {
        if (item.sig) {
          triedRef.current.delete(item.sig);
          const next = new Map(resolvedRef.current);
          next.delete(item.sig);
          resolvedRef.current = next;
          setResolved(next);
        }
        toast.success(t('panels.relinked'));
        await refresh();
      } else if (result === 'different') toast.error(t('panels.relinkDifferent'));
    } catch (error) {
      fail(error, 'panels.relinkFailed');
    }
  };

  const reveal = (path: string) => {
    void provider.reveal(projectId, path).catch((error) => fail(error, 'panels.revealFailed'));
  };

  const commitFolder = async () => {
    const dialog = folderDialog;
    const name = folderDraft.trim().replace(/\//g, ' ');
    if (!dialog || !name) return;
    try {
      if (dialog.mode === 'create') {
        const group = [groupOf(dialog.folder), name].filter(Boolean).join('/');
        await provider.createFolder(projectId, group);
        await refresh();
        setPlace(folderOfGroup(group, root));
      } else {
        const parent = groupOf(dialog.folder).split('/').slice(0, -1);
        const group = [...parent, name].join('/');
        await provider.renameFolder(projectId, groupOf(dialog.folder), group);
        await refresh();
        if (place === dialog.folder) setPlace(folderOfGroup(group, root));
      }
      setFolderDialog(null);
    } catch (error) {
      fail(error, 'panels.folderFailed');
    }
  };

  const deleteFolder = async (path: string) => {
    if (path === root || !inMedia(path)) return;
    const ok = await confirm({ title: t('panels.deleteFolderConfirm', { name: folderName(path) }), description: t('panels.deleteFolderBody'), tone: 'danger', confirmLabel: t('panels.deleteFolder') });
    if (!ok) return;
    try {
      evict(await provider.removeFolder(projectId, groupOf(path)));
      if (place === path) {
        const parent = parentOf(path);
        setPlace(depthOf(parent, root) === 0 ? null : parent);
      }
      await refresh();
    } catch (error) {
      fail(error, 'panels.folderFailed');
    }
  };

  const movable = (item: ProjectFolderFile) => manage && (item.source === 'link' || item.source === 'file' || item.source === 'copy' || item.source === 'generated' || item.source === 'library' || (!item.source && item.kind !== 'lut' && item.folder !== 'renders'));
  const takes = (into: string) => {
    const item = moving.current ? byPath.get(moving.current) : undefined;
    return item && movable(item) && inMedia(into) && item.folder !== into ? item : null;
  };
  const folderDrop = (into: string) => ({
    onDragOver: (event: DragEvent) => {
      if (!takes(into) && !(inMedia(into) && event.dataTransfer.types.includes('Files'))) return;
      event.preventDefault();
      event.stopPropagation();
      if (dropOn !== into) setDropOn(into);
    },
    onDragLeave: (event: DragEvent) => {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDropOn((current) => (current === into ? null : current));
    },
    onDrop: (event: DragEvent) => {
      setDropOn(null);
      const item = takes(into);
      const dropped = Array.from(event.dataTransfer.files ?? []);
      if (!item && !(inMedia(into) && dropped.length)) return;
      event.preventDefault();
      event.stopPropagation();
      moving.current = null;
      if (item) void moveTo(item, into);
      else void addFiles(dropped, into);
    },
  });
  const dragCard = (item: ProjectFolderFile, it: LibraryItem, toTimeline: boolean) => {
    const base = (toTimeline ? dragPropsFor(it, onDragAsset) : {}) as { onDragStart?: (event: DragEvent) => void; onDragEnd?: () => void };
    if (!movable(item)) return toTimeline ? base : {};
    return {
      draggable: true,
      onDragStart: (event: DragEvent) => {
        moving.current = item.path;
        base.onDragStart?.(event);
        event.dataTransfer.effectAllowed = base.onDragStart ? 'copyMove' : 'move';
      },
      onDragEnd: () => {
        moving.current = null;
        setDropOn(null);
        base.onDragEnd?.();
      },
    };
  };
  const menuFor = (item: ProjectFolderFile) => {
    if (!manage) return <FileMenu offline={false} onOpen={onOpenFile ? () => onOpenFile(item) : undefined} onRelink={() => undefined} moveTargets={[]} onMove={() => undefined} onReveal={() => reveal(item.path)} />;
    const entry = item.assetId ? byAsset.get(item.assetId) : undefined;
    const targets = movable(item) ? mediaFolders.filter((target) => target.path !== item.folder) : [];
    return (
      <FileMenu
        offline={item.offline && item.source === 'link' && !isPlain(item)}
        onOpen={isPlain(item) && !item.offline ? () => open(item) : undefined}
        onRelink={() => void relink(item)}
        onRename={item.kind !== 'lut' ? () => { setRenaming(item); setNameDraft(item.name); } : undefined}
        onUseAsReference={onUseAsReference && entry && item.kind !== 'audio' && item.kind !== 'lut' ? () => onUseAsReference(entry) : undefined}
        moveTargets={targets.map((target) => ({ value: target.path, label: target.path || folderTitle('') }))}
        onMove={(into) => void moveTo(item, into)}
        onReveal={() => reveal(item.path)}
        onRemove={(isPlain(item) ? item.source === 'link' : item.source && item.kind !== 'lut') ? () => void remove(item) : undefined}
        onTrash={item.source !== 'link' && item.kind !== 'lut' ? () => void binIt(item) : undefined}
      />
    );
  };

  const openFolder = manage && place !== null && place !== root && inMedia(place) ? place : null;
  const startFolder = () => {
    setFolderDialog({ mode: 'create', folder: dropTarget });
    setFolderDraft('');
  };

  const tabs = elsewhere.length ? (
    <div className="flex h-8 shrink-0 items-center gap-0.5 overflow-x-auto px-2 [scrollbar-width:none]" role="tablist">
      {[{ id: PROJECT_TAB, label: t('panels.thisProject') }, ...elsewhere].map((item) => (
        <button
          key={item.id}
          type="button"
          role="tab"
          aria-selected={tab === item.id}
          onClick={() => setTab(item.id)}
          className={`h-6 flex-auto shrink-0 whitespace-nowrap rounded px-1.5 text-[11.5px] transition ${tab === item.id ? 'bg-panel-2 text-ink font-medium' : 'text-ink-4 hover:text-ink-2'}`}
          {...(item.id === PROJECT_TAB ? { 'data-media-project': '' } : { 'data-media-elsewhere': item.id })}
        >
          {item.label}
        </button>
      ))}
    </div>
  ) : null;

  const filterChoices = (
    <>
      <DropdownMenuLabel className="text-ink-4 text-[10px]">{t('panels.filterKind')}</DropdownMenuLabel>
      <DropdownMenuRadioGroup value={kind} onValueChange={(value) => setKind(value as KindFilter)}>
        {(['all', 'video', 'image', 'audio'] as const).map((value) => (
          <DropdownMenuRadioItem key={value} value={value} className="text-[11px]">
            {t(value === 'all' ? 'panels.all' : value === 'audio' ? 'panels.music' : `panels.${value}`)}
            {kind === value ? <Check size={10} className="ml-auto shrink-0" /> : null}
          </DropdownMenuRadioItem>
        ))}
      </DropdownMenuRadioGroup>
      {manage ? <>
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-ink-4 text-[10px]">{t('panels.filterUse')}</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={use} onValueChange={(value) => setUse(value as UseFilter)}>
          {(['all', 'used', 'unused'] as const).map((value) => (
            <DropdownMenuRadioItem key={value} value={value} className="text-[11px]">
              {t(`panels.${value === 'all' ? 'all' : value}`)}
              {use === value ? <Check size={10} className="ml-auto shrink-0" /> : null}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </> : null}
    </>
  );

  const toolbar = (
    <div className="flex h-9 shrink-0 items-center px-2" data-media-toolbar>
      <label className="border-line focus-within:border-accent relative min-w-0 flex-1 rounded-md border transition">
        <Search size={11} className="text-ink-4 pointer-events-none absolute left-1.5 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('panels.searchShort')}
          aria-label={t('panels.searchFiles')}
          className="text-ink placeholder:text-ink-4 h-[24px] w-full bg-transparent pl-5.5 pr-1.5 text-[11px] outline-none"
        />
      </label>
      <div className="ml-1 flex shrink-0 items-center gap-0.5" data-media-actions>
        {provider.pick && provider.foldersApart ? (
          <DropdownMenu open={hoverOpen} onOpenChange={setHoverOpen} modal={false}>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                disabled={importing}
                aria-label={t('panels.import')}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => { setHoverOpen(false); importFiles(); }}
                onPointerEnter={() => hoverMenu(true)}
                onPointerLeave={() => hoverMenu(false)}
                className={`${TOOL_BUTTON} text-ink-2 disabled:opacity-40`}
              >
                {importing ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" sideOffset={2} className="min-w-[132px] text-[11px]" onPointerEnter={() => hoverMenu(true)} onPointerLeave={() => hoverMenu(false)} onCloseAutoFocus={(event) => event.preventDefault()}>
              <DropdownMenuItem onSelect={() => importFiles()} className="text-[11px]">
                <Upload size={12} /> {t('panels.importFiles')}
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => importFiles(true)} className="text-[11px]">
                <FolderInput size={12} /> {t('panels.importFolder')}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        ) : (
          <button type="button" onClick={() => importFiles()} disabled={importing} title={t('panels.import')} aria-label={t('panels.import')} className={`${TOOL_BUTTON} text-ink-2 disabled:opacity-40`}>
            {importing ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
          </button>
        )}
        {manage ? (
          <button type="button" onClick={startFolder} title={t('panels.newFolder')} aria-label={t('panels.newFolder')} className={`${TOOL_BUTTON} text-ink-3`}>
            <FolderPlus size={13} />
          </button>
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" title={t('panels.filterFiles')} aria-label={t('panels.filterFiles')} className={`${TOOL_BUTTON} ${filterOn ? 'bg-panel-2/35 text-ink' : 'text-ink-3'}`}>
              <SlidersHorizontal size={13} />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" sideOffset={5} className="min-w-[132px] text-[11px]">{filterChoices}</DropdownMenuContent>
        </DropdownMenu>
      </div>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <button type="button" title={t('panels.more')} aria-label={t('panels.more')} className={`${TOOL_BUTTON} ml-0.5 text-ink-3`}>
            <MoreHorizontal size={13} />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={5} className="min-w-[148px] text-[11px]">
          <DropdownMenuItem onSelect={() => chooseLayout(layout === 'grid' ? 'list' : 'grid')} className="text-[11px]">
            {layout === 'grid' ? <List size={12} /> : <LayoutGrid size={12} />} {layout === 'grid' ? t('panels.listView') : t('panels.cardView')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => chooseBrowse(browse === 'flat' ? 'folders' : 'flat')} className="text-[11px]">
            {browse === 'flat' ? <Folder size={12} /> : <Layers size={12} />} {browse === 'flat' ? t('panels.folderView') : t('panels.flatView')}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => reveal(place ?? root)} className="text-[11px]">
            <FolderOpen size={12} /> {t('panels.revealInFinder')}
          </DropdownMenuItem>
          {openFolder ? (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => { setFolderDialog({ mode: 'rename', folder: openFolder }); setFolderDraft(folderName(openFolder)); }} className="text-[11px]">
                <FolderPen size={12} /> {t('panels.renameFolder')}
              </DropdownMenuItem>
              <DropdownMenuItem variant="destructive" onSelect={() => void deleteFolder(openFolder)} className="text-[11px]">
                <FolderX size={12} /> {t('panels.deleteFolder')}
              </DropdownMenuItem>
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );

  const usedMark = (item: ProjectFolderFile) => (manage && isUsed(item) ? (
    <span title={t('panels.inTimelineHint')} className="bg-accent/15 text-ink-2 shrink-0 rounded px-1 text-[9px] leading-[14px]" data-media-used>{t('panels.inTimeline')}</span>
  ) : null);

  const tipOf = (item: ProjectFolderFile) => [item.name, metaOf(item)].filter(Boolean).join('\n');

  const card = (item: ProjectFolderFile) => {
    const it = itemOf(item);
    const offline = item.offline && item.source === 'link';
    const lut = item.kind === 'lut';
    const plain = isPlain(item);
    const ready = manage && !!it.insertUrl && !lut && !plain;
    const extension = extensionOf(item.name);
    return (
      <div key={item.path} className={`group relative w-full overflow-hidden rounded-lg ring-1 transition-shadow ${offline ? 'ring-red-500/70' : 'bg-panel ring-line hover:ring-line-2'}`} data-media-file={item.path}>
        <button
          type="button"
          title={tipOf(item)}
          onClick={() => activate(item)}
          {...dragCard(item, it, ready && !offline)}
          className="block w-full text-left"
        >
          {lut ? (
            <div className="bg-panel-2 flex aspect-video items-center justify-center"><Palette size={18} className="text-ink-4" /></div>
          ) : offline ? (
            <div className="bg-panel-2 flex aspect-video flex-col items-center justify-center gap-1 text-red-500">
              <Link2Off size={16} />
              <span className="text-[10px]">{t('panels.offline')}</span>
            </div>
          ) : plain ? (
            <div className="bg-panel-2 flex aspect-video flex-col items-center justify-center gap-1" data-plain-file>
              {item.kind === 'doc' ? <FileText size={18} className="text-ink-4" data-doc-file /> : <FileIcon size={18} className="text-ink-4" />}
              {extension ? <span className="text-ink-4 text-[9px] font-medium tracking-wide">{extension}</span> : null}
            </div>
          ) : it.kind === 'audio' ? (
            <AudioTile playing={playingUrl === it.insertUrl} url={it.insertUrl} coverSrc={it.thumbSrc} menuOffset />
          ) : it.insertUrl ? (
            <TileThumb item={it} menuOffset />
          ) : (
            <div className="bg-panel-2 flex aspect-video items-center justify-center"><Loader2 size={14} className="text-ink-4 animate-spin" /></div>
          )}
          <div className="border-line flex h-6 items-center gap-1 border-t px-2 text-[11px] leading-4">
            <span className="text-ink-2 min-w-0 flex-1 truncate">{item.name}</span>
            {usedMark(item)}
          </div>
        </button>
        {menuFor(item)}
        {ready && !offline ? (
          <button type="button" title={it.kind === 'audio' ? t('panels.useAsBgm') : t('panels.insert')} aria-label={it.kind === 'audio' ? t('panels.useAsBgm') : t('panels.insert')} onClick={() => insert(item)} className="bg-accent text-ink absolute bottom-7 right-1 hidden h-5 w-5 items-center justify-center rounded group-hover:inline-flex">
            <Plus size={12} />
          </button>
        ) : null}
      </div>
    );
  };

  const row = (item: ProjectFolderFile) => {
    const it = itemOf(item);
    const offline = item.offline && item.source === 'link';
    const ready = manage && !!it.insertUrl && item.kind !== 'lut' && !isPlain(item);
    const detail = offline ? t('panels.offline') : metaOf(item);
    return (
      <div key={item.path} className="hover:bg-panel-2/50 group relative flex items-center gap-2 rounded-md px-1 py-1" data-media-file={item.path}>
        <button type="button" title={tipOf(item)} onClick={() => activate(item)} {...dragCard(item, it, ready && !offline)} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          {offline ? <span className="flex size-9 shrink-0 items-center justify-center rounded bg-red-500/10 text-red-500"><Link2Off size={14} /></span> : item.kind === 'lut' ? <span className="bg-panel-2 flex size-9 shrink-0 items-center justify-center rounded"><Palette size={14} className="text-ink-4" /></span> : isPlain(item) ? <span className="bg-panel-2 flex size-9 shrink-0 items-center justify-center rounded" data-plain-file>{item.kind === 'doc' ? <FileText size={14} className="text-ink-4" data-doc-file /> : <FileIcon size={14} className="text-ink-4" />}</span> : <RowThumb item={it} playing={playingUrl === it.insertUrl} />}
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className={`truncate text-[11px] leading-4 ${offline ? 'text-red-500' : 'text-ink-2'}`}>{item.name}</span>
              {usedMark(item)}
            </span>
            {detail ? <span className={`truncate text-[10px] leading-[14px] tabular-nums ${offline ? 'text-red-500/80' : 'text-ink-4'}`} data-media-detail>{detail}</span> : null}
          </span>
        </button>
        {ready && !offline ? (
          <button type="button" title={t('panels.insert')} aria-label={t('panels.insert')} onClick={() => insert(item)} className="text-ink-3 hover:text-ink hidden h-5 w-5 items-center justify-center group-hover:inline-flex">
            <Plus size={12} />
          </button>
        ) : null}
        <div className="relative h-5 w-5 shrink-0">{menuFor(item)}</div>
      </div>
    );
  };

  const openAt = (item: ProjectFolderFile, sec: number) => {
    if (onOpenFile) {
      onOpenFile(item);
      return;
    }
    const it = itemOf(item);
    if (!it.insertUrl) return;
    const from = `${it.insertUrl.split('#')[0]}#t=${Math.max(0, Math.round(sec * 10) / 10)}`;
    if (it.kind === 'audio') toggleAudio(from);
    else setPreview({ ...it, insertUrl: it.kind === 'video' ? from : it.insertUrl });
  };
  const pieceOf = (item: ProjectFolderFile, range: [number, number]): PanelDragAsset | null => {
    const it = itemOf(item);
    if (!manage || !it.insertUrl || (item.offline && item.source === 'link')) return null;
    if (it.kind === 'audio') return { type: 'audio', url: it.insertUrl, label: it.label, sig: it.sig, localAssetId: it.localAssetId };
    if (it.kind !== 'video' && it.kind !== 'image') return null;
    return { type: it.kind, url: it.insertUrl, label: it.label, dims: dimsOf(it), sig: it.sig, localAssetId: it.localAssetId, ...(it.kind === 'video' && range[1] > range[0] ? { range } : {}) };
  };
  const dragPiece = (piece: PanelDragAsset | null) => (piece ? {
    draggable: true,
    onDragStart: (event: DragEvent) => {
      event.dataTransfer.effectAllowed = 'copy';
      onDragAsset?.(piece);
    },
    onDragEnd: () => onDragAsset?.(null),
  } : {});
  const insertPiece = (piece: PanelDragAsset) => {
    if (piece.type === 'audio') onUseAudio?.(piece.url, piece.label, piece.sig);
    else if (piece.type !== 'element') {
      if (onInsertClip) onInsertClip(piece);
      else onInsert({ type: piece.type, url: piece.url }, piece.label, piece.dims);
    }
  };
  const frameAt = (item: ProjectFolderFile, sec: number, className: string) => {
    const it = itemOf(item);
    if (it.kind === 'video' && it.insertUrl) return <video src={`${it.insertUrl.split('#')[0]}#t=${Math.max(0.001, Math.round(sec * 100) / 100)}`} preload="metadata" muted playsInline className={`${className} bg-panel-2 object-contain`} />;
    if (it.kind === 'image' && (it.thumbSrc || it.insertUrl)) return <img src={it.thumbSrc ?? it.insertUrl} alt="" loading="lazy" className={`${className} bg-panel-2 object-contain`} />;
    return <span className={`${className} bg-panel-2 text-ink-4 flex items-center justify-center`}>{it.kind === 'audio' ? <AudioLines size={14} /> : it.insertUrl ? <FileIcon size={14} /> : <Loader2 size={14} className="animate-spin" />}</span>;
  };

  const momentCard = ({ moment, file }: { moment: PictureMoment; file: ProjectFolderFile }) => {
    const range: [number, number] = [moment.from, moment.to];
    const piece = pieceOf(file, range);
    const span = file.kind === 'video' ? `${fmtDur(moment.from)}–${fmtDur(moment.to)}` : '';
    return (
      <div key={`${file.path}@${moment.at}`} className="bg-panel ring-line hover:ring-line-2 group relative w-full overflow-hidden rounded-lg ring-1 transition-shadow" data-media-moment={file.path} data-moment-at={moment.at}>
        <button type="button" title={[file.name, span].filter(Boolean).join('\n')} onClick={() => openAt(file, moment.from)} {...dragPiece(piece)} className="block w-full text-left">
          <span className="relative block">
            {frameAt(file, moment.at, 'block aspect-video w-full')}
            {span ? <span className="pointer-events-none absolute right-1 top-1 rounded bg-black/55 px-1 py-0.5 text-[9px] tabular-nums text-white">{span}</span> : null}
          </span>
          <span className="border-line text-ink-2 block h-6 truncate border-t px-2 py-1 text-[11px] leading-4">{file.name}</span>
        </button>
        {piece ? (
          <button type="button" title={t('panels.insert')} aria-label={t('panels.insert')} onClick={() => insertPiece(piece)} className="bg-accent text-ink absolute bottom-7 right-1 hidden h-5 w-5 items-center justify-center rounded group-hover:inline-flex">
            <Plus size={12} />
          </button>
        ) : null}
      </div>
    );
  };

  const spokenRow = ({ hit, file }: { hit: { path: string; at: number; to?: number; text: string }; file: ProjectFolderFile }) => {
    const piece = pieceOf(file, [hit.at, hit.to ?? hit.at]);
    return (
      <div key={`${file.path}@${hit.at}`} className="hover:bg-panel-2/50 group relative flex items-start gap-2 rounded-md p-1" data-media-spoken={file.path} data-spoken-at={hit.at}>
        <button type="button" onClick={() => openAt(file, hit.at)} {...dragPiece(piece)} className="flex min-w-0 flex-1 items-start gap-2 text-left">
          {frameAt(file, hit.at, 'aspect-video w-16 shrink-0 rounded')}
          <span className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="text-ink-2 line-clamp-3 text-[11px] leading-4">{hit.text}</span>
            <span className="text-ink-4 truncate text-[10px] leading-[14px] tabular-nums">{file.name} · {fmtDur(hit.at)}</span>
          </span>
        </button>
        {piece ? (
          <button type="button" title={t('panels.insert')} aria-label={t('panels.insert')} onClick={() => insertPiece(piece)} className="text-ink-3 hover:text-ink hidden h-5 w-5 shrink-0 items-center justify-center group-hover:inline-flex">
            <Plus size={12} />
          </button>
        ) : null}
      </div>
    );
  };

  const resultHeading = (title: string, count: number) => (
    <div className="bg-canvas text-ink-2 sticky top-0 z-10 -mx-2 flex h-7 items-center gap-1 px-2 text-[11px] font-medium">
      <span className="truncate">{title}</span>
      <span className="text-ink-4 font-normal tabular-nums">{count}</span>
    </div>
  );

  const hasPictures = files.some((item) => !!item.sig && (item.kind === 'video' || item.kind === 'image'));
  const megabytes = modelState ? sizeText(modelState.bytes) : '';
  const statusLine = !manage ? null : modelState?.status === 'downloading' ? (
    <span role="status">{t('panels.pictureSearchDownloading', { pct: modelState.bytes > 0 ? Math.floor((modelState.received / modelState.bytes) * 100) : 0 })}</span>
  ) : modelState && modelState.status !== 'ready' && hasPictures ? (
    <button type="button" onClick={() => searchModel?.start()} className="hover:text-ink inline-flex items-center gap-1 underline-offset-2 hover:underline" data-picture-search={modelState.status}>
      <Sparkles size={11} /> {t(modelState.status === 'failed' ? 'panels.pictureSearchFailed' : 'panels.pictureSearchOn', { size: megabytes })}
    </button>
  ) : indexing.total > indexing.done ? (
    <span role="status" className="inline-flex items-center gap-1"><Loader2 size={10} className="animate-spin" /> {t('panels.pictureIndexing', { done: Math.min(indexing.done + 1, indexing.total), total: indexing.total })}</span>
  ) : cast.looking !== null ? (
    <span role="status" className="inline-flex items-center gap-1" data-people-looking><Loader2 size={10} className="animate-spin" /> {t('panels.peopleLooking', { pct: cast.looking })}</span>
  ) : null;

  const folderIcon = (path: string, size: number) => {
    const Icon = inMedia(path) ? Folder : path === 'docs' ? FileText : path === GENERATED_FOLDER ? Sparkles : path === 'library' ? Library : path === 'renders' ? Clapperboard : path === 'luts' ? Palette : Folder;
    return <Icon size={size} />;
  };
  const folderMenu = (path: string) => (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={t('panels.folderActions')}
          aria-label={t('panels.folderActions')}
          onClick={(event) => event.stopPropagation()}
          className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded bg-black/55 text-white/90 opacity-0 transition-opacity hover:bg-black/75 hover:text-white focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100"
        >
          <MoreHorizontal size={12} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={4} className="min-w-[148px] text-[11px]">
        <DropdownMenuItem onSelect={() => setPlace(path)} className="text-[11px]">
          <FolderOpen size={12} /> {t('panels.open')}
        </DropdownMenuItem>
        {manage && inMedia(path) ? (
          <DropdownMenuItem onSelect={() => { setFolderDialog({ mode: 'rename', folder: path }); setFolderDraft(folderName(path)); }} className="text-[11px]">
            <FolderPen size={12} /> {t('panels.renameFolder')}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onSelect={() => reveal(path)} className="text-[11px]">
          <ExternalLink size={12} /> {t('panels.revealInFinder')}
        </DropdownMenuItem>
        {manage && inMedia(path) ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => void deleteFolder(path)} className="text-[11px]">
              <FolderX size={12} /> {t('panels.deleteFolder')}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
  const folderTile = (item: { path: string; count: number }) => {
    const name = inMedia(item.path) ? folderName(item.path) : folderTitle(item.path);
    const over = dropOn === item.path;
    if (layout === 'list') {
      return (
        <div key={item.path} className={`group relative flex items-center gap-2 rounded-md p-1 transition ${over ? 'bg-accent/15' : 'hover:bg-panel-2/50'}`} {...folderDrop(item.path)} data-media-folder-tile={item.path}>
          <button type="button" onClick={() => setPlace(item.path)} className="text-ink-2 flex min-w-0 flex-1 items-center gap-2 text-left text-[11px]" data-media-folder={item.path}>
            <span className="bg-panel-2 text-ink-3 flex size-9 shrink-0 items-center justify-center rounded">{folderIcon(item.path, 14)}</span>
            <span className="min-w-0 flex-1 truncate">{name}</span>
            <span className="text-ink-4 tabular-nums">{item.count}</span>
          </button>
          <div className="relative h-5 w-5 shrink-0">{folderMenu(item.path)}</div>
        </div>
      );
    }
    return (
      <div key={item.path} className={`group relative w-full overflow-hidden rounded-lg ring-1 transition-shadow ${over ? 'bg-accent/10 ring-accent' : 'bg-panel ring-line hover:ring-line-2'}`} {...folderDrop(item.path)} data-media-folder-tile={item.path}>
        <button type="button" title={name} onClick={() => setPlace(item.path)} className="block w-full text-left" data-media-folder={item.path}>
          <span className="bg-panel-2/60 text-ink-3 relative flex aspect-video items-center justify-center">
            {folderIcon(item.path, 22)}
            {item.count ? <span className="pointer-events-none absolute right-1 top-1 rounded bg-black/55 px-1 py-0.5 text-[9px] tabular-nums text-white transition-opacity group-focus-within:opacity-0 group-hover:opacity-0">{item.count}</span> : null}
          </span>
          <span className="border-line text-ink-2 block h-6 truncate border-t px-2 py-1 text-[11px] leading-4">{name}</span>
        </button>
        {folderMenu(item.path)}
      </div>
    );
  };

  const listing = (items: ProjectFolderFile[], lead: ReactNode = null) => (layout === 'grid'
    ? <div className={RESPONSIVE_ASSET_CARD_GRID}>{lead}{items.map(card)}</div>
    : <div className="flex flex-col">{lead}{items.map(row)}</div>);

  const flat = browse === 'flat';
  const here = place ?? root;
  const tiles = flat ? [] : place === null ? [...foldersIn(root), ...appFolders] : foldersIn(place);
  const shown = flat ? [...files].sort((a, b) => b.modifiedAt - a.modifiedAt || byName(a, b)) : filesIn(here);
  const crumbBar = (
    <div className="flex h-7 shrink-0 items-center gap-2 px-2.5 text-[11px]" data-media-crumbs>
      <div className="flex min-w-0 flex-1 items-center gap-1 overflow-hidden">
        {flat ? <span className="text-ink truncate font-medium" data-media-crumb="">{t('panels.allFiles')}</span> : place === null ? (
          <span className="text-ink truncate font-medium" data-media-crumb="">{folderTitle(root)}</span>
        ) : (
          <button type="button" onClick={() => setPlace(null)} {...folderDrop(root)} className={`shrink-0 rounded px-0.5 ${dropOn === root ? 'bg-accent/15 text-ink' : 'text-ink-3 hover:text-ink'}`} data-media-home data-media-crumb="">{folderTitle(root)}</button>
        )}
        {flat ? null : crumbs.map((crumb, index) => (
          <Fragment key={crumb.path}>
            <ChevronRight size={10} className="text-ink-4 shrink-0" />
            {index === crumbs.length - 1
              ? <span className="text-ink min-w-0 truncate font-medium" data-media-crumb={crumb.path}>{crumb.name}</span>
              : <button type="button" onClick={() => setPlace(crumb.path)} {...folderDrop(crumb.path)} className={`min-w-0 truncate rounded px-0.5 ${dropOn === crumb.path ? 'bg-accent/15 text-ink' : 'text-ink-3 hover:text-ink'}`} data-media-crumb={crumb.path}>{crumb.name}</button>}
          </Fragment>
        ))}
      </div>
      <span className="text-ink-4 shrink-0 tabular-nums" data-media-count>{t(tiles.length + shown.length === 1 ? 'panels.itemCountOne' : 'panels.itemCount', { n: tiles.length + shown.length })}</span>
    </div>
  );

  if (!view) {
    return (
      <div className="text-ink-4 flex min-h-0 flex-1 items-center justify-center">
        <Loader2 size={16} className="animate-spin" />
      </div>
    );
  }

  const hint = (key: string) => <div className="text-ink-4 flex h-24 items-center justify-center px-4 text-center text-[11px]">{t(key)}</div>;
  const browsing = bare ? (
    <div className="h-full pt-1">
      <button type="button" onClick={() => importFiles()} className="border-line text-ink-4 hover:border-line-2 hover:text-ink-2 flex h-full min-h-28 w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed text-[11px] transition" data-media-empty>
        <Upload size={18} />
        {t('panels.dropFilesHere')}
      </button>
    </div>
  ) : tiles.length || shown.length ? (
    layout === 'grid'
      ? <div className={RESPONSIVE_ASSET_CARD_GRID}>{tiles.map(folderTile)}{shown.map(card)}</div>
      : <div className="flex flex-col">{tiles.map(folderTile)}{shown.map(row)}</div>
  ) : hint(place === null ? 'panels.dropFilesHere' : 'panels.folderEmpty');
  const body = person ? (pieces.length ? (
    <div className="pt-1" data-media-results="person">
      <div className={RESPONSIVE_ASSET_CARD_GRID}>{pieces.slice(0, piecesShown).map(momentCard)}</div>
      {pieces.length > piecesShown ? (
        <button type="button" onClick={() => setPiecesShown((shown) => shown + PERSON_PIECES_PAGE)} className="text-ink-3 hover:text-ink mt-2 h-7 w-full rounded-md text-[11px]" data-media-more-pieces>{t('panels.showMore')}</button>
      ) : null}
    </div>
  ) : hint('panels.personNoPieces'))
    : finding
    ? (found.length || seen.length || said.length || named.length ? (
      <div className={needle ? '' : 'pt-1'}>
        {named.length ? <section className="pb-2" data-media-results="people">{resultHeading(t('panels.people'), named.length)}<PersonChips people={named} onPick={pickPerson} /></section> : null}
        {found.length ? <section className="pb-2" data-media-results="files">{needle ? resultHeading(t('panels.folderMedia'), found.length) : null}{listing(found)}</section> : null}
        {said.length ? <section className="pb-2" data-media-results="spoken">{resultHeading(t('panels.spoken'), said.length)}<div className="flex flex-col">{said.map(spokenRow)}</div></section> : null}
        {seen.length ? <section className="pb-2" data-media-results="moments">{resultHeading(t('panels.moments'), seen.length)}<div className={RESPONSIVE_ASSET_CARD_GRID}>{seen.map(momentCard)}</div></section> : null}
      </div>
    ) : needle && looking ? <div className="text-ink-4 flex h-24 items-center justify-center" role="status" aria-label={t('panels.searching')}><Loader2 size={14} className="animate-spin" /></div> : hint('panels.noMatchingFiles'))
    : browsing;

  return (
    <div className="flex h-full min-h-0 min-w-0 flex-1 flex-col" data-project-media>
      {tabs}
      {other ? (
        <div className="flex min-h-0 flex-1 flex-col">{other.render()}</div>
      ) : (
        <>
          {toolbar}
          {person ? (
            <PersonBar
              person={person}
              count={pieces.length}
              onBack={() => pickPerson(null)}
              onRename={(name) => void cast.rename(person.id, name).then((kept) => { if (kept !== person.id) setPersonId(kept); })}
            />
          ) : finding || bare ? null : <>{crumbBar}<PeopleStrip people={cast.people} onPick={pickPerson} /></>}
          <div className="relative flex min-h-0 flex-1 flex-col">
          <div className={`min-h-0 flex-1 overflow-auto px-2 pb-2 pt-px ${dropOn === dropTarget ? 'ring-accent/60 ring-2 ring-inset' : ''}`} {...dropProps(dropTarget)} data-media-drop={dropTarget}>
            {body}
            <input
              ref={inputRef}
              data-media-import
              type="file"
              multiple
              className="hidden"
              onChange={(event) => void addFiles(Array.from(event.target.files ?? []), dropTarget)}
            />
          </div>
          {statusLine ? (
            <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center px-2">
              <div className="bg-panel text-ink-3 ring-line pointer-events-auto flex h-6 max-w-full items-center rounded-full px-2.5 text-[10px] shadow-sm ring-1" data-media-status>{statusLine}</div>
            </div>
          ) : null}
          </div>
        </>
      )}
      {preview ? (
        <AssetLightbox
          item={preview}
          comp={comp}
          onClose={() => setPreview(null)}
          onInsert={() => {
            const item = files.find((file) => file.path === preview.id);
            if (item) insert(item);
            setPreview(null);
          }}
        />
      ) : null}
      <NameDialog
        open={!!renaming}
        title={t('panels.renameAsset')}
        label={t('panels.fileName')}
        value={nameDraft}
        onChange={setNameDraft}
        onCancel={() => setRenaming(null)}
        onSubmit={() => void commitRename()}
        submitLabel={t('panels.saveName')}
        unchanged={nameDraft.trim() === renaming?.name}
      />
      <NameDialog
        open={!!folderDialog}
        title={folderDialog?.mode === 'rename' ? t('panels.renameFolder') : t('panels.newFolder')}
        label={t('panels.folderName')}
        value={folderDraft}
        onChange={setFolderDraft}
        onCancel={() => setFolderDialog(null)}
        onSubmit={() => void commitFolder()}
        submitLabel={folderDialog?.mode === 'rename' ? t('panels.saveName') : t('panels.createGroup')}
        unchanged={folderDialog?.mode === 'rename' && folderDraft.trim() === folderName(folderDialog.folder)}
      />
    </div>
  );
}

function FileMenu({
  offline,
  onOpen,
  onRelink,
  onRename,
  onUseAsReference,
  moveTargets,
  onMove,
  onReveal,
  onRemove,
  onTrash,
}: {
  offline: boolean;
  onOpen?: () => void;
  onRelink: () => void;
  onRename?: () => void;
  onUseAsReference?: () => void;
  moveTargets: { value: string; label: string }[];
  onMove: (folder: string) => void;
  onReveal: () => void;
  onRemove?: () => void;
  onTrash?: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          title={t('panels.fileOptions')}
          aria-label={t('panels.fileOptions')}
          onClick={(event) => event.stopPropagation()}
          className="absolute right-1 top-1 inline-flex h-5 w-5 items-center justify-center rounded bg-black/55 text-white/90 opacity-0 transition-opacity hover:bg-black/75 hover:text-white focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 data-[state=open]:opacity-100"
        >
          <MoreHorizontal size={12} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={4} className="min-w-[148px] text-[11px]">
        {onOpen ? (
          <DropdownMenuItem onSelect={onOpen} className="text-[11px]">
            <ExternalLink size={12} /> {t('panels.open')}
          </DropdownMenuItem>
        ) : null}
        {offline ? (
          <DropdownMenuItem onSelect={onRelink} className="text-[11px]">
            <AlertTriangle size={12} /> {t('panels.relink')}
          </DropdownMenuItem>
        ) : null}
        {onUseAsReference ? (
          <DropdownMenuItem onSelect={onUseAsReference} className="text-[11px]">
            <Sparkles size={12} /> {t('panels.useAsReference')}
          </DropdownMenuItem>
        ) : null}
        {onRename ? (
          <DropdownMenuItem onSelect={onRename} className="text-[11px]">
            <Pencil size={12} /> {t('panels.renameAsset')}
          </DropdownMenuItem>
        ) : null}
        {moveTargets.length ? (
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="text-[11px]">
              <FolderInput size={12} /> {t('panels.moveTo')}
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="min-w-[132px] text-[11px]">
              {moveTargets.map((target) => (
                <DropdownMenuItem key={target.value} onSelect={() => onMove(target.value)} className="text-[11px]">
                  {target.label}
                </DropdownMenuItem>
              ))}
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        ) : null}
        <DropdownMenuItem onSelect={onReveal} className="text-[11px]">
          <FolderOpen size={12} /> {t('panels.revealInFinder')}
        </DropdownMenuItem>
        {onRemove || onTrash ? <DropdownMenuSeparator /> : null}
        {onRemove ? (
          <DropdownMenuItem onSelect={onRemove} variant="destructive" className="text-[11px]">
            <MinusCircle size={12} /> {t('panels.removeFromProject')}
          </DropdownMenuItem>
        ) : null}
        {onTrash ? (
          <DropdownMenuItem onSelect={onTrash} variant="destructive" className="text-[11px]">
            <Trash2 size={12} /> {t('panels.moveToTrash')}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function NameDialog({ open, title, label, value, onChange, onCancel, onSubmit, submitLabel, unchanged }: {
  open: boolean;
  title: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  onCancel: () => void;
  onSubmit: () => void;
  submitLabel: string;
  unchanged?: boolean;
}) {
  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onCancel(); }}>
      <DialogContent className="bg-panel border-popup-line w-[min(420px,calc(100vw-2rem))] gap-3 p-4">
        <DialogHeader className="pr-7">
          <DialogTitle className="text-ink text-[14px]">{title}</DialogTitle>
        </DialogHeader>
        <form onSubmit={(event) => { event.preventDefault(); onSubmit(); }} className="grid gap-3">
          <label className="grid gap-1.5">
            <span className="text-ink-2 text-[11px] font-medium">{label}</span>
            <input autoFocus value={value} maxLength={LABEL_MAX} onChange={(event) => onChange(event.target.value)} className="border-line bg-panel-2 text-ink focus:border-accent h-8 w-full rounded-md border px-2.5 text-[12px] outline-none transition-colors" />
          </label>
          <DialogFooter className="mt-1 flex-row justify-end gap-1.5">
            <button type="button" onClick={onCancel} className="border-line text-ink-2 hover:bg-panel-2 h-7 rounded-md border px-3 text-[11px]">{t('panels.cancel')}</button>
            <button type="submit" disabled={!value.trim() || unchanged} className="bg-primary text-primary-foreground h-7 rounded-md px-3 text-[11px] font-medium disabled:pointer-events-none disabled:opacity-35">{submitLabel}</button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
