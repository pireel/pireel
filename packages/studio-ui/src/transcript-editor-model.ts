import { selectedSpeechClips, type EditorDocumentV2, type SpeechTimelineClip } from '@pireel/studio-engine/composition';
import { joinWords, wordsFromText } from '@pireel/studio-engine/caption-fx';
import type { AsrSegment, WordDecoration } from '@pireel/studio-engine/build-blocks';
import type { CaptionCueEdit } from '@pireel/studio-engine/caption-document-edit';
import { wordMaskAt } from '@pireel/studio-engine/word-masks';
import { transcriptSectionId, transcriptSectionRuns, type TranscriptSectionRun } from '@pireel/studio-engine/transcript-sections';
import { MIN_TRANSCRIPT_PAUSE_SEC, type TranscriptPause } from '@pireel/studio-engine/transcript-pauses';

export interface TranscriptToken {
  id: string;
  trackId: string;
  clipId: string;
  assetId: string;
  si: number;
  w0: number;
  w1: number;
  text: string;
  sourceStart: number;
  sourceEnd: number;
  startSec: number;
  endSec: number;
  speaker?: string;
  decoration?: WordDecoration;
  masked: boolean;
}

export function transcriptSpeechKey(document: EditorDocumentV2): string {
  const parts: unknown[] = [document.canvas.fps, document.semantics.primaryNarrativeTrackId ?? null, document.semantics.managedCaptionSource ?? null];
  for (const track of document.timeline.tracks) {
    parts.push(track.id, track.type, track.role ?? null, track.muted ?? false, track.hidden ?? false);
    for (const clip of track.clips) {
      if (!('assetId' in clip)) continue;
      const media = clip as { assetId: string; sourceInSec?: number; sourceOutSec?: number; transcriptSectionId?: string; properties?: { speed?: number; mute?: boolean }; video?: { audioMuted?: boolean } };
      parts.push(clip.id, clip.kind, media.assetId, media.transcriptSectionId ?? null, clip.startFrame, clip.durationFrames, media.sourceInSec ?? null, media.sourceOutSec ?? null, clip.enabled !== false, media.properties?.speed ?? 1, media.properties?.mute ?? false, media.video?.audioMuted ?? false);
    }
  }
  return JSON.stringify(parts);
}

export function transcriptSourceRange(clip: SpeechTimelineClip, fps: number): [number, number] {
  const speed = clip.kind === 'audio' ? clip.properties.speed ?? 1 : 1;
  return [clip.sourceInSec, clip.sourceOutSec ?? clip.sourceInSec + clip.durationFrames / fps * speed];
}

export function transcriptTimelineTime(clip: SpeechTimelineClip, time: number, fps: number): number {
  const [from, to] = transcriptSourceRange(clip, fps);
  return (clip.startFrame + Math.min(1, Math.max(0, (time - from) / Math.max(0.001, to - from))) * clip.durationFrames) / fps;
}

