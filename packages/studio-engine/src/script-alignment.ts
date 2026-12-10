import type { TranscriptSegment } from '@pireel/studio-engine/project-dto';
import { splitSpeechSentences } from '@pireel/studio-engine/agent-timeline';
import { segmentTokens, wordsFromText } from '@pireel/studio-engine/caption-fx';

interface Unit {
  text: string;
  key: string;
  sentence: number;
  token: number;
}

interface TimedUnit {
  key: string;
  start: number;
  end: number;
}

const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const TOKEN = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu;
const MAX_DP_CELLS = 6_000_000;

const keyOf = (text: string) => text.normalize('NFKC').toLowerCase();

export function alignmentUnits(text: string): string[] {
  return (text.match(TOKEN) ?? []).filter((token) => token.length > 0 && (CJK.test(token) || /[\p{L}\p{N}]/u.test(token)));
}

function scriptUnits(sentences: readonly string[]): { units: Unit[]; tokens: string[][] } {
  const units: Unit[] = [];
  const tokens: string[][] = [];
  sentences.forEach((sentence, index) => {
    const sentenceTokens = segmentTokens(sentence);
    tokens.push(sentenceTokens);
    sentenceTokens.forEach((token, tokenIndex) => {
      for (const text of alignmentUnits(token)) units.push({ text, key: keyOf(text), sentence: index, token: tokenIndex });
    });
  });
  return { units, tokens };
}

function tokenWords(
  tokens: readonly string[],
  units: readonly Unit[],
  starts: ArrayLike<number>,
  ends: ArrayLike<number>,
  sentenceIndex: number,
  cursor: { value: number },
  fallbackStart: number,
): { text: string; start: number; end: number }[] {
  const words: { text: string; start: number; end: number }[] = [];
  tokens.forEach((token, tokenIndex) => {
    let start = Number.NaN;
    let end = Number.NaN;
    while (cursor.value < units.length && units[cursor.value]!.sentence === sentenceIndex && units[cursor.value]!.token === tokenIndex) {
      if (Number.isNaN(start)) start = starts[cursor.value]!;
      end = ends[cursor.value]!;
      cursor.value += 1;
    }
    if (Number.isNaN(start)) {
      const previous = words.length ? words[words.length - 1]!.end : fallbackStart;
      start = previous;
      end = previous;
    }
    words.push({ text: token, start, end });
  });
  return words;
}

function asrUnits(segments: readonly TranscriptSegment[]): TimedUnit[] {
  const out: TimedUnit[] = [];
  const spread = (text: string, start: number, end: number) => {
    const units = alignmentUnits(text);
    if (!units.length) return;
    const width = Math.max(0, end - start) / units.length;
    units.forEach((unit, index) => out.push({ key: keyOf(unit), start: start + width * index, end: start + width * (index + 1) }));
  };
  for (const segment of segments) {
    const words = (segment.words ?? []).filter((word) => word.text.trim() && Number.isFinite(word.start) && Number.isFinite(word.end));
    if (words.length) for (const word of words) spread(word.text, word.start, word.end);
    else if (Number.isFinite(segment.start) && Number.isFinite(segment.end)) spread(segment.text, segment.start, segment.end);
  }
  out.sort((left, right) => left.start - right.start);
  return out;
}

function matchUnits(script: readonly Unit[], asr: readonly TimedUnit[]): Map<number, number> {
  const n = script.length;
  const m = asr.length;
  const matches = new Map<number, number>();
  if (!n || !m || n * m > MAX_DP_CELLS) return matches;
  const width = m + 1;
  const table = new Uint16Array((n + 1) * width);
  for (let i = n - 1; i >= 0; i -= 1) {
    const key = script[i]!.key;
    for (let j = m - 1; j >= 0; j -= 1) {
      table[i * width + j] = key === asr[j]!.key
        ? table[(i + 1) * width + j + 1]! + 1
        : Math.max(table[(i + 1) * width + j]!, table[i * width + j + 1]!);
    }
  }
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (script[i]!.key === asr[j]!.key) {
      matches.set(i, j);
      i += 1;
      j += 1;
    } else if (table[(i + 1) * width + j]! >= table[i * width + j + 1]!) i += 1;
    else j += 1;
  }
  return matches;
}

function proportional(sentences: readonly string[], start: number, end: number): TranscriptSegment[] {
  const { units, tokens } = scriptUnits(sentences);
  const weights = sentences.map((_, index) => Math.max(1, units.filter((unit) => unit.sentence === index).length));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const span = Math.max(0, end - start);
  const starts = new Float64Array(units.length);
  const ends = new Float64Array(units.length);
  const bounds: { start: number; end: number }[] = [];
  let cursor = start;
  let unitIndex = 0;
  sentences.forEach((_, index) => {
    const segEnd = index === sentences.length - 1 ? end : cursor + (span * weights[index]!) / total;
    const count = units.filter((unit) => unit.sentence === index).length;
    const width = Math.max(0, segEnd - cursor) / Math.max(1, count);
    for (let k = 0; k < count; k += 1) {
      starts[unitIndex] = cursor + width * k;
      ends[unitIndex] = cursor + width * (k + 1);
      unitIndex += 1;
    }
    bounds.push({ start: cursor, end: segEnd });
    cursor = segEnd;
  });
  const walker = { value: 0 };
  return sentences.map((sentence, index) => ({
    start: bounds[index]!.start,
    end: bounds[index]!.end,
    text: sentence,
    words: tokenWords(tokens[index]!, units, starts, ends, index, walker, bounds[index]!.start),
  }));
}

