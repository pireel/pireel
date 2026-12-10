import { describe, expect, it } from 'vitest';
import { contrastNotes, haloOf, inkAgainst, lineContrast, lowContrastReceipt, textContrasts, unreadableFaults, type FramePixels, type Rgb } from './text-contrast';
import type { TextLine } from './text-cut-off';

function picture(width: number, height: number, paint: (x: number, y: number) => Rgb): FramePixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const [r, g, b] = paint(x, y);
    const i = (y * width + x) * 4;
    data[i] = r; data[i + 1] = g; data[i + 2] = b; data[i + 3] = 255;
  }
  return { data, width, height, scale: 0.5 };
}

const white: Rgb = [255, 255, 255];
const line = (extra: Partial<TextLine> = {}): TextLine => ({
  group: 0, rect: { x: 40, y: 40, w: 320, h: 80 }, visible: { x: 0, y: 0, w: 400, h: 200 }, fontPx: 64, spacingPx: 0, moved: false, ink: { color: white, alpha: 1 }, ...extra,
});

const parseColor = (css: string) => {
  const rgb = /rgba?\(([^)]+)\)/.exec(css);
  if (!rgb) return css === 'black' ? { color: [0, 0, 0] as Rgb, alpha: 1 } : null;
  const [r, g, b, a = 1] = rgb[1]!.split(/[\s,]+/).filter(Boolean).map(Number);
  return { color: [r!, g!, b!] as Rgb, alpha: a };
};

describe('contrast of text with what is behind it', () => {
  it('reads white text on black as 21:1 and on white as 1:1', () => {
    expect(lineContrast(line(), picture(200, 100, () => [0, 0, 0]))!.ratio).toBeCloseTo(21, 3);
    expect(lineContrast(line(), picture(200, 100, () => [255, 255, 255]))!.ratio).toBeCloseTo(1, 3);
  });

  it('takes the worst part of the line, here where it runs over a light area', () => {
    const half = picture(200, 100, (x) => (x < 100 ? [20, 20, 20] : [235, 230, 220]));
    const reading = lineContrast(line(), half)!;
    expect(reading.ratio).toBeLessThan(1.3);
    expect(reading.ground).toEqual([235, 230, 220]);
  });

  it('mixes see-through text into its ground', () => {
    const reading = inkAgainst({ color: white, alpha: 0.5 }, [0, 0, 0]);
    expect(reading.color.map(Math.round)).toEqual([128, 128, 128]);
    expect(reading.ratio).toBeCloseTo(5.32, 1);
  });

  it('counts a dark outline or tight shadow as the ground the letters are read against', () => {
    const ringed = inkAgainst({ color: white, alpha: 1, halo: { color: [0, 0, 0], alpha: 1 } }, [250, 250, 250]);
    expect(ringed.ratio).toBeCloseTo(21, 3);
    expect(haloOf({ textShadow: 'none', strokeWidthPx: 3, strokeColor: 'rgb(0, 0, 0)', fontPx: 64, parseColor })).toEqual({ color: [0, 0, 0], alpha: 1 });
    expect(haloOf({ textShadow: 'rgba(0, 0, 0, 0.8) 0px 2px 4px', strokeWidthPx: 0, strokeColor: '', fontPx: 64, parseColor })).toEqual({ color: [0, 0, 0], alpha: 0.8 });
    expect(haloOf({ textShadow: 'rgba(0, 0, 0, 0.3) 0px 2px 4px', strokeWidthPx: 0, strokeColor: '', fontPx: 64, parseColor })).toBeUndefined();
    expect(haloOf({ textShadow: 'rgb(0, 0, 0) 0px 30px 60px', strokeWidthPx: 0, strokeColor: '', fontPx: 64, parseColor })).toBeUndefined();
    expect(haloOf({ textShadow: 'rgba(255, 0, 0, 0.2) 1px 1px 0px, black 2px 2px 0px', strokeWidthPx: 0, strokeColor: '', fontPx: 64, parseColor })).toEqual({ color: [0, 0, 0], alpha: 1 });
  });

  it('skips text whose colour is not its own (gradient fills) and text outside what shows', () => {
    const dark = picture(200, 100, () => [0, 0, 0]);
    expect(lineContrast(line({ ink: { color: white, alpha: 0 } }), dark)).toBeNull();
    expect(lineContrast(line({ visible: null }), dark)).toBeNull();
  });

  it('gives each text its worst line with the colours as hex', () => {
    const pixels = picture(200, 100, (_x, y) => (y < 40 ? [0, 0, 0] : [240, 240, 240]));
    const texts = textContrasts(['Revenue up 40% this year', 'Small print'], [
      line({ rect: { x: 40, y: 0, w: 320, h: 60 } }),
      line({ rect: { x: 40, y: 100, w: 320, h: 60 } }),
      line({ group: 1, rect: { x: 40, y: 0, w: 200, h: 60 } }),
    ], pixels);
    expect(texts).toEqual([
      { text: 'Revenue up 40% this year', ratio: expect.closeTo(1.14, 2), color: '#ffffff', ground: '#f0f0f0' },
      { text: 'Small print', ratio: expect.closeTo(21, 3), color: '#ffffff', ground: '#000000' },
    ]);
  });
});

