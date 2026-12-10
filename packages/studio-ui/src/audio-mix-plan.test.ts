import { describe, expect, it } from 'vitest';
import { audioClipGainAt, segmentFadeFn } from '@pireel/studio-engine/composition';
import {
  buildScopedEnvelope,
  MIX_CH,
  MIX_RATE,
  mixPcm,
  PcmStream,
  sampleScopedEnvelope,
  stretchedPcm,
  type PcmPiece,
  type PcmSource,
} from './audio-mix-core';
import { envelopeAt, maskedSegmentEnvelope, type SegEnvelope } from './audio-mix-plan';

describe('the mix plan', () => {
  it('rebuilds an envelope from its numbers as the export built it from the shot', () => {
    const envelope: SegEnvelope = {
      fade: { audioFadeInSec: 0.5, audioFadeOutSec: 1, lenSec: 6, headSpliced: false, tailSpliced: true },
      masks: { ranges: [{ start: 12, end: 12.5 } as never], srcStart: 10, srcEnd: 16, timelineLen: 6 },
    };
    const fade = segmentFadeFn({ audioFadeInSec: 0.5, audioFadeOutSec: 1 }, 6, false, true)!;
    const before = maskedSegmentEnvelope(envelope.masks!.ranges, 10, 16, 6, fade);
    const after = envelopeAt(envelope)!;
    for (let t = 0; t < 6; t += 0.01) expect(after(t)).toBe(before(t));
    expect(envelopeAt({ fade: { lenSec: 3, headSpliced: false, tailSpliced: false } })).toBeUndefined();
  });

  it('reads a source the same however it is cut into pieces', async () => {
    const rate = 44100;
    const sound = new Float32Array(rate * 2 * 2).map((_, i) => Math.sin(i * 0.013) * 0.5);
    const cut = (size: number): PcmSource => (from) => (async function* (): AsyncGenerator<PcmPiece> {
      const first = Math.round(from * rate);
      for (let at = first; at < sound.length / 2; at += size) {
        const frames = Math.min(size, sound.length / 2 - at);
        yield { data: sound.slice(at * 2, (at + frames) * 2), timestamp: at / rate, sampleRate: rate, numberOfChannels: 2, numberOfFrames: frames };
      }
    })();
    const read = async (size: number) => {
      const out = new Float32Array(MIX_RATE * MIX_CH);
      const stream = new PcmStream(cut(size), 0.2, 1.4);
      await stream.read(0.3, MIX_RATE, out, 0, () => 1, 1.1);
      stream.close();
      return out;
    };
    const [a, b] = [await read(1024), await read(8192)];
    expect(a).toEqual(b);
    expect(a.some((v) => v !== 0)).toBe(true);
  });

  it("reads a host's sound a stretch at a time as if it were one stream", async () => {
    const rate = MIX_RATE;
    const total = rate * 3;
    const mono = new Float32Array(total).map((_, i) => Math.sin(i * 0.01));
    const asked: number[] = [];
    const sound = {
      sampleRate: rate,
      channels: 1,
      async read(time: number, seconds: number) {
        asked.push(+time.toFixed(3));
        const first = Math.round(time * rate);
        if (first >= total) return null;
        const data = mono.slice(first, Math.min(total, first + Math.round(seconds * rate)));
        return { data, time: first / rate, frames: data.length };
      },
    };
    const out = new Float32Array(rate * 2 * MIX_CH);
    const stream = new PcmStream(stretchedPcm(sound, 0.5), 0.25, 2.25);
    await stream.read(0.25, rate * 2, out, 0, () => 1);
    stream.close();
    for (const k of [0, 1, 24_000, 95_999]) expect(out[k * MIX_CH]).toBeCloseTo(mono[Math.round(0.25 * rate) + k]!, 6);
    expect(asked).toEqual([0.25, 0.75, 1.25, 1.75]);
  });

  it('scopes clip envelope memory to the active clip window while matching full-timeline values', () => {
    const clip = { id: 'sfx', src: 'x', startSec: 1200, durationSec: 1.5, volumeDb: -6, fadeInSec: 0.2, fadeOutSec: 0.3 };
    const totalSec = 2640;
    const env = buildScopedEnvelope(clip, undefined, totalSec);
    expect(env.values.length).toBeLessThan(200);
    for (const t of [0, 500, 1199.9, 1200, 1200.1, 1200.75, 1201.35, 1201.5, 1201.6, 2600]) {
      expect(sampleScopedEnvelope(env, t)).toBeCloseTo(audioClipGainAt(clip, t, totalSec), 3);
    }
  });

  it('handles backward source jumps, same-chunk adjacent clusters, raw unclipped output, and multi-tile streaming stretch', async () => {
    const makeToneSource = (opens: number[]): PcmSource => (from, to) => {
      opens.push(from);
      return (async function* (): AsyncGenerator<PcmPiece> {
        const startFrame = Math.round(from * MIX_RATE);
        const endFrame = Math.round(to * MIX_RATE);
        for (let at = startFrame; at < endFrame; at += 4096) {
          const frames = Math.min(4096, endFrame - at);
          const data = new Float32Array(frames * MIX_CH);
          for (let i = 0; i < frames; i++) {
            const v = at + i >= MIX_RATE * 2 ? 0.6 : 0.25;
            data[i * 2] = v;
            data[i * 2 + 1] = v;
          }
          yield { data, timestamp: at / MIX_RATE, sampleRate: MIX_RATE, numberOfChannels: MIX_CH, numberOfFrames: frames };
        }
      })();
    };

    const jumpOpens: number[] = [];
    const jumpOut: Float32Array[] = [];
    await mixPcm({
      segs: [
        { key: 'main', srcStart: 2, srcEnd: 2.5, timelineStart: 0, timelineEnd: 0.5, gain: 2 },
        { key: 'main', srcStart: 0, srcEnd: 0.5, timelineStart: 0.5, timelineEnd: 1, gain: 2 },
      ],
      sources: new Map([['main', makeToneSource(jumpOpens)]]),
      clips: [],
      totalSec: 1,
      raw: true,
      stretch: async (i) => i.channels,
      push: async (d) => { jumpOut.push(d.slice()); },
    });
    expect(jumpOpens.length).toBe(2);
    expect(jumpOut[0]![1000 * MIX_CH]).toBeCloseTo(1.2, 4);
    expect(jumpOut[0]![(24_000 + 1000) * MIX_CH]).toBeCloseTo(0.5, 4);

    const clusterOpens: number[] = [];
    await mixPcm({
      segs: [
        { key: 'main', srcStart: 0, srcEnd: 0.5, timelineStart: 0, timelineEnd: 0.5, gain: 1 },
        { key: 'main', srcStart: 0.5, srcEnd: 1, timelineStart: 0.5, timelineEnd: 1, gain: 1 },
      ],
      sources: new Map([['main', makeToneSource(clusterOpens)]]),
      clips: [],
      totalSec: 1,
      stretch: async (i) => i.channels,
      push: async () => {},
    });
    expect(clusterOpens.length).toBe(1);

    const overlapOpens: number[] = [];
    const fineSource: PcmSource = (from, to) => {
      overlapOpens.push(from);
      return (async function* (): AsyncGenerator<PcmPiece> {
        const startFrame = Math.round(from * MIX_RATE);
        const endFrame = Math.round(to * MIX_RATE);
        for (let at = startFrame; at < endFrame; at += 256) {
          const frames = Math.min(256, endFrame - at);
          const data = new Float32Array(frames * MIX_CH).fill(0.35);
          yield { data, timestamp: at / MIX_RATE, sampleRate: MIX_RATE, numberOfChannels: MIX_CH, numberOfFrames: frames };
        }
      })();
    };
    const overlapOut: Float32Array[] = [];
    await mixPcm({
      segs: [
        { key: 'main', srcStart: 0.5, srcEnd: 1.0, timelineStart: 0, timelineEnd: 0.5, gain: 1 },
        { key: 'main', srcStart: 0.97, srcEnd: 1.47, timelineStart: 0.5, timelineEnd: 1.0, gain: 1 },
      ],
      sources: new Map([['main', fineSource]]),
      clips: [],
      totalSec: 1,
      stretch: async (i) => i.channels,
      push: async (d) => { overlapOut.push(d.slice()); },
    });
    expect(overlapOpens.length).toBe(2);
    for (let k = Math.round(0.5 * MIX_RATE); k < Math.round(0.53 * MIX_RATE); k++) {
      expect(overlapOut[0]![k * MIX_CH]).toBeCloseTo(0.35, 5);
    }

    let stretchCalls = 0;
    const stretchedOut: number[] = [];
    await mixPcm({
      segs: [{ key: 'main', srcStart: 0, srcEnd: 25, timelineStart: 0, timelineEnd: 20, gain: 1 }],
      sources: new Map([['main', makeToneSource([])]]),
      clips: [],
      totalSec: 20,
      stretch: async ({ channels, rate }) => {
        stretchCalls += 1;
        const n = Math.round(channels[0]!.length / rate);
        return channels.map(() => new Float32Array(n).fill(0.4));
      },
      push: async (d) => { stretchedOut.push(d[0]!, d[d.length - 1]!); },
    });
    expect(stretchCalls).toBeGreaterThanOrEqual(2);
    expect(stretchedOut.length).toBe(40);
    for (const v of stretchedOut) expect(v).toBeCloseTo(0.4, 4);
  });
});

