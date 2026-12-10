import { describe, expect, it } from 'vitest';
import {
  moveMediaCanvasBox,
  resolveBufferedMediaSelection,
  resizeMediaCanvasBox,
  scaleMediaCanvasBox,
  canvasBoxPictureRegion,
  canvasBoxPlacement,
  pictureCanvasGeometry,
  pictureRegionCanvasBox,
  pictureWindowBox,
} from './media-box';

describe('media canvas box', () => {
  it('keeps the displayed selection on the active preview generation until the canvas buffer swaps', () => {
    const landscapeSelection = { clipId: 'shot-1', box: { x: 0, y: 0, w: 1, h: 1 } };
    const portraitSelection = { clipId: 'shot-1', box: { x: 0, y: 0.3418, w: 1, h: 0.3164 } };

    expect(resolveBufferedMediaSelection({
      live: portraitSelection,
      displayed: landscapeSelection,
      activeCanvas: { width: 1920, height: 1080 },
      liveCanvas: { width: 1080, height: 1920 },
    })).toEqual({ selection: landscapeSelection, settled: false });

    expect(resolveBufferedMediaSelection({
      live: portraitSelection,
      displayed: landscapeSelection,
      activeCanvas: { width: 1080, height: 1920 },
      liveCanvas: { width: 1080, height: 1920 },
    })).toEqual({ selection: portraitSelection, settled: true });
  });

  it('does not show a stale selection for a different clip while the preview buffer is pending', () => {
    expect(resolveBufferedMediaSelection({
      live: { clipId: 'shot-2' },
      displayed: { clipId: 'shot-1' },
      activeCanvas: { width: 1920, height: 1080 },
      liveCanvas: { width: 1080, height: 1920 },
    })).toEqual({ selection: null, settled: false });
  });

  it('selects the box itself, whatever the crop', () => {
    const geometry = pictureCanvasGeometry(1920, 1080, { width: 1080, height: 1920 }, { box: { x: 0.1, y: 0.2, w: 0.6, h: 0.3 }, crop: { x: 0.2, y: 0, w: 0.5, h: 1 } });
    expect(pictureWindowBox(geometry)).toEqual({ x: 0.1, y: 0.2, w: 0.6, h: 0.3 });
  });

  it('keeps a box inside the canvas as it is', () => {
    const geometry = pictureCanvasGeometry(1000, 1000, { width: 1000, height: 1000 }, {});
    expect(canvasBoxPlacement(geometry, {}, { x: 0.2, y: 0.2, w: 0.5, h: 0.5 })).toEqual({ box: { x: 0.2, y: 0.2, w: 0.5, h: 0.5 } });
  });

  it('turns a box dragged past the edge into the part left on the canvas, picture unmoved', () => {
    const geometry = pictureCanvasGeometry(1000, 1000, { width: 1000, height: 1000 }, {});
    const placed = canvasBoxPlacement(geometry, {}, { x: -0.1, y: 0.5, w: 0.4, h: 0.6 });
    expect(placed.box).toEqual({ x: 0, y: 0.5, w: 0.3, h: 0.5 });
    expect(placed.crop!.x).toBeCloseTo(1 / 3, 4);
    expect(placed.crop!.w).toBeCloseTo(0.5, 4);
    expect(placed.crop!.h).toBeCloseTo(5 / 6, 4);
    const before = pictureCanvasGeometry(1000, 1000, { width: 1000, height: 1000 }, { box: { x: -0.1, y: 0.5, w: 0.4, h: 0.6 } });
    const after = pictureCanvasGeometry(1000, 1000, { width: 1000, height: 1000 }, placed);
    const point = { x: 0.6, y: 0.7, w: 0.1, h: 0.1 };
    const was = pictureRegionCanvasBox(before, point);
    const now = pictureRegionCanvasBox(after, point);
    for (const key of ['x', 'y', 'w', 'h'] as const) expect(now[key]).toBeCloseTo(was[key], 4);
  });

  it('allows off-canvas movement without changing size', () => {
    expect(moveMediaCanvasBox({ x: 0.2, y: 0.3, w: 0.4, h: 0.4 }, 0.1, -0.5)).toEqual({
      x: 0.3, y: -0.2, w: 0.4, h: 0.4,
    });
  });

  it('snaps edges and centers while moving', () => {
    expect(moveMediaCanvasBox({ x: 0.2, y: 0.2, w: 0.4, h: 0.4 }, 0.095, 0.095, 0.01, 0.01)).toEqual({
      x: 0.3, y: 0.3, w: 0.4, h: 0.4,
    });
  });

  it('scales proportionally from a corner and keeps the opposite corner fixed', () => {
    expect(scaleMediaCanvasBox({ x: 0.2, y: 0.2, w: 0.4, h: 0.4 }, -0.1, -0.1, -1, -1)).toEqual({
      x: 0.1, y: 0.1, w: 0.5, h: 0.5,
    });
  });

  it('allows proportional enlargement beyond the canvas bounds', () => {
    expect(scaleMediaCanvasBox({ x: 0.2, y: 0.2, w: 0.4, h: 0.4 }, 1, 1, 1, 1)).toEqual({
      x: 0.2, y: 0.2, w: 1.4, h: 1.4,
    });
  });

  it('scales continuously when the pointer moves diagonally against the box', () => {
    const box = { x: 0.2, y: 0.3, w: 0.5, h: 0.3 };
    let previous = scaleMediaCanvasBox(box, 0, -0.03, 1, 1, 0.06, 0.06, 9 / 16).w;
    for (let step = 1; step <= 60; step += 1) {
      const next = scaleMediaCanvasBox(box, step * 0.002, -0.03, 1, 1, 0.06, 0.06, 9 / 16);
      expect(Math.abs(next.w - previous)).toBeLessThan(0.01);
      expect(next.w / next.h).toBeCloseTo(box.w / box.h, 2);
      previous = next.w;
    }
  });

  it('resizes each side independently while anchoring the opposite edge', () => {
    expect(resizeMediaCanvasBox({ x: 0.2, y: 0.3, w: 0.4, h: 0.2 }, -0.1, 'l')).toEqual({
      x: 0.1, y: 0.3, w: 0.5, h: 0.2,
    });
    expect(resizeMediaCanvasBox({ x: 0.2, y: 0.3, w: 0.4, h: 0.2 }, 0.1, 'b')).toEqual({
      x: 0.2, y: 0.3, w: 0.4, h: 0.3,
    });
  });
});

