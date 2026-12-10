import { afterEach, describe, expect, it } from 'vitest';
import { setStudioProviders, unavailableProviders } from '@pireel/studio-engine/providers';
import { openEditorLifetime } from './editor-lifetime';
import { analyzeMouthAtTimes, faceTasks, readingFromMesh, segmentPersonMask } from './geometry';

function mesh(points: Record<number, [number, number]>) {
  return (index: number) => (points[index] ? { x: points[index]![0], y: points[index]![1] } : undefined);
}

describe('a face reading from MediaPipe mesh', () => {
  it('measures the lips against the mouth and the face, and the turn from the nose to the cheeks', () => {
    const reading = readingFromMesh(mesh({ 13: [0.5, 0.6], 14: [0.5, 0.64], 78: [0.4, 0.62], 308: [0.6, 0.62], 10: [0.5, 0.2], 152: [0.5, 0.9], 1: [0.55, 0.45], 234: [0.25, 0.45], 454: [0.75, 0.45] }), 0.2);
    expect(reading.lipApertureRatio).toBeCloseTo(0.2, 6);
    expect(reading.lipGapToFaceHeight).toBeCloseTo(0.04 / 0.7, 6);
    expect(reading.jawOpen).toBe(0.2);
    expect(reading.yaw).toBeCloseTo((0.3 - 0.2) / 0.5, 6);
  });

  it('says nothing it cannot measure', () => {
    expect(readingFromMesh(mesh({}), null)).toEqual({ lipApertureRatio: null, lipGapToFaceHeight: null, jawOpen: null, yaw: null });
  });
});

describe("faces read by the host's models", () => {
  afterEach(() => setStudioProviders(unavailableProviders()));
  const canvas = (width: number, height: number) => ({ data: new Uint8ClampedArray(width * height * 4), width, height });

  it('gives boxes in whole pixels, readings by name, and the person mask at the image size', async () => {
    const asked: string[] = [];
    setStudioProviders({
      ...unavailableProviders(),
      faceModels: {
        detect: async (rgba, width, height, detector, minScore, minSuppression) => {
          asked.push(`${detector} ${minScore} ${minSuppression} ${rgba.length === width * height * 4}`);
          return [{ rel: { x: 0.1004, y: 0.2, w: 0.25, h: 0.5 }, score: 0.9 }];
        },
        mesh: async () => {
          const landmarks = new Float32Array(478 * 3);
          const put = (i: number, x: number, y: number) => { landmarks[i * 3] = x; landmarks[i * 3 + 1] = y; };
          put(13, 0.5, 0.6); put(14, 0.5, 0.64); put(78, 0.4, 0.62); put(308, 0.6, 0.62);
          const blendshapes = new Float32Array(52);
          blendshapes[25] = 0.33;
          return { landmarks, blendshapes };
        },
        segment: async () => Float32Array.from({ length: 256 * 256 }, (_, i) => (i % 256 < 128 ? 1 : 0)),
      },
    });
    const tasks = await faceTasks();
    expect(await tasks.editorial!(canvas(720, 406))).toEqual([{ originX: 72, originY: 81, width: 180, height: 203, score: 0.9 }]);
    await tasks.geometry!(canvas(256, 144));
    expect(asked).toEqual(['full 0.35 0.25 true', 'short 0.5 0.3 true']);
    const reading = (await tasks.read!(canvas(256, 256)))!;
    expect(reading.jawOpen).toBeCloseTo(0.33, 6);
    expect(reading.lipApertureRatio).toBeCloseTo(0.2, 5);
    const at = await tasks.segment!(canvas(512, 288));
    expect([at(10, 100), at(500, 100)]).toEqual([1, 0]);
  });
});

