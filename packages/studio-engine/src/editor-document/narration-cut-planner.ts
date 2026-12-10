import type { TranscriptSegment } from '@pireel/studio-engine/project-types';
import { narrativeTimelineRangesForAssetSourceRange, primaryNarrativeClips, type NarrativeTimelineRange } from './read-model';
import type { EditorDocumentV2 } from './types';

export interface NarrationSourceRange {
  fromSec: number;
  toSec: number;
}

export type NarrationTranscriptProtection = 'none' | 'all' | 'outside-candidates';

export interface NarrationCutPlanInput {
  assetId: string;
  sourceRanges: readonly NarrationSourceRange[];
  transcriptSegments?: readonly TranscriptSegment[];
  transcriptProtection?: NarrationTranscriptProtection;
  bridgeSpeechlessIslandSec?: number;
  clipEdgeSnapSec?: number;
  minimumTimelineRangeSec?: number;
  keepChosenEdges?: boolean;
}

export interface NarrationCutPlan {
  sourceRanges: NarrationSourceRange[];
  timelineRanges: NarrativeTimelineRange[];
}

const finiteRange = (range: NarrationSourceRange): boolean => (
  Number.isFinite(range.fromSec) && Number.isFinite(range.toSec) && range.toSec > range.fromSec
);

function transcriptSpeechRanges(segments: readonly TranscriptSegment[]): NarrationSourceRange[] {
  return segments.flatMap((segment) => (
    segment.words?.length
      ? segment.words.map((word) => ({ fromSec: word.start, toSec: word.end }))
      : [{ fromSec: segment.start, toSec: segment.end }]
  )).filter(finiteRange);
}

function mergeSortedRanges(ranges: readonly NarrationSourceRange[]): NarrationSourceRange[] {
  if (!ranges.length) return [];
  const ordered = [...ranges].sort((left, right) => left.fromSec - right.fromSec || left.toSec - right.toSec);
  const merged: NarrationSourceRange[] = [{ fromSec: ordered[0]!.fromSec, toSec: ordered[0]!.toSec }];
  for (let i = 1; i < ordered.length; i++) {
    const next = ordered[i]!;
    const last = merged[merged.length - 1]!;
    if (next.fromSec <= last.toSec) {
      if (next.toSec > last.toSec) last.toSec = next.toSec;
    } else {
      merged.push({ fromSec: next.fromSec, toSec: next.toSec });
    }
  }
  return merged;
}

