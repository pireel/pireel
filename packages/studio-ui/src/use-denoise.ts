
import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { Composition, EditorDocumentV2 } from '@pireel/studio-engine/composition';
import type { DocumentCommitter } from '@pireel/studio-ui/document-commit';
import { toast } from '@pireel/ui/toast';
import type { VideoTrackEngine } from '@pireel/studio-ui/video-track-engine';
import { bakeCleanedVoice, cleanedVoiceMixKey } from '@pireel/studio-ui/denoise-bake';
import { fileSig } from '@pireel/studio-ui/media';
import { deleteLocalVideo } from '@pireel/studio-ui/local-media';
import { t } from '@pireel/studio-ui/i18n';
import { editorErrorMessage } from '@pireel/studio-ui/editor-error';

export interface DenoiseDeps {
  comp: Composition;
  compRef: MutableRefObject<Composition>;
  documentRef: MutableRefObject<EditorDocumentV2>;
  commit: DocumentCommitter['commit'];
  videoFile: File | null;
  videoFileRef: MutableRefObject<File | null>;
  videoSigRef: MutableRefObject<string | null>;
  videoEngineRef: MutableRefObject<VideoTrackEngine | null>;
  clipFilesRef: MutableRefObject<Map<string, File>>;
}

export function useDenoise(deps: DenoiseDeps) {
  const { comp, compRef, documentRef, commit, videoFile, videoFileRef, videoSigRef, videoEngineRef, clipFilesRef } = deps;
  const [status, setStatus] = useState<'baking' | 'ready' | 'failed' | 'silent' | null>(null);
  const [progress, setProgress] = useState(0);
  const blendedRef = useRef<{ sig: string; strength: number; file: File; url: string } | null>(null);
  const runIdRef = useRef(0);
  const bakeAbortRef = useRef<AbortController | null>(null);

  useEffect(() => () => {
    runIdRef.current += 1;
    bakeAbortRef.current?.abort();
    const blended = blendedRef.current;
    if (blended) URL.revokeObjectURL(blended.url);
    blendedRef.current = null;
  }, []);

  const mainSource = (): { file: File; sig: string; urls: string[] } | null => {
    const shots = compRef.current.shots ?? [];
    const mounted = shots.filter((shot) => shot.src && clipFilesRef.current.has(shot.src));
    const lead = mounted.find((shot) => !shot.audioMuted) ?? mounted[0];
    if (lead?.src) {
      const file = clipFilesRef.current.get(lead.src)!;
      const urls = [...clipFilesRef.current.entries()].filter(([, candidate]) => candidate === file).map(([url]) => url);
      return { file, sig: lead.srcSig ?? fileSig(file), urls };
    }
    const f = videoFileRef.current;
    if (!f) return null;
    const urls = [...clipFilesRef.current.entries()].filter(([, candidate]) => candidate === f).map(([url]) => url);
    return { file: f, sig: videoSigRef.current ?? fileSig(f), urls };
  };
  const srcSig = (): string | null => mainSource()?.sig ?? null;
  const playbackKeys = (): string[] => ['main', ...(mainSource()?.urls ?? [])];
  const exportKeys = (): string[] => {
    const urls = new Set(playbackKeys());
    const shots = compRef.current.shots ?? [];
    return ['main', ...shots.filter((shot) => shot.src && urls.has(shot.src)).map((shot) => `clip_${shot.id}`)];
  };
  const dubKeysRef = useRef<string[]>([]);
  const setDub = (url: string | null) => {
    const eng = videoEngineRef.current;
    if (!eng) return;
    const keys = url ? playbackKeys() : dubKeysRef.current;
    for (const key of new Set([...dubKeysRef.current, ...keys])) eng.setNarrationDub(key, keys.includes(key) ? url : null);
    dubKeysRef.current = url ? keys : [];
  };

  const bake = async (strength: number, runId: number) => {
    const source = mainSource();
    if (!source) {
      setStatus(null);
      return;
    }
    const f = source.file;
    const sig = source.sig;
    const cached = blendedRef.current;
    if (cached && cached.sig === sig && cached.strength === strength) {
      setStatus('ready');
      return;
    }
    setStatus('baking');
    setProgress(0);
    bakeAbortRef.current?.abort();
    const abort = bakeAbortRef.current = new AbortController();
    try {
      const blendedFile = await bakeCleanedVoice(f, sig, strength, {
        signal: abort.signal,
        onProgress: (p) => { if (runId === runIdRef.current) setProgress(p); },
      });
      if (runId !== runIdRef.current) return;
      if (!blendedFile) {
        const previous = blendedRef.current;
        if (previous) URL.revokeObjectURL(previous.url);
        blendedRef.current = null;
        setStatus('silent');
        toast.info(t('workbench.denoiseNoAudio'));
        return;
      }
      const prev = blendedRef.current;
      if (prev) {
        URL.revokeObjectURL(prev.url);
        if (prev.sig === sig && prev.strength !== strength) void deleteLocalVideo(cleanedVoiceMixKey(prev.sig, prev.strength));
      }
      blendedRef.current = { sig, strength, file: blendedFile, url: URL.createObjectURL(blendedFile) };
      setStatus('ready');
    } catch (e) {
      if (runId !== runIdRef.current) return;
      console.warn('[denoise] bake failed', e);
      const previous = blendedRef.current;
      if (previous) URL.revokeObjectURL(previous.url);
      blendedRef.current = null;
      setStatus('failed');
      toast.error(t('workbench.denoiseFailed'));
    }
  };

  const strength = comp.audioDenoise?.strength ?? null;
  const leadSrc = (comp.shots ?? []).find((shot) => shot.src)?.src ?? null;
  useEffect(() => {
    const runId = ++runIdRef.current;
    if (strength == null) {
      setStatus(null);
      setDub(null);
      return;
    }
    void bake(strength, runId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strength, videoFile, leadSrc]);

  useEffect(() => {
    const eng = videoEngineRef.current;
    if (!eng) return;
    const b = blendedRef.current;
    if (strength != null && status === 'ready' && b) setDub(b.url);
    else if (strength == null || status === 'failed') setDub(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status, strength]);

  const denoiseForExport = (): Map<string, File> | null => {
    const b = blendedRef.current;
    const on = compRef.current.audioDenoise?.strength != null;
    if (!on || !b || b.sig !== srcSig() || b.strength !== compRef.current.audioDenoise!.strength) return null;
    return new Map(exportKeys().map((key) => [key, b.file] as const));
  };

  const setDenoise = (s: number | null) => {
    const command = commit({ op: 'command', input: { command: {
      type: 'processing.patch',
      patch: { audioDenoise: s == null ? undefined : { strength: Math.round(Math.max(0.05, Math.min(1, s)) * 100) / 100 } },
    } } });
    if (!command.ok) {
      toast.error(editorErrorMessage(command.error));
      return;
    }
  };

  return { status, progress, denoiseForExport, setDenoise };
}
