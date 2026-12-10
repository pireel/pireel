import { describe, expect, it } from 'vitest';
import { cutOffFaults, cutOffReceipt, cutOffTexts, firstWords, type TextLine } from './text-cut-off';

const box = { x: 100, y: 400, w: 800, h: 200 };
const line = (y: number, extra: Partial<TextLine> = {}): TextLine => ({ group: 0, rect: { x: 140, y, w: 700, h: 116 }, visible: box, fontPx: 96, spacingPx: 0, moved: false, ...extra });

describe('text cut off by its box', () => {
  it('finds a heading taller than its centred box, cut at the top and the bottom', () => {
    const cut = cutOffTexts(['One domain clicked into place for the whole team'], [line(342), line(447), line(553)]);
    expect(cut).toEqual([{ text: 'One domain clicked into place for…', cut: { top: 58, bottom: 69 } }]);
  });

  it('passes text that fits, and a line whose empty space above the letters only grazes the edge', () => {
    expect(cutOffTexts(['Fits'], [line(442)])).toEqual([]);
    expect(cutOffTexts(['Grazes'], [line(395)])).toEqual([]);
  });

  it('passes text an animation still holds outside its box, and finds text laid out wholly outside it', () => {
    expect(cutOffTexts(['Sliding in'], [line(700, { moved: true })])).toEqual([]);
    expect(cutOffTexts(['Below the box'], [line(700)])).toEqual([{ text: 'Below the box', cut: { bottom: 216 } }]);
  });

  it('reads the sides on their own and keeps each text apart', () => {
    const cut = cutOffTexts(['Too wide', 'Fine'], [
      { ...line(442), rect: { x: 60, y: 442, w: 900, h: 116 } },
      { ...line(442), group: 1 },
    ]);
    expect(cut).toEqual([{ text: 'Too wide', cut: { left: 40, right: 60 } }]);
  });

  it('shortens long text to its first words', () => {
    expect(firstWords('  a  b c d e f g h ')).toBe('a b c d e f…');
    expect(firstWords('字'.repeat(60))).toBe(`${'字'.repeat(48)}…`);
  });
});

describe('what the agent is told', () => {
  const graphic = { clipId: 'look_3', piece: 'title-card', frame: 66, box, texts: [{ text: 'One domain clicked…', cut: { top: 58, bottom: 69 } }] };

  it('lists each graphic with its text, sides, pixels and share of its box, and how to repair it', () => {
    const receipt = cutOffReceipt([graphic]);
    expect(receipt.graphics).toEqual([{ clipId: 'look_3', piece: 'title-card', frame: 66, cut: '"One domain clicked…" loses 58px at the top (29% of its box) and 69px at the bottom (35% of its box)' }]);
    expect(receipt.fix).toContain('enlarge its box with set_clip_properties, shorten the text, or lower the type in the look\'s css with set_look');
  });

  it('names the fault for finish_edit', () => {
    expect(cutOffFaults([graphic])).toEqual(['text cut off in look_3 (title-card) at frame 66: "One domain clicked…" loses 58px at the top (29% of its box) and 69px at the bottom (35% of its box): enlarge its box with set_clip_properties, shorten the text, or lower the type in the look\'s css with set_look']);
  });
});
