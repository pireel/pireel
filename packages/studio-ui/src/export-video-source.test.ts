import { describe, expect, it, vi } from 'vitest';
import type { VideoSample, VideoSampleSink } from 'mediabunny';
import { disposeSourceRig, sampleAt, type SourceRig } from './export-video-source';

function fakeSample(timestamp: number, duration = 1 / 30): VideoSample {
  return {
    timestamp,
    duration,
    close: vi.fn(),
  } as unknown as VideoSample;
}

function makeSinkRig(frames: readonly number[], to = 30): { rig: SourceRig; ranges: [number, number][] } {
  const ranges: [number, number][] = [];
  const sink = {
    samples(start: number, end: number) {
      ranges.push([start, end]);
      const slice = frames.filter((t) => t >= start - 1e-6 && t <= end + 1e-6);
      let index = 0;
      return {
        [Symbol.asyncIterator]() {
          return {
            async next() {
              if (index >= slice.length) return { value: undefined, done: true as const };
              return { value: fakeSample(slice[index++]!), done: false as const };
            },
            async return() {
              index = slice.length;
              return { value: undefined, done: true as const };
            },
          };
        },
      };
    },
  } as unknown as VideoSampleSink;
  const rig: SourceRig = {
    input: null,
    video: null,
    audio: null,
    hasSound: false,
    sink,
    to,
    it: sink.samples(0, to + 0.5)[Symbol.asyncIterator](),
    cur: null,
    pending: null,
    sw: 1920,
    sh: 1080,
  };
  return { rig, ranges };
}

describe('sampleAt', () => {
  it('reuses cached host video sample while srcT stays within its duration', async () => {
    const frameAt = vi.fn(async () => ({ frame: null, time: 0, duration: 0.04 }));
    const closeHost = vi.fn();
    const cur = fakeSample(1.0, 0.04);
    const rig: SourceRig = {
      input: null,
      video: null,
      audio: null,
      host: {
        video: { width: 1920, height: 1080, rotation: 0, hasAudio: false, frameAt, close: closeHost } as never,
        cur,
        at: 1.0,
      },
      hasSound: false,
      it: null,
      cur: null,
      pending: null,
      sw: 1920,
      sh: 1080,
    };

    const hitA = await sampleAt(rig, 1.015);
    const hitB = await sampleAt(rig, 1.035);
    expect(hitA).toBe(cur);
    expect(hitB).toBe(cur);
    expect(frameAt).not.toHaveBeenCalled();

    disposeSourceRig(rig);
    expect(cur.close).toHaveBeenCalledTimes(1);
    expect(closeHost).toHaveBeenCalledTimes(1);
  });

  it('restarts the mediabunny iterator across large forward cut gaps and backward jumps', async () => {
    const frames = [0, 0.5, 1.0, 1.5, 10.0, 10.5, 11.0, 20.0];
    const { rig, ranges } = makeSinkRig(frames, 25);

    const first = await sampleAt(rig, 0.6);
    expect(first?.timestamp).toBe(0.5);
    expect(ranges).toHaveLength(1);

    const jumpedForward = await sampleAt(rig, 10.6);
    expect(jumpedForward?.timestamp).toBe(10.5);
    expect(ranges).toHaveLength(2);
    expect(ranges[1]![0]).toBeCloseTo(10.5, 3);

    const jumpedBack = await sampleAt(rig, 1.1);
    expect(jumpedBack?.timestamp).toBe(1.0);
    expect(ranges).toHaveLength(3);
    expect(ranges[2]![0]).toBeCloseTo(1.0, 3);

    disposeSourceRig(rig);
    expect(rig.cur).toBeNull();
    expect(rig.pending).toBeNull();
    expect(rig.it).toBeNull();
    expect(rig.sink).toBeNull();
  });

  it('seeks immediately on the first sample when an out-of-order cut starts far after rig.from', async () => {
    const frames = [0, 1, 2, 100.0, 100.5, 101.0];
    const { rig, ranges } = makeSinkRig(frames, 120);
    rig.from = 0;

    const first = await sampleAt(rig, 100.6);
    expect(first?.timestamp).toBe(100.5);
    expect(ranges).toHaveLength(2);
    expect(ranges[1]![0]).toBeCloseTo(100.5, 3);

    disposeSourceRig(rig);
  });
});
