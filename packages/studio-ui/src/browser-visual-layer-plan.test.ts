import { describe, expect, it } from 'vitest';
import {
  emptyComposition,
  type Block,
  type SupplementalVisualMediaClip,
} from '@pireel/studio-engine/composition';
import { browserVisualLayerPlan, eachVisualLayer } from './browser-visual-layer-plan';

const block: Block = {
  id: 'title', templateId: 'custom', slots: {}, startSec: 0, durationSec: 1, trackIndex: 1,
};
const visual: SupplementalVisualMediaClip = {
  clipId: 'pip', trackId: 'visual', stackOrder: 2, kind: 'image', source: 'https://cdn.test/pip.jpg',
  startSec: 0, endSec: 1, sourceInSec: 0, sourceOutSec: 1, muted: true,
};

describe('browser visual layer plan', () => {
  it('draws export and capture layers in track order, the talk between a lane under it and the lanes above', () => {
    const comp = { ...emptyComposition(), blocks: [{ ...block, trackIndex: 3 }], shots: [{ id: 'talk', srcStart: 0, srcEnd: 1 }] };
    const under = { ...visual, clipId: 'under', trackId: 'under-lane', stackOrder: -1 };
    const plan = browserVisualLayerPlan(comp, [visual, under], [{ shotId: 'talk', startSec: 0, endSec: 1 }]);
    const drawn: string[] = [];
    eachVisualLayer(plan, {
      spine: () => drawn.push('talk'),
      media: (layer) => drawn.push(...layer.visuals.map((item) => item.clipId)),
      html: (index) => drawn.push(`html${index}`),
    });
    expect(drawn).toEqual(['under', 'talk', 'pip', 'html0']);
    const raised = browserVisualLayerPlan({ ...comp, spineStackOrder: 4 }, [visual, under], [{ shotId: 'talk', startSec: 0, endSec: 1 }]);
    expect(raised.map((layer) => layer.kind)).toEqual(['media', 'html', 'spine']);
  });

  it('leaves the talk out when no talk piece is placed', () => {
    const comp = { ...emptyComposition(), blocks: [block], shots: [{ id: 'talk', srcStart: 0, srcEnd: 1 }] };
    expect(browserVisualLayerPlan(comp, [visual], []).map((layer) => layer.kind)).toEqual(['html', 'media']);
  });
});
