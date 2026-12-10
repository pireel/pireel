
import type { AsrSegment, TranscriptWord } from './build-blocks';
import { joinWords, segmentTokens, wordsFromText } from './caption-fx';
import type { EditorDocumentV2 } from './editor-document';
import type { TranscriptSegment } from '@pireel/studio-engine/project-types';
import { captionTextFromCueOverrides } from './caption-text-edit';

interface SourceRange {
  key: string;
  start: number;
  end: number;
}

function wordsFor(segment: TranscriptSegment): TranscriptWord[] {
  return segment.words?.length ? segment.words : wordsFromText(segment.text, segment.start, segment.end);
}

function parseRange(key: string, wordCount: number): SourceRange | null {
  const [startRaw, endRaw] = key.split(':');
  const start = Number(startRaw);
  const end = Number(endRaw);
  return Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end >= start && end < wordCount
    ? { key, start, end }
    : null;
}

const hasOwn = Object.prototype.hasOwnProperty;

function setOwnProperty<T>(target: Record<string, T>, key: string, value: T): void {
  if (key === '__proto__') {
    Object.defineProperty(target, key, { value, writable: true, enumerable: true, configurable: true });
    return;
  }
  target[key] = value;
}

function hasOwnKeys(record: Readonly<Record<string, unknown>>): boolean {
  for (const key in record) {
    if (hasOwn.call(record, key)) return true;
  }
  return false;
}

function sameRangeKeys(existing: readonly string[] | undefined, next: readonly SourceRange[]): boolean {
  if (!Array.isArray(existing) || existing.length !== next.length) return false;
  for (let index = 0; index < next.length; index += 1) {
    if (existing[index] !== next[index]!.key) return false;
  }
  return true;
}

function sameStringRecord(
  existing: Readonly<Record<string, string>> | undefined,
  next: Readonly<Record<string, string>> | undefined,
): boolean {
  if (existing === next) return true;
  if (!existing || !next || typeof existing !== 'object' || typeof next !== 'object' || Array.isArray(existing) || Array.isArray(next)) {
    return false;
  }
  let defined = 0;
  for (const key of Object.keys(existing)) {
    const value = existing[key];
    if (value === undefined) continue;
    defined += 1;
    if (!hasOwn.call(next, key) || next[key] !== value) return false;
  }
  for (const key of Object.keys(next)) {
    if (next[key] !== undefined) defined -= 1;
  }
  return defined === 0;
}

function sameEmphasisEntry(
  existing: unknown,
  next: { text: string; words: readonly number[] },
): boolean {
  if (!existing || typeof existing !== 'object' || Array.isArray(existing)) return false;
  const record = existing as Record<string, unknown>;
  if (record.text !== next.text) return false;
  const words = record.words;
  if (!Array.isArray(words) || words.length !== next.words.length) return false;
  for (let index = 0; index < words.length; index += 1) {
    if (words[index] !== next.words[index]) return false;
  }
  let defined = 0;
  for (const key of Object.keys(record)) {
    if (record[key] !== undefined) defined += 1;
  }
  return defined === 2;
}

function sameCueEmphasis(
  existing: TranscriptSegment['cueEmphasis'],
  next: TranscriptSegment['cueEmphasis'],
): boolean {
  if (existing === next) return true;
  if (!existing || !next || typeof existing !== 'object' || typeof next !== 'object' || Array.isArray(existing) || Array.isArray(next)) {
    return false;
  }
  let defined = 0;
  for (const key of Object.keys(existing)) {
    const value = existing[key];
    if (value === undefined) continue;
    defined += 1;
    if (!hasOwn.call(next, key)) return false;
    const expected = next[key];
    if (!expected || !sameEmphasisEntry(value, expected)) return false;
  }
  for (const key of Object.keys(next)) {
    if (next[key] !== undefined) defined -= 1;
  }
  return defined === 0;
}

function managedCaptionClips(document: EditorDocumentV2) {
  const track = document.semantics.managedCaptionTrackId
    ? document.timeline.tracks.find((candidate) => candidate.id === document.semantics.managedCaptionTrackId)
    : undefined;
  return track?.clips ?? [];
}

