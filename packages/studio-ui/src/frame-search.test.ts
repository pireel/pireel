import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setStudioProviders, unavailableProviders } from '@pireel/studio-engine/providers';

const pageRuns = vi.hoisted(() => ({ created: 0, ran: [] as number[][], images: 0 }));
vi.mock('onnxruntime-web', () => ({
  env: { wasm: {}, versions: { web: 'test' } },
  Tensor: class { constructor(readonly type: string, readonly data: BigInt64Array, readonly dims: number[]) {} dispose() {} },
  InferenceSession: {
    create: async () => {
      pageRuns.created += 1;
      return {
        run: async ({ tokens }: { tokens?: { data: BigInt64Array } }) => {
          if (!tokens) {
            pageRuns.images += 1;
            return { embedding: { getData: async () => Float32Array.of(0, 2), dispose: () => {} } };
          }
          pageRuns.ran.push(Array.from(tokens.data, Number));
          return { embedding: { getData: async () => Float32Array.of(0, 1) } };
        },
      };
    },
  },
}));

const PIECES = ['<pad>', '<eos>', '<bos>', '<unk>', 'h', 'i', 'hi'];
const HI = [6, 1, 0, 0];

beforeEach(() => {
  vi.stubGlobal('fetch', async (url: string) => ({
    ok: true,
    json: async () => (String(url).includes('vocab') ? PIECES : { imageSize: 256, mean: [0, 0, 0], std: [1, 1, 1], contextLength: 4, dim: 2 }),
  }));
});
afterEach(() => {
  setStudioProviders(unavailableProviders());
  vi.unstubAllGlobals();
  pageRuns.created = 0;
  pageRuns.ran = [];
  pageRuns.images = 0;
});

it('embeds a query with the host and never loads the page text encoder', async () => {
  const { embedText } = await import('./frame-search');
  const seen: number[][] = [];
  setStudioProviders({ ...unavailableProviders(), frameSearchText: async (ids) => { seen.push([...ids]); return Float32Array.of(1, 0); } });
  expect([...(await embedText('hi'))!]).toEqual([1, 0]);
  expect(seen).toEqual([HI]);
  expect(pageRuns.created).toBe(0);
});

it('embeds it on the page when the host cannot', async () => {
  const { embedText } = await import('./frame-search');
  for (const host of [async () => null, async () => { throw new Error('model process ended'); }]) {
    setStudioProviders({ ...unavailableProviders(), frameSearchText: host });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect([...(await embedText('hi'))!]).toEqual([0, 1]);
  }
  expect(pageRuns.ran).toEqual([HI, HI]);
});

it('embeds frames with the host, and on the page from the first frame the host fails on', async () => {
  const { imageEmbedder } = await import('./frame-search');
  vi.stubGlobal('navigator', { gpu: {} });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  let calls = 0;
  setStudioProviders({ ...unavailableProviders(), frameSearchImage: async (pixels, size) => { calls += 1; expect([pixels.length, size]).toEqual([256 * 256 * 4, 256]); return calls === 2 ? null : Float32Array.of(3, 0); } });
  const embedder = (await imageEmbedder())!;
  expect(embedder.size).toBe(256);
  const frame = new Uint8ClampedArray(256 * 256 * 4);
  expect([...(await embedder.embed(frame))]).toEqual([3, 0]);
  expect(pageRuns.created).toBe(0);
  expect([...(await embedder.embed(frame))]).toEqual([0, 2]);
  expect([...(await embedder.embed(frame))]).toEqual([0, 2]);
  expect([calls, pageRuns.images]).toEqual([2, 2]);
});

it('takes a video on this computer indexed whole by the host, without opening it', async () => {
  const { indexSource } = await import('./frame-search');
  const asked: unknown[] = [];
  setStudioProviders({ ...unavailableProviders(), frameSearchIndex: async (sig, step, maxFrames) => { asked.push([sig, step, maxFrames]); return { times: Float32Array.of(0.5, 1.5), vectors: Float32Array.of(1, 0, 0, 1), dim: 2 }; } });
  let opened = 0;
  const open = async () => { opened += 1; return null; };
  const index = await indexSource('lib:pireel2:' + 'a'.repeat(32) + ':9', open, undefined, { maxFrames: 60 });
  expect(index && [...index.times]).toEqual([0.5, 1.5]);
  expect(asked).toEqual([['pireel2:' + 'a'.repeat(32) + ':9', 1, 60]]);
  expect(opened).toBe(0);
  asked.length = 0;
  await indexSource('https://cdn.example/clip.mp4', open);
  expect(asked).toEqual([]);
  expect(opened).toBe(1);
});
