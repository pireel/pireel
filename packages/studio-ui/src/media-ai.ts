'use client';
import { hostSound } from './host-sound';
import { snapWordEdges } from './word-edges';
import { editorRequest } from '@pireel/studio-ui/host-request';
import { audioPlaybackOffset, fileSig, probeVideoFile } from '@pireel/studio-ui/media';
export {type ProbedFile,fileSig,isContentSig,sigSize,durableFileSig,rememberDurableFileSig,fileNameFromSig,fileMatchesSig,probeVideoFile,type FilmstripFrame,type FilmstripSourceRange,filmstripSourceRangeForTimelineWindow,filmstripTimestampsForRanges,extractFilmstripAtTimestamps,extractFilmstripFromUrlAtTimestamps,extractFilmstrip,extractFilmstripFromUrl,audioCoverUrl} from '@pireel/studio-ui/media';


import { groupAsrWords } from '@pireel/studio-engine/caption-fx';
import { sourceTooLong } from '@pireel/studio-engine/source-length';



import { extractAudio } from '@pireel/studio-engine/video-edit/extract-audio';

import { studioProviders } from '@pireel/studio-engine/providers';

import type { AsrSegment } from '@pireel/studio-engine/build-blocks';

import { detectLang } from '@pireel/studio-engine/caption-fx';

import { getCachedAsr, setCachedAsr } from '@pireel/studio-ui/asr-cache';

import { t } from '@pireel/studio-ui/i18n';


export function classifyAsrResponse(value: { asr_ok?: boolean; detail?: string }): 'ok' | 'empty' | 'failed' {
  if (value.asr_ok !== false) return 'ok';
  return /returned no (?:text|transcript)|no speech|no_valid_fragment/i.test(value.detail ?? '') ? 'empty' : 'failed';
}


type TranscribeOptions = { projectId?: string; signal?: AbortSignal; onUsage?: (usage: import('@pireel/studio-engine/usage').WorkflowUsage) => void; onPhase?: (phase: 'checking' | 'extracting' | 'uploading' | 'recognizing' | 'aligning') => void };


const transcribing = new Map<string, Promise<AsrSegment[]>>();


export function transcribeFile(file: File, opts?: TranscribeOptions): Promise<AsrSegment[]> {
  if (opts?.signal) return transcribeFileOnce(file, opts);
  const sig = fileSig(file);
  const running = transcribing.get(sig);
  if (running) return running;
  const started = transcribeFileOnce(file, opts).finally(() => transcribing.delete(sig));
  transcribing.set(sig, started);
  return started;
}


async function transcribeFileOnce(file: File, opts?: TranscribeOptions): Promise<AsrSegment[]> {
  const phase = (value: 'checking' | 'extracting' | 'uploading' | 'recognizing' | 'aligning') => { opts?.signal?.throwIfAborted(); opts?.onPhase?.(value); };
  phase('checking');
  const sig = fileSig(file);
  const cached = await getCachedAsr(sig);
  if (cached) return cached;

  const probe = await probeVideoFile(file).catch(() => null);
  if (probe && !probe.hasAudio) {
    setCachedAsr(sig, []);
    return [];
  }
  const durationSec = probe?.durationSec;
  if (sourceTooLong(durationSec)) throw new Error(t('common.videoOver2Hours'));
  const speech = hostSound(file, 'speech').catch(() => null);
  phase('extracting');
  const audio = await extractAudio(file);
  phase('uploading');
  const { url } = await studioProviders().uploads.upload(audio, { contentType: audio.type || 'audio/mp4', filename: 'studio-audio.m4a' });
  phase('recognizing');
  const r = await editorRequest('/api/auto-edit/asr', {
    signal: opts?.signal,
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ audio_url: url, duration_sec: durationSec, ...(opts?.projectId ? { projectId: opts.projectId } : {}) }),
  });
  if (r.status === 402) throw new Error(t('chatGen.notEnoughCreditsTop'));
  if (!r.ok) throw new Error(t('common.transcriptionRequestFailedHttp', { status: r.status }));
  const j = (await r.json()) as {
    usage?: import('@pireel/studio-engine/usage').WorkflowUsage;
    asr_ok?: boolean;
    detail?: string;
    lang?: string | null;
    segments?: Array<{ start: number; end: number; text: string; lang?: string; speaker?: string; words?: Array<{ start: number; end: number; text: string }> }>;
  };
  if (j.usage) opts?.onUsage?.(j.usage);
  const asrState = classifyAsrResponse(j);
  if (asrState === 'failed') throw new Error(t('workbench.transcriptExtractionFailedTry'));
  if (asrState === 'empty') return [];
  phase('aligning');
  const off = await audioPlaybackOffset(file);
  const fallbackLang = j.lang ?? detectLang((Array.isArray(j.segments) ? j.segments : []).map((s) => s.text ?? '').join(' '));
  const segs: AsrSegment[] = (Array.isArray(j.segments) ? j.segments : [])
    .filter((s) => s.text?.trim())
    .map((s) => {
      const words = (Array.isArray(s.words) ? s.words : [])
        .filter((w) => w.text?.trim() && typeof w.start === 'number' && typeof w.end === 'number')
        .map((w) => ({ text: w.text.trim(), start: Math.max(0, w.start + off), end: Math.max(0, w.end + off) }));
      const lang = s.lang ?? fallbackLang;
      return {
        start: Math.max(0, s.start + off),
        end: Math.max(s.start + off + 0.1, s.end + off),
        text: s.text.trim(),
        ...(lang ? { lang } : {}),
        ...(s.speaker ? { speaker: s.speaker } : {}),
        ...(words.length ? { words: groupAsrWords(s.text, words) } : {}),
      };
    });
  const measured = (await speech)?.speech;
  const tuned = measured ? snapWordEdges(segs, measured) : segs;
  setCachedAsr(sig, tuned);
  return tuned;
}


export async function uploadVideoFile(file: File): Promise<string> {
  const { url } = await studioProviders().uploads.upload(file, { contentType: file.type || 'video/mp4', filename: file.name || 'studio-video.mp4' });
  return url;
}