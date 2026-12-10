'use client';


import { type MutableRefObject, useCallback, useEffect, useRef, useState } from 'react';
import { documentIndexAtTimelineSlot } from '@pireel/studio-engine/track-stack';
import { createClipStripsStore } from '@pireel/studio-ui/clip-strips-store';
import { toast } from '@pireel/ui/toast';
import {
  type Composition,
  type EditorDocumentV2,
  type EditorMediaAsset,
  type MediaTimelineClip,
  type MediaRef,
  type VideoShot,
  applyEditorCommand,
  isSentenceCaption,
  positiveDurationFrames,
  resolveCaptionStyle,
  secondsToTimelineFrames,
  shotId,
} from '@pireel/studio-engine/composition';
import type { AsrSegment } from '@pireel/studio-engine/build-blocks';
import type { LocalAssetIndexEntry } from '@pireel/studio-engine/project-dto';
import { studioProviders } from '@pireel/studio-engine/providers';
import {
  type FilmstripFrame,
  type FilmstripSourceRange,
  extractFilmstripAtTimestamps,
  extractFilmstripFromUrlAtTimestamps,
  fileSig,
  filmstripTimestampsForRanges,
} from '@pireel/studio-ui/media-ai';
import { alignFileToSig, loadLocalVideo, resolveAssetBytes, saveLocalVideo } from '@pireel/studio-ui/local-media';
import { materializeRemoteMedia } from '@pireel/studio-ui/remote-media';
import {
  isDeviceLocalLibraryAsset,
  localImageSigFromLibraryAsset,
} from '@pireel/studio-ui/library-asset-source';
import { t } from '@pireel/studio-ui/i18n';
import { editorErrorMessage } from '@pireel/studio-ui/editor-error';
import { registerNarrativeSourceRuntime } from '@pireel/studio-ui/clip-source-runtime';
import type { DocumentOp } from '@pireel/studio-engine/document-transaction';
import type { DocumentCommitter } from '@pireel/studio-ui/document-commit';
import type { TimelineInsertMode, TimelineMediaDropTarget, TimelineVisualDropTarget } from '@pireel/studio-ui/timeline-asset-drop';

const STILL_CLIP_SEC = 5;
export const playableAssetFile = async (asset: Pick<EditorMediaAsset, 'kind'>, file: File | null): Promise<File | null> => {
  if (file && asset.kind === 'video' && (file.type.startsWith('image/') || /\.(jpe?g|png|webp|gif|avif|bmp)$/i.test(file.name))) {
    return stillClipFromImage(file, file.name);
  }
  return file;
};

export const stillClipFromImage = async (blob: Blob, label?: string): Promise<File | null> => {
  try {
    const bmp = await createImageBitmap(blob);
    const scale = Math.min(1, 1920 / Math.max(bmp.width, bmp.height));
    const w = Math.max(2, Math.round((bmp.width * scale) / 2) * 2);
    const h = Math.max(2, Math.round((bmp.height * scale) / 2) * 2);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const { BufferTarget, CanvasSource, Mp4OutputFormat, Output } = await import('mediabunny');
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
    const source = new CanvasSource(canvas, { codec: 'avc', bitrate: 2_000_000 });
    output.addVideoTrack(source, { frameRate: 30 });
    await output.start();
    for (let i = 0; i < STILL_CLIP_SEC * 30; i++) await source.add(i / 30, 1 / 30);
    await output.finalize();
    const buf = (output.target as { buffer: ArrayBuffer | null }).buffer;
    if (!buf) return null;
    const name = `still-${w}x${h}-${(label || 'image').replace(/[^\w一-龥-]/g, '').slice(0, 24) || 'image'}.mp4`;
    return new File([buf], name, { type: 'video/mp4', lastModified: 0 });
  } catch (e) {
    console.warn('[studio] still clip encode failed', e);
    return null;
  }
};

interface InsertClipCoreOptions {
  range?: [number, number];
  placement?: 'nearest' | 'exact';
  mode?: TimelineInsertMode;
  sceneId?: string;
  localAsset?: LocalAssetIndexEntry;
  quiet?: boolean;
}

const MIN_PIECE_SEC = 0.2;

