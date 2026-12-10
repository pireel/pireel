import { describe, expect, it } from 'vitest';
import { cornerPlacement, fullPlacement, halfPlacement, zoomedPlacement } from '@pireel/studio-engine/placement';
import { choiceForLayout, framingChoice, framingPlacement } from './shot-treatment-panel';

const source = { width: 1920, height: 1080 };
const canvas = { width: 1080, height: 1920 };

describe('shot framing choices', () => {
  it('shows each preset as its choice, with its size and position', () => {
    expect(framingChoice(fullPlacement(), source, canvas)).toEqual({ layout: 'none' });
    expect(framingChoice(zoomedPlacement(source, canvas, { scale: 1.5 }), source, canvas)).toMatchObject({ layout: 'zoom', size: 1.5 });
    expect(framingChoice(cornerPlacement(source, canvas, { position: 'top-left', width: 0.4, radius: 0.03 }), source, canvas))
      .toEqual({ layout: 'presenter-corner', position: 'top-left', size: 0.4 });
    for (const side of ['top', 'bottom'] as const) {
      expect(framingChoice(halfPlacement(source, canvas, { side, size: 0.6 }), source, canvas)).toMatchObject({ layout: 'split-top-bottom', position: side, size: 0.6 });
    }
    for (const side of ['left', 'right'] as const) {
      expect(framingChoice(halfPlacement(source, canvas, { side, size: 0.4 }), source, canvas)).toMatchObject({ layout: 'split-left-right', position: side, size: 0.4 });
    }
  });

  it('shows no choice for a placement no preset makes', () => {
    expect(framingChoice({ box: { x: 0.1, y: 0.2, w: 0.3, h: 0.5 }, crop: { x: 0, y: 0, w: 0.2, h: 0.9 } }, source, canvas)).toBeNull();
  });

  it('starts each layout at its default position and keeps the current one when reselected', () => {
    expect(choiceForLayout('none', { layout: 'presenter-corner', position: 'top-left' })).toEqual({ layout: 'none' });
    expect(choiceForLayout('zoom', null)).toEqual({ layout: 'zoom' });
    expect(choiceForLayout('split-top-bottom', null)).toEqual({ layout: 'split-top-bottom', position: 'bottom' });
    expect(choiceForLayout('split-left-right', null)).toEqual({ layout: 'split-left-right', position: 'right' });
    expect(choiceForLayout('presenter-corner', { layout: 'zoom', size: 2 })).toEqual({ layout: 'presenter-corner', position: 'bottom-right' });
    const corner = { layout: 'presenter-corner' as const, position: 'top-right' as const, size: 0.3 };
    expect(choiceForLayout('presenter-corner', corner)).toBe(corner);
  });

  it('re-runs the preset when a slider moves', () => {
    expect(framingPlacement({ layout: 'presenter-corner', position: 'bottom-left', size: 0.5 }, source, canvas))
      .toEqual(cornerPlacement(source, canvas, { position: 'bottom-left', width: 0.5, radius: 0.03 }));
    expect(framingPlacement({ layout: 'zoom', size: 2 }, source, canvas)).toEqual(zoomedPlacement(source, canvas, { scale: 2 }));
    const zoomed = zoomedPlacement(source, canvas, { scale: 2, anchorX: 0.2, anchorY: 0.8 });
    expect(framingPlacement({ layout: 'zoom', size: 3 }, source, canvas, zoomed)).toEqual(zoomedPlacement(source, canvas, { scale: 3, anchorX: 0.2, anchorY: 0.8 }));
    expect(framingPlacement({ layout: 'none' }, source, canvas)).toEqual({});
  });

  it('keeps the crop position where it is in the picture across sides', () => {
    const left = framingPlacement({ layout: 'split-left-right', position: 'left', size: 0.5, cut: 0.2 }, source, canvas);
    expect(left).toEqual(halfPlacement(source, canvas, { side: 'left', size: 0.5, focus: 0.2 }));
    expect(framingChoice(left, source, canvas)?.cut).toBeCloseTo(0.2, 3);
    const right = framingPlacement({ layout: 'split-left-right', position: 'right', size: 0.5, cut: 0.2 }, source, canvas);
    expect(right).toEqual(halfPlacement(source, canvas, { side: 'right', size: 0.5, focus: 0.8 }));
    expect(framingChoice(right, source, canvas)?.cut).toBeCloseTo(0.2, 3);
    expect(right.crop!.x).toBeCloseTo(left.crop!.x, 4);
  });
});
