import { describe, expect, it } from 'vitest';
import { nativeSoundWriter, type SoundPiece } from '@pireel/studio-ui/export-native';

const piece = (timestamp: number, frames: number, value: number, rate = 10, channels = 2): SoundPiece => ({
  timestamp,
  sampleRate: rate,
  numberOfChannels: channels,
  numberOfFrames: frames,
  interleaved: () => new Float32Array(frames * channels).fill(value),
});

function capture() {
  const sent: number[] = [];
  const calls: Array<{ rate: number; channels: number; length: number }> = [];
  return {
    sent,
    calls,
    job: {
      audio: async (samples: Float32Array, rate: number, channels: number) => {
        sent.push(...samples);
        calls.push({ rate, channels, length: samples.length });
      },
    },
  };
}

describe('native export sound', () => {
  it('lays pieces on the timeline: a gap becomes silence, an overlap is dropped', async () => {
    const { sent, job } = capture();
    const writer = nativeSoundWriter(job, 1000);
    await writer.add(piece(0, 2, 1));
    await writer.add(piece(0.4, 2, 2));
    await writer.add(piece(0.5, 2, 3));
    await writer.close();
    expect(sent).toEqual([1, 1, 1, 1, 0, 0, 0, 0, 2, 2, 2, 2, 3, 3]);
  });

  it('sends about a chunk at a time and keeps one format', async () => {
    const { calls, job } = capture();
    const writer = nativeSoundWriter(job, 4);
    for (let i = 0; i < 5; i += 1) await writer.add(piece(i * 0.2, 2, 1));
    await writer.close();
    expect(calls.map((call) => call.length)).toEqual([8, 8, 4]);
    expect(calls.every((call) => call.rate === 10 && call.channels === 2)).toBe(true);
    await expect(nativeSoundWriter(job).add(piece(0, 1, 1)).then(() => undefined)).resolves.toBeUndefined();
    const mixed = nativeSoundWriter(job);
    await mixed.add(piece(0, 1, 1));
    await expect(mixed.add(piece(0.1, 1, 1, 10, 1))).rejects.toThrow('changed its format');
  });
});