interface InsertLibraryClipOptions {
  target?: TimelineMediaDropTarget;
  mode?: TimelineInsertMode;
  fitSec?: number;
  quiet?: boolean;
}

export interface ClipInsertDeps {
  projectId: string;
  compRef: MutableRefObject<Composition>;
  clipFilesRef: MutableRefObject<Map<string, File>>;
  clipAsrRef: MutableRefObject<Record<string, AsrSegment[]>>;
  documentRef: MutableRefObject<EditorDocumentV2>;
  localAssetIndexRef: MutableRefObject<LocalAssetIndexEntry[]>;
  commit: DocumentCommitter['commit'];
  republishDocument: () => void;
  rememberAssetUrl: (assetId: string, url: string) => void;
  setSelectedId: (id: string | null) => void;
  setSelectedShotId: (id: string | null) => void;
  applyT: (v: number) => void;
  ensureClipTranscripts: () => Promise<void>;
  runTool: (toolId: string, input: Record<string, unknown>) => Promise<unknown>;
}

export function useClipInsert(deps: ClipInsertDeps) {
  const {
    projectId, compRef, clipFilesRef, clipAsrRef, documentRef, localAssetIndexRef, commit, republishDocument,
    rememberAssetUrl, setSelectedId, setSelectedShotId, applyT, ensureClipTranscripts,
    runTool,
  } = deps;
  const videoMetaOf = async (url: string): Promise<{ dur: number; w: number; h: number } | null> => {
    for (let i = 0; i < 3; i++) {
      const m = await videoMetaOnce(url);
      if (m != null) return m;
      await new Promise((r) => setTimeout(r, 1200));
    }
    return null;
  };
  const videoDurationOf = async (url: string): Promise<number | null> => (await videoMetaOf(url))?.dur ?? null;
  const videoMetaOnce = (url: string): Promise<{ dur: number; w: number; h: number } | null> =>
    new Promise((res) => {
      const v = document.createElement('video');
      v.preload = 'metadata';
      let settled = false;
      const done = (d: number | null) => {
        if (settled) return;
        settled = true;
        res(d != null ? { dur: d, w: v.videoWidth, h: v.videoHeight } : null);
      };
      const dur = () => (Number.isFinite(v.duration) && v.duration > 0.1 ? v.duration : null);
      v.onerror = () => done(null);
      v.onloadedmetadata = () => {
        if (dur() != null) return done(dur());
        v.ondurationchange = () => {
          if (dur() != null) done(dur());
        };
        v.currentTime = 1e7;
        setTimeout(() => done(dur()), 3000);
      };
      v.src = url;
    });
  const [clipPending, setClipPending] = useState<number | null>(null);
  const [clipStripsStore] = useState(createClipStripsStore);
  const clipStripsRef = useRef<Record<string, FilmstripFrame[]>>({});
  const setClipStrips = useCallback((next: Record<string, FilmstripFrame[]> | ((current: Record<string, FilmstripFrame[]>) => Record<string, FilmstripFrame[]>)) => {
    clipStripsRef.current = typeof next === 'function' ? next(clipStripsRef.current) : next;
    clipStripsStore.set(clipStripsRef.current);
  }, [clipStripsStore]);
  const clipStripAliveRef = useRef(true);
  const clipStripGenerationRef = useRef(0);
  const clipStripReqRef = useRef<Map<string, Set<number>>>(new Map());
  useEffect(() => {
    const requests = clipStripReqRef.current;
    clipStripAliveRef.current = true;
    return () => {
      clipStripGenerationRef.current += 1;
      clipStripAliveRef.current = false;
      for (const frames of Object.values(clipStripsRef.current)) {
        for (const frame of frames) URL.revokeObjectURL(frame.url);
      }
      clipStripsRef.current = {};
      clipStripsStore.set({});
      requests.clear();
    };
  }, [clipStripsStore]);
  const resetRuntime = useCallback(() => {
    clipStripGenerationRef.current += 1;
    for (const frames of Object.values(clipStripsRef.current)) {
      for (const frame of frames) URL.revokeObjectURL(frame.url);
    }
    clipStripReqRef.current.clear();
    setClipStrips({});
    setClipPending(null);
  }, [setClipStrips]);
  const createClipObjectUrl = (file: Blob): string | null =>
    clipStripAliveRef.current ? URL.createObjectURL(file) : null;
  const demandFilmstrip = useCallback((filmstripDemand: Readonly<Record<string, readonly FilmstripSourceRange[]>>) => {
    for (const [src, ranges] of Object.entries(filmstripDemand)) {
      const requested = clipStripReqRef.current.get(src) ?? new Set<number>();
      clipStripReqRef.current.set(src, requested);
      const missingTimestamps = filmstripTimestampsForRanges(ranges).filter((timestamp) => !requested.has(timestamp));
      if (!missingTimestamps.length) continue;
      missingTimestamps.forEach((timestamp) => requested.add(timestamp));
      const generation = clipStripGenerationRef.current;
      void (async () => {
        let firstFrame: FilmstripFrame | null = null;
        const showFirstFrame = (frame: FilmstripFrame) => {
          if (firstFrame || !clipStripAliveRef.current || generation !== clipStripGenerationRef.current) return;
          firstFrame = frame;
          setClipStrips((current) => ({
            ...current,
            [src]: [...(current[src] ?? []), frame].sort((left, right) => left.t - right.t),
          }));
        };
        try {
          let frames: FilmstripFrame[];
          if (src.startsWith('blob:')) {
            const lf = clipFilesRef.current.get(src);
            if (!lf) {
              missingTimestamps.forEach((timestamp) => requested.delete(timestamp));
              return;
            }
            frames = await extractFilmstripAtTimestamps(lf, missingTimestamps, showFirstFrame);
          } else {
            const proxyUrl = `/api/media/fetch?url=${encodeURIComponent(src)}`;
            frames = await extractFilmstripFromUrlAtTimestamps(proxyUrl, missingTimestamps, showFirstFrame);
          }
          if (!clipStripAliveRef.current || generation !== clipStripGenerationRef.current) {
            frames.forEach((frame) => URL.revokeObjectURL(frame.url));
            return;
          }
          const remainingFrames = firstFrame ? frames.filter((frame) => frame !== firstFrame) : frames;
          if (remainingFrames.length) {
            setClipStrips((current) => ({
              ...current,
              [src]: [...(current[src] ?? []), ...remainingFrames].sort((left, right) => left.t - right.t),
            }));
          }
        } catch (e) {
          missingTimestamps.forEach((timestamp) => {
            if (!firstFrame || Math.abs(timestamp - firstFrame.t) > 0.01) requested.delete(timestamp);
          });
          console.warn('[studio] clip filmstrip failed', e);
        }
      })();
    }
  }, [clipFilesRef, setClipStrips]);
  const nearestShotBound = (document: EditorDocumentV2, t: number) => {
    let at = 0;
    let best = Infinity;
    const track = document.timeline.tracks.find((candidate) => candidate.id === document.semantics.primaryNarrativeTrackId);
    const fps = document.canvas.fps;
    const bounds = [0, ...(track?.clips.flatMap((clip) => [clip.startFrame / fps, (clip.startFrame + clip.durationFrames) / fps]) ?? [])];
    bounds.forEach((b) => {
      const d = Math.abs(b - t);
      if (d < best) {
        best = d;
        at = b;
      }
    });
    return at;
  };
  const insertClipCore = (url: string, clipDur: number, atWish: number, file?: File, srcDims?: { w: number; h: number } | null, srcSigOverride?: string | null, options: InsertClipCoreOptions = {}): string => {
    const documentBeforeInsert = documentRef.current;
    const at = options.placement === 'exact' ? Math.max(0, atWish) : nearestShotBound(documentBeforeInsert, atWish);
    const newlyOwnedObjectUrl = !!file && url.startsWith('blob:') && !clipFilesRef.current.has(url);
    const sg = srcSigOverride ?? (file ? fileSig(file) : undefined);
    const srcStart = options.range ? Math.max(0, Math.min(options.range[0], clipDur - MIN_PIECE_SEC)) : 0;
    const srcEnd = options.range ? Math.min(clipDur, Math.max(options.range[1], srcStart + MIN_PIECE_SEC)) : clipDur;
    const nb: VideoShot = { id: shotId(), src: url, ...(sg ? { srcSig: sg } : {}), srcStart, srcEnd };
    const edit = commit({ op: 'narrative.add', input: {
      shot: nb,
      atSec: at,
      ...(options.mode ? { mode: options.mode } : {}),
      ...(srcDims ? { sourceWidth: srcDims.w, sourceHeight: srcDims.h } : {}),
      ...(options.sceneId ? { sceneId: options.sceneId } : {}),
      ...(!options.localAsset && file?.name ? { assetLabel: file.name } : {}),
      ...(options.localAsset ? {
        assetId: options.localAsset.assetId,
        assetLabel: options.localAsset.label,
        assetLibrary: {
          createdAt: options.localAsset.createdAt,
          ...(options.localAsset.folder ? { folder: options.localAsset.folder } : {}),
        },
      } : {}),
    } });
    if (!edit.ok || !edit.assetId) {
      if (newlyOwnedObjectUrl) URL.revokeObjectURL(url);
      toast.error(edit.ok ? t('workbench.failedFetchInsertClip') : editorErrorMessage(edit.error));
      return '';
    }
    if (file && sg) {
      registerNarrativeSourceRuntime({
        source: { file, url, sig: sg, durationSec: clipDur },
        clipFiles: clipFilesRef.current,
      });
    }
    rememberAssetUrl(edit.assetId, url);
    republishDocument();
    if (!options.quiet) {
      setSelectedId(null);
      setSelectedShotId(nb.id);
      toast.success(t('workbench.insertedBRoll'));
    }
    applyT(at + Math.min(0.1, (srcEnd - srcStart) / 2));
    if (compRef.current.blocks.some(isSentenceCaption)) void autoCaptionNewClip(url, nb.id);
    return nb.id;
  };
  const autoCaptionNewClip = async (src: string, insertedShotId: string) => {
    try {
      await ensureClipTranscripts();
      const segs = clipAsrRef.current[src];
      if (!segs?.length) return;
      const lang = resolveCaptionStyle(compRef.current).sub?.lang;
      const t = studioProviders().translate;
      if (lang && t) {
        const out = await t(segs.map((x, i) => ({ index: i, text: x.text })), lang);
        if (out.length) await runTool('set_captions', { clipId: insertedShotId, translations: { lang, items: out } });
      }
    } catch {
    }
  };
  const reconnectIndexedSource = async (oldSrc: string, sourceFile: File, sig: string, kind: 'video' | 'image') => {
    const playbackFile = kind === 'image' ? await stillClipFromImage(sourceFile, sourceFile.name) : sourceFile;
    if (!playbackFile) {
      toast.error(t('workbench.couldNotConvertImage'));
      return false;
    }
    const url = createClipObjectUrl(playbackFile);
    if (!url) return false;
    clipFilesRef.current.set(url, playbackFile);
    await saveLocalVideo(sourceFile, sig).catch(() => {});
    const clipById = new Map(documentRef.current.timeline.tracks.flatMap((track) => track.clips.map((clip) => [clip.id, clip] as const)));
    for (const shot of compRef.current.shots ?? []) {
      if (shot.src !== oldSrc) continue;
      const clip = clipById.get(shot.id);
      if (clip?.kind === 'narrative') rememberAssetUrl(clip.assetId, url);
    }
    republishDocument();
    toast.success(t('workbench.bRollReconnected'));
    return true;
  };

  const uniqueDocumentId = (base: string, used: ReadonlySet<string>) => {
    const stem = base.replace(/[^a-zA-Z0-9_-]+/g, '_') || 'item';
    let value = stem;
    let suffix = 2;
    while (used.has(value)) value = `${stem}_${suffix++}`;
    return value;
  };

  const insertVisualCore = (input: {
    asset: MediaRef & { label?: string; sig?: string | null; localAssetId?: string | null; dims?: { w: number; h: number } };
    url: string;
    file: File;
    durationSec: number;
    dimensions?: { w: number; h: number } | null;
    atSec: number;
    target: TimelineVisualDropTarget;
    mode: TimelineInsertMode;
    fitSec?: number;
    range?: [number, number];
  }): string => {
    const before = documentRef.current;
    const durableSig = input.asset.sig ?? fileSig(input.file);
    const remoteUrl = !isDeviceLocalLibraryAsset(input.asset)
      ? input.asset.url
      : undefined;
    const existing = input.asset.localAssetId
      ? before.assets[input.asset.localAssetId]
      : Object.values(before.assets).find((asset) => asset.kind === input.asset.type && (
          asset.locator.localSig === durableSig || (!!remoteUrl && asset.locator.remoteUrl === remoteUrl)
        ));
    const usedAssetIds = new Set(Object.keys(before.assets));
    const assetId = existing?.id
      ?? (input.asset.localAssetId && !usedAssetIds.has(input.asset.localAssetId)
        ? input.asset.localAssetId
        : uniqueDocumentId(`asset_${input.asset.type}_${shotId()}`, usedAssetIds));
    const localEntry = input.asset.localAssetId
      ? localAssetIndexRef.current.find((entry) => entry.assetId === input.asset.localAssetId)
      : undefined;
    const mediaAsset: EditorMediaAsset = existing ?? {
      id: assetId,
      kind: input.asset.type,
      label: input.asset.label ?? input.file.name,
      locator: { localSig: durableSig, ...(remoteUrl ? { remoteUrl } : {}) },
      metadata: {
        durationSec: input.durationSec,
        ...(input.dimensions?.w ? { width: input.dimensions.w } : {}),
        ...(input.dimensions?.h ? { height: input.dimensions.h } : {}),
        ...(input.asset.type === 'video' ? { hasAudio: true } : {}),
      },
      ...(localEntry ? {
        library: {
          createdAt: localEntry.createdAt,
          ...(localEntry.folder ? { folder: localEntry.folder } : {}),
        },
      } : {}),
    };
    let document: EditorDocumentV2 = existing
      ? before
      : { ...before, assets: { ...before.assets, [assetId]: mediaAsset } };
    const ops: DocumentOp[] = existing ? [] : [{ op: 'assets.register', input: { asset: mediaAsset } }];
    let trackId: string;
    if (input.target.kind === 'visual') {
      const requestedTrackId = input.target.trackId;
      const track = document.timeline.tracks.find((candidate) => candidate.id === requestedTrackId);
      if (!track || track.type === 'audio' || track.id === document.semantics.primaryNarrativeTrackId) {
        toast.error(t('workbench.failedFetchInsertClip'));
        return '';
      }
      trackId = track.id;
    } else {
      trackId = uniqueDocumentId(`track_visual_${shotId()}`, new Set(document.timeline.tracks.map((track) => track.id)));
      const trackCommand = {
        type: 'track.insert' as const,
        index: documentIndexAtTimelineSlot(document, input.target.slot),
        track: {
          id: trackId,
          type: 'visual' as const,
          role: 'broll' as const,
          name: 'Visual media',
          stackOrder: input.target.stackOrder,
          syncLocked: true,
        },
      };
      const insertedTrack = applyEditorCommand(document, trackCommand);
      if (!insertedTrack.ok) {
        toast.error(editorErrorMessage(insertedTrack.error));
        return '';
      }
      document = insertedTrack.document;
      ops.push({ op: 'command', input: { command: trackCommand } });
    }
    const clipId = uniqueDocumentId(`clip_visual_${shotId()}`, new Set(document.timeline.tracks.flatMap((track) => track.clips.map((clip) => clip.id))));
    const piece = input.asset.type === 'video' ? input.range : undefined;
    const sourceInSec = piece ? Math.max(0, Math.min(piece[0], input.durationSec - MIN_PIECE_SEC)) : 0;
    const spanSec = piece ? Math.min(input.durationSec, Math.max(piece[1], sourceInSec + MIN_PIECE_SEC)) - sourceInSec : input.durationSec;
    const clipSec = input.fitSec && input.fitSec > 0 ? (input.asset.type === 'video' ? Math.min(spanSec, input.fitSec) : input.fitSec) : spanSec;
    const durationFrames = positiveDurationFrames(clipSec, document.canvas.fps);
    const clip: Omit<MediaTimelineClip, 'startFrame'> & { offsetFrames: number } = {
      id: clipId,
      kind: 'media',
      assetId,
      offsetFrames: 0,
      durationFrames,
      enabled: true,
      sourceInSec,
      sourceOutSec: input.asset.type === 'video' ? sourceInSec + clipSec : input.durationSec,
    };
    ops.push({ op: 'command', input: { command: {
      type: 'clips.insert',
      trackId,
      atFrame: secondsToTimelineFrames(Math.max(0, input.atSec), document.canvas.fps),
      clips: [clip],
      mode: input.mode,
      includeLinked: true,
    } } });
    const inserted = commit(ops);
    if (!inserted.ok) {
      toast.error(editorErrorMessage(inserted.error));
      return '';
    }
    clipFilesRef.current.set(input.url, input.file);
    void saveLocalVideo(input.file, durableSig).catch(() => {});
    rememberAssetUrl(assetId, input.url);
    republishDocument();
    setSelectedId(null);
    setSelectedShotId(null);
    applyT(Math.max(0, input.atSec) + Math.min(0.1, input.durationSec / 2));
    toast.success(t('workbench.insertedBRoll'));
    return clipId;
  };

  const insertLibraryVisualAt = async (
    a: MediaRef & { label?: string; sig?: string | null; localAssetId?: string | null; dims?: { w: number; h: number }; range?: [number, number] },
    at: number,
    target: TimelineVisualDropTarget,
    mode: TimelineInsertMode,
    fitSec?: number,
  ) => {
    const locatorSig = localImageSigFromLibraryAsset(a);
    const asset = locatorSig ? { ...a, sig: locatorSig } : a;
    let file: File | null = null;
    const held = a.type === 'video' ? clipFilesRef.current.get(a.url) : undefined;
    if (held) file = held;
    const localEntry = a.localAssetId
      ? localAssetIndexRef.current.find((entry) => entry.assetId === a.localAssetId)
      : undefined;
    if (!file && localEntry) file = await resolveAssetBytes(localEntry, { projectId });
    if (!file && locatorSig) file = await loadLocalVideo(locatorSig);
    const local = isDeviceLocalLibraryAsset(a);
    if (!file && !local) {
      try {
        const materialized = await materializeRemoteMedia(a.url, {
          name: a.label || (a.type === 'video' ? 'video.mp4' : 'image'),
          type: a.type === 'video' ? 'video/mp4' : 'image/png',
          sig: asset.sig,
          pinned: false,
          origin: 'library',
        });
        file = materialized.file;
        if (!asset.sig) asset.sig = materialized.sig;
      } catch {
      }
    }
    if (!file) {
      toast.error(t(local ? 'workbench.localAssetUnreachable' : 'workbench.couldNotFetchAsset'));
      return;
    }
    if (asset.sig) file = alignFileToSig(file, asset.sig);
    const url = createClipObjectUrl(file);
    if (!url) return;
    if (a.type === 'video') {
      const meta = await videoMetaOf(url);
      if (!meta) {
        URL.revokeObjectURL(url);
        toast.error(t('workbench.couldNotReadDuration'));
        return;
      }
      const inserted = insertVisualCore({ asset, url, file, durationSec: Math.round(meta.dur * 100) / 100, dimensions: meta, atSec: at, target, mode, fitSec, ...(a.range ? { range: a.range } : {}) });
      if (!inserted) URL.revokeObjectURL(url);
      return;
    }
    const inserted = insertVisualCore({ asset, url, file, durationSec: STILL_CLIP_SEC, dimensions: a.dims ?? null, atSec: at, target, mode, fitSec });
    if (!inserted) URL.revokeObjectURL(url);
  };
  const insertLibraryClipAt = async (a: MediaRef & { label?: string; sig?: string | null; localAssetId?: string | null; dims?: { w: number; h: number }; range?: [number, number] }, at: number, options: InsertLibraryClipOptions = {}) => {
    const locatorSig = localImageSigFromLibraryAsset(a);
    let effectiveSig = locatorSig ?? a.sig;
    const localEntry = a.localAssetId
      ? localAssetIndexRef.current.find((entry) => entry.assetId === a.localAssetId)
      : undefined;
    const target = options.target ?? { kind: 'primary' as const };
    const mode = options.mode ?? 'ripple';
    setClipPending(at);
    try {
      if (target.kind !== 'primary') {
        await insertLibraryVisualAt(a, at, target, mode, options.fitSec);
        return;
      }
      const piece = a.type === 'video' && a.range ? { range: a.range } : {};
      const quiet = options.quiet ? { quiet: true } : {};
      const coreOptions: InsertClipCoreOptions = options.target
        ? { placement: 'exact', mode, ...piece, ...quiet, ...(localEntry ? { localAsset: localEntry } : {}) }
        : { ...piece, ...quiet, ...(localEntry ? { localAsset: localEntry } : {}) };
      if (a.type === 'video') {
        const held = clipFilesRef.current.get(a.url);
        if (held) {
          const url = createClipObjectUrl(held);
          if (!url) return;
          const meta = await videoMetaOf(url);
          if (meta) {
            insertClipCore(url, Math.round(meta.dur * 100) / 100, at, held, meta, a.sig, coreOptions);
            return;
          }
          URL.revokeObjectURL(url);
        }
      }
      if (a.type === 'video' && a.sig) {
        const twin = (compRef.current.shots ?? []).find((s) => s.srcSig === a.sig && s.src && clipFilesRef.current.has(s.src));
        if (twin) {
          const dur = await videoDurationOf(twin.src!);
          if (dur) {
            insertClipCore(twin.src!, Math.round(dur * 100) / 100, at, clipFilesRef.current.get(twin.src!), null, a.sig, coreOptions);
            return;
          }
        }
      }
      if (a.type === 'video' && a.sig) {
        const f = localEntry
          ? await resolveAssetBytes(localEntry, { projectId })
          : await loadLocalVideo(a.sig);
        if (f) {
          const url = createClipObjectUrl(f);
          if (!url) return;
          const meta = await videoMetaOf(url);
          if (meta) {
            insertClipCore(url, Math.round(meta.dur * 100) / 100, at, f, meta, a.sig, coreOptions);
            return;
          }
          URL.revokeObjectURL(url);
        }
      }
      let sourceFile: File | null = null;
      if (localEntry) sourceFile = await resolveAssetBytes(localEntry, { projectId });
      if (!sourceFile && locatorSig) sourceFile = await loadLocalVideo(locatorSig);
      if (!sourceFile && !isDeviceLocalLibraryAsset(a)) {
        try {
          const materialized = await materializeRemoteMedia(a.url, {
            name: a.label || (a.type === 'video' ? 'video.mp4' : 'image'),
            type: a.type === 'video' ? 'video/mp4' : 'image/png',
            sig: effectiveSig,
            pinned: false,
            origin: 'library',
          });
          sourceFile = materialized.file;
          if (!effectiveSig) effectiveSig = materialized.sig;
        } catch {
        }
      }
      const local = isDeviceLocalLibraryAsset(a);
      if (!sourceFile) {
        toast.error(t(local ? 'workbench.localAssetUnreachable' : 'workbench.couldNotFetchAsset'));
        return;
      }
      if (a.type === 'video') {
        let f = sourceFile;
        if (effectiveSig) f = alignFileToSig(f, effectiveSig);
        const url = createClipObjectUrl(f);
        if (!url) return;
        const meta = await videoMetaOf(url);
        if (!meta) {
          URL.revokeObjectURL(url);
          toast.error(t('workbench.couldNotReadDuration'));
          return;
        }
        void saveLocalVideo(f, fileSig(f)).catch(() => {});
        insertClipCore(url, Math.round(meta.dur * 100) / 100, at, f, meta, effectiveSig, coreOptions);
      } else {
        const f = await stillClipFromImage(sourceFile, a.label);
        if (!f) {
          toast.error(t('workbench.couldNotConvertImage'));
          return;
        }
        const url = createClipObjectUrl(f);
        if (!url) return;
        if (effectiveSig) {
          const img = alignFileToSig(sourceFile, effectiveSig);
          void saveLocalVideo(img, effectiveSig).catch(() => {});
          insertClipCore(url, STILL_CLIP_SEC, at, f, a.dims ? { w: a.dims.w, h: a.dims.h } : null, effectiveSig, coreOptions);
        } else {
          void saveLocalVideo(f, fileSig(f)).catch(() => {});
          insertClipCore(url, STILL_CLIP_SEC, at, f, a.dims ? { w: a.dims.w, h: a.dims.h } : null, undefined, coreOptions);
        }
      }
    } finally {
      setClipPending(null);
    }
  };
  return { videoDurationOf, insertClipCore, reconnectIndexedSource, insertLibraryClipAt, clipPending, clipStripsStore, demandFilmstrip, resetRuntime };
}
