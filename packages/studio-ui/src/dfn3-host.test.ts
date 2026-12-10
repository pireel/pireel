import { afterEach, describe, expect, it, vi } from 'vitest';
import { setStudioProviders, unavailableProviders } from '@pireel/studio-engine/providers';
import { DFN3, dfn3Enhance } from './dfn3-denoise';

const created = vi.hoisted(() => ({ count: 0 }));
vi.mock('onnxruntime-web', () => {
  class Tensor {
    constructor(readonly type: string, readonly data: Float32Array, readonly dims: number[]) {}
  }
  const session = (name: string) => ({
    async run(feeds: Record<string, Tensor>) {
      if (name === 'enc') {
        const t = feeds.feat_erb!.dims[2]!;
        return { emb: new Tensor('float32', new Float32Array(t * 512), [1, t, 512]), e0: null, e1: null, e2: null, e3: null, c0: null };
      }
      const t = feeds.emb!.dims[1]!;
      return name === 'erb' ? { m: { data: graphs(t).mask } } : { coefs: { data: graphs(t).coefs } };
    },
  });
  let next = 0;
  return {
    env: { wasm: {}, versions: { web: 'test' } },
    Tensor,
    InferenceSession: { create: async () => { created.count += 1; return session(['enc', 'erb', 'df'][next++ % 3]!); } },
  };
});

function graphs(frames: number): { mask: Float32Array; coefs: Float32Array } {
  const coefs = new Float32Array(frames * DFN3.dfBins * DFN3.dfOrder * 2);
  const current = DFN3.dfOrder - 1 - DFN3.lookahead;
  for (let i = 0; i < frames * DFN3.dfBins; i += 1) coefs[(i * DFN3.dfOrder + current) * 2] = 0.5;
  return { mask: new Float32Array(frames * DFN3.erbBands).fill(0.5), coefs };
}

const RATE = DFN3.sampleRate;
const voice = (seconds: number) => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => Math.sin(i / 7) * 0.3 + Math.sin(i / 53) * 0.2);
const host = (answer: (index: number, frames: number) => 'graphs' | 'none' | 'fail') => {
  const calls: number[] = [];
  setStudioProviders({
    ...unavailableProviders(),
    denoiseModel: async (_erb, _spec, frames) => {
      calls.push(frames);
      const what = answer(calls.length - 1, frames);
      if (what === 'fail') throw new Error('model process ended');
      return what === 'none' ? null : graphs(frames);
    },
  });
  return calls;
};

describe('voice denoise run by the host', () => {
  afterEach(() => {
    setStudioProviders(unavailableProviders());
    created.count = 0;
  });

  it('gives what the page gives, without loading the page runtime', async () => {
    const dry = voice(100);
    const calls = host(() => 'graphs');
    const hosted = await dfn3Enhance(dry);
    expect(calls.length).toBe(3);
    expect(created.count).toBe(0);
    setStudioProviders(unavailableProviders());
    const own = await dfn3Enhance(dry);
    expect(created.count).toBe(3);
    expect(hosted).toEqual(own);
  }, 60_000);

  it('runs the rest itself from the first chunk the host cannot run', async () => {
    const dry = voice(100);
    setStudioProviders(unavailableProviders());
    const own = await dfn3Enhance(dry);
    for (const answer of ['none', 'fail'] as const) {
      const calls = host((index) => (index === 1 ? answer : 'graphs'));
      expect(await dfn3Enhance(dry)).toEqual(own);
      expect(calls.length).toBe(2);
    }
  }, 60_000);
});