export function transcriptTokens(document: EditorDocumentV2): TranscriptToken[] {
  const fps = document.canvas.fps;
  const trackByClip = new Map(document.timeline.tracks.flatMap((track) => track.clips.map((clip) => [clip.id, track.id] as const)));
  const readSegments = new Map<string, Array<{ words: NonNullable<AsrSegment['words']>; firstMid: number; lastMid: number }>>();
  const segmentsOf = (assetId: string) => {
    let read = readSegments.get(assetId);
    if (!read) {
      read = (document.semantics.transcripts[assetId] as AsrSegment[] ?? []).map((segment) => {
        const words = segment.words?.length ? segment.words : wordsFromText(segment.text, segment.start, segment.end);
        let firstMid = Infinity;
        let lastMid = -Infinity;
        for (const word of words) {
          const mid = (word.start + word.end) / 2;
          if (mid < firstMid) firstMid = mid;
          if (mid > lastMid) lastMid = mid;
        }
        return { words, firstMid, lastMid };
      });
      readSegments.set(assetId, read);
    }
    return read;
  };
  return selectedSpeechClips(document).flatMap((clip) => {
    const [from, to] = transcriptSourceRange(clip, fps);
    const read = segmentsOf(clip.assetId);
    return (document.semantics.transcripts[clip.assetId] as AsrSegment[] ?? []).flatMap((segment, si) => {
      const { words, firstMid, lastMid } = read[si]!;
      if (!(lastMid >= from && firstMid < to)) return [];
      const visible = (index: number) => {
        const word = words[index]!;
        const mid = (word.start + word.end) / 2;
        return mid >= from && mid < to;
      };
      const overrides = new Map(Object.entries(segment.cueTexts ?? {}).flatMap(([key, text]) => {
        const [w0, w1] = key.split(':').map(Number);
        if (!text.trim() || !Number.isInteger(w0) || !Number.isInteger(w1) || w0! < 0 || w1! < w0! || w1! >= words.length) return [];
        if (!Array.from({ length: w1! - w0! + 1 }, (_, i) => w0! + i).every(visible)) return [];
        return [[w0!, { w1: w1!, text }] as const];
      }));
      const tokens: TranscriptToken[] = [];
      for (let wi = 0; wi < words.length;) {
        if (!visible(wi)) { wi++; continue; }
        const override = overrides.get(wi);
        const end = override?.w1 ?? wi;
        const sourceStart = Math.max(from, words[wi]!.start);
        const sourceEnd = Math.min(to, words[end]!.end);
        const indexes = Array.from({ length: end - wi + 1 }, (_, i) => wi + i);
        const textMask = wordMaskAt(segment, wi)?.text;
        tokens.push({
          id: `${clip.id}:${si}:${wi}:${end}`, trackId: trackByClip.get(clip.id)!, clipId: clip.id, assetId: clip.assetId,
          si, w0: wi, w1: end, text: override?.text ?? textMask ?? words[wi]!.text,
          sourceStart, sourceEnd, startSec: transcriptTimelineTime(clip, sourceStart, fps), endSec: transcriptTimelineTime(clip, sourceEnd, fps),
          speaker: segment.speaker, decoration: indexes.map((index) => segment.wordDecorations?.[index]).find(Boolean),
          masked: indexes.some((index) => !!wordMaskAt(segment, index)),
        });
        wi = end + 1;
      }
      return tokens;
    });
  }).sort((a, b) => a.startSec - b.startSec || a.clipId.localeCompare(b.clipId) || a.si - b.si || a.w0 - b.w0);
}

export interface TranscriptRemoval {
  id: string;
  trackId: string;
  clipId: string;
  assetId: string;
  atSec: number;
  sectionId: string;
  parts: Array<{ kind: 'word' | 'pause'; text: string; sourceStart: number; sourceEnd: number }>;
}

export function transcriptRemovals(document: EditorDocumentV2): TranscriptRemoval[] {
  const fps = document.canvas.fps;
  const primary = document.semantics.primaryNarrativeTrackId;
  const out: TranscriptRemoval[] = [];
  const byAsset = new Map<string, SpeechTimelineClip[]>();
  const onPrimary = new Set(document.timeline.tracks.find((track) => track.id === primary)?.clips.map((clip) => clip.id) ?? []);
  for (const clip of selectedSpeechClips(document)) {
    if (clip.kind !== 'narrative' || !onPrimary.has(clip.id)) continue;
    const list = byAsset.get(clip.assetId);
    if (list) list.push(clip);
    else byAsset.set(clip.assetId, [clip]);
  }
  for (const [assetId, clips] of byAsset) {
    const words = (document.semantics.transcripts[assetId] as AsrSegment[] | undefined ?? [])
      .flatMap((segment) => segment.words?.length ? segment.words : wordsFromText(segment.text, segment.start, segment.end));
    if (!words.length) continue;
    const ordered = [...clips].sort((a, b) => a.startFrame - b.startFrame);
    const mids = words.map((word) => (word.start + word.end) / 2);
    const sorted = mids.every((mid, index) => index === 0 || mids[index - 1]! <= mid);
    const wordsBetween = (from: number, to: number) => {
      if (!sorted) return words.filter((_, index) => mids[index]! > from && mids[index]! < to);
      let low = 0;
      let high = mids.length;
      while (low < high) {
        const middle = (low + high) >> 1;
        if (mids[middle]! <= from) low = middle + 1;
        else high = middle;
      }
      let end = low;
      while (end < mids.length && mids[end]! < to) end += 1;
      return words.slice(low, end);
    };
    const partsBetween = (from: number, to: number, withPauses: boolean): TranscriptRemoval['parts'] => {
      const inside = wordsBetween(from, to);
      const parts: TranscriptRemoval['parts'] = [];
      let cursor = from;
      for (const word of inside) {
        if (withPauses && word.start - cursor >= MIN_TRANSCRIPT_PAUSE_SEC) parts.push({ kind: 'pause', text: '', sourceStart: cursor, sourceEnd: word.start });
        parts.push({ kind: 'word', text: word.text, sourceStart: Math.max(from, word.start), sourceEnd: Math.min(to, word.end) });
        cursor = Math.max(cursor, word.end);
      }
      if (withPauses && to - cursor >= MIN_TRANSCRIPT_PAUSE_SEC) parts.push({ kind: 'pause', text: '', sourceStart: cursor, sourceEnd: to });
      return parts;
    };
    const first = ordered[0]!;
    const lead = partsBetween(Math.max(0, words[0]!.start - 0.05), first.sourceInSec, false);
    if (lead.length) {
      out.push({ id: `cut:${first.id}:head`, trackId: primary, clipId: first.id, assetId, atSec: first.startFrame / fps, sectionId: transcriptSectionId(first), parts: lead });
    }
    for (let index = 1; index < ordered.length; index++) {
      const previous = ordered[index - 1]!;
      const next = ordered[index]!;
      const [, previousOut] = transcriptSourceRange(previous, fps);
      if (next.sourceInSec - previousOut < MIN_TRANSCRIPT_PAUSE_SEC / 2) continue;
      const parts = partsBetween(previousOut, next.sourceInSec, true);
      if (!parts.length) continue;
      out.push({ id: `cut:${previous.id}:${next.id}`, trackId: primary, clipId: previous.id, assetId, atSec: (previous.startFrame + previous.durationFrames) / fps, sectionId: transcriptSectionId(previous), parts });
    }
  }
  return out;
}

