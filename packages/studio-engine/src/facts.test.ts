import { describe, expect, it } from 'vitest';
import { captionBandRects } from './facts';
import { emptyComposition } from './composition';

describe('reserved areas', () => {
  it('places the caption band above its bottom anchor, sized by scale and lines', () => {
    const comp = { ...emptyComposition(), width: 1080, height: 1920, captionStyle: { preset: 'clean', yPct: 88, scale: 1 } };
    const { main } = captionBandRects(comp, { lines: 2 });
    expect(main.y + main.h).toBe(Math.round(0.88 * 1920));
    expect(main.h).toBeGreaterThan(64 * 2);
    const bigger = captionBandRects({ ...comp, captionStyle: { preset: 'clean', yPct: 88, scale: 1.5 } }, { lines: 2 }).main;
    expect(bigger.h).toBeGreaterThan(main.h);
    const withSub = captionBandRects(comp, { lines: 1, withTranslation: true });
    expect(withSub.translation!.y).toBeGreaterThan(withSub.main.y);
  });
});
