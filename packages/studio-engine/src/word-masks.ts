
import type { AsrSegment, TranscriptWord } from './build-blocks';
import { wordsFromText } from './caption-fx';

export type WordAudioMask = 'beep' | 'mute';

export interface WordMask {
  audio?: WordAudioMask;
  text?: string;
}

export const DEFAULT_MASK_TEXT = '**';

export const MASK_LEAD_SEC = 0.06;
export const MASK_TAIL_SEC = 0.08;

export interface WordMaskPatch {
  audio?: WordAudioMask | null;
  text?: string | null;
}

export interface MaskedAudioRange {
  start: number;
  end: number;
  audio: WordAudioMask;
}

export const wordsOfSegment = (segment: AsrSegment): TranscriptWord[] => (
  segment.words?.length ? segment.words : wordsFromText(segment.text, segment.start, segment.end)
);

export function wordMaskAt(segment: AsrSegment, wordIndex: number): WordMask | undefined {
  return segment.masks?.[String(wordIndex)];
}

export function hasWordMasks(segments: readonly AsrSegment[] | null | undefined): boolean {
  return !!segments?.some((segment) => segment.masks && Object.keys(segment.masks).length > 0);
}

export function patchWordMask(segment: AsrSegment, wordIndex: number, patch: WordMaskPatch): AsrSegment {
  if (!Number.isInteger(wordIndex) || wordIndex < 0) return segment;
  const key = String(wordIndex);
  const current = segment.masks?.[key] ?? {};
  const next: WordMask = { ...current };
  if (patch.audio === null) delete next.audio;
  else if (patch.audio !== undefined) next.audio = patch.audio;
  if (patch.text === null) delete next.text;
  else if (patch.text !== undefined) next.text = patch.text.trim() || DEFAULT_MASK_TEXT;
  const same = current.audio === next.audio && current.text === next.text;
  if (same) return segment;
  const masks = { ...(segment.masks ?? {}) };
  if (next.audio || next.text !== undefined) masks[key] = next;
  else delete masks[key];
  const out: AsrSegment = { ...segment };
  if (Object.keys(masks).length) out.masks = masks;
  else delete out.masks;
  return out;
}

export function applyWordMasks(
  segments: readonly AsrSegment[],
  targets: readonly { sentenceIndex: number; wordIndex: number }[],
  patch: WordMaskPatch,
): AsrSegment[] {
  const out = [...segments];
  let changed = false;
  for (const target of targets) {
    if (!Number.isInteger(target.sentenceIndex) || !Number.isInteger(target.wordIndex)) continue;
    const segment = out[target.sentenceIndex];
    if (!segment) continue;
    const words = wordsOfSegment(segment);
    if (target.wordIndex < 0 || target.wordIndex >= words.length) continue;
    const next = patchWordMask(segment, target.wordIndex, patch);
    if (next !== segment) {
      out[target.sentenceIndex] = next;
      changed = true;
    }
  }
  return changed ? out : (segments as AsrSegment[]);
}

export function maskedAudioRanges(segments: readonly AsrSegment[] | null | undefined): MaskedAudioRange[] {
  if (!segments) return [];
  const raw: MaskedAudioRange[] = [];
  for (const segment of segments) {
    if (!segment.masks) continue;
    const words = wordsOfSegment(segment);
    const audioAt = (wi: number): WordAudioMask | undefined => segment.masks?.[String(wi)]?.audio;
    let wi = 0;
    while (wi < words.length) {
      const audio = audioAt(wi);
      if (!audio) {
        wi += 1;
        continue;
      }
      let last = wi;
      while (last + 1 < words.length && audioAt(last + 1) === audio) last += 1;
      let runStart = Number.POSITIVE_INFINITY;
      let runEnd = Number.NEGATIVE_INFINITY;
      for (let k = wi; k <= last; k++) {
        const word = words[k]!;
        if (!Number.isFinite(word.start) || !Number.isFinite(word.end)) continue;
        if (word.start < runStart) runStart = word.start;
        const end = Math.max(word.start, word.end);
        if (end > runEnd) runEnd = end;
      }
      if (Number.isFinite(runStart) && Number.isFinite(runEnd)) {
        raw.push({ start: Math.max(0, runStart - MASK_LEAD_SEC), end: runEnd + MASK_TAIL_SEC, audio });
      }
      wi = last + 1;
    }
  }
  raw.sort((a, b) => a.start - b.start || a.end - b.end);
  const merged: MaskedAudioRange[] = [];
  for (const range of raw) {
    const last = merged[merged.length - 1];
    if (last && last.audio === range.audio && range.start <= last.end) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged;
}

export function maskedAudioAt(ranges: readonly MaskedAudioRange[], sourceSec: number): WordAudioMask | null {
  if (!Number.isFinite(sourceSec)) return null;
  for (const range of ranges) {
    if (sourceSec < range.start) return null;
    if (sourceSec < range.end) return range.audio;
  }
  return null;
}

export function maskedWordText(segment: AsrSegment, wordIndex: number, spoken: string): string {
  const mask = wordMaskAt(segment, wordIndex);
  return mask?.text !== undefined ? mask.text : spoken;
}

const ASCII_ALNUM = /^[A-Za-z0-9]+$/;
const IS_ASCII_ALNUM = /[A-Za-z0-9]/;
const foldAscii = (value: string) => value.replace(/[A-Z]/g, (ch) => ch.toLowerCase());

function findUnmaskedAt(text: string, spoken: string, from: number): number {
  const foldedText = foldAscii(text);
  const foldedWord = foldAscii(spoken);
  const bounded = ASCII_ALNUM.test(spoken);
  let search = from;
  while (search <= foldedText.length - foldedWord.length) {
    const at = foldedText.indexOf(foldedWord, search);
    if (at < 0) return -1;
    if (!bounded) return at;
    const beforeOk = at === 0 || !IS_ASCII_ALNUM.test(foldedText[at - 1]!);
    const afterOk = at + foldedWord.length === foldedText.length || !IS_ASCII_ALNUM.test(foldedText[at + foldedWord.length]!);
    if (beforeOk && afterOk) return at;
    search = at + 1;
  }
  return -1;
}

export function maskCueText(segment: AsrSegment, text: string, w0: number, w1: number): string {
  if (!segment.masks) return text;
  const words = wordsOfSegment(segment);
  let out = text;
  let cursor = 0;
  for (let wi = w0; wi <= w1; wi++) {
    const spoken = words[wi]?.text?.trim();
    if (!spoken) continue;
    const mask = segment.masks[String(wi)];
    if (mask?.text === undefined) {
      const at = findUnmaskedAt(out, spoken, cursor);
      if (at >= 0) cursor = at + spoken.length;
      continue;
    }
    const at = out.indexOf(spoken, cursor);
    if (at >= 0) {
      out = out.slice(0, at) + mask.text + out.slice(at + spoken.length);
      cursor = at + mask.text.length;
    }
  }
  return out;
}
