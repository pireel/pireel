import { describe, expect, it } from 'vitest';
import type { Composition } from '@pireel/studio-engine/composition';
import { EMPTY_VIDEO_GROUND, compositionAtMoment, compositionAtMoments, compositionInRange, exportFrameCount, exportFrameSize, exportFrameSpan, exportReaderRuns, exportSourceSpan, paintExportFrameBase, sliceMixRange } from './client-export';

describe('exportReaderRuns', () => {
  it('reads clips that go forward through one recording with one reader, and opens another on a jump back, a far skip or another file', () => {
    const runs = exportReaderRuns([
      { id: 'a', src: 'rec', srcStart: 0, srcEnd: 5 },
      { id: 'b', src: 'rec', srcStart: 5.8, srcEnd: 9 },
      { id: 'c', src: 'broll', srcStart: 2, srcEnd: 4 },
      { id: 'd', src: 'rec', srcStart: 9, srcEnd: 12 },
      { id: 'e', src: 'rec', srcStart: 3, srcEnd: 4 },
      { id: 'f', src: 'rec', srcStart: 4.5, srcEnd: 6 },
      { id: 'g', src: 'rec', srcStart: 40, srcEnd: 41 },
    ]);
    expect(Object.fromEntries(runs)).toEqual({ clip_a: 'clip_a', clip_b: 'clip_a', clip_c: 'clip_c', clip_d: 'clip_a', clip_e: 'clip_e', clip_f: 'clip_e', clip_g: 'clip_g' });
  });
});

type Pixel = string | null;
type FakeLayer = { pixels: Pixel[] };

function fakeFrame(initial: Pixel[]) {
  const pixels = [...initial];
  const calls: string[] = [];
  let fillStyle = '';
  const ctx = {
    get fillStyle() {
      return fillStyle;
    },
    set fillStyle(value: string | CanvasGradient | CanvasPattern) {
      fillStyle = String(value);
    },
    save: () => undefined,
    restore: () => undefined,
    setTransform: (...args: number[]) => calls.push(`transform:${args.join(',')}`),
    clearRect: () => {
      calls.push('clear');
      pixels.fill(null);
    },
    fillRect: () => {
      calls.push(`fill:${fillStyle}`);
      pixels.fill(fillStyle);
    },
    drawImage: (source: FakeLayer) => {
      calls.push('draw');
      source.pixels.forEach((pixel, index) => {
        if (pixel !== null) pixels[index] = pixel;
      });
    },
  } as unknown as CanvasRenderingContext2D;
  return { ctx, pixels, calls };
}

const transparent = (length: number): FakeLayer => ({ pixels: Array<Pixel>(length).fill(null) });

describe('client export frame compositing', () => {
  it('clears the previous native frame and paints a black timeline gap', () => {
    const frame = fakeFrame(['previous-video', 'previous-video']);

    paintExportFrameBase(
      frame.ctx,
      2,
      1,
      transparent(2) as unknown as CanvasImageSource,
      transparent(2) as unknown as CanvasImageSource,
    );

    expect(frame.calls).toEqual([
      'transform:1,0,0,1,0,0',
      'clear',
      `fill:${EMPTY_VIDEO_GROUND}`,
      'draw',
      'draw',
    ]);
    expect(frame.pixels).toEqual([EMPTY_VIDEO_GROUND, EMPTY_VIDEO_GROUND]);
  });

  it('does not leave a dark previous-frame backing around a transparent component card', () => {
    const frame = fakeFrame(['previous-video', 'previous-video']);
    const component = { pixels: ['card', null] } as FakeLayer;

    paintExportFrameBase(
      frame.ctx,
      2,
      1,
      transparent(2) as unknown as CanvasImageSource,
      transparent(2) as unknown as CanvasImageSource,
    );
    frame.ctx.drawImage(component as unknown as CanvasImageSource, 0, 0);

    expect(frame.pixels).toEqual(['card', EMPTY_VIDEO_GROUND]);
    expect(frame.calls.indexOf('clear')).toBeLessThan(frame.calls.lastIndexOf('draw'));
  });

  it('lets the theme background and the blurred talk cover the black ground, leaving the talk to its layer', () => {
    const frame = fakeFrame(['previous-video', 'previous-video']);
    const background = { pixels: ['theme', 'theme'] } as FakeLayer;
    const video = { pixels: [null, 'blurred'] } as FakeLayer;

    paintExportFrameBase(
      frame.ctx,
      2,
      1,
      background as unknown as CanvasImageSource,
      video as unknown as CanvasImageSource,
    );

    expect(frame.pixels).toEqual(['theme', 'blurred']);
    const plain = fakeFrame([null, null]);
    paintExportFrameBase(plain.ctx, 2, 1, background as unknown as CanvasImageSource);
    expect(plain.pixels).toEqual(['theme', 'theme']);
  });
});