export function alignTranscriptToScript(script: string, asr: readonly TranscriptSegment[]): TranscriptSegment[] {
  const sentences = splitSpeechSentences(script);
  if (!sentences.length) return [];
  const timed = asrUnits(asr);
  if (!timed.length) return [];
  const first = timed[0]!.start;
  let last = first;
  for (const unit of timed) if (unit.end > last) last = unit.end;
  const { units, tokens } = scriptUnits(sentences);
  if (!units.length) return proportional(sentences, first, last);
  const matches = matchUnits(units, timed);
  if (!matches.size) return proportional(sentences, first, last);

  const starts = new Float64Array(units.length);
  const ends = new Float64Array(units.length);
  let index = 0;
  while (index < units.length) {
    const hit = matches.get(index);
    if (hit != null) {
      starts[index] = timed[hit]!.start;
      ends[index] = timed[hit]!.end;
      index += 1;
      continue;
    }
    let runEnd = index;
    while (runEnd < units.length && !matches.has(runEnd)) runEnd += 1;
    const prevAnchor = index > 0 ? matches.get(index - 1)! : -1;
    const nextAnchor = runEnd < units.length ? matches.get(runEnd)! : -1;
    const gapStart = prevAnchor >= 0 ? timed[prevAnchor]!.end : first;
    const gapEnd = nextAnchor >= 0 ? timed[nextAnchor]!.start : last;
    const count = runEnd - index;
    const width = Math.max(0, gapEnd - gapStart) / count;
    for (let k = 0; k < count; k += 1) {
      starts[index + k] = gapStart + width * k;
      ends[index + k] = gapStart + width * (k + 1);
    }
    index = runEnd;
  }
  for (let k = 1; k < units.length; k += 1) {
    if (starts[k]! < ends[k - 1]!) starts[k] = ends[k - 1]!;
    if (ends[k]! < starts[k]!) ends[k] = starts[k]!;
  }

  const lang = asr.find((segment) => segment.lang)?.lang;
  const out: TranscriptSegment[] = [];
  const walker = { value: 0 };
  sentences.forEach((sentence, sentenceIndex) => {
    const spoken = units.some((unit) => unit.sentence === sentenceIndex);
    const previousEnd = out.length ? out[out.length - 1]!.end : first;
    const words = tokenWords(tokens[sentenceIndex]!, units, starts, ends, sentenceIndex, walker, previousEnd);
    if (!spoken || !words.length) return;
    const start = Math.max(words[0]!.start, previousEnd);
    const end = Math.max(words[words.length - 1]!.end, start);
    out.push({ start, end, text: sentence, words, ...(lang ? { lang } : {}) });
  });
  return out;
}

export function storedScriptText(stored: readonly TranscriptSegment[] | undefined): string {
  if (!stored?.length) return '';
  const scripted = stored.every((segment) => segment.scripted || !segment.words?.length);
  return scripted ? stored.map((segment) => segment.text.trim()).filter(Boolean).join('\n') : '';
}

const SPAN_CHAR = /[\p{L}\p{N}]/u;

function wordCharSpans(segments: readonly TranscriptSegment[]): { segment: number; word: number; from: number; to: number }[] {
  const out: { segment: number; word: number; from: number; to: number }[] = [];
  let cursor = 0;
  segments.forEach((segment, segmentIndex) => {
    const words = segment.words?.length ? segment.words : wordsFromText(segment.text, segment.start, segment.end);
    words.forEach((word, wordIndex) => {
      const count = [...word.text].filter((char) => SPAN_CHAR.test(char)).length;
      out.push({ segment: segmentIndex, word: wordIndex, from: cursor, to: cursor + count });
      cursor += count;
    });
  });
  return out;
}

const strippedText = (segments: readonly TranscriptSegment[]) => segments.map((segment) => [...segment.text].filter((char) => SPAN_CHAR.test(char)).join('')).join('');

export function carryWordMasks(from: readonly TranscriptSegment[], to: TranscriptSegment[]): TranscriptSegment[] {
  if (!from.some((segment) => segment.masks && Object.keys(segment.masks).length)) return to;
  if (strippedText(from) !== strippedText(to)) return to;
  const masked = wordCharSpans(from).flatMap((span) => {
    const mask = from[span.segment]!.masks?.[String(span.word)];
    return mask && span.to > span.from ? [{ ...span, mask }] : [];
  });
  if (!masked.length) return to;
  const next = to.map((segment) => ({ ...segment }));
  for (const span of wordCharSpans(to)) {
    if (span.to <= span.from) continue;
    const hit = masked.find((old) => old.from < span.to && span.from < old.to);
    if (!hit) continue;
    const segment = next[span.segment]!;
    segment.masks = { ...(segment.masks ?? {}), [String(span.word)]: { ...hit.mask } };
  }
  return next;
}

export function measuredSpeechTranscript(
  asset: { metadata?: { transcriptText?: string } } | undefined,
  stored: readonly TranscriptSegment[] | undefined,
  measured: readonly TranscriptSegment[],
): TranscriptSegment[] {
  const exact = asset?.metadata?.transcriptText?.trim();
  const script = exact || storedScriptText(stored);
  if (!script) return [...measured];
  const aligned = alignTranscriptToScript(script, measured);
  return stored?.length ? carryWordMasks(stored, aligned) : aligned;
}
