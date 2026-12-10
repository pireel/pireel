import type { AsrSegment, TranscriptWord } from '@pireel/studio-engine/build-blocks';
import { SPEECH_REFERENCE_THRESHOLD, type SpeechActivityAnalysis } from './speech-activity';

const WINDOW_SEC = 0.3;
const PAUSE_SEC = 0.05;
const MIN_WORD_SEC = 0.04;
const SILENCE_DB = -30;

function silentFrames(activity: SpeechActivityAnalysis): boolean[] | null {
  const speech = activity.frames.filter((frame) => frame.voiceProbability >= SPEECH_REFERENCE_THRESHOLD && frame.rms > 0).map((frame) => frame.rms).sort((a, b) => a - b);
  if (!speech.length) return null;
  const floor = speech[speech.length >> 1]! * 10 ** (SILENCE_DB / 20);
  return activity.frames.map((frame) => frame.rms <= floor);
}

export function snapWordEdges(segments: readonly AsrSegment[], activity: SpeechActivityAnalysis): AsrSegment[] {
  const dead = silentFrames(activity);
  if (!dead || !activity.frames.length) return [...segments];
  const step = activity.frames[0]!.toSec - activity.frames[0]!.fromSec || 0.01;
  const frameAt = (sec: number) => Math.min(dead.length - 1, Math.max(0, Math.floor(sec / step)));
  const sounding = (index: number) => index >= 0 && index < dead.length && !dead[index];

  const all = segments.flatMap((segment, s) => (segment.words ?? []).map((word, w) => ({ s, w, word })));
  const moved = new Map<string, TranscriptWord>();
  all.forEach(({ s, w, word }, i) => {
    const before = all[i - 1]?.word;
    const after = all[i + 1]?.word;
    let { start, end } = word;
    if (word.timing !== 'estimated') {
      if (!before || word.start - before.end >= PAUSE_SEC) start = snapStart(word, before?.end ?? 0);
      if (!after || after.start - word.end >= PAUSE_SEC) end = snapEnd(word, start, after?.start ?? Number.POSITIVE_INFINITY);
    }
    if (start !== word.start || end !== word.end) moved.set(`${s}:${w}`, { ...word, start, end });
  });

  function snapStart(word: TranscriptWord, floor: number): number {
    const lowest = Math.max(floor, word.start - WINDOW_SEC);
    const highest = Math.min(word.end - MIN_WORD_SEC, word.start + WINDOW_SEC);
    let index = frameAt(word.start);
    if (sounding(index)) {
      while (index - 1 >= 0 && sounding(index - 1) && (index - 1) * step >= lowest) index -= 1;
      if (index > 0 && sounding(index - 1)) return word.start;
      return Math.max(lowest, index * step);
    }
    while (index * step <= highest && !sounding(index)) index += 1;
    return index * step <= highest ? Math.max(word.start, index * step) : word.start;
  }

  function snapEnd(word: TranscriptWord, start: number, ceiling: number): number {
    const highest = Math.min(ceiling, word.end + WINDOW_SEC);
    const lowest = Math.max(start + MIN_WORD_SEC, word.end - WINDOW_SEC);
    let index = frameAt(Math.max(0, word.end - step / 2));
    if (sounding(index)) {
      while (sounding(index + 1) && (index + 2) * step <= highest) index += 1;
      if (sounding(index + 1)) return word.end;
      return Math.min(highest, (index + 1) * step);
    }
    while (index * step >= lowest && !sounding(index)) index -= 1;
    return index * step >= lowest ? Math.min(word.end, (index + 1) * step) : word.end;
  }

  if (!moved.size) return [...segments];
  return segments.map((segment, s) => {
    if (!segment.words?.length) return segment;
    const words = segment.words.map((word, w) => moved.get(`${s}:${w}`) ?? word);
    const first = segment.words[0]!;
    const last = segment.words.at(-1)!;
    const start = Math.abs(segment.start - first.start) < PAUSE_SEC ? words[0]!.start : segment.start;
    const end = Math.abs(segment.end - last.end) < PAUSE_SEC ? words.at(-1)!.end : segment.end;
    return { ...segment, start, end: Math.max(end, start + MIN_WORD_SEC), words };
  });
}