export interface TranscriptParagraph extends TranscriptSectionRun {
  tokens: TranscriptToken[];
  items: Array<{ type: 'word'; token: TranscriptToken } | { type: 'pause'; pause: TranscriptPause } | { type: 'removed'; removal: TranscriptRemoval }>;
}

export function transcriptParagraphs(document: EditorDocumentV2, tokens: TranscriptToken[], pauses: readonly TranscriptPause[] = [], removals: readonly TranscriptRemoval[] = []): TranscriptParagraph[] {
  const paragraphs = transcriptSectionRuns(selectedSpeechClips(document), document.canvas.fps)
    .map((run): TranscriptParagraph => ({ ...run, tokens: [], items: [] }));
  const owner = new Map(paragraphs.flatMap((paragraph) => paragraph.clipIds.map((id) => [id, paragraph] as const)));
  for (const token of tokens) owner.get(token.clipId)?.tokens.push(token);
  const byParagraph = new Map(paragraphs.map((paragraph) => [paragraph.id, paragraph] as const));
  for (const paragraph of paragraphs) paragraph.items = paragraph.tokens.map((token) => ({ type: 'word', token }));
  for (const pause of pauses) byParagraph.get(pause.paragraphId)?.items.push({ type: 'pause', pause });
  for (const removal of removals) owner.get(removal.clipId)?.items.push({ type: 'removed', removal });
  const at = (item: TranscriptParagraph['items'][number]) => item.type === 'word' ? item.token.startSec : item.type === 'pause' ? item.pause.startSec : item.removal.atSec;
  const rank = (item: TranscriptParagraph['items'][number]) => item.type === 'removed' ? 0 : 1;
  for (const paragraph of paragraphs) paragraph.items.sort((a, b) => at(a) - at(b) || rank(a) - rank(b));
  return paragraphs;
}

export function transcriptSelectionEdits(tokens: TranscriptToken[]): CaptionCueEdit[] {
  const groups: Array<{ tokens: TranscriptToken[]; last: TranscriptToken }> = [];
  for (const token of tokens) {
    const group = groups.at(-1);
    if (group && group.last.clipId === token.clipId && group.last.si === token.si && group.last.w1 + 1 === token.w0) {
      group.tokens.push(token); group.last = token;
    } else groups.push({ tokens: [token], last: token });
  }
  return groups.map(({ tokens: words, last }) => ({
    assetId: last.assetId, index: last.si, w0: words[0]!.w0, w1: last.w1, text: joinWords(words.map((token) => token.text)),
  }));
}

export function activeTranscriptTokenIndex(tokens: readonly { startSec: number; endSec: number }[], timeSec: number): number {
  let low = 0; let high = tokens.length - 1; let candidate = -1;
  while (low <= high) {
    const middle = (low + high) >>> 1;
    if (tokens[middle]!.startSec <= timeSec) { candidate = middle; low = middle + 1; }
    else high = middle - 1;
  }
  return candidate >= 0 && timeSec < tokens[candidate]!.endSec ? candidate : -1;
}