function managedRanges(document: EditorDocumentV2): Map<string, SourceRange[]> {
  const grouped = new Map<string, SourceRange[]>();
  for (const clip of managedCaptionClips(document)) {
    if (clip.kind !== 'caption' || !clip.managed || !clip.sourceRef) continue;
    const ref = clip.sourceRef;
    const key = `${ref.assetId}\u0000${ref.segmentIndex}`;
    const range: SourceRange = { key: `${ref.wordStart}:${ref.wordEnd}`, start: ref.wordStart, end: ref.wordEnd };
    const ranges = grouped.get(key);
    if (ranges) ranges.push(range);
    else grouped.set(key, [range]);
  }
  for (const [key, ranges] of grouped) {
    if (ranges.length <= 1) continue;
    const seen = new Set<string>();
    const deduped: SourceRange[] = [];
    for (let index = 0; index < ranges.length; index += 1) {
      const range = ranges[index]!;
      if (seen.has(range.key)) continue;
      seen.add(range.key);
      deduped.push(range);
    }
    deduped.sort((left, right) => left.start - right.start || left.end - right.end);
    grouped.set(key, deduped);
  }
  return grouped;
}

function distributeLoose(text: string, count: number): string[] {
  if (count <= 0) return [];
  let tokens = segmentTokens(text);
  if (tokens.length < count) tokens = [...text.replace(/\s+/g, '')];
  if (!tokens.length) return Array.from({ length: count }, () => '');
  if (tokens.length < count) return [text.trim(), ...Array.from({ length: count - 1 }, () => '')];
  const out: string[] = [];
  let used = 0;
  for (let index = 0; index < count; index += 1) {
    const upto = index === count - 1 ? tokens.length : Math.round(((index + 1) / count) * tokens.length);
    out.push(joinWords(tokens.slice(used, Math.max(used + 1, upto))));
    used = Math.max(used + 1, upto);
  }
  return out;
}

function remapRangeText(
  values: Readonly<Record<string, string>> | undefined,
  words: readonly TranscriptWord[],
  nextRanges: readonly SourceRange[],
  wholeText?: string,
  useSourceDefaults = true,
): Record<string, string> {
  if (!values && !wholeText) return {};
  const wordCount = words.length;
  const perWord = new Array<string>(wordCount);
  for (let index = 0; index < wordCount; index += 1) {
    perWord[index] = useSourceDefaults ? words[index]!.text : '';
  }
  let hidden: boolean[] | undefined;
  if (wholeText && !values) {
    const sourceText = useSourceDefaults ? joinWords(perWord) : joinWords(words.map((word) => word.text));
    if (wholeText.trim() !== sourceText) {
      const distributed = distributeLoose(wholeText, wordCount);
      for (let index = 0; index < distributed.length; index += 1) {
        perWord[index] = distributed[index]!;
      }
    }
  }
  if (values) {
    for (const key of Object.keys(values)) {
      const range = parseRange(key, wordCount);
      if (!range) continue;
      const text = values[key]!;
      if (useSourceDefaults && text === '') {
        if (!hidden) hidden = new Array<boolean>(wordCount).fill(false);
        for (let index = range.start; index <= range.end; index += 1) hidden[index] = true;
      }
      const distributed = distributeLoose(text, range.end - range.start + 1);
      for (let offset = 0; offset < distributed.length; offset += 1) {
        perWord[range.start + offset] = distributed[offset]!;
      }
    }
  }
  const out: Record<string, string> = {};
  for (let rangeIndex = 0; rangeIndex < nextRanges.length; rangeIndex += 1) {
    const range = nextRanges[rangeIndex]!;
    if (!Number.isInteger(range.start) || !Number.isInteger(range.end) || range.start < 0 || range.end < range.start || range.end >= wordCount) {
      continue;
    }
    if (hidden) {
      let allHidden = true;
      for (let index = range.start; index <= range.end; index += 1) {
        if (!hidden[index]) {
          allHidden = false;
          break;
        }
      }
      if (allHidden) {
        out[range.key] = '';
        continue;
      }
    }
    const pieces: string[] = [];
    for (let index = range.start; index <= range.end; index += 1) {
      const piece = perWord[index]!;
      if (piece.length > 0) pieces.push(piece);
    }
    const text = joinWords(pieces).trim();
    if (!text) continue;
    let original = '';
    if (useSourceDefaults) {
      const sourcePieces: string[] = [];
      for (let index = range.start; index <= range.end; index += 1) {
        sourcePieces.push(words[index]!.text);
      }
      original = joinWords(sourcePieces);
    }
    if (text !== original) out[range.key] = text;
  }
  return out;
}

