import { describe, expect, it } from 'vitest';
import { assembleHtml, emptyComposition, type Block } from './composition';
import { compositionVisualLayerPlan, supplementalVisualStateAt, type SupplementalVisualMediaClip } from './visual-layer-plan';
import { videoFrameTimelineBody } from './composition-core';

const block = (id: string, trackIndex: number): Block => ({
  id, templateId: 'custom', slots: {}, startSec: 0, durationSec: 1, trackIndex,
});
const visual = (clipId: string, trackId: string, stackOrder: number): SupplementalVisualMediaClip => ({
  clipId, trackId, stackOrder, kind: 'image', source: `https://cdn.test/${clipId}.jpg`,
  startSec: 0, endSec: 1, sourceInSec: 0, sourceOutSec: 1, muted: true,
});

describe('composition visual layer plan', () => {
  it('interleaves media and HTML bottom-to-top while coalescing renderer passes', () => {
    const plan = compositionVisualLayerPlan(
      [block('low-title', 1), block('high-title', 5), block('caption', 6)],
      [visual('broll', 'v2', 2), visual('pip', 'v4', 4), visual('same-track', 'v4', 4)],
    );
    expect(plan.map((layer) => [
      layer.kind,
      layer.stackOrder,
      layer.kind === 'html' ? layer.blocks.map((item) => item.id) : layer.kind === 'media' ? layer.visuals.map((item) => item.clipId) : [],
    ])).toEqual([
      ['html', 1, ['low-title']],
      ['media', 2, ['broll', 'pip', 'same-track']],
      ['html', 5, ['high-title', 'caption']],
    ]);
  });

  it('uses a deterministic media-below-HTML tie rule for legacy duplicate stack orders', () => {
    const plan = compositionVisualLayerPlan([block('title', 2)], [visual('pip', 'visual', 2)]);
    expect(plan.map((layer) => layer.kind)).toEqual(['media', 'html']);
  });

  it('drives iframe DOM stacking with the same global plan', () => {
    const html = assembleHtml(
      { ...emptyComposition(), blocks: [block('below', 1), block('above', 3)] },
      undefined,
      [],
      [visual('middle', 'visual', 2)],
    );
    expect(html.indexOf('id="below"')).toBeLessThan(html.indexOf('id="hf-visual-middle"'));
    expect(html.indexOf('id="hf-visual-middle"')).toBeLessThan(html.indexOf('id="above"'));
  });

  it('draws the talk at its own track order: lanes under it first, lanes and titles above it after', () => {
    const plan = compositionVisualLayerPlan([block('below-title', -2), block('title', 3)], [visual('under', 'u', -1), visual('over', 'o', 2)], 0);
    expect(plan.map((layer) => [layer.kind, layer.stackOrder])).toEqual([['html', -2], ['media', -1], ['spine', 0], ['media', 2], ['html', 3]]);
    expect(compositionVisualLayerPlan([block('same', 0)], [visual('same-lane', 's', 0)], 0).map((layer) => layer.kind)).toEqual(['spine', 'media', 'html']);
  });

  it('puts the talk canvas between the lanes in the assembled page, with no lifting or colour ground', () => {
    const box = { x: .04, y: .5, w: .3, h: .3 };
    const placements = [
      { shotId: 'a', startSec: 0, endSec: 1 },
      { shotId: 'b', startSec: 1, endSec: 2, box },
      { shotId: 'c', startSec: 2, endSec: 3 },
    ];
    const shots = placements.map(({ shotId }, index) => ({ id: shotId, srcStart: index, srcEnd: index + 1 }));
    const blocks = [block('above', 3)];
    const html = assembleHtml({ ...emptyComposition(), shots, blocks, backdrop: 'blur' }, undefined, placements, [visual('under', 'u', -1), visual('over', 'o', 2)]);
    const at = (needle: string) => html.indexOf(needle);
    expect(at('id="vidBlur"')).toBeLessThan(at('id="hf-visual-under"'));
    expect(at('id="hf-visual-under"')).toBeLessThan(at('id="vidEl"'));
    expect(at('id="vidEl"')).toBeLessThan(at('id="hf-visual-over"'));
    expect(at('id="hf-visual-over"')).toBeLessThan(at('id="above"'));
    for (const gone of ['hfSpineSlot', 'vidBackdrop', 'z-index: -1']) expect(html).not.toContain(gone);
    const raised = assembleHtml({ ...emptyComposition(), shots, blocks, spineStackOrder: 5 }, undefined, placements, [visual('over', 'o', 2)]);
    expect(raised.indexOf('id="hf-visual-over"')).toBeLessThan(raised.indexOf('id="vidEl"'));
    expect(raised.indexOf('id="above"')).toBeLessThan(raised.indexOf('id="vidEl"'));
  });

  it('cuts hard into and out of a boxed talk piece so a window never tweens', () => {
    const box = { x: .04, y: .5, w: .3, h: .3 };
    const placements = [
      { shotId: 'a', startSec: 0, endSec: 1 },
      { shotId: 'b', startSec: 1, endSec: 2, box },
      { shotId: 'c', startSec: 2, endSec: 3 },
    ];
    const shots = placements.map(({ shotId }, index) => ({ id: shotId, srcStart: index, srcEnd: index + 1, src: 'talk.mp4' }));
    const body = videoFrameTimelineBody(shots, placements);
    expect(body).not.toMatch(/tl\.to\(F/);
    expect(body).toContain('tl.set(F, { bx: 0.04, by: 0.5, bw: 0.3, bh: 0.3, r: 0, c: 0 }, 1);');
    expect(body).toContain('tl.set(F, { bx: 0, by: 0, bw: 1, bh: 1, r: 0, c: 0 }, 2);');
    for (const gone of ['LAYERS', 'above', 'backdrop']) expect(body).not.toContain(gone);
  });
});

it('starts a clip from its first keyframe rather than its resting box', () => {
  const visual = { clipId: 'a', trackId: 't', stackOrder: 1, kind: 'image' as const, source: 's', startSec: 2, endSec: 5, sourceInSec: 0, sourceOutSec: 3, fit: 'cover' as const, muted: true,
    box: { x: 0, y: .5, w: 1, h: .5 }, keyframes: { placement: [{ atSec: 0, box: { x: 0, y: 0, w: 1, h: 1 } }, { atSec: .4, box: { x: 0, y: .5, w: 1, h: .5 } }] } };
  expect(supplementalVisualStateAt(visual, 2).placement.box).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  const middle = supplementalVisualStateAt(visual, 2.2).placement.box;
  expect(middle.y).toBeCloseTo(.25); expect(middle.h).toBeCloseTo(.75);
  expect(supplementalVisualStateAt(visual, 4).placement.box).toEqual({ x: 0, y: .5, w: 1, h: .5 });
});
