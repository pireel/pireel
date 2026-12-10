import { setStudioProviders, unavailableProviders } from '@pireel/studio-engine/providers';
beforeEach(() => setStudioProviders({ ...unavailableProviders(), mediaProxyUrl: url => `/api/media/fetch?url=${encodeURIComponent(url)}` }));
/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface FakeSample {
  timestamp: number;
  duration: number;
  closed: boolean;
  draw: ReturnType<typeof vi.fn>;
  close: () => void;
}

const runs: number[] = [];
const FRAME = 0.1;
function sample(index: number): FakeSample {
  const s: FakeSample = {
    timestamp: Math.round(index * FRAME * 1000) / 1000,
    duration: FRAME,
    closed: false,
    draw: vi.fn(),
    close: () => { s.closed = true; },
  };
  return s;
}

vi.mock('mediabunny', () => ({
  ALL_FORMATS: [],
  BlobSource: class {},
  UrlSource: class {},
  Input: class {},
  VideoSample: class {
    constructor(readonly frame: { close(): void }, readonly init: { timestamp: number; duration: number }) {}
    get timestamp() { return this.init.timestamp; }
    get duration() { return this.init.duration; }
    draw() {}
    close() { this.frame.close(); }
  },
  VideoSampleSink: class {
    samples(start = 0) {
      runs.push(start);
      let index = Math.floor(start / FRAME + 1e-9);
      return (async function* () {
        for (;;) yield sample(index++);
      })();
    }
  },
}));

vi.mock('@pireel/studio-engine/video-edit/mediabunny-warnings', () => ({}));
vi.mock('./media', () => ({ durableFileSig: async () => 'pireel2:0:1' }));

import { SourceFrameDecoder, TrackFrameCursor, decodableMediaUrl } from './video-frame-decoder';

describe('FrameCursor', () => {
  beforeEach(() => {
    runs.length = 0;
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect: vi.fn() } as unknown as CanvasRenderingContext2D);
  });
  afterEach(() => vi.restoreAllMocks());

  const cursor = () => new TrackFrameCursor({} as never, 1080, 1920);

  it('answers the frame at or before the requested time and continues the same decode for forward reads', async () => {
    const c = cursor();
    const first = await c.frameAt(0.25);
    expect(first).toMatchObject({ timestamp: 0.2, width: 1080, height: 1920 });
    const next = await c.frameAt(0.31);
    expect(next?.timestamp).toBe(0.3);
    const held = await c.frameAt(0.34);
    expect(held?.timestamp).toBe(0.3);
    expect(runs).toEqual([0.25]);
  });

  it('restarts the decode for a jump or a backward read', async () => {
    const c = cursor();
    await c.frameAt(0.25);
    await c.frameAt(5);
    await c.frameAt(0.05);
    expect(runs).toEqual([0.25, 5, 0.05]);
    expect((await c.frameAt(0.05))?.timestamp).toBe(0);
  });

  it('serves only the newest of a burst of reads', async () => {
    const c = cursor();
    const [a, b, d] = await Promise.all([c.frameAt(0.1), c.frameAt(0.5), c.frameAt(0.9)]);
    expect(a).toBeNull();
    expect(b).toBeNull();
    expect(d?.timestamp).toBe(0.9);
  });

  it('draws the frame once per timestamp and closes what it holds', async () => {
    const c = cursor();
    const frame = await c.frameAt(0.25);
    await c.frameAt(0.26);
    const drawn = frame && (c as unknown as { current: FakeSample }).current;
    expect(drawn?.draw).toHaveBeenCalledTimes(1);
    c.close();
    expect(drawn?.closed).toBe(true);
    expect(await c.frameAt(0.3)).toBeNull();
  });
});

describe('a cursor on the host\'s decoder', () => {
  it('closes the video it was opening when it is closed first', async () => {
    const opened: { closed: boolean }[] = [];
    let late: (() => void) | null = null;
    const video = () => {
      const state = { closed: false };
      opened.push(state);
      return {
        width: 64, height: 36, duration: 1, startTime: 0, fps: 30, rotation: 0, hardware: true, hasAudio: false,
        frameAt: async (time: number) => ({ frame: { close() {} } as unknown as VideoFrame, time, duration: 1 / 30 }),
        close: () => { state.closed = true; },
      };
    };
    setStudioProviders({
      ...unavailableProviders(),
      hostVideo: {
        open: () => (opened.length === 0 ? Promise.resolve(video()) : new Promise((resolve) => { late = () => resolve(video()); })),
      },
    });
    const decoder = (await SourceFrameDecoder.open(new File([], 'a.mp4')))!;
    expect(decoder.hosted).toBe(true);
    decoder.cursor();
    const second = decoder.cursor();
    const reading = second.frameAt(0);
    await vi.waitFor(() => expect(late).not.toBeNull());
    second.close();
    late!();
    expect(await reading).toBeNull();
    expect(opened.map((state) => state.closed)).toEqual([false, true]);
    decoder.close();
    expect(opened.map((state) => state.closed)).toEqual([true, true]);
  });
});

describe('decodableMediaUrl', () => {
  it('keeps local and same-origin sources direct and routes cross-origin media through the proxy', () => {
    expect(decodableMediaUrl('blob:http://localhost/x')).toBe('blob:http://localhost/x');
    expect(decodableMediaUrl('/media/a.mp4')).toBe('/media/a.mp4');
    expect(decodableMediaUrl('https://cdn.example/a.mp4')).toBe('/api/media/fetch?url=https%3A%2F%2Fcdn.example%2Fa.mp4');
  });
});

it('leaves remote URLs direct when running without a hosted media adapter', () => {
  setStudioProviders(unavailableProviders());
  vi.stubGlobal('window', { location: { href: 'http://localhost:5173/', origin: 'http://localhost:5173' } });
  expect(decodableMediaUrl('https://cdn.example/a.mp4')).toBe('https://cdn.example/a.mp4');
});