describe('a part of a clip\'s picture on the canvas', () => {
  it('maps a region of a covered picture through its box, and back', () => {
    const geometry = pictureCanvasGeometry(1920, 1080, { width: 1080, height: 1920 }, {});
    const box = pictureRegionCanvasBox(geometry, { x: 0.5, y: 0, w: 0.5, h: 1 });
    expect(box.y).toBeCloseTo(0);
    expect(box.h).toBeCloseTo(1);
    expect(box.x).toBeCloseTo(0.5);
    expect(box.w).toBeGreaterThan(1);
    const back = canvasBoxPictureRegion(geometry, box);
    for (const [key, value] of [['x', 0.5], ['y', 0], ['w', 0.5], ['h', 1]] as const) expect(back[key]).toBeCloseTo(value);
  });

  it('follows the clip\'s box and crop', () => {
    const geometry = pictureCanvasGeometry(1000, 1000, { width: 1000, height: 1000 }, { box: { x: 0.1, y: 0.2, w: 0.5, h: 0.5 }, crop: { x: 0.375, y: 0.375, w: 0.25, h: 0.25 } });
    const region = { x: 0.375, y: 0.375, w: 0.25, h: 0.25 };
    expect(pictureRegionCanvasBox(geometry, region)).toEqual({ x: 0.1, y: 0.2, w: 0.5, h: 0.5 });
    const back = canvasBoxPictureRegion(geometry, { x: 0.1, y: 0.2, w: 0.5, h: 0.5 });
    for (const key of ['x', 'y', 'w', 'h'] as const) expect(back[key]).toBeCloseTo(region[key]);
  });

  it('uses the canvas shape when the source size is unknown', () => {
    const geometry = pictureCanvasGeometry(undefined, undefined, { width: 1080, height: 1920 }, {});
    expect(pictureRegionCanvasBox(geometry, { x: 0, y: 0, w: 1, h: 1 })).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });
});