function firstSpeechEndingAfter(mergedSpeech: readonly NarrationSourceRange[], threshold: number): number {
  let lo = 0;
  let hi = mergedSpeech.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (mergedSpeech[mid]!.toSec <= threshold) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function hasSpeechOverlap(mergedSpeech: readonly NarrationSourceRange[], fromSec: number, toSec: number): boolean {
  const index = firstSpeechEndingAfter(mergedSpeech, fromSec + 0.001);
  return index < mergedSpeech.length && mergedSpeech[index]!.fromSec < toSec - 0.001;
}

function subtractProtectedSpeech(
  ranges: readonly NarrationSourceRange[],
  mergedSpeech: readonly NarrationSourceRange[],
): NarrationSourceRange[] {
  if (!mergedSpeech.length) return ranges.map((range) => ({ fromSec: range.fromSec, toSec: range.toSec }));
  const out: NarrationSourceRange[] = [];
  for (const range of ranges) {
    let cursor = range.fromSec;
    let touched = false;
    const start = firstSpeechEndingAfter(mergedSpeech, cursor + 0.001);
    for (let i = start; i < mergedSpeech.length; i++) {
      const speech = mergedSpeech[i]!;
      if (speech.fromSec >= range.toSec - 0.001) break;
      if (speech.toSec <= cursor + 0.001) continue;
      touched = true;
      if (speech.fromSec - cursor > 0.001) {
        out.push({ fromSec: cursor, toSec: Math.min(range.toSec, speech.fromSec) });
      }
      cursor = Math.max(cursor, speech.toSec);
      if (range.toSec - cursor <= 0.001) break;
    }
    if (!touched) out.push({ fromSec: range.fromSec, toSec: range.toSec });
    else if (range.toSec - cursor > 0.001) out.push({ fromSec: cursor, toSec: range.toSec });
  }
  return out;
}

function normalizeSourceRanges(
  ranges: readonly NarrationSourceRange[],
  mergedSpeech: readonly NarrationSourceRange[],
  bridgeSpeechlessIslandSec: number,
): NarrationSourceRange[] {
  const ordered = ranges
    .filter(finiteRange)
    .map((range) => ({ fromSec: range.fromSec, toSec: range.toSec }))
    .sort((left, right) => left.fromSec - right.fromSec || left.toSec - right.toSec);
  const normalized: NarrationSourceRange[] = [];
  for (const range of ordered) {
    const previous = normalized.at(-1);
    if (!previous) {
      normalized.push(range);
      continue;
    }
    const gapFrom = previous.toSec;
    const gapTo = range.fromSec;
    const overlaps = gapTo <= gapFrom + 1e-6;
    const shortSpeechlessIsland = !overlaps
      && gapTo - gapFrom <= bridgeSpeechlessIslandSec + 1e-6
      && !hasSpeechOverlap(mergedSpeech, gapFrom, gapTo);
    if (overlaps || shortSpeechlessIsland) previous.toSec = Math.max(previous.toSec, range.toSec);
    else normalized.push(range);
  }
  return normalized;
}

function withoutChosenEdgeAir(document: EditorDocumentV2, assetId: string, ranges: readonly NarrationSourceRange[]): NarrationSourceRange[] {
  const length = document.assets[assetId]?.metadata.durationSec;
  const edge = 0.05;
  const starts: number[] = [];
  const ends: number[] = [];
  for (const clip of primaryNarrativeClips(document)) {
    if (clip.assetId !== assetId || !clip.enabled) continue;
    if (clip.sourceInSec > edge) starts.push(clip.sourceInSec);
    const out = clip.sourceOutSec;
    if (typeof out === 'number' && (length == null || out < length - edge)) ends.push(out);
  }
  return ranges.flatMap((range) => {
    let { fromSec, toSec } = range;
    for (const at of starts) if (fromSec <= at + edge && toSec > at) toSec = Math.min(toSec, at);
    for (const at of ends) if (fromSec < at && toSec >= at - edge) fromSec = Math.max(fromSec, at);
    return toSec > fromSec ? [{ fromSec, toSec }] : [];
  });
}

export function planNarrationCuts(
  document: EditorDocumentV2,
  input: NarrationCutPlanInput,
): NarrationCutPlan {
  const docTranscript = Object.prototype.hasOwnProperty.call(document.semantics.transcripts, input.assetId)
    ? document.semantics.transcripts[input.assetId]
    : undefined;
  const transcriptSegments = input.transcriptSegments ?? docTranscript ?? [];
  const speechRanges = transcriptSpeechRanges(transcriptSegments);
  const mergedSpeech = mergeSortedRanges(speechRanges);
  const requestedBridge = Number.isFinite(input.bridgeSpeechlessIslandSec)
    ? Math.max(0, input.bridgeSpeechlessIslandSec ?? 0)
    : 0;
  const bridgeSpeechlessIslandSec = mergedSpeech.length ? requestedBridge : 0;
  const protection = input.transcriptProtection ?? 'none';
  const candidates = input.keepChosenEdges ? withoutChosenEdgeAir(document, input.assetId, input.sourceRanges.filter(finiteRange)) : input.sourceRanges;
  const protectedCandidates = protection === 'all'
    ? subtractProtectedSpeech(candidates.filter(finiteRange), mergedSpeech)
    : candidates;
  const sourceRanges = normalizeSourceRanges(protectedCandidates, mergedSpeech, bridgeSpeechlessIslandSec);
  const clipEdgeSnapSec = Number.isFinite(input.clipEdgeSnapSec)
    ? Math.max(0, input.clipEdgeSnapSec ?? 0)
    : 0;
  const minimumTimelineRangeSec = Number.isFinite(input.minimumTimelineRangeSec)
    ? Math.max(0, input.minimumTimelineRangeSec ?? 0.05)
    : 0.05;
  const timelineRanges = sourceRanges.flatMap((range) => {
    const protectedSourceRanges = protection === 'none'
      ? []
      : protection === 'all'
        ? mergedSpeech
        : speechRanges.filter((speech) => !(
          speech.fromSec >= range.fromSec - 0.02 && speech.toSec <= range.toSec + 0.02
        ));
    return narrativeTimelineRangesForAssetSourceRange(
      document,
      input.assetId,
      range.fromSec,
      range.toSec,
      { clipEdgeSnapSec, protectedSourceRanges },
    );
  }).filter((range) => range.toSec - range.fromSec > minimumTimelineRangeSec)
    .sort((left, right) => right.fromSec - left.fromSec);
  return { sourceRanges, timelineRanges };
}

export function transcriptPauseRanges(
  segments: readonly TranscriptSegment[],
  options: { minimumPauseSec: number; speechPaddingSec: number },
): NarrationSourceRange[] {
  if (!Number.isFinite(options.minimumPauseSec)) return [];
  const minimumPauseSec = Math.max(0, options.minimumPauseSec);
  const speechPaddingSec = Number.isFinite(options.speechPaddingSec) ? Math.max(0, options.speechPaddingSec) : 0;
  const words = transcriptSpeechRanges(segments).sort((left, right) => left.fromSec - right.fromSec);
  const out: NarrationSourceRange[] = [];
  let spokenUntil = words[0]?.toSec ?? 0;
  for (let i = 1; i < words.length; i++) {
    const word = words[i]!;
    if (word.fromSec - spokenUntil >= minimumPauseSec) {
      const range = { fromSec: spokenUntil + speechPaddingSec, toSec: word.fromSec - speechPaddingSec };
      if (range.toSec - range.fromSec > 0.05) out.push(range);
    }
    spokenUntil = Math.max(spokenUntil, word.toSec);
  }
  return out;
}

export function pausesLeftInEdit(document: EditorDocumentV2, assetId: string, overSec: number): { count: number; totalSec: number; longestSec: number } {
  if (!Number.isFinite(overSec) || overSec < 0) return { count: 0, totalSec: 0, longestSec: 0 };
  const rawTranscript = Object.prototype.hasOwnProperty.call(document.semantics.transcripts, assetId)
    ? document.semantics.transcripts[assetId]
    : undefined;
  const merged = mergeSortedRanges(transcriptSpeechRanges((rawTranscript ?? []) as TranscriptSegment[]));
  const left = { count: 0, totalSec: 0, longestSec: 0 };
  for (const clip of primaryNarrativeClips(document)) {
    if (clip.assetId !== assetId || clip.enabled === false) continue;
    let spokenUntil: number | null = null;
    const start = firstSpeechEndingAfter(merged, clip.sourceInSec);
    for (let i = start; i < merged.length; i++) {
      const word = merged[i]!;
      if (word.fromSec >= clip.sourceOutSec) break;
      if (spokenUntil !== null) {
        const gap = word.fromSec - spokenUntil;
        if (gap >= overSec) { left.count += 1; left.totalSec += gap; left.longestSec = Math.max(left.longestSec, gap); }
      }
      spokenUntil = Math.max(spokenUntil ?? word.toSec, word.toSec);
    }
  }
  return { count: left.count, totalSec: Math.round(left.totalSec * 10) / 10, longestSec: Math.round(left.longestSec * 10) / 10 };
}

const SLIVER_MAX_SEC = 0.5;
const SLIVER_WORD_EDGE_SEC = 0.03;
const SLIVER_JOIN_SEC = 0.05;

export function spineSlivers(document: EditorDocumentV2): { clipId: string; startFrame: number; endFrame: number }[] {
  const fps = document.canvas.fps;
  const spine = primaryNarrativeClips(document).filter((clip) => clip.enabled !== false);
  const wordsOf = new Map<string, NarrationSourceRange[] | null>();
  const words = (assetId: string) => {
    if (!wordsOf.has(assetId)) {
      const segments = (document.semantics.transcripts[assetId] ?? []) as TranscriptSegment[];
      wordsOf.set(assetId, segments.length && segments.every((segment) => segment.words?.length) ? transcriptSpeechRanges(segments) : null);
    }
    return wordsOf.get(assetId)!;
  };
  const out: { clipId: string; startFrame: number; endFrame: number }[] = [];
  spine.forEach((clip, index) => {
    if (clip.durationFrames / fps >= SLIVER_MAX_SEC) return;
    const timed = words(clip.assetId);
    if (!timed) return;
    const before = spine[index - 1];
    const after = spine[index + 1];
    const joinsBefore = !!before && before.assetId === clip.assetId && Math.abs(before.sourceOutSec - clip.sourceInSec) <= SLIVER_JOIN_SEC;
    const joinsAfter = !!after && after.assetId === clip.assetId && Math.abs(after.sourceInSec - clip.sourceOutSec) <= SLIVER_JOIN_SEC;
    if (joinsBefore || joinsAfter) return;
    const wholeWord = timed.some((word) => word.fromSec >= clip.sourceInSec - SLIVER_WORD_EDGE_SEC && word.toSec <= clip.sourceOutSec + SLIVER_WORD_EDGE_SEC);
    if (wholeWord) return;
    out.push({ clipId: clip.id, startFrame: clip.startFrame, endFrame: clip.startFrame + clip.durationFrames });
  });
  return out;
}
