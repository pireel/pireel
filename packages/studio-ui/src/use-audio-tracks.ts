import { editorRequest } from '@pireel/studio-ui/host-request';

import { useCallback, useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react';
import {
  type AudioClip,
  type Composition,
  type EditorDocumentV2,
  type SupplementalVisualMediaClip,
  audioClipGainAt,
  audioClipId,
  audioClipSrcTimeAt,
  musicPlacementFades,
  totalDuration,
} from '@pireel/studio-engine/composition';
import type { CommitUndo, DocumentCommitter } from '@pireel/studio-ui/document-commit';
import { loudnessGainDb } from '@pireel/studio-engine/loudness-lufs';
import { studioProviders } from '@pireel/studio-engine/providers';
import { toast } from '@pireel/ui/toast';
import type { EngineAudioClip, VideoTrackEngine } from '@pireel/studio-ui/video-track-engine';
import { decodeAudioFile, videoSoundLevelDb, videoSoundPeaks, videoSoundSummary } from '@pireel/studio-ui/audio-decode';
import { bgmAutoVolumeDb, measureBufferLoudnessDb } from '@pireel/studio-ui/loudness';
import { fileSig } from '@pireel/studio-ui/media-ai';
import { peaksOf } from '@pireel/studio-ui/audio-peaks';
import { loadLocalVideo, saveLocalVideo } from '@pireel/studio-ui/local-media';
import { probeVideoFile } from '@pireel/studio-ui/media';
import { getStudioSpaceId } from '@pireel/studio-ui/gen-api';
import { materializeRemoteMedia } from '@pireel/studio-ui/remote-media';
import { t } from '@pireel/studio-ui/i18n';
import { editorErrorMessage } from '@pireel/studio-ui/editor-error';
import { supplementalVisualAudioSpecs } from '@pireel/studio-ui/visual-render-plan';
import { clipAudioMasks } from '@pireel/studio-ui/export-word-masks';
import { maskedAudioAt } from '@pireel/studio-engine/word-masks';
import { audioExportPayload } from '@pireel/studio-ui/audio-export-payload';

export interface AudioTracksDeps {
  projectId: string;
  comp: Composition;
  compRef: MutableRefObject<Composition>;
  renderAudioTracks?: readonly AudioClip[];
  visualMediaClips?: readonly SupplementalVisualMediaClip[];
  timelineDurationSec?: number;
  documentRef: MutableRefObject<EditorDocumentV2>;
  commit: DocumentCommitter['commit'];
  videoFile: File | null;
  videoFileRef: MutableRefObject<File | null>;
  videoSigRef: MutableRefObject<string | null>;
  videoEngineRef: MutableRefObject<VideoTrackEngine | null>;
  clipFilesRef: MutableRefObject<Map<string, File>>;
  tRef: MutableRefObject<number>;
  pickFile: (accept: string) => Promise<File | null>;
  measureMixLoudness?: (shouldCancel?: () => boolean) => Promise<number | null>;
}

const MIX_REMEASURE_MS = 1500;

export function useAudioTracks(deps: AudioTracksDeps) {
  const {
    projectId, comp, compRef, renderAudioTracks, visualMediaClips, timelineDurationSec, documentRef, commit, videoFile, videoFileRef,
    videoSigRef, videoEngineRef, clipFilesRef, tRef, pickFile, measureMixLoudness,
  } = deps;
  const measureMixRef = useRef(measureMixLoudness);
  measureMixRef.current = measureMixLoudness;
  const mixMeasure = useRef({ running: false, again: false, wanted: 0 });
  const [measuredGainDb, setMeasuredGainDb] = useState<number | null>(null);
  const renderAudioTracksRef = useRef(renderAudioTracks);
  renderAudioTracksRef.current = renderAudioTracks;
  const audioFilesRef = useRef<Map<string, File>>(new Map());
  const audioObjectUrlsRef = useRef<Set<string>>(new Set());
  const audioUrlsAliveRef = useRef(true);
  const [audioFileRev, setAudioFileRev] = useState(0);
  const [sourcePeaks, setSourcePeaks] = useState<Map<string, { peaks: Float32Array; durationSec: number }>>(new Map());
  const srcTriedRef = useRef<Set<string>>(new Set());
  const [audioPeaks, setAudioPeaks] = useState<Map<string, Float32Array>>(new Map());
  const narrDbRef = useRef<{ sig: string; db: number | null } | null>(null);
  const recoverTriedRef = useRef<Set<string>>(new Set());
  const runtimeGenerationRef = useRef(0);

  useEffect(() => {
    const objectUrls = audioObjectUrlsRef.current;
    const audioFiles = audioFilesRef.current;
    audioUrlsAliveRef.current = true;
    return () => {
      audioUrlsAliveRef.current = false;
      for (const url of objectUrls) URL.revokeObjectURL(url);
      objectUrls.clear();
      audioFiles.clear();
    };
  }, []);

  const createAudioObjectUrl = (file: File): string | null => {
    if (!audioUrlsAliveRef.current) return null;
    const url = URL.createObjectURL(file);
    audioObjectUrlsRef.current.add(url);
    return url;
  };

  const narrationDb = async (): Promise<number | null> => {
    const f = videoFileRef.current;
    if (!f) return null;
    const sig = videoSigRef.current ?? fileSig(f);
    if (narrDbRef.current?.sig === sig) return narrDbRef.current.db;
    let db: number | null = null;
    try {
      db = await videoSoundLevelDb(f);
    } catch {
    }
    narrDbRef.current = { sig, db };
    return db;
  };

  const clipUsable = (c: AudioClip): boolean => (c.sig != null && audioFilesRef.current.has(c.sig)) || !c.src.startsWith('blob:');


  const replaceClipSource = async (id: string, url: string, label: string): Promise<string | undefined> => {
    const old = (compRef.current.audioTracks ?? []).find((clip) => clip.id === id);
    if (!old) return;
    let file: File;
    try {
      file = (await materializeRemoteMedia(url, { name: label, type: 'audio/mpeg', origin: 'generated' })).file;
    } catch {
      toast.error(t('workbench.musicGenFailed'));
      return;
    }
    const length = await soundLength(file);
    if (!length) {
      toast.error(t('workbench.musicDecodeFailed'));
      return;
    }
    const { durationSec } = length;
    const sig = fileSig(file);
    const src = createAudioObjectUrl(file);
    if (!src) return;
    audioFilesRef.current.set(sig, file);
    setAudioFileRev((v) => v + 1);
    void (length.peaks
      ? Promise.resolve(length.peaks)
      : length.decoded
        ? Promise.resolve(peaksOf(length.decoded))
        : videoSoundPeaks(file).then((sound) => sound?.peaks ?? null).catch(() => null)
    ).then((peaks) => {
      if (peaks && audioUrlsAliveRef.current) setAudioPeaks((m) => new Map(m).set(sig, peaks));
    }, () => undefined);
    void saveLocalVideo(file, sig);
    const { volumeDb, fadeInSec, fadeOutSec, speed, muted, role } = old;
    const clip: AudioClip = {
      id: audioClipId(), src, sig, label, durationSec, ...(volumeDb != null ? { volumeDb } : {}),
      ...(fadeInSec != null ? { fadeInSec } : {}), ...(fadeOutSec != null ? { fadeOutSec } : {}),
      ...(speed != null ? { speed } : {}), ...(muted ? { muted } : {}), ...(role ? { role } : {}),
    };
    const edit = commit({ op: 'audio.replace', input: { clipId: id, clip } }, {
      runtimeComposition: { ...compRef.current, audioTracks: (compRef.current.audioTracks ?? []).map((existing) => existing.id === id ? { ...clip, startSec: existing.startSec } : existing) },
    });
    if (!edit.ok) {
      toast.error(editorErrorMessage(edit.error));
      return;
    }
    return clip.id;
  };

  const soundLength = async (file: File): Promise<{ durationSec: number; peaks?: Float32Array; level?: number | null; decoded?: AudioBuffer } | null> => {
    const probed = await probeVideoFile(file).catch(() => null);
    if (probed?.hasAudio && probed.durationSec > 0) return { durationSec: Math.round(probed.durationSec * 10) / 10 };
    const streamed = await videoSoundSummary(file).catch(() => null);
    if (streamed && streamed.durationSec > 0) {
      return { durationSec: Math.round(streamed.durationSec * 10) / 10, peaks: streamed.peaks, level: streamed.level };
    }
    const decoded = await decodeAudioFile(file).catch(() => null);
    return decoded ? { durationSec: Math.round(decoded.duration * 10) / 10, decoded } : null;
  };

  const mountAudioFile = async (file: File, label?: string, opts?: { startSec?: number; sig?: string | null }) => {
    const startedAt = performance.now();
    const length = await soundLength(file);
    if (!length) {
      toast.error(t('workbench.musicDecodeFailed'));
      return;
    }
    const { durationSec } = length;
    const sig = opts?.sig ?? fileSig(file);
    const url = createAudioObjectUrl(file);
    if (!url) return;
    audioFilesRef.current.set(sig, file);
    setAudioFileRev((v) => v + 1);
    void saveLocalVideo(file, sig).then((stored) => {
      if (!stored) toast.info(t('workbench.localPersistenceUnavailable'));
    });
    const at = opts?.startSec ?? tRef.current;
    const startSec = at > 0.05 ? Math.round(at * 10) / 10 : undefined;
    const clip: AudioClip = {
      id: audioClipId(),
      src: url,
      sig,
      label: label ?? file.name.replace(/\.[a-z0-9]+$/i, ''),
      durationSec,
      ...(startSec != null ? { startSec } : {}),
      ...musicPlacementFades(durationSec),
    };
    const edit = commit({ op: 'audio.add', input: { clip } }, {
      runtimeComposition: { ...compRef.current, audioTracks: [...(compRef.current.audioTracks ?? []), clip] },
    });
    if (!edit.ok) {
      URL.revokeObjectURL(url);
      audioObjectUrlsRef.current.delete(url);
      if (audioFilesRef.current.get(sig) === file) audioFilesRef.current.delete(sig);
      toast.error(editorErrorMessage(edit.error));
      return;
    }
    studioProviders().log('audio', `music placed in ${Math.round(performance.now() - startedAt)} ms`);
    void (async () => {
      let peaks = length.peaks ?? (length.decoded ? peaksOf(length.decoded) : null);
      let clipDb = length.level !== undefined ? length.level : (length.decoded ? measureBufferLoudnessDb(length.decoded) : null);
      if (!peaks) {
        const streamed = await videoSoundSummary(file).catch(() => null);
        if (streamed) {
          peaks = streamed.peaks;
          clipDb = streamed.level;
        } else {
          const buf = await decodeAudioFile(file).catch(() => null);
          if (buf) {
            peaks = peaksOf(buf);
            clipDb = measureBufferLoudnessDb(buf);
          }
        }
      }
      if (!peaks || !audioUrlsAliveRef.current) return;
      setAudioPeaks((m) => new Map(m).set(sig, peaks));
      const narrDb = await narrationDb();
      if (clipDb == null || narrDb == null) return;
      const volumeDb = bgmAutoVolumeDb(narrDb, clipDb);
      const placed = (compRef.current.audioTracks ?? []).find((candidate) => candidate.id === clip.id);
      if (volumeDb !== 0 && placed && placed.volumeDb == null) patchClip(clip.id, { volumeDb });
    })();
    return clip.id;
  };

  const mountAudioFromUrl = async (url: string, label?: string, opts?: { startSec?: number; sig?: string | null }) => {
    if (opts?.sig) {
      const f = await loadLocalVideo(opts.sig);
      if (f) return mountAudioFile(f, label, opts);
    }
    let file: File;
    const fetchedAt = performance.now();
    try {
      file = (await materializeRemoteMedia(url, {
        name: label || 'bgm',
        type: 'audio/mpeg',
        sig: opts?.sig,
      })).file;
    } catch {
      toast.error(t('workbench.musicGenFailed'));
      return;
    }
    studioProviders().log('audio', `music bytes (${Math.round(file.size / 1024)} KB) fetched in ${Math.round(performance.now() - fetchedAt)} ms`);
    return mountAudioFile(file, label, { ...opts, sig: opts?.sig ?? fileSig(file) });
  };

  const uploadAudio = async () => {
    const f = await pickFile('audio/*');
    if (!f) return;
    await mountAudioFile(f);
  };

  const removeClips = (ids: readonly string[]): { ok: boolean; error?: string } => {
    const edit = commit({ op: 'audio.remove', input: { clipIds: ids } });
    if (!edit.ok) return { ok: false, error: editorErrorMessage(edit.error) };
    return { ok: true };
  };

  const removeClip = (id: string) => removeClips([id]);

  const patchClip = (
    id: string,
    patch: Partial<Pick<AudioClip, 'startSec' | 'volumeDb' | 'fadeInSec' | 'fadeOutSec' | 'speed' | 'inSec' | 'outSec' | 'muted'>>,
    undo: boolean | Extract<CommitUndo, object> = false,
  ): { ok: boolean; error?: string } => {
    const edit = commit({ op: 'audio.patch', input: { updates: [{ clipId: id, patch }] } }, { undo: typeof undo === 'object' ? undo : undo ? 'step' : 'none' });
    if (!edit.ok) return { ok: false, error: editorErrorMessage(edit.error) };
    return { ok: true };
  };

  const splitClip = (id: string, atSec: number, undo = false): { ok: boolean; error?: string; newClipId?: string } => {
    const edit = commit({ op: 'audio.split', input: { clipId: id, atSec } }, { undo: undo ? 'step' : 'none' });
    if (!edit.ok) return { ok: false, error: editorErrorMessage(edit.error) };
    return { ok: true, newClipId: edit.newClipId };
  };

  const engineSpecs = (): EngineAudioClip[] => {
    const c = compRef.current;
    const total = timelineDurationSec ?? totalDuration(c);
    const clipMasks = clipAudioMasks(documentRef.current);
    const laneSpecs = (renderAudioTracksRef.current ?? c.audioTracks ?? [])
      .filter(clipUsable)
      .map((clip) => {
        const masks = clipMasks.get(clip.id);
        return {
          id: clip.id,
          url: clip.src,
          speed: Math.max(0.5, Math.min(2, clip.speed ?? 1)),
          gainAt: (tt: number) => audioClipGainAt(clip, tt, total),
          srcTimeAt: (tt: number) => audioClipSrcTimeAt(clip, tt),
          ...(masks?.length ? { maskAt: (srcT: number) => maskedAudioAt(masks, srcT) } : {}),
        };
      });
    return [
      ...laneSpecs,
      ...supplementalVisualAudioSpecs(visualMediaClips ?? [], clipMasks),
    ];
  };
  const resyncEngineClips = () => {
    videoEngineRef.current?.setAudioClips(engineSpecs());
  };

  useEffect(() => {
    videoEngineRef.current?.setAudioClips(engineSpecs());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comp.audioTracks, comp.shots, videoFile, renderAudioTracks, visualMediaClips, timelineDurationSec, audioFileRev]);

  useEffect(() => {
    videoEngineRef.current?.setMasterGain(comp.audioLoudness ? 10 ** ((measuredGainDb ?? comp.audioLoudness.gainDb) / 20) : null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comp.audioLoudness, comp.shots, videoFile, measuredGainDb]);

  const targetLufs = comp.audioLoudness?.targetLufs ?? null;
  const storedGainDb = comp.audioLoudness?.gainDb ?? null;
  useEffect(() => {
    const state = mixMeasure.current;
    const wanted = ++state.wanted;
    if (targetLufs === null || storedGainDb === null || !measureMixRef.current) {
      setMeasuredGainDb(null);
      return;
    }
    let canceled = false;
    const measure = async () => {
      if (canceled) return;
      if (state.running) { state.again = true; return; }
      state.running = true;
      const asked = state.wanted;
      try {
        const measured = await measureMixRef.current?.(() => canceled || asked !== state.wanted);
        if (!canceled && asked === state.wanted && measured !== undefined) setMeasuredGainDb(measured === null ? storedGainDb : loudnessGainDb(measured, targetLufs) ?? storedGainDb);
      } catch {
      } finally {
        state.running = false;
        if (state.again && !canceled) { state.again = false; void measure(); }
      }
    };
    const timer = setTimeout(() => { if (!canceled && wanted === state.wanted) void measure(); }, MIX_REMEASURE_MS);
    return () => {
      canceled = true;
      clearTimeout(timer);
    };
  }, [targetLufs, storedGainDb, comp.audioTracks, comp.shots, videoFile, renderAudioTracks, visualMediaClips, timelineDurationSec, audioFileRev]);

  useEffect(() => {
    for (const clip of comp.audioTracks ?? []) {
      const sig = clip.sig;
      if (!sig || audioFilesRef.current.has(sig) || !clip.src.startsWith('blob:')) continue;
      if (recoverTriedRef.current.has(sig)) continue;
      recoverTriedRef.current.add(sig);
      const generation = runtimeGenerationRef.current;
      void (async () => {
        const f = clipFilesRef.current.get(clip.src);
        if (!f || generation !== runtimeGenerationRef.current) {
          recoverTriedRef.current.delete(sig);
          return;
        }
        audioFilesRef.current.set(sig, f);
        setAudioFileRev((v) => v + 1);
        void videoSoundPeaks(f)
          .then((sound) => {
            if (sound && generation === runtimeGenerationRef.current) {
              setAudioPeaks((m) => new Map(m).set(sig, sound.peaks));
            }
          })
          .catch(() => {});
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comp.audioTracks]);

  useEffect(() => {
    const jobs: { key: string; file: File }[] = [];
    const vf = videoFileRef.current;
    if (vf) jobs.push({ key: 'main', file: vf });
    for (const sh of comp.shots ?? []) {
      if (!sh.src) continue;
      const f = clipFilesRef.current.get(sh.src);
      if (f) jobs.push({ key: sh.src, file: f });
    }
    for (const j of jobs) {
      const tag = `${j.key}:${fileSig(j.file)}`;
      if (srcTriedRef.current.has(tag)) continue;
      srcTriedRef.current.add(tag);
      const generation = runtimeGenerationRef.current;
      void (async () => {
        try {
          const sound = await videoSoundPeaks(j.file);
          if (sound && generation === runtimeGenerationRef.current) {
            setSourcePeaks((m) => new Map(m).set(j.key, sound));
          }
        } catch {
        }
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [comp.shots, videoFile]);

  const audioForExport = () => audioExportPayload(
    renderAudioTracksRef.current ?? compRef.current.audioTracks ?? [],
    audioFilesRef.current,
  );

  const generateAudioAsset = async (prompt: string, durationSec: number): Promise<{ id: string; url: string }> => {
    const spaceId = await getStudioSpaceId(projectId);
    const r = await editorRequest('/api/studio/music', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ prompt, duration_sec: durationSec, space_id: spaceId }),
    });
    if (!r.ok) {
      const msg = (await r.json().catch(() => null)) as { error?: string } | null;
      throw new Error(msg?.error || t('workbench.musicGenFailed'));
    }
    const { id, url } = (await r.json()) as { id: string; url: string };
    return { id, url };
  };

  const clipPeaks = useMemo(() => {
    const out = new Map<string, number>();
    for (const [sig, peaks] of audioPeaks) {
      let m = 0;
      for (const v of peaks) if (v > m) m = v;
      out.set(sig, m);
    }
    return out;
  }, [audioPeaks]);

  const resetRuntime = useCallback(() => {
    runtimeGenerationRef.current += 1;
    for (const url of audioObjectUrlsRef.current) URL.revokeObjectURL(url);
    audioObjectUrlsRef.current.clear();
    audioFilesRef.current.clear();
    recoverTriedRef.current.clear();
    srcTriedRef.current.clear();
    narrDbRef.current = null;
    setAudioPeaks(new Map());
    setSourcePeaks(new Map());
    setAudioFileRev((value) => value + 1);
  }, []);

  return {
    audioFilesRef,
    audioPeaks,
    clipPeaks,
    sourcePeaks,
    clipUsable,
    uploadAudio,
    removeClip,
    removeClips,
    patchClip,
    splitClip,
    audioForExport,
    resyncEngineClips,
    mountAudioFile,
    mountAudioFromUrl,
    replaceClipSource,
    generateAudioAsset,
    resetRuntime,
  };
}
