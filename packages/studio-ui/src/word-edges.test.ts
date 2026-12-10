import { describe, expect, it } from 'vitest';
import type { AsrSegment } from '@pireel/studio-engine/build-blocks';
import type { SpeechActivityAnalysis } from './speech-activity';
import { snapWordEdges } from './word-edges';

function activity(seconds: number, speech: [number, number][]): SpeechActivityAnalysis {
  const frames = Array.from({ length: Math.round(seconds * 100) }, (_, i) => {
    const at = i / 100 + 0.005;
    const voiced = speech.some(([from, to]) => at >= from && at < to);
    return { fromSec: i / 100, toSec: (i + 1) / 100, voiceProbability: voiced ? 0.9 : 0.02, rms: voiced ? 0.1 : 0.0005 };
  });
  return { durationSec: seconds, frames };
}

const close = (value: number | undefined, expected: number) => expect(value).toBeCloseTo(expected, 2);

describe('word edges moved onto the speech', () => {
  const sound = activity(4, [[1.0, 1.4], [2.0, 2.5]]);

  it('starts a word where its sound starts, from silence before it or from inside it', () => {
    const [segment] = snapWordEdges([{ start: 0.9, end: 2.5, text: 'Hello there', words: [
      { text: 'Hello', start: 0.9, end: 1.4 }, { text: 'there', start: 2.06, end: 2.5 },
    ] }], sound);
    close(segment!.words![0]!.start, 1.0);
    close(segment!.words![1]!.start, 2.0);
    close(segment!.start, 1.0);
  });

  it('ends a word where its sound ends, whether recognized short of it or into the silence after', () => {
    const [segment] = snapWordEdges([{ start: 1.0, end: 2.62, text: 'Hello there', words: [
      { text: 'Hello', start: 1.0, end: 1.33 }, { text: 'there', start: 2.0, end: 2.62 },
    ] }], sound);
    close(segment!.words![0]!.end, 1.4);
    close(segment!.words![1]!.end, 2.5);
    close(segment!.end, 2.5);
  });

  it('leaves edges inside continuous speech, estimated words, and a recording without speech', () => {
    const words = [{ text: 'run', start: 1.0, end: 1.2 }, { text: 'on', start: 1.2, end: 1.4 }];
    const [inside] = snapWordEdges([{ start: 1, end: 1.4, text: 'run on', words }], sound);
    close(inside!.words![0]!.end, 1.2);
    close(inside!.words![1]!.start, 1.2);
    const estimated = [{ text: 'x', start: 0.9, end: 1.3, timing: 'estimated' as const }];
    expect(snapWordEdges([{ start: 0.9, end: 1.3, text: 'x', words: estimated }], sound)[0]!.words).toEqual(estimated);
    const silent = activity(4, []);
    const segments: AsrSegment[] = [{ start: 0.9, end: 1.3, text: 'x', words: [{ text: 'x', start: 0.9, end: 1.3 }] }];
    expect(snapWordEdges(segments, silent)).toEqual(segments);
  });

  it('never moves an edge past its neighbour or further than the window', () => {
    const long = activity(3, [[0.2, 1.5]]);
    const [segment] = snapWordEdges([{ start: 1.0, end: 1.5, text: 'late', words: [{ text: 'late', start: 1.0, end: 1.5 }] }], long);
    close(segment!.words![0]!.start, 1.0);
    const [pair] = snapWordEdges([{ start: 0.5, end: 1.4, text: 'a b', words: [
      { text: 'a', start: 0.5, end: 0.95 }, { text: 'b', start: 1.06, end: 1.4 },
    ] }], activity(3, [[0.5, 0.95], [0.98, 1.4]]));
    expect(pair!.words![1]!.start).toBeGreaterThanOrEqual(0.95);
    close(pair!.words![1]!.start, 0.98);
  });
});