describe('compositionAtMoment', () => {
  const block = (id: string, startSec: number, durationSec: number) => ({ id, startSec, durationSec });
  const comp = { width: 1920, height: 1080, theme: 'dark', shots: [{ id: 's1' }], blocks: [block('title', 10, 5), block('caption-1', 0, 4), block('caption-2', 12, 3), block('late', 600, 4)] } as unknown as Composition;

  it('keeps the blocks on screen at that moment, in their order, and everything else of the composition', () => {
    const shown = compositionAtMoment(comp, 12.5);
    expect(shown.blocks.map((entry) => entry.id)).toEqual(['title', 'caption-2']);
    expect(shown.shots).toBe(comp.shots);
    expect(shown.theme).toBe('dark');
    expect(comp.blocks).toHaveLength(4);
  });

  it('keeps a block whose first or last instant is the frame', () => {
    expect(compositionAtMoment(comp, 10).blocks.map((entry) => entry.id)).toContain('title');
    expect(compositionAtMoment(comp, 15).blocks.map((entry) => entry.id)).toContain('title');
    expect(compositionAtMoment(comp, 300).blocks).toEqual([]);
  });

  it('keeps the blocks on screen at any of several moments, each once', () => {
    expect(compositionAtMoments(comp, [2, 12.5, 12.6]).blocks.map((entry) => entry.id)).toEqual(['title', 'caption-1', 'caption-2']);
    expect(compositionAtMoments(comp, []).blocks).toEqual([]);
  });

  it('is the composition itself when every block is on screen', () => {
    const short = { ...comp, blocks: [block('a', 0, 5), block('b', 1, 5)] } as unknown as Composition;
    expect(compositionAtMoment(short, 2)).toBe(short);
  });

  it('keeps blocks overlapping a part range with margin and returns comp unchanged when all overlap', () => {
    expect(compositionInRange(comp, 0, 5).blocks.map((entry) => entry.id)).toEqual(['caption-1']);
    expect(compositionInRange(comp, 9, 14).blocks.map((entry) => entry.id)).toEqual(['title', 'caption-2']);
    expect(compositionInRange(comp, 598, 605).blocks.map((entry) => entry.id)).toEqual(['late']);
    expect(compositionInRange(comp, 0, 610)).toBe(comp);
  });
});

