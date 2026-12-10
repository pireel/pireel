
import { PUNCT_END, alnumCount, segmentTokens, wordsFromText } from './caption-fx';
import { getCaptionPreset } from './caption-presets';
import { type CaptionStyle, DEFAULT_CAPTION_WIDTH_PCT } from './composition-core';
import { type Block, type VideoShot, isSentenceCaption } from './composition-core';
import { spans as clipSpans } from './trim';
import { type AsrSegment, type CueRef, type CueWord, type DisplayCue, captionBlocksFromAsr } from './build-blocks';
import { maskCueText, maskedWordText } from './word-masks';
import { joinWords, loneHan } from './caption-fx';
import { captionLineSegments } from './caption-layout-metrics';

export const inNarrationSource = (c: VideoShot): boolean => !c.src;

export type MappedSeg = Omit<AsrSegment, 'words'> & { words: CueWord[]; ref: CueRef };

const MIN_WORD_SEC = 0.06;
const CUT_WORD_MAX_SEC = 0.03;

export type WordPlacement = (word: { start: number; end: number }) => { start: number; end: number } | null;

function wordSourceSpan(word: { start: number; end: number }): { start: number; end: number } {
  return { start: word.start, end: Math.max(word.end, word.start + MIN_WORD_SEC) };
}

export function chooseWordOwner<T extends { start: number; end: number }>(ranges: readonly T[], word: { start: number; end: number }): T | null {
  const span = wordSourceSpan(word);
  const mid = (span.start + span.end) / 2;
  const byMid = ranges.find((range) => mid >= range.start && mid < range.end);
  if (byMid) return byMid;
  let best: T | null = null;
  let bestOverlap = Math.max(CUT_WORD_MAX_SEC, (span.end - span.start) * 0.34);
  for (const range of ranges) {
    const overlap = Math.min(span.end, range.end) - Math.max(span.start, range.start);
    if (overlap > bestOverlap) { best = range; bestOverlap = overlap; }
  }
  return best;
}

function loosePlacement(mapSourceSec: (sourceSec: number) => number): WordPlacement {
  return (word) => {
    const span = wordSourceSpan(word);
    const start = mapSourceSec(span.start);
    const end = mapSourceSec(span.end);
    const placed = { start, end: Math.min(end, start + (span.end - span.start) + 0.05) };
    return placed.end - placed.start > CUT_WORD_MAX_SEC ? placed : null;
  };
}

function ownerPlacement(shots: VideoShot[], inSrc: (c: VideoShot) => boolean): WordPlacement {
  const ranges = clipSpans(shots)
    .filter((span) => inSrc(span.clip))
    .map((span) => ({ start: span.clip.srcStart, end: span.clip.srcEnd, editedStart: span.editedStart, editedEnd: span.editedEnd }));
  return (word) => {
    const owner = chooseWordOwner(ranges, word);
    if (!owner) return null;
    const span = wordSourceSpan(word);
    const start = owner.editedStart + Math.max(0, span.start - owner.start);
    const end = owner.editedStart + Math.min(span.end, owner.end) - owner.start;
    return { start, end: Math.max(end, start + CUT_WORD_MAX_SEC + 0.001) };
  };
}

export function mapTranscriptSegsToEdited(
  segs: AsrSegment[],
  mapSourceSec: (sourceSec: number) => number,
  srcKey: string | null = null,
): MappedSeg[] {
  return mapTranscriptSegsToEditedWith(segs, loosePlacement(mapSourceSec), srcKey);
}

function mapTranscriptSegsToEditedWith(segs: AsrSegment[], place: WordPlacement, srcKey: string | null): MappedSeg[] {
  const out: MappedSeg[] = [];
  for (const [segIdx, s] of segs.entries()) {
    const words: CueWord[] = (s.words?.length ? s.words : wordsFromText(s.text, s.start, s.end))
      .flatMap((w, wi) => {
        const placed = place(w);
        if (!placed) return [];
        const sourceIndex = (w as CueWord).si ?? wi;
        return [{ ...w, text: maskedWordText(s, sourceIndex, w.text), si: sourceIndex, start: placed.start, end: placed.end,
          ...(s.wordDecorations?.[sourceIndex] ? { decoration: s.wordDecorations[sourceIndex] } : {}) }];
      });
    if (!words.length) continue;
    const groups: (typeof words)[] = [[words[0]!]];
    for (let i = 1; i < words.length; i++) {
      if (words[i]!.start - words[i - 1]!.end > 0.8) groups.push([words[i]!]);
      else groups[groups.length - 1]!.push(words[i]!);
    }
    groups.forEach((g, gi) =>
      out.push({
        start: g[0]!.start,
        end: g[g.length - 1]!.end,
        text: joinWords(g.map((w) => w.text)),
        words: g,
        ref: { src: srcKey, seg: segIdx, w0: g[0]!.si ?? 0, w1: g[g.length - 1]!.si ?? 0 },
        ...(s.lang ? { lang: s.lang } : {}),
        ...(s.speaker ? { speaker: s.speaker } : {}),
        ...(gi === 0 && s.sub ? { sub: s.sub } : {}),
      }),
    );
  }
  return out;
}

