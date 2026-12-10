
import { editedCaptionWords } from './caption-word-edit';
import { joinWords, wordsFromText } from './caption-fx';
import type { Block } from './composition-core';
import { captionBlock } from './block-factory';
import type { WordMask } from './word-masks';

export interface TranscriptWord {
  emphasis?: boolean;
  timing?: 'estimated';
  text: string;
  start: number;
  end: number;
}

export interface WordDecoration {
  highlight?: 'color' | 'underline';
  color?: string;
  animation?: 'pop' | 'rise';
}

export interface AsrSegment {
  start: number;
  end: number;
  text: string;
  words?: TranscriptWord[];
  lang?: string;
  speaker?: string;
  sub?: string;
  cueSubs?: Record<string, string>;
  captionText?: string;
  cueTexts?: Record<string, string>;
  cueEmphasis?: Record<string, { text: string; words: number[] }>;
  cueLayout?: string[];
  subLang?: string;
  masks?: Record<string, WordMask>;
  wordDecorations?: Record<string, WordDecoration>;
  cue?: boolean;
}

export interface CueRef {
  src: string | null;
  seg: number;
  w0: number;
  w1: number;
}

export interface CueWord extends TranscriptWord {
  si?: number;
  decoration?: WordDecoration;
}

export interface DisplayCue extends Omit<AsrSegment, 'words' | 'cueSubs' | 'captionText' | 'cueTexts' | 'cueLayout'> {
  words: CueWord[];
  cue: true;
  ref?: CueRef;
  emphasisIndices?: number[];
}

export function sanitizeTranscriptSegs(segs: AsrSegment[]): AsrSegment[] {
  const dirty = segs.some((s) => s.cue !== undefined || (s as DisplayCue).ref !== undefined || (s as DisplayCue).emphasisIndices !== undefined || s.words?.some((w) => (w as CueWord).si !== undefined));
  if (!dirty) return segs;
  return segs.map((s) => {
    const { cue: _cue, ...rest } = s as DisplayCue;
    const { ref: _ref, emphasisIndices: _emphasis, ...clean } = rest;
    return {
      ...clean,
      ...(s.words ? { words: s.words.map((w) => ({ text: w.text, start: w.start, end: w.end, ...(typeof w.emphasis === 'boolean' ? { emphasis: w.emphasis } : {}), ...(w.timing ? { timing: w.timing } : {}) })) } : {}),
    } as AsrSegment;
  });
}

export interface CaptionTranslationItem {
  index: number;
  text: string;
  w0?: number;
  w1?: number;
}

export function applyCaptionTranslations(segs: AsrSegment[], items: CaptionTranslationItem[], lang?: string): AsrSegment[] {
  return segs.map((s, i) => {
    const hits = items.filter((it) => it.index === i);
    if (!hits.length) return s;
    const out: AsrSegment = { ...s };
    for (const hit of hits) {
      if (hit.w0 != null && hit.w1 != null) {
        const subs = { ...(out.cueSubs ?? {}) };
        if (hit.text) subs[`${hit.w0}:${hit.w1}`] = hit.text;
        else delete subs[`${hit.w0}:${hit.w1}`];
        if (Object.keys(subs).length) out.cueSubs = subs;
        else delete out.cueSubs;
      } else if (hit.text) out.sub = hit.text;
      else delete out.sub;
    }
    if (out.sub || out.cueSubs) {
      if (lang) out.subLang = lang;
    } else delete out.subLang;
    return out;
  });
}

export function clearCaptionTranslations(segs: AsrSegment[]): AsrSegment[] {
  return segs.map(({ sub: _s, cueSubs: _cs, subLang: _sl, ...rest }) => rest);
}

export function desegmentCues(segs: AsrSegment[]): AsrSegment[] {
  if (!segs.some((s) => s.cue)) return segs;
  const SENT_END = /[。.!！?？…]\s*$/;
  const out: AsrSegment[] = [];
  let acc: AsrSegment[] = [];
  const flush = () => {
    if (!acc.length) return;
    const first = acc[0]!;
    out.push({
      start: first.start,
      end: acc[acc.length - 1]!.end,
      text: joinWords(acc.map((x) => x.text)),
      words: acc.flatMap((x) => x.words ?? wordsFromText(x.text, x.start, x.end)),
      ...(first.lang ? { lang: first.lang } : {}),
      ...(first.speaker ? { speaker: first.speaker } : {}),
    });
    acc = [];
  };
  for (const s of segs) {
    if (!s.cue) {
      flush();
      out.push(s);
      continue;
    }
    if (acc.length && s.start - acc[acc.length - 1]!.end >= 1.0) flush();
    acc.push(s);
    if (SENT_END.test(s.text)) flush();
  }
  flush();
  return out;
}

export function captionBlocksFromAsr(segments: (AsrSegment | DisplayCue)[], opts?: { preset?: string; yPct?: number }): Block[] {
  const blocks = segments
    .filter((s) => s.text && s.text.trim())
    .map((s) => {
      const sourceWords = s.words?.length ? s.words : wordsFromText(s.text, s.start, s.end);
      const displayWords = s.cue && s.text.trim() !== joinWords(sourceWords.map((word) => word.text)).trim()
        ? editedCaptionWords(s.text, sourceWords, s.start, s.end)
        : sourceWords;
      const emphasisIndices = (s as DisplayCue).emphasisIndices;
      const selected = emphasisIndices ? new Set(emphasisIndices) : null;
      const words = selected ? displayWords.map((word, index) => ({ ...word, emphasis: selected.has(index) })) : displayWords;
      const ref = (s as DisplayCue).ref;
      const refId = ref ? `capd_${(ref.src ?? 'main').replace(/[^a-zA-Z0-9]/g, '').slice(-10)}_${ref.seg}_${ref.w0}` : undefined;
      return captionBlock({
        ...(refId ? { id: refId } : {}),
        words,
        ...(s.cue ? { cue: true } : {}),
        ...(ref ? { ref } : {}),
        ...(s.sub?.trim() ? { sub: s.sub.trim() } : {}),
        ...(opts?.preset ? { preset: opts.preset } : {}),
        ...(opts?.yPct != null ? { yPct: opts.yPct } : {}),
        label: s.text.trim(),
      });
    });
  const byStart = [...blocks].sort((a, b) => a.startSec - b.startSec);
  let nextStart = Number.POSITIVE_INFINITY;
  for (let i = byStart.length - 1; i >= 0; i--) {
    const block = byStart[i]!;
    if (i < byStart.length - 1 && byStart[i + 1]!.startSec > block.startSec) {
      nextStart = byStart[i + 1]!.startSec;
    }
    if (Number.isFinite(nextStart) && block.startSec + block.durationSec > nextStart) {
      block.durationSec = nextStart - block.startSec;
    }
  }
  return blocks;
}