describe('export frame span', () => {
  it('reads a source only around the frames a part of the export draws, at the clip\'s speed', () => {
    const talk = { srcStart: 0, srcEnd: 2640 };
    expect(exportSourceSpan(talk, 0, 2640)).toEqual([0, 2640]);
    expect(exportSourceSpan(talk, 0, 2640, { startSec: 880, endSec: 1760 })).toEqual([879, 1761]);
    expect(exportSourceSpan({ srcStart: 100, srcEnd: 300 }, 50, 150, { startSec: 100, endSec: 200 })).toEqual([198, 300]);
    expect(exportSourceSpan({ srcStart: 10, srcEnd: 20 }, 0, 10, { startSec: 0.5, endSec: 3 })).toEqual([10, 14]);
  });

  it('draws every frame of the timeline without a range, and only the frames of a range with one', () => {
    const total = exportFrameCount(100, 30);
    expect(total).toBe(3000);
    expect(exportFrameSpan(total)).toEqual({ startFrame: 0, endFrame: 3000 });
    expect(exportFrameSpan(total, { startFrame: 1200, endFrame: 2400 })).toEqual({ startFrame: 1200, endFrame: 2400 });
    expect(exportFrameSpan(total, { startFrame: 2900, endFrame: 4000 })).toEqual({ startFrame: 2900, endFrame: 3000 });
    expect(exportFrameSpan(total, { startFrame: -5, endFrame: 10.7 })).toEqual({ startFrame: 0, endFrame: 10 });
    expect(exportFrameSpan(total, { startFrame: 3500, endFrame: 3600 })).toEqual({ startFrame: 3000, endFrame: 3000 });
  });

  it('counts frames as a whole export does, with half a second at least', () => {
    expect(exportFrameCount(0, 30)).toBe(15);
    expect(exportFrameCount(2400.02, 30)).toBe(72001);
    const parts = [{ startFrame: 0, endFrame: 24000 }, { startFrame: 24000, endFrame: 48001 }, { startFrame: 48001, endFrame: 72001 }];
    expect(parts.reduce((sum, part) => sum + (exportFrameSpan(72001, part).endFrame - exportFrameSpan(72001, part).startFrame), 0)).toBe(72001);
  });

  it('sizes the picture as a whole export does', () => {
    expect(exportFrameSize({ width: 1920, height: 1080 }, { res: 1080, fps: 30 })).toEqual({ width: 1920, height: 1080, fps: 30 });
    expect(exportFrameSize({ width: 1080, height: 1920 }, { res: 720, fps: 25 })).toEqual({ width: 720, height: 1280, fps: 25 });
  });
});

describe('sliceMixRange', () => {
  it('trims and shifts timeline audio segments, tones, and decoded clips to start at zero', () => {
    const segs = [
      { id: 'before', timelineStart: 0, timelineEnd: 1, srcStart: 0, srcEnd: 1 },
      {
        id: 'overlap',
        timelineStart: 0.5,
        timelineEnd: 4.5,
        srcStart: 10,
        srcEnd: 18,
        fadeAt: (tLocal: number) => tLocal,
      },
      { id: 'after', timelineStart: 4.5, timelineEnd: 6, srcStart: 0, srcEnd: 1.5 },
    ];
    const tones = [
      { id: 't1', timelineStart: 0.8, timelineEnd: 2.2 },
      { id: 't2', timelineStart: 4.0, timelineEnd: 5.0 },
    ];
    const clips = [
      {
        clip: {
          id: 'bgm',
          src: 'bgm.mp3',
          startSec: 0,
          durationSec: 6,
          inSec: 1,
          outSec: 6,
          fadeInSec: 0.5,
          fadeOutSec: 0.5,
        },
      },
    ];

    const sliced = sliceMixRange(segs, tones, clips, 1.5, 3.5);

    expect(sliced.totalSec).toBeCloseTo(2);
    expect(sliced.segs).toHaveLength(1);
    expect(sliced.segs[0]).toMatchObject({
      id: 'overlap',
      timelineStart: 0,
      timelineEnd: 2,
      srcStart: 12,
      srcEnd: 16,
    });
    expect(sliced.segs[0]!.fadeAt?.(0.25)).toBeCloseTo(1.25);

    expect(sliced.tones).toHaveLength(1);
    expect(sliced.tones[0]!.id).toBe('t1');
    expect(sliced.tones[0]!.timelineStart).toBeCloseTo(0);
    expect(sliced.tones[0]!.timelineEnd).toBeCloseTo(0.7);

    expect(sliced.clips).toHaveLength(1);
    expect(sliced.clips[0]!.clip).toMatchObject({
      id: 'bgm',
      startSec: 0,
      inSec: 2.5,
      outSec: 4.5,
      fadeInSec: 0,
      fadeOutSec: 0,
    });
  });
});
