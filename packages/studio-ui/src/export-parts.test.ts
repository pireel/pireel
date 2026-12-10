import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Composition, SupplementalVisualMediaClip } from '@pireel/studio-engine/composition';
import type { NativeExportJob, NativeExportParts } from '@pireel/studio-engine/providers';

const sound = vi.hoisted(() => ({ run: vi.fn<(opts: { onStage?: (stage: string, fraction: number) => void }) => Promise<void>>() }));
vi.mock('./client-export', async (original) => ({
  ...(await original<typeof import('./client-export')>()),
  clientExportSoundNative: (opts: { onStage?: (stage: string, fraction: number) => void }) => sound.run(opts),
}));

const { exportInParts, exportPartChunkCount, exportPartRanges, exportTimelineLoad } = await import('./export-parts');
const { ExportCanceled } = await import('./client-export');

describe('exportPartRanges', () => {
  const fps = 30;
  const covers = (ranges: { startFrame: number; endFrame: number }[], total: number) => {
    expect(ranges[0]!.startFrame).toBe(0);
    expect(ranges.at(-1)!.endFrame).toBe(total);
    for (let i = 1; i < ranges.length; i++) expect(ranges[i]!.startFrame).toBe(ranges[i - 1]!.endFrame);
  };

  it('splits at the hard cut nearest each even share', () => {
    const total = 3600 * fps / 10;
    const ranges = exportPartRanges({ total, fps, parts: 3, cuts: [10, 118.2, 125, 241, 300], windows: [] });
    covers(ranges, total);
    expect(ranges.map((range) => range.startFrame)).toEqual([0, Math.round(118.2 * fps), 241 * fps]);
  });

  it('never splits a transition, falling back to the nearest frame outside it', () => {
    const total = 120 * fps;
    const ranges = exportPartRanges({ total, fps, parts: 2, cuts: [60.2], windows: [{ start: 59.5, end: 61 }] });
    covers(ranges, total);
    const seam = ranges[1]!.startFrame;
    expect(seam <= Math.floor(59.5 * fps) || seam > Math.ceil(61 * fps)).toBe(true);
    expect(Math.abs(seam - 60 * fps)).toBeLessThanOrEqual(31);
  });

  it('splits at an even share when no cut is near, and keeps one range for a single worker or a short timeline', () => {
    const total = 90 * fps;
    covers(exportPartRanges({ total, fps, parts: 2, cuts: [2], windows: [] }), total);
    expect(exportPartRanges({ total, fps, parts: 2, cuts: [2], windows: [] })[1]!.startFrame).toBe(45 * fps);
    expect(exportPartRanges({ total, fps, parts: 1, cuts: [], windows: [] })).toEqual([{ startFrame: 0, endFrame: total }]);
    expect(exportPartRanges({ total: 40, fps, parts: 4, cuts: [], windows: [] })).toEqual([{ startFrame: 0, endFrame: 40 }]);
  });

  it('drops a seam it cannot place rather than make an empty part', () => {
    const total = 4 * fps;
    const ranges = exportPartRanges({ total, fps, parts: 4, cuts: [], windows: [{ start: 0.5, end: 3.5 }] });
    covers(ranges, total);
    for (const range of ranges) expect(range.endFrame - range.startFrame).toBeGreaterThanOrEqual(fps);
  });

  it('keeps 72,000-frame 3-worker and 4-worker splits balanced within 5% even when cuts sit near transitions', () => {
    const total = 72_000;
    const cuts = Array.from({ length: 23 }, (_, index) => (index + 1) * 100);
    const windows = Array.from({ length: 11 }, (_, index) => {
      const cut = (index + 1) * 200;
      return { start: cut - 0.3, end: cut + 0.3 };
    });
    for (const parts of [3, 4]) {
      const ranges = exportPartRanges({ total, fps, parts, cuts, windows });
      expect(ranges).toHaveLength(parts);
      covers(ranges, total);
      const share = total / parts;
      for (const range of ranges) {
        expect(Math.abs((range.endFrame - range.startFrame) - share)).toBeLessThanOrEqual(share * 0.05);
      }
      for (let i = 1; i < ranges.length; i += 1) {
        const seam = ranges[i]!.startFrame;
        for (const window of windows) {
          expect(seam <= Math.floor(window.start * fps) || seam > Math.ceil(window.end * fps)).toBe(true);
        }
      }
    }
  });

  it('rejects opposite-skew cuts that would shrink an inner part beyond 5% of an even share', () => {
    const total = 72_000;
    const shareSec = 600;
    const ranges = exportPartRanges({
      total,
      fps,
      parts: 4,
      cuts: [shareSec + 24, shareSec * 2 - 24, shareSec * 3],
      windows: [],
    });
    expect(ranges).toHaveLength(4);
    covers(ranges, total);
    const share = total / 4;
    for (const range of ranges) {
      expect(Math.abs((range.endFrame - range.startFrame) - share)).toBeLessThanOrEqual(share * 0.05);
    }
  });
});