describe('what the agent is told about contrast', () => {
  const graphic = { clipId: 'look_4', piece: 'stat-card', frame: 90, texts: [{ text: 'Revenue up 40%', ratio: 1.42, color: '#ffffff', ground: '#e8e4dc' }, { text: 'per quarter', ratio: 3.67, color: '#ffffff', ground: '#8a8a8a' }] };

  it('lists each graphic with its text, ratio and colours, and how to repair it', () => {
    const receipt = lowContrastReceipt([graphic]);
    expect(receipt.graphics).toEqual([{ clipId: 'look_4', piece: 'stat-card', frame: 90, texts: [
      { text: 'Revenue up 40%', ratio: 1.4, color: '#ffffff', ground: '#e8e4dc' },
      { text: 'per quarter', ratio: 3.6, color: '#ffffff', ground: '#8a8a8a' },
    ] }]);
    expect(receipt.fix).toBe('A viewer reads this text against what is behind it on the composed frame (contrast at the frame given; 4.5:1 reads well, under 3:1 a viewer cannot read it). For each graphic: darken or lighten the text or its ground in the look\'s colour variables with set_look, or put a plate behind the text.');
  });

  it('makes text under 3:1 a fault and text under 4.5:1 worth a look', () => {
    expect(unreadableFaults([graphic])).toEqual(['text too faint to read in look_4 (stat-card) at frame 90: "Revenue up 40%" is #ffffff on #e8e4dc, 1.4:1 (a viewer needs 3:1 at least, 4.5:1 reads well): darken or lighten the text or its ground in the look\'s colour variables with set_look, or put a plate behind the text']);
    expect(contrastNotes([graphic], [])).toEqual(['Worth a look: low contrast in look_4 (stat-card) at frame 90: "per quarter" is #ffffff on #8a8a8a, 3.6:1 (4.5:1 reads well): darken or lighten the text or its ground in the look\'s colour variables with set_look, or put a plate behind the text.']);
  });

  it('names only the worst caption frames, as worth a look', () => {
    const captions = [5, 1.2, 3.9, 2.4, 4.4].map((ratio, index) => ({ frame: index * 100, text: `cue ${index}`, ratio, color: '#ffffff', ground: '#cccccc' }));
    expect(contrastNotes([], captions)).toEqual(['Worth a look: captions hard to read over the picture at frame 100 ("cue 1" is #ffffff on #cccccc, 1.2:1), frame 300 ("cue 3" is #ffffff on #cccccc, 2.4:1), frame 200 ("cue 2" is #ffffff on #cccccc, 3.9:1) (4.5:1 reads well): choose a preset with a plate or an outline, or move them over a calmer part of the picture, with set_captions.']);
    expect(unreadableFaults([])).toEqual([]);
  });
});