function mapTranscripts(
  document: EditorDocumentV2,
  update: (segment: TranscriptSegment, assetId: string, segmentIndex: number) => TranscriptSegment,
): EditorDocumentV2 {
  const source = document.semantics.transcripts;
  let nextTranscripts: Record<string, TranscriptSegment[]> | undefined;
  for (const assetId of Object.keys(source)) {
    const segments = source[assetId]!;
    let nextSegments: TranscriptSegment[] | undefined;
    for (let segmentIndex = 0; segmentIndex < segments.length; segmentIndex += 1) {
      const segment = segments[segmentIndex]!;
      const edited = update(segment, assetId, segmentIndex);
      if (edited !== segment) {
        if (!nextSegments) nextSegments = segments.slice();
        nextSegments[segmentIndex] = edited;
      }
    }
    if (nextSegments) {
      if (!nextTranscripts) nextTranscripts = { ...source };
      setOwnProperty(nextTranscripts, assetId, nextSegments);
    }
  }
  return nextTranscripts
    ? { ...document, semantics: { ...document.semantics, transcripts: nextTranscripts } }
    : document;
}

export function lockManagedCaptionLayout(document: EditorDocumentV2): EditorDocumentV2 {
  const ranges = managedRanges(document);
  if (!ranges.size) return document;
  return mapTranscripts(document, (segment, assetId, segmentIndex) => {
    const next = ranges.get(`${assetId}\u0000${segmentIndex}`);
    if (!next || sameRangeKeys(segment.cueLayout, next)) return segment;
    return { ...segment, cueLayout: next.map((range) => range.key) };
  });
}

export function clearManagedCaptionLayout(document: EditorDocumentV2): EditorDocumentV2 {
  return mapTranscripts(document, (segment) => {
    const captionText = segment.captionText
      ?? (segment.cueTexts ? captionTextFromCueOverrides(segment as AsrSegment) : undefined);
    const nextCaptionText = captionText || segment.captionText;
    if (segment.cueLayout?.length === 0 && nextCaptionText === segment.captionText) return segment;
    return { ...segment, ...(captionText ? { captionText } : {}), cueLayout: [] };
  });
}

export function remapCaptionCopyToManagedLayout(document: EditorDocumentV2): EditorDocumentV2 {
  const ranges = managedRanges(document);
  if (!ranges.size) return document;
  return mapTranscripts(document, (segment, assetId, segmentIndex) => {
    const nextRanges = ranges.get(`${assetId}\u0000${segmentIndex}`);
    if (!nextRanges) return segment;
    const layoutSame = sameRangeKeys(segment.cueLayout, nextRanges);
    if (
      layoutSame
      && segment.cueTexts === undefined
      && segment.captionText === undefined
      && segment.cueSubs === undefined
    ) {
      return segment;
    }
    const words = wordsFor(segment);
    const cueTexts = remapRangeText(segment.cueTexts, words, nextRanges, segment.captionText);
    const cueSubs = segment.cueSubs ? remapRangeText(segment.cueSubs, words, nextRanges, undefined, false) : {};
    const hasCueTexts = hasOwnKeys(cueTexts);
    const hasCueSubs = hasOwnKeys(cueSubs);
    const nextCueTexts = hasCueTexts ? cueTexts : undefined;
    const nextCueSubs = hasCueSubs ? cueSubs : undefined;
    const nextCaptionText = hasCueTexts ? captionTextFromCueOverrides(segment as AsrSegment, cueTexts) : undefined;
    if (
      layoutSame
      && segment.captionText === nextCaptionText
      && sameStringRecord(segment.cueTexts, nextCueTexts)
      && sameStringRecord(segment.cueSubs, nextCueSubs)
    ) {
      return segment;
    }
    const edited: TranscriptSegment = {
      ...segment,
      cueLayout: layoutSame ? segment.cueLayout! : nextRanges.map((range) => range.key),
    };
    if (nextCueTexts) {
      edited.cueTexts = nextCueTexts;
      edited.captionText = nextCaptionText;
    } else {
      delete edited.cueTexts;
      delete edited.captionText;
    }
    if (nextCueSubs) edited.cueSubs = nextCueSubs;
    else delete edited.cueSubs;
    return edited;
  });
}