describe('faces without the host', () => {
  afterEach(() => setStudioProviders(unavailableProviders()));
  const canvas = { data: new Uint8ClampedArray(64 * 36 * 4), width: 64, height: 36 };

  it('are not read at all when the host has no face models', async () => {
    const tasks = await faceTasks();
    expect([tasks.editorial, tasks.geometry, tasks.read, tasks.segment]).toEqual([null, null, null, null]);
  });

  it('fail with the host when its models fail, and the page reads nothing in their place', async () => {
    setStudioProviders({
      ...unavailableProviders(),
      faceModels: { detect: async () => { throw new Error('model process ended'); }, mesh: async () => null, segment: async () => null },
    });
    const tasks = await faceTasks();
    await expect(tasks.geometry!(canvas)).rejects.toThrow('model process ended');
    await expect(tasks.segment!(canvas)).rejects.toThrow('no segmenter');
    expect(await tasks.read!(canvas)).toBeNull();
  });

  it('give no person mask when the host has no person matte or its matte fails', async () => {
    let closed = 0;
    const frame = () => ({ close: () => { closed += 1; } }) as unknown as ImageBitmap;
    expect(await segmentPersonMask(frame())).toBeNull();
    setStudioProviders({ ...unavailableProviders(), personMatte: async () => { throw new Error('matte failed'); } });
    expect(await segmentPersonMask(frame())).toBeNull();
    expect(closed).toBe(2);
  });
});

describe('scans of a file the host has on disk', () => {
  afterEach(() => setStudioProviders(unavailableProviders()));

  it('come whole from the host, asked by the file\'s content identity', async () => {
    const { analyzeMouthAtTimes } = await import('./geometry');
    const asked: unknown[] = [];
    const observation = { timeSec: 1, faceDetected: true, mouthReadable: true, jawOpenScore: 0.1, lipApertureRatio: 0.05, visiblyOpen: false, prominentFaceCount: 1, backgroundFaceCount: 0 };
    setStudioProviders({
      ...unavailableProviders(),
      frameScans: {
        mouths: async (sig, times) => { asked.push([sig, [...times]]); return [observation]; },
        people: async () => null,
        geometry: async () => null,
      },
    });
    const file = new File([new Uint8Array(1000).fill(7)], 'take.mp4', { type: 'video/mp4' });
    expect(await analyzeMouthAtTimes(file, [1.0004, 0.5, 0.5])).toEqual([observation]);
    expect(asked).toHaveLength(1);
    expect((asked[0] as [string, number[]])[0]).toMatch(/^pireel2:[a-f0-9]{32}:1000$/);
    expect((asked[0] as [string, number[]])[1]).toEqual([0.5, 1]);
  });
});

describe("a video's faces scanned by the host", () => {
  afterEach(() => setStudioProviders(unavailableProviders()));
  const file = new File([new Uint8Array(800).fill(7)], 'talk.webm');
  const observed = { timeSec: 1, faceDetected: true, mouthReadable: true, jawOpenScore: 0.2, lipApertureRatio: 0.1, visiblyOpen: true, prominentFaceCount: 1, backgroundFaceCount: 0 };

  it('takes what the host read, and scans in the page when the host read nothing', async () => {
    let pageScans = 0;
    const withHost = (mouths: () => Promise<typeof observed[] | null>) => setStudioProviders({
      ...unavailableProviders(),
      frameScans: { mouths, people: async () => null, geometry: async () => null },
      get faceModels() { pageScans += 1; return undefined; },
    });
    withHost(async () => [observed]);
    expect(await analyzeMouthAtTimes(file, [1])).toEqual([observed]);
    expect(pageScans).toBe(0);
    withHost(async () => []);
    await analyzeMouthAtTimes(file, [1]).catch(() => undefined);
    expect(pageScans).toBe(1);
  });
});

describe("a host scan the editor no longer waits for", () => {
  afterEach(() => setStudioProviders(unavailableProviders()));

  it('is let go when the editor moves on, and the page does not scan the video in its place', async () => {
    let pageScans = 0;
    const leave = (signal?: AbortSignal) => new Promise<never>((_resolve, reject) => { signal?.addEventListener('abort', () => reject(signal.reason), { once: true }); });
    setStudioProviders({
      ...unavailableProviders(),
      frameScans: { mouths: (_sig, _times, signal) => leave(signal), people: (_sig, _times, signal) => leave(signal), geometry: (_sig, _d, signal) => leave(signal) },
      get faceModels() { pageScans += 1; return undefined; },
    });
    const close = openEditorLifetime();
    const scan = analyzeMouthAtTimes(new File([new Uint8Array(900).fill(3)], 'take.mp4'), [1]);
    await new Promise((resolve) => setTimeout(resolve, 10));
    close();
    await expect(scan).rejects.toThrow(/abort/i);
    expect(pageScans).toBe(0);
  });
});