export function mapSegsToEdited(segs: AsrSegment[], shots: VideoShot[], inSrc: (c: VideoShot) => boolean = inNarrationSource, srcKey: string | null = null): MappedSeg[] {
  return mapTranscriptSegsToEditedWith(segs, ownerPlacement(shots, inSrc), srcKey);
}

export function mappedCaptionSegs(shots: VideoShot[], narr: AsrSegment[] | null, clipAsr: Record<string, AsrSegment[]>): MappedSeg[] {
  return [
    ...(narr?.length ? mapSegsToEdited(narr, shots) : []),
    ...Object.entries(clipAsr).flatMap(([src, segs]) => (shots.some((c) => c.src === src) ? mapSegsToEdited(segs, shots, (c) => c.src === src, src) : [])),
  ].sort((a, b) => a.start - b.start);
}

export function distributeSub(sub: string, weights: number[]): string[] {
  const tokens = segmentTokens(sub);
  if (!weights.length) return [];
  let maxWeight = 0;
  const clean = weights.map((raw) => {
    const value = Number.isFinite(raw) && raw > 0 ? raw : 0;
    if (value > maxWeight) maxWeight = value;
    return value;
  });
  let total = clean.reduce((a, b) => a + b, 0);
  if (!Number.isFinite(total) && maxWeight > 0) {
    for (let i = 0; i < clean.length; i++) clean[i] = clean[i]! / maxWeight;
    total = clean.reduce((a, b) => a + b, 0);
  }
  if (!tokens.length || !total) return weights.map(() => '');
  if (weights.length === 1) return [joinWords(tokens)];
  const size = tokens.map((token) => Math.max(1, alnumCount(token)));
  const sizeTotal = size.reduce((a, b) => a + b, 0);
  const cumulative: number[] = [0];
  for (const value of size) cumulative.push(cumulative[cumulative.length - 1]! + value);
  const minEach = tokens.length >= weights.length ? 1 : 0;
  const tolerance = (sizeTotal / weights.length) * 0.3;
  const out: string[] = [];
  let from = 0;
  let acc = 0;
  for (let i = 0; i < weights.length - 1; i++) {
    acc += clean[i]!;
    const target = (acc / total) * sizeTotal;
    const lowest = from + (minEach || (from < tokens.length ? 1 : 0));
    const highest = Math.max(lowest, tokens.length - minEach * (weights.length - 1 - i));
    let best = Math.max(lowest, Math.min(highest, from));
    let bestScore = Infinity;
    for (let cut = lowest; cut <= highest; cut++) {
      const distance = Math.abs(cumulative[cut]! - target);
      const afterPunct = cut > 0 && PUNCT_END.test(tokens[cut - 1]!) && distance <= tolerance;
      const score = afterPunct ? distance - tolerance : distance;
      if (score < bestScore) { bestScore = score; best = cut; }
    }
    out.push(joinWords(tokens.slice(from, best)));
    from = best;
  }
  out.push(joinWords(tokens.slice(from)));
  return out;
}

function cueWeight(words: readonly { text: string }[]): number {
  return Math.max(1, words.reduce((total, word) => total + alnumCount(word.text), 0));
}

interface LockedCueRange {
  key: string;
  startPos: number;
  endPos: number;
}

function lockedCueRanges(words: readonly CueWord[], keys: readonly string[] | undefined): LockedCueRange[] {
  if (!keys?.length) return [];
  const positionBySourceIndex = new Map(words.map((word, position) => [word.si ?? position, position] as const));
  const ranges: LockedCueRange[] = [];
  for (const key of keys) {
    const [startRaw, endRaw] = key.split(':');
    const sourceStart = Number(startRaw);
    const sourceEnd = Number(endRaw);
    if (!Number.isInteger(sourceStart) || !Number.isInteger(sourceEnd) || sourceStart < 0 || sourceEnd < sourceStart) continue;
    const startPos = positionBySourceIndex.get(sourceStart);
    const endPos = positionBySourceIndex.get(sourceEnd);
    if (startPos == null || endPos == null || endPos < startPos) continue;
    let contiguous = endPos - startPos === sourceEnd - sourceStart;
    for (let position = startPos; contiguous && position <= endPos; position += 1) {
      contiguous = (words[position]!.si ?? position) === sourceStart + position - startPos;
    }
    if (contiguous) ranges.push({ key, startPos, endPos });
  }
  return ranges.sort((left, right) => left.startPos - right.startPos || left.endPos - right.endPos);
}

