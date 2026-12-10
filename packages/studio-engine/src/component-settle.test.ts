import { describe, expect, it } from 'vitest';
import { assembleBlockHtml, emptyComposition, newBlock, withMotionTiming, type Block } from '@pireel/studio-engine/composition';
import { componentSettledAtSec } from '@pireel/studio-engine/component-settle';

describe('component motion off', () => {
  it('settles at the same moment whatever speed and delay are kept', () => {
    expect(componentSettledAtSec({ startSec: 10, durationSec: 4, motion: { speed: 2, delaySec: 0.5 } })).toBe(11.6);
    expect(componentSettledAtSec({ startSec: 10, durationSec: 4, motion: { speed: 2, delaySec: 0.5, off: true } })).toBe(12.2);
    expect(componentSettledAtSec({ startSec: 0, durationSec: 1, motion: { off: true } })).toBeLessThan(1);
  });

  it('marks the clip to be held and leaves its own timeline unretimed', () => {
    const block: Block = { ...newBlock('custom', { startSec: 1, durationSec: 4 }), id: 'b1', slots: { innerHtml: '<i></i>', timelineBody: "tl.from('#b1 i',{autoAlpha:0,duration:0.5},0);" }, motion: { speed: 2, delaySec: 1, off: true } };
    const { html, timelineBody } = assembleBlockHtml(block, { ...emptyComposition(), blocks: [block] });
    expect(html).toContain('data-hf-hold="2.2"');
    expect(timelineBody).toBe(block.slots.timelineBody);
    expect(withMotionTiming('tl.to(x,{});', { speed: 2, off: true })).toBe('tl.to(x,{});');
    const moving = assembleBlockHtml({ ...block, motion: { speed: 2 } }, { ...emptyComposition(), blocks: [block] });
    expect(moving.html).not.toContain('data-hf-hold');
  });
});