type LaneWord = { text: string; si?: number; emphasis?: boolean };

export function managedCaptionEmphasis(document: EditorDocumentV2): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>();
  for (const clip of managedCaptionClips(document)) {
    if (clip.kind !== 'caption' || !clip.managed || !clip.sourceRef) continue;
    const words = Array.isArray(clip.block.slots?.words) ? clip.block.slots.words as LaneWord[] : undefined;
    if (!words?.length) continue;
    const ref = clip.sourceRef;
    const key = `${ref.assetId}\u0000${ref.segmentIndex}`;
    let picked = out.get(key);
    for (let index = 0; index < words.length; index += 1) {
      const word = words[index]!;
      if (!word.emphasis || !Number.isInteger(word.si)) continue;
      if (!picked) {
        picked = new Set();
        out.set(key, picked);
      }
      picked.add(word.si!);
    }
  }
  return out;
}

export function remapCaptionEmphasis(document: EditorDocumentV2, emphasis: ReadonlyMap<string, ReadonlySet<number>>): EditorDocumentV2 {
  if (!emphasis.size) return document;
  const cues = new Map<string, { key: string; text: string; words: number[] }[]>();
  for (const clip of managedCaptionClips(document)) {
    if (clip.kind !== 'caption' || !clip.managed || !clip.sourceRef) continue;
    const ref = clip.sourceRef;
    const key = `${ref.assetId}\u0000${ref.segmentIndex}`;
    const picked = emphasis.get(key);
    if (!picked) continue;
    const words = Array.isArray(clip.block.slots?.words) ? clip.block.slots.words as LaneWord[] : undefined;
    if (!words?.length) continue;
    const offsets: number[] = [];
    let valid = true;
    for (let index = 0; index < words.length; index += 1) {
      const si = words[index]!.si;
      if (!Number.isInteger(si)) {
        valid = false;
        break;
      }
      if (picked.has(si!)) offsets.push(index);
    }
    if (!valid || !offsets.length) continue;
    const wordTexts = new Array<string>(words.length);
    for (let index = 0; index < words.length; index += 1) {
      wordTexts[index] = words[index]!.text;
    }
    const entry = { key: `${ref.wordStart}:${ref.wordEnd}`, text: joinWords(wordTexts), words: offsets };
    const list = cues.get(key);
    if (list) list.push(entry);
    else cues.set(key, [entry]);
  }
  return mapTranscripts(document, (segment, assetId, segmentIndex) => {
    const key = `${assetId}\u0000${segmentIndex}`;
    if (!emphasis.has(key)) return segment;
    const rawEntries = cues.get(key);
    let nextEmphasis: TranscriptSegment['cueEmphasis'];
    if (rawEntries) {
      const cueTexts = segment.cueTexts;
      for (let index = 0; index < rawEntries.length; index += 1) {
        const cue = rawEntries[index]!;
        if (cueTexts && hasOwn.call(cueTexts, cue.key) && cueTexts[cue.key] !== undefined) continue;
        if (!nextEmphasis) nextEmphasis = {};
        nextEmphasis[cue.key] = { text: cue.text, words: cue.words };
      }
    }
    if (sameCueEmphasis(segment.cueEmphasis, nextEmphasis)) return segment;
    if (nextEmphasis) return { ...segment, cueEmphasis: nextEmphasis };
    const edited: TranscriptSegment = { ...segment };
    delete edited.cueEmphasis;
    return edited;
  });
}