function cueChunksRespectingLocks(
  words: CueWord[],
  layoutKeys: readonly string[] | undefined,
  split: (words: CueWord[]) => CueWord[][],
): CueWord[][] {
  const locks = lockedCueRanges(words, layoutKeys);
  if (!locks.length) return split(words);
  const chunks: CueWord[][] = [];
  let position = 0;
  for (const lock of locks) {
    if (lock.startPos < position) continue;
    if (lock.startPos > position) chunks.push(...split(words.slice(position, lock.startPos)));
    chunks.push(words.slice(lock.startPos, lock.endPos + 1));
    position = lock.endPos + 1;
  }
  if (position < words.length) chunks.push(...split(words.slice(position)));
  return chunks;
}

export function speechPhraseChunks<W extends { text: string; start: number; end: number }>(words: W[]): W[][] {
  const result: W[][] = [];
  const text = joinWords(words.map((word) => word.text));
  const sentenceEnds = new Set<number>();
  try {
    for (const part of new Intl.Segmenter(undefined, { granularity: 'sentence' }).segment(text)) sentenceEnds.add(part.index + part.segment.trimEnd().length);
  } catch {}
  let current: W[] = [];
  let offset = 0;
  words.forEach((word, index) => {
    current.push(word);
    const next = words[index + 1];
    offset += word.text.length;
    const sentenceEnd = sentenceEnds.has(offset);
    if (next) offset += joinWords([word.text, next.text]).length - word.text.length - next.text.length;
    const span = next ? next.end - current[0]!.start : 0;
    const overLong = span > 6 && !(span <= 7 && loneHan(word.text) && loneHan(next!.text));
    const paused = !!next && next.start - word.end >= 0.5;
    if (overLong && !sentenceEnd && !paused) {
      const clauseEnd = current.findLastIndex((item, at) => at < current.length - 1 && PUNCT_END.test(item.text));
      if (clauseEnd >= 0) { result.push(current.slice(0, clauseEnd + 1)); current = current.slice(clauseEnd + 1); return; }
    }
    if (!next || sentenceEnd || paused || overLong) {
      result.push(current); current = [];
    }
  });
  return result;
}

export interface DisplayCueOptions {
  subLang?: string;
  canvasW?: number;
  style?: Partial<CaptionStyle>;
}

export function displayCuesFromMappedSegs(
  mapped: MappedSeg[],
  sourceSegment: (ref: CueRef) => AsrSegment | undefined,
  opts?: DisplayCueOptions,
): DisplayCue[] {
  const style = opts?.style;
  let preset = getCaptionPreset(style?.preset);
  if (style?.bg !== undefined) preset = { ...preset, bg: style.bg ?? undefined };
  const split = (words: CueWord[]) => speechPhraseChunks(words).flatMap((phrase) => captionLineSegments(
    phrase,
    preset,
    style?.wPct ?? DEFAULT_CAPTION_WIDTH_PCT,
    style?.scale ?? 1,
    opts?.canvasW ?? 1080,
    { bold: style?.bold, font: style?.font },
  ));
  const prepared = mapped.flatMap((g) => {
    const words = g.words;
    if (!words.length) return [];
    const gRef = g.ref;
    const srcSeg = gRef ? sourceSegment(gRef) : undefined;
    const layoutKeys = srcSeg?.cueLayout ?? (srcSeg?.cueTexts ? Object.keys(srcSeg.cueTexts) : undefined);
    return [{ g, gRef, srcSeg, chunks: cueChunksRespectingLocks(words, layoutKeys, split) }];
  });
  const sentencePieces = new Map<string, string[]>();
  const sentenceKey = (gRef: CueRef | undefined) => `${gRef?.src ?? ''}|${gRef?.seg ?? -1}`;
  const chunksBySentence = new Map<string, number[]>();
  for (const entry of prepared) {
    const key = sentenceKey(entry.gRef);
    let list = chunksBySentence.get(key);
    if (!list) chunksBySentence.set(key, list = []);
    for (const chunk of entry.chunks) list.push(cueWeight(chunk));
  }
  const out: DisplayCue[] = [];
  const consumed = new Map<string, number>();
  for (const { g, gRef, srcSeg, chunks } of prepared) {
    const subFresh = !srcSeg?.subLang || !opts?.subLang || srcSeg.subLang === opts.subLang;
    const key = sentenceKey(gRef);
    const fragmentSub = subFresh ? srcSeg?.cueSubs?.[`${gRef?.w0}:${gRef?.w1}`] : undefined;
    let pieces: string[] | undefined;
    if (fragmentSub) pieces = distributeSub(fragmentSub, chunks.map(cueWeight));
    else if (subFresh && srcSeg?.sub) {
      if (!sentencePieces.has(key)) sentencePieces.set(key, distributeSub(srcSeg.sub, chunksBySentence.get(key) ?? []));
      const offset = consumed.get(key) ?? 0;
      pieces = sentencePieces.get(key)!.slice(offset, offset + chunks.length);
    }
    consumed.set(key, (consumed.get(key) ?? 0) + chunks.length);
    for (const [ci, c] of chunks.entries()) {
      const w0 = c[0]!.si ?? 0;
      const w1 = c[c.length - 1]!.si ?? 0;
      const override = srcSeg?.cueTexts?.[`${w0}:${w1}`];
      if (override === '') continue;
      const text = override !== undefined && srcSeg ? maskCueText(srcSeg, override, w0, w1) : joinWords(c.map((w) => w.text));
      const sub = subFresh ? (srcSeg?.cueSubs?.[`${w0}:${w1}`] ?? pieces?.[ci]) : undefined;
      out.push({
        start: c[0]!.start,
        end: Math.max(c[c.length - 1]!.end, c[0]!.start + 0.3),
        text,
        words: c,
        ...(srcSeg?.cueEmphasis?.[`${w0}:${w1}`]?.text === text ? { emphasisIndices: srcSeg.cueEmphasis[`${w0}:${w1}`]!.words } : {}),
        cue: true,
        ...(g.lang ? { lang: g.lang } : {}),
        ...(g.speaker ? { speaker: g.speaker } : {}),
        ...(gRef ? { ref: { ...gRef, w0, w1 } } : {}),
        ...(sub ? { sub } : {}),
      });
    }
  }
  return out;
}

