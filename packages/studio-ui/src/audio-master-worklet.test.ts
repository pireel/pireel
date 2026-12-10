import { describe, expect, it } from 'vitest';
import { MasterLimiter, MIX_RATE, softClip } from './audio-mix-core';
import { MASTER_DSP_SOURCE, MASTER_PROCESSOR, MASTER_WORKLET_SOURCE } from './audio-master-worklet';

interface WorkletLimiter { lookahead: number; process(input: Float32Array): Float32Array }
interface Processor {
  port: { onmessage: ((event: { data: unknown }) => void) | null };
  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean;
}

const dsp = new Function(`${MASTER_DSP_SOURCE}\nreturn { softClip: softClip, Limiter: Limiter };`)() as {
  softClip(v: number): number;
  Limiter: new (gain: number, rate: number) => WorkletLimiter;
};

function processor(rate: number): Processor {
  let made: (new () => Processor) | null = null;
  const base = class { port = { onmessage: null as ((event: { data: unknown }) => void) | null }; };
  new Function('registerProcessor', 'AudioWorkletProcessor', 'sampleRate', MASTER_WORKLET_SOURCE)(
    (name: string, ctor: new () => Processor) => { if (name === MASTER_PROCESSOR) made = ctor; }, base, rate,
  );
  return new made!();
}

function programme(frames: number): Float32Array {
  const out = new Float32Array(frames * 2);
  let seed = 7;
  const noise = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32 - 0.5; };
  for (let k = 0; k < frames; k++) {
    const loud = k % 4800 < 600 ? 1.9 : 0.35;
    out[k * 2] = (Math.sin(k * 0.031) * 0.7 + noise() * 0.4) * loud;
    out[k * 2 + 1] = (Math.sin(k * 0.027 + 1) * 0.6 + noise() * 0.5) * loud;
  }
  return out;
}

function through(node: Processor, input: Float32Array): Float32Array {
  const frames = input.length / 2;
  const out = new Float32Array(input.length);
  for (let from = 0; from < frames; from += 128) {
    const left = new Float32Array(128); const right = new Float32Array(128);
    for (let i = 0; i < 128 && from + i < frames; i++) { left[i] = input[(from + i) * 2]!; right[i] = input[(from + i) * 2 + 1]!; }
    const outLeft = new Float32Array(128); const outRight = new Float32Array(128);
    node.process([[left, right]], [[outLeft, outRight]]);
    for (let i = 0; i < 128 && from + i < frames; i++) { out[(from + i) * 2] = outLeft[i]!; out[(from + i) * 2 + 1] = outRight[i]!; }
  }
  return out;
}

describe('the preview master stage is the export master stage', () => {
  const input = programme(128 * 300);

  it('shapes peaks with the same curve when no loudness is set', () => {
    for (const v of [0, 0.5, 0.8, 0.81, 1, 1.7, -0.9, -3]) expect(dsp.softClip(v)).toBe(softClip(v));
    const heard = through(processor(MIX_RATE), input);
    for (let i = 0; i < input.length; i++) expect(heard[i]).toBe(Math.fround(softClip(input[i]!)));
  });

  it('limits to the same samples as the export limiter, a lookahead later', () => {
    const gain = 10 ** (6 / 20);
    const exported = new MasterLimiter(gain).process(input);
    const own = new dsp.Limiter(gain, MIX_RATE);
    expect(Array.from(own.process(input))).toEqual(Array.from(exported));

    const node = processor(MIX_RATE);
    node.port.onmessage!({ data: { gain } });
    const heard = through(node, input);
    const late = (own.lookahead - 1) * 2;
    for (let i = 0; i < late; i++) expect(heard[i]).toBe(0);
    for (let i = late; i < heard.length; i++) expect(heard[i]).toBe(exported[i - late]);
    expect(Math.max(...heard.map(Math.abs))).toBeLessThanOrEqual(Math.fround(10 ** (-1.5 / 20)));
  });

  it('follows a new gain without a gap, and goes back to shaping when loudness is removed', () => {
    const node = processor(MIX_RATE);
    node.port.onmessage!({ data: { gain: 1 } });
    const first = through(node, input.subarray(0, 128 * 2 * 20));
    node.port.onmessage!({ data: { gain: 2 } });
    const second = through(node, input.subarray(128 * 2 * 20, 128 * 2 * 40));
    expect(first.subarray(1024).some((v) => v !== 0)).toBe(true);
    expect(second.some((v) => v !== 0)).toBe(true);
    let silentRun = 0; let longest = 0;
    for (let k = 0; k < second.length / 2; k++) { silentRun = second[k * 2] === 0 && second[k * 2 + 1] === 0 ? silentRun + 1 : 0; longest = Math.max(longest, silentRun); }
    expect(longest).toBeLessThan(8);
    node.port.onmessage!({ data: { gain: null } });
    const plain = through(node, input.subarray(0, 256));
    for (let i = 0; i < 256; i++) expect(plain[i]).toBe(Math.fround(softClip(input[i]!)));
  });
});