function job(parts: Partial<NativeExportParts> & { start: NativeExportParts['start'] }) {
  const calls: string[] = [];
  const value = {
    path: '/out.mp4',
    audio: vi.fn(),
    frame: vi.fn(),
    finish: vi.fn(async () => { calls.push('finish'); return { path: '/out.mp4', size: 1 }; }),
    abort: vi.fn(async () => { calls.push('abort'); }),
    parts: { done: async () => { calls.push('done'); }, ...parts },
  } satisfies NativeExportJob & { parts: NativeExportParts };
  return { value, calls };
}

const request = { projectId: 'p', document: {} as never, render: { res: 1080, fps: 30, format: 'h264' as const }, parts: [{ startFrame: 0, endFrame: 10 }, { startFrame: 10, endFrame: 20 }] };

describe('exportInParts', () => {
  beforeEach(() => {
    sound.run.mockReset();
  });

  it('mixes the sound while the parts are drawn, then joins them', async () => {
    const stages: string[] = [];
    sound.run.mockImplementation(async (opts) => { opts.onStage?.('preparing', 0); opts.onStage?.('sound', 1); });
    const { value, calls } = job({ start: async (_request, onProgress) => { calls.push('start'); onProgress(5, 20); return true; } });
    const progress: number[] = [];
    const done = await exportInParts({ job: value, request, sound: {} as never, onProgress: (d) => progress.push(d), onStage: (stage) => stages.push(stage), shouldCancel: () => false });
    expect(done).toEqual({ path: '/out.mp4', size: 1 });
    expect(calls).toEqual(['start', 'done', 'finish']);
    expect(stages).toEqual(['sound', 'picture']);
    expect(progress).toEqual([5]);
  });

  it('hands the export back to the page when the parts could not begin', async () => {
    const { value, calls } = job({ start: async () => false });
    expect(await exportInParts({ job: value, request, sound: {} as never, onProgress: () => {}, onStage: () => {}, shouldCancel: () => false })).toBe('fallback');
    expect(sound.run).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('hands the export back when the app refuses to draw it in parts', async () => {
    const { value } = job({ start: async () => { throw new Error('invalid payload'); } });
    expect(await exportInParts({ job: value, request, sound: {} as never, onProgress: () => {}, onStage: () => {}, shouldCancel: () => false })).toBe('fallback');
  });

  it('fails with the part\'s own error, not the one the stopped export gives the sound', async () => {
    let fail!: (error: Error) => void;
    const { value } = job({ start: async () => true, done: () => new Promise((_resolve, reject) => { fail = reject; }) });
    sound.run.mockImplementation(async () => {
      fail(new Error('a part failed: the overlay did not load'));
      await new Promise((resolve) => setTimeout(resolve, 0));
      throw new Error('unknown export');
    });
    await expect(exportInParts({ job: value, request, sound: {} as never, onProgress: () => {}, onStage: () => {}, shouldCancel: () => false })).rejects.toThrow('the overlay did not load');
    expect(value.finish).not.toHaveBeenCalled();
  });

  it('fails when a part fails after the sound', async () => {
    const { value } = job({ start: async () => true, done: async () => { throw new Error('an export window closed: crashed'); } });
    sound.run.mockResolvedValue();
    await expect(exportInParts({ job: value, request, sound: {} as never, onProgress: () => {}, onStage: () => {}, shouldCancel: () => false })).rejects.toThrow('crashed');
    expect(value.finish).not.toHaveBeenCalled();
  });

  it('stops every part when the creator cancels', async () => {
    let canceled = false;
    let stop!: (error: Error) => void;
    const { value } = job({ start: async () => true, done: () => new Promise((_resolve, reject) => { stop = reject; }) });
    value.abort.mockImplementation(async () => { stop(new Error('the export was stopped')); });
    sound.run.mockImplementation(async () => { canceled = true; });
    await expect(exportInParts({ job: value, request, sound: {} as never, onProgress: () => {}, onStage: () => {}, shouldCancel: () => canceled })).rejects.toBeInstanceOf(ExportCanceled);
    expect(value.abort).toHaveBeenCalled();
    expect(value.finish).not.toHaveBeenCalled();
  });
});

describe('exportTimelineLoad', () => {
  const baseComp = (overrides: Record<string, unknown> = {}): Composition => ({
    width: 1920,
    height: 1080,
    theme: 'general',
    video: null,
    shots: [{ id: 's1', srcStart: 0, srcEnd: 2400 }],
    blocks: [],
    ...overrides,
  }) as unknown as Composition;

  it('classifies plain cuts, LUT/effects, captions, and sparse MG cards as light and scales output dimensions', () => {
    const comp = baseComp({
      shots: [{ id: 's1', srcStart: 0, srcEnd: 2400, filter: { lut: 'builtin:look-teal-orange', effects: [{ id: 'vignette', strength: 0.3 }] } }],
      blocks: [
        { id: 'c1', templateId: 'caption', startSec: 0, durationSec: 2000, slots: {} },
        { id: 'mg1', templateId: 'kit:lowerThird', startSec: 10, durationSec: 5, slots: {} },
        { id: 'code1', templateId: 'kit:code', startSec: 200, durationSec: 15, slots: { props: { variant: 'typing' } } },
      ],
    });
    expect(exportTimelineLoad(comp, { render: { res: 1080, fps: 30 }, timelineDurationSec: 2400 })).toEqual({
      width: 1920,
      height: 1080,
      fps: 30,
      durationSec: 2400,
      heavy: false,
    });
    expect(exportTimelineLoad(comp, { render: { res: 2160, fps: 60 }, timelineDurationSec: 2400 })).toEqual({
      width: 3840,
      height: 2160,
      fps: 60,
      durationSec: 2400,
      heavy: false,
    });
  });

  it('marks person cutout, object matte, portrait blur, typing code, and dense MG timelines as heavy', () => {
    const cutoutVisual = [{ clipId: 'v1', kind: 'video', personMatte: true }] as unknown as SupplementalVisualMediaClip[];
    expect(exportTimelineLoad(baseComp(), { render: { res: 1080, fps: 30 }, visualMediaClips: cutoutVisual, timelineDurationSec: 60 }).heavy).toBe(true);

    const objectMatteComp = baseComp({
      shots: [{ id: 's1', srcStart: 0, srcEnd: 60, objectMatte: { assetId: 'm1' } }],
    });
    expect(exportTimelineLoad(objectMatteComp, { render: { res: 1080, fps: 30 }, timelineDurationSec: 60 }).heavy).toBe(true);

    const portraitComp = baseComp({
      shots: [{ id: 's1', srcStart: 0, srcEnd: 60, filter: { portrait: { blur: 0.6 } } }],
    });
    expect(exportTimelineLoad(portraitComp, { render: { res: 1080, fps: 30 }, timelineDurationSec: 60 }).heavy).toBe(true);

    const heteroCodeComp = baseComp({
      blocks: [
        { id: 'code1', templateId: 'kit:code', startSec: 0, durationSec: 45, slots: { props: { variant: 'typing' } } },
      ],
    });
    expect(exportTimelineLoad(heteroCodeComp, { render: { res: 1080, fps: 30 }, timelineDurationSec: 100 }).heavy).toBe(true);

    const denseMgComp = baseComp({
      blocks: [
        { id: 'mg1', templateId: 'kit:lowerThird', startSec: 0, durationSec: 40, slots: {} },
      ],
    });
    expect(exportTimelineLoad(denseMgComp, { render: { res: 1080, fps: 30 }, timelineDurationSec: 100 }).heavy).toBe(true);
  });
});

describe('exportPartChunkCount', () => {
  it('keeps short light timelines at one chunk per worker and creates balanced micro-chunks for long or heavy timelines', () => {
    expect(exportPartChunkCount({ workers: 1, durationSec: 2400, heavy: false })).toBe(1);
    expect(exportPartChunkCount({ workers: 2, durationSec: 70.6, heavy: false })).toBe(2);
    expect(exportPartChunkCount({ workers: 3, durationSec: 2400, heavy: false })).toBe(14);
    expect(exportPartChunkCount({ workers: 4, durationSec: 100, heavy: true })).toBe(6);
    expect(exportPartChunkCount({ workers: 4, durationSec: 120, heavy: true })).toBe(8);
    expect(exportPartChunkCount({ workers: 4, durationSec: 36000, heavy: true })).toBe(32);
  });

  it('produces contiguous, balanced, transition-safe micro-chunks for a 40-minute timeline', () => {
    const total = 72_000;
    const fps = 30;
    const chunks = exportPartChunkCount({ workers: 3, durationSec: 2400, heavy: false });
    const cuts = Array.from({ length: 23 }, (_, index) => (index + 1) * 100);
    const windows = Array.from({ length: 11 }, (_, index) => {
      const cut = (index + 1) * 200;
      return { start: cut - 0.3, end: cut + 0.3 };
    });
    const ranges = exportPartRanges({ total, fps, parts: chunks, cuts, windows });
    expect(ranges).toHaveLength(chunks);
    expect(ranges[0]!.startFrame).toBe(0);
    expect(ranges.at(-1)!.endFrame).toBe(total);
    const share = total / chunks;
    for (let i = 0; i < ranges.length; i += 1) {
      const range = ranges[i]!;
      const len = range.endFrame - range.startFrame;
      expect(len).toBeGreaterThanOrEqual(15 * fps);
      expect(Math.abs(len - share)).toBeLessThanOrEqual(share * 0.05);
      if (i > 0) {
        expect(range.startFrame).toBe(ranges[i - 1]!.endFrame);
        for (const window of windows) {
          expect(range.startFrame <= Math.floor(window.start * fps) || range.startFrame > Math.ceil(window.end * fps)).toBe(true);
        }
      }
    }
  });
});