export function displayCues(
  shots: VideoShot[],
  narr: AsrSegment[] | null,
  clipAsr: Record<string, AsrSegment[]>,
  opts?: DisplayCueOptions,
): DisplayCue[] {
  return displayCuesFromMappedSegs(
    mappedCaptionSegs(shots, narr, clipAsr),
    (ref) => (ref.src ? clipAsr[ref.src] : narr)?.[ref.seg],
    opts,
  );
}

export function relayCaptionLayer(
  blocks: Block[],
  shots: VideoShot[],
  narr: AsrSegment[] | null,
  clipAsr: Record<string, AsrSegment[]>,
  opts?: DisplayCueOptions,
): Block[] {
  if (!blocks.some(isSentenceCaption)) return blocks;
  const cues = displayCues(shots, narr, clipAsr, opts);
  if (!cues.length) return blocks;
  return [...blocks.filter((b) => !isSentenceCaption(b)), ...captionBlocksFromAsr(cues)];
}

export function beatsForWindow(
  shots: VideoShot[],
  narr: AsrSegment[] | null,
  clipAsr: Record<string, AsrSegment[]>,
  startSec: number,
  durationSec: number,
): { text: string; start: number; end: number }[] {
  if (!Number.isFinite(startSec) || !Number.isFinite(durationSec) || durationSec <= 0) return [];
  const winEnd = startSec + durationSec;
  const spansAll = clipSpans(shots);
  const beats: { text: string; start: number; end: number }[] = [];
  if (spansAll.length) {
    for (const sp of spansAll) {
      const ovS = Math.max(sp.editedStart, startSec);
      const ovE = Math.min(sp.editedEnd, winEnd);
      if (ovE - ovS < 0.05) continue;
      const segs = sp.clip.src ? (clipAsr[sp.clip.src] ?? []) : (narr ?? []);
      const srcFrom = sp.clip.srcStart + (ovS - sp.editedStart);
      const srcTo = sp.clip.srcStart + (ovE - sp.editedStart);
      for (const s of segs) {
        if (!s.text?.trim() || !Number.isFinite(s.start) || !Number.isFinite(s.end) || s.end <= s.start) continue;
        if (s.end <= srcFrom + 0.05 || s.start >= srcTo - 0.05) continue;
        const start = Math.max(0, sp.editedStart + (s.start - sp.clip.srcStart) - startSec);
        const end = Math.max(start, Math.min(sp.editedStart + (s.end - sp.clip.srcStart), winEnd) - startSec);
        beats.push({ text: s.text.trim(), start, end });
      }
    }
    beats.sort((a, b) => a.start - b.start);
  } else {
    for (const s of narr ?? []) {
      if (!s.text?.trim() || !Number.isFinite(s.start) || !Number.isFinite(s.end) || s.end <= s.start) continue;
      if (s.end <= startSec + 0.05 || s.start >= winEnd - 0.05) continue;
      const start = Math.max(0, s.start - startSec);
      const end = Math.max(start, Math.min(s.end, winEnd) - startSec);
      beats.push({ text: s.text.trim(), start, end });
    }
  }
  return beats;
}
