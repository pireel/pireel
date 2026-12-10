import { describe, expect, it } from 'vitest';
import type { HostSound } from '../providers';
import { readHostSound } from './host-sound-read';

function fakeSound(frames: number, rate = 10, startIndex = 0): HostSound & { reads: number } {
  let next = -1;
  const sound = {
    sampleRate: rate, channels: 1, startTime: startIndex / rate, duration: frames / rate, reads: 0,
    async read(time: number, seconds: number) {
      sound.reads += 1;
      let from = Math.max(startIndex, Math.round(time * rate));
      if (Math.abs(time * rate - next) > 1e-6 && from > startIndex) from -= 1;
      const to = Math.min(startIndex + frames, from + Math.max(1, Math.round(seconds * rate)));
      if (from >= to) return null;
      next = to;
      return { data: Float32Array.from({ length: to - from }, (_, i) => from + i), time: from / rate, frames: to - from };
    },
    close() {},
  };
  return sound;
}

async function collect(sound: HostSound, range?: { start: number; end: number }) {
  const got: { index: number; values: number[] }[] = [];
  await readHostSound(sound, ({ data, index, frames }) => { got.push({ index, values: Array.from(data.subarray(0, frames)) }); }, range);
  return got;
}

describe('readHostSound', () => {
  it('reads every sample once, in order, from the start', async () => {
    const sound = fakeSound(95);
    const got = await collect(sound);
    expect(got.flatMap((piece) => piece.values)).toEqual(Array.from({ length: 95 }, (_, i) => i));
    expect(got.map((piece) => piece.index)).toEqual([0, 40, 80]);
  });

  it('keeps a range to its samples, dropping the early one a seek gives', async () => {
    const got = await collect(fakeSound(95), { start: 2.5, end: 5 });
    expect(got.flatMap((piece) => piece.values)).toEqual(Array.from({ length: 25 }, (_, i) => 25 + i));
    expect(got[0]!.index).toBe(0);
  });

  it('places a sound that starts late by its time', async () => {
    const got = await collect(fakeSound(20, 10, 7));
    expect(got[0]!.index).toBe(7);
    expect(got.flatMap((piece) => piece.values)[0]).toBe(7);
  });
});
