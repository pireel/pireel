import { describe, expect, it } from 'vitest';
import type { SupplementalVisualMediaClip } from '@pireel/studio-engine/composition';
import { activeVisualMedia, drawSupplementalVisualMedia } from './export-visual-media';

const visual = (
  clipId: string,
  kind: 'image' | 'video',
  startSec: number,
  endSec: number,
): SupplementalVisualMediaClip => ({
  clipId,
  trackId: `track-${clipId}`,
  stackOrder: 1,
  kind,
  source: `${clipId}.media`,
  startSec,
  endSec,
  sourceInSec: 0,
  sourceOutSec: endSec - startSec,
  muted: false,
});

describe('export visual media compositor', () => {
  it('uses half-open timeline windows', () => {
    const clips = [visual('a', 'image', 1, 2)];
    expect(activeVisualMedia(clips, 0.999).map((clip) => clip.clipId)).toEqual([]);
    expect(activeVisualMedia(clips, 1).map((clip) => clip.clipId)).toEqual(['a']);
    expect(activeVisualMedia(clips, 2).map((clip) => clip.clipId)).toEqual([]);
  });

  it('draws image and video layers in plan order, a missing crop covering the box', () => {
    const calls: unknown[][] = [];
    const ctx = {
      globalAlpha: 1,
      save: () => calls.push(['save']),
      restore: () => calls.push(['restore']),
      beginPath: () => calls.push(['begin']),
      rect: (...args: unknown[]) => calls.push(['rect', ...args]),
      clip: () => calls.push(['clip']),
      setTransform: (...args: unknown[]) => calls.push(['transform', ...args]),
      drawImage: (...args: unknown[]) => calls.push(['image', ...args.slice(1)]),
    } as unknown as CanvasRenderingContext2D;
    const image = { width: 200, height: 100 } as ImageBitmap;
    const videoSample = {
      draw: (_ctx: unknown, ...args: unknown[]) => calls.push(['video', ...args]),
    };

    drawSupplementalVisualMedia({
      ctx,
      visuals: [visual('still', 'image', 0, 3), visual('motion', 'video', 0, 3)],
      timelineTime: 1,
      imageBitmaps: new Map([['still', image]]),
      videoSamples: new Map([['motion', {
        sourceWidth: 100,
        sourceHeight: 200,
        sample: videoSample as never,
      }]]),
      targetWidth: 100,
      targetHeight: 100,
      scaleX: 2,
      scaleY: 2,
    });

    expect(calls.filter((call) => call[0] === 'image' || call[0] === 'video')).toEqual([
      ['image', -50, 0, 200, 100],
      ['video', 0, -50, 100, 200],
    ]);
  });

  it('interpolates visual box/opacity keyframes and clips drawing to the resolved region', () => {
    const calls: unknown[][] = [];
    const ctx = {
      globalAlpha: 1,
      save: () => calls.push(['save']), restore: () => calls.push(['restore']),
      beginPath: () => calls.push(['begin']), rect: (...args: unknown[]) => calls.push(['rect', ...args]), clip: () => calls.push(['clip']),
      setTransform: (...args: unknown[]) => calls.push(['transform', ...args]),
      drawImage: (...args: unknown[]) => calls.push(['image', ...args.slice(1)]),
    } as unknown as CanvasRenderingContext2D;
    const moving = {
      ...visual('moving', 'image', 10, 14),
      box: { x: 0, y: 0, w: 0.5, h: 1 },
      opacity: 0.4,
      keyframes: {
        placement: [{ atSec: 0, box: { x: 0, y: 0, w: 0.5, h: 1 }, ease: 'linear' as const }, { atSec: 2, box: { x: 0.5, y: 0, w: 0.5, h: 1 } }],
        opacity: [{ atSec: 2, value: 1 }],
      },
    };
    drawSupplementalVisualMedia({
      ctx, visuals: [moving], timelineTime: 11,
      imageBitmaps: new Map([['moving', { width: 100, height: 100 } as ImageBitmap]]), videoSamples: new Map(),
      targetWidth: 200, targetHeight: 100, scaleX: 1, scaleY: 1,
    });
    expect(calls).toContainEqual(['rect', 50, 0, 100, 100]);
    expect(calls).toContainEqual(['image', 50, 0, 100, 100]);
    expect((ctx as unknown as { globalAlpha: number }).globalAlpha).toBeCloseTo(0.7);
  });

  it('draws the crop into the box, clipped with the corner radius', () => {
    const calls: unknown[][] = [];
    const ctx = {
      globalAlpha: 1,
      save: () => calls.push(['save']), restore: () => calls.push(['restore']),
      beginPath: () => calls.push(['begin']), clip: () => calls.push(['clip']),
      rect: (...args: unknown[]) => calls.push(['rect', ...args]),
      roundRect: (...args: unknown[]) => calls.push(['roundRect', ...args]),
      setTransform: (...args: unknown[]) => calls.push(['setTransform', ...args]),
      drawImage: (...args: unknown[]) => calls.push(['image', ...args.slice(1)]),
    } as unknown as CanvasRenderingContext2D;
    const framed = {
      ...visual('framed', 'image', 0, 3),
      box: { x: 0.1, y: 0.2, w: 0.5, h: 0.25 },
      crop: { x: 0, y: 0.25, w: 1, h: 0.5 },
      radius: 0.1,
    };
    drawSupplementalVisualMedia({
      ctx, visuals: [framed], timelineTime: 1,
      imageBitmaps: new Map([['framed', { width: 100, height: 100 } as ImageBitmap]]),
      videoSamples: new Map(), targetWidth: 100, targetHeight: 100, scaleX: 1, scaleY: 1,
    });
    expect(calls).toContainEqual(['roundRect', 10, 20, 50, 25, 10]);
    expect(calls).toContainEqual(['image', 10, 7.5, 50, 50]);
  });
});
