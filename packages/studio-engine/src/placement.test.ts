import { describe, expect, it } from 'vitest';
import {
  atomicMediaFramingFromTreatment,
  mediaFramingTransformVars,
  normalizeAtomicMediaFraming,
  parseClipInset,
  sourceDrawRect,
  type ShotTreatment,
} from './legacy-framing';
import { emptyEditorDocumentV2 } from './editor-document/create';
import { parseEditorDocumentV2 } from './editor-document/validation';
import { withPlacements } from './editor-document/placements';
import type { EditorDocumentV2, MediaTimelineClip, NarrativeTimelineClip, TimelineClip } from './editor-document/types';
import {
  PICTURE_DRAW_FUNCTION,
  cornerPlacement,
  defaultCrop,
  describePlacement,
  vacancyBox,
  fittedPlacement,
  fullPlacement,
  halfPlacement,
  isFullBox,
  legacyPlacement,
  normalizePlacement,
  pictureDraw,
  zoomedPlacement,
  type ClipPlacement,
  type LegacyPlacementInput,
  type PictureDrawResult,
} from './placement';

const iframeDraw = new Function(`return (${PICTURE_DRAW_FUNCTION});`)() as (
  sw: number,
  sh: number,
  cw: number,
  ch: number,
  placement: ClipPlacement,
) => PictureDrawResult;

const LANDSCAPE = { width: 1920, height: 1080 };
const PORTRAIT = { width: 1080, height: 1920 };

type Seen = { visible: false } | { visible: true; sx: number; sy: number };

function insideRounded(px: number, py: number, w: number, h: number, radius: number): boolean {
  if (px < 0 || py < 0 || px > w || py > h) return false;
  const f = radius > 0 ? Math.min(1, w / (2 * radius), h / (2 * radius)) : 0;
  const r = radius * f;
  if (r <= 0) return true;
  const cx = Math.min(Math.max(px, r), w - r);
  const cy = Math.min(Math.max(py, r), h - r);
  return (px - cx) ** 2 + (py - cy) ** 2 <= r * r;
}

function cssObjectPosition(input: LegacyPlacementInput, ew: number, eh: number, axis: 'x' | 'y'): number {
  const anchor = Math.max(0, Math.min(1, (axis === 'x' ? input.anchorX : input.anchorY) ?? 0.5));
  if (input.fit !== 'cover') return anchor;
  const fit = Math.max(ew / input.source.width, eh / input.source.height);
  const frame = axis === 'x' ? ew : eh;
  const content = (axis === 'x' ? input.source.width : input.source.height) * fit;
  if (content - frame < 0.5) return anchor;
  const offset = Math.min(0, Math.max(frame - content, frame / 2 - anchor * content));
  return offset / (frame - content);
}

function oldRenderer(input: LegacyPlacementInput, qx: number, qy: number): Seen {
  const { width: W, height: H } = input.canvas;
  if (qx < 0 || qy < 0 || qx > W || qy > H) return { visible: false };
  const box = input.box ?? { x: 0, y: 0, w: 1, h: 1 };
  const left = box.x * W;
  const top = box.y * H;
  const ew = box.w * W;
  const eh = box.h * H;
  const framing = input.mediaFraming
    ? normalizeAtomicMediaFraming(input.mediaFraming)
    : input.kind === 'narrative'
      ? atomicMediaFramingFromTreatment(input.treatment ?? 'full', input.treatSize, input.treatCrop, input.preciseFraming)
      : normalizeAtomicMediaFraming(undefined);
  const vars = mediaFramingTransformVars(framing);
  const inset = parseClipInset(vars.clipPath);
  const px = ew / 2 + (qx - left - ew / 2 - (vars.xPercent / 100) * ew) / vars.scale;
  const py = eh / 2 + (qy - top - eh / 2 - (vars.yPercent / 100) * eh) / vars.scale;
  if (!insideRounded(px, py, ew, eh, vars.borderRadius)) return { visible: false };
  if (px < inset.l * ew || px > ew - inset.r * ew || py < inset.t * eh || py > eh - inset.b * eh) return { visible: false };
  let picture: { x: number; y: number; width: number; height: number };
  if (input.kind === 'narrative') {
    picture = sourceDrawRect(input.source.width, input.source.height, ew, eh, input.preciseFraming);
  } else {
    const fit = input.fit ?? 'contain';
    const k = fit === 'cover' ? Math.max(ew / input.source.width, eh / input.source.height) : Math.min(ew / input.source.width, eh / input.source.height);
    const width = input.source.width * k;
    const height = input.source.height * k;
    picture = {
      x: (ew - width) * cssObjectPosition({ ...input, fit }, ew, eh, 'x'),
      y: (eh - height) * cssObjectPosition({ ...input, fit }, ew, eh, 'y'),
      width,
      height,
    };
  }
  if (px < picture.x || py < picture.y || px > picture.x + picture.width || py > picture.y + picture.height) return { visible: false };
  return { visible: true, sx: ((px - picture.x) / picture.width) * input.source.width, sy: ((py - picture.y) / picture.height) * input.source.height };
}

function newRenderer(draw: PictureDrawResult, qx: number, qy: number): Seen {
  const { window: win, region } = draw;
  if (!insideRounded(qx - win.x, qy - win.y, win.w, win.h, draw.radius)) return { visible: false };
  return { visible: true, sx: region.x + ((qx - win.x) / win.w) * region.w, sy: region.y + ((qy - win.y) / win.h) * region.h };
}

function expectSamePicture(input: LegacyPlacementInput): ClipPlacement {
  const placement = legacyPlacement(input);
  const draw = pictureDraw(input.source, input.canvas, placement);
  const { width: W, height: H } = input.canvas;
  const steps = 48;
  let checked = 0;
  let worst = 0;
  const failures: string[] = [];
  for (let i = 0; i <= steps; i++) {
    for (let j = 0; j <= steps; j++) {
      const qx = ((i + 0.37) / (steps + 1)) * W;
      const qy = ((j + 0.61) / (steps + 1)) * H;
      const old = oldRenderer(input, qx, qy);
      const near = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]].map(([dx, dy]) => oldRenderer(input, qx + dx!, qy + dy!).visible);
      if (near.some((visible) => visible !== old.visible)) continue;
      const next = newRenderer(draw, qx, qy);
      if (!old.visible) {
        if (next.visible) failures.push(`(${qx.toFixed(1)},${qy.toFixed(1)}) old hidden, new shows`);
        continue;
      }
      if (!next.visible) {
        failures.push(`(${qx.toFixed(1)},${qy.toFixed(1)}) old shows, new hidden`);
        continue;
      }
      checked++;
      const dx = Math.abs(next.sx - old.sx) * (draw.window.w / draw.region.w);
      const dy = Math.abs(next.sy - old.sy) * (draw.window.h / draw.region.h);
      worst = Math.max(worst, dx, dy);
      if (dx > 0.5 || dy > 0.5) failures.push(`(${qx.toFixed(1)},${qy.toFixed(1)}) moved ${dx.toFixed(3)},${dy.toFixed(3)} px`);
    }
  }
  expect(failures.slice(0, 5)).toEqual([]);
  expect(checked).toBeGreaterThan(0);
  expect(worst).toBeLessThanOrEqual(0.5);
  return placement;
}

describe('pictureDraw', () => {
  it('fills the canvas with the source cut to its shape when the placement is empty', () => {
    expect(pictureDraw(LANDSCAPE, PORTRAIT, {})).toEqual({
      window: { x: 0, y: 0, w: 1080, h: 1920 },
      region: { x: (1920 - 1080 * (1080 / 1920)) / 2, y: 0, w: 1080 * (1080 / 1920), h: 1080 },
      radius: 0,
    });
  });

  it('trims a crop of another shape around its centre and never stretches', () => {
    const draw = pictureDraw(LANDSCAPE, LANDSCAPE, { box: { x: 0.5, y: 0, w: 0.5, h: 1 }, crop: { x: 0, y: 0, w: 1, h: 1 } });
    expect(draw.window).toEqual({ x: 960, y: 0, w: 960, h: 1080 });
    expect(draw.region.h).toBe(1080);
    expect(draw.region.w).toBeCloseTo(960, 9);
    expect(draw.region.x).toBeCloseTo(480, 9);
  });

  it('returns the radius in pixels of the canvas height, capped by the window', () => {
    expect(pictureDraw(LANDSCAPE, LANDSCAPE, { box: { x: 0, y: 0, w: 0.5, h: 0.5 }, radius: 0.05 }).radius).toBeCloseTo(54, 9);
    expect(pictureDraw(LANDSCAPE, LANDSCAPE, { box: { x: 0, y: 0, w: 0.1, h: 0.1 }, radius: 0.5 }).radius).toBeCloseTo(54, 9);
  });

  it('keeps degenerate sizes at one pixel', () => {
    const draw = pictureDraw({ width: 0, height: 0 }, { width: 0, height: -5 }, { box: { x: 0, y: 0, w: 0, h: 0 } });
    expect(draw.window.w).toBe(1);
    expect(draw.window.h).toBe(1);
    expect(draw.region.w).toBeGreaterThan(0);
    expect(Number.isFinite(draw.region.x)).toBe(true);
  });

  it('has a string twin for the preview frame that returns the same numbers', () => {
    const cases: Array<[number, number, number, number, ClipPlacement]> = [
      [1920, 1080, 1920, 1080, {}],
      [1920, 1080, 1080, 1920, {}],
      [1080, 1920, 1920, 1080, { box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } }],
      [1920, 1080, 1080, 1920, { box: { x: 0.04, y: 0.544, w: 0.246, h: 0.246 }, crop: { x: 0.2, y: 0.1, w: 0.5, h: 0.7 }, radius: 0.02 }],
      [1920, 1080, 1920, 1080, { crop: { x: 0.9, y: 0.95, w: 0.5, h: 0.5 } }],
      [1920, 1080, 1920, 1080, { box: { x: 0.5, y: 0, w: 0.5, h: 1 } }],
      [640, 480, 1080, 1350, { box: { x: 0, y: 0, w: 1, h: 0.5 }, radius: 1 }],
      [0, 0, 0, 0, { box: { x: 0, y: 0, w: 0, h: 0 }, crop: { x: 0, y: 0, w: 0, h: 0 } }],
    ];
    for (const [sw, sh, cw, ch, placement] of cases) {
      expect(iframeDraw(sw, sh, cw, ch, placement)).toEqual(pictureDraw({ width: sw, height: sh }, { width: cw, height: ch }, placement));
    }
  });
});

describe('placement helpers', () => {
  it('computes the cover crop for a box', () => {
    expect(defaultCrop(LANDSCAPE, LANDSCAPE)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    const half = defaultCrop(LANDSCAPE, LANDSCAPE, { x: 0, y: 0, w: 0.5, h: 1 });
    expect(half.x).toBeCloseTo(0.25, 9);
    expect(half.w).toBeCloseTo(0.5, 9);
    const portrait = defaultCrop(PORTRAIT, LANDSCAPE);
    expect(portrait.w).toBe(1);
    expect(portrait.h).toBeCloseTo((1080 * 1080) / 1920 / 1920, 9);
  });

  it('tells a whole-canvas box', () => {
    expect(isFullBox(undefined)).toBe(true);
    expect(isFullBox({ x: 0.0004, y: 0, w: 0.9996, h: 1.0004 })).toBe(true);
    expect(isFullBox({ x: 0.001, y: 0, w: 0.999, h: 1 })).toBe(false);
  });

  it('normalizes a placement', () => {
    expect(normalizePlacement({ box: { x: 0, y: 0, w: 1, h: 1 }, crop: { x: 0, y: 0, w: 1, h: 1 }, radius: 0 }, LANDSCAPE, LANDSCAPE)).toEqual({});
    expect(normalizePlacement({ box: { x: 0.123456, y: -0.2, w: 0.5, h: 2 }, crop: { x: 0.1, y: 0, w: 0.5, h: 1 } }, LANDSCAPE, LANDSCAPE)).toEqual({
      box: { x: 0.1235, y: 0, w: 0.5, h: 1 },
      crop: { x: 0.1, y: 0, w: 0.5, h: 1 },
    });
    expect(normalizePlacement({ box: { x: 0.5, y: 0, w: 0.5, h: 1 }, crop: { x: 0.25, y: 0, w: 0.5, h: 1 } }, LANDSCAPE, LANDSCAPE)).toEqual({ box: { x: 0.5, y: 0, w: 0.5, h: 1 } });
    expect(normalizePlacement({ box: { x: 1.2, y: 0.5, w: 0, h: Number.NaN }, radius: 0.012345 })).toEqual({ radius: 0.0123 });
    expect(normalizePlacement({ box: { x: 1.2, y: 0.5, w: 0, h: 0.1 } })).toEqual({ box: { x: 0.9999, y: 0.5, w: 0.0001, h: 0.1 } });
    expect(normalizePlacement({ crop: { x: 0, y: 0, w: 1, h: 1 } })).toEqual({ crop: { x: 0, y: 0, w: 1, h: 1 } });
  });
});

describe('placement presets', () => {
  it('full is empty', () => {
    expect(fullPlacement()).toEqual({});
  });

  it('zoomed shrinks the canvas-shaped crop about the anchor', () => {
    expect(zoomedPlacement(LANDSCAPE, LANDSCAPE, { scale: 1 })).toEqual({});
    expect(zoomedPlacement(LANDSCAPE, LANDSCAPE, { scale: 2 })).toEqual({ crop: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 } });
    expect(zoomedPlacement(LANDSCAPE, LANDSCAPE, { scale: 2, anchorX: 0, anchorY: 1 })).toEqual({ crop: { x: 0, y: 0.5, w: 0.5, h: 0.5 } });
    expect(zoomedPlacement(LANDSCAPE, LANDSCAPE, { scale: 9 }).crop?.w).toBe(0.25);
    const portrait = zoomedPlacement(LANDSCAPE, PORTRAIT, { scale: 2, anchorX: 0 });
    const base = defaultCrop(LANDSCAPE, PORTRAIT);
    expect(portrait.crop?.x).toBeCloseTo(base.x, 4);
    expect(portrait.crop?.w).toBeCloseTo(base.w / 2, 4);
  });

  it('fitted contain keeps the whole source inside the area, placed by the anchor', () => {
    expect(fittedPlacement(LANDSCAPE, LANDSCAPE, { fit: 'contain' })).toEqual({});
    const centred = fittedPlacement(PORTRAIT, LANDSCAPE, { fit: 'contain' });
    const w = (1080 * (1080 / 1920)) / 1920;
    expect(centred.box?.x).toBeCloseTo((1 - w) / 2, 4);
    expect(centred.box?.w).toBeCloseTo(w, 4);
    expect(centred.crop).toBeUndefined();
    expect(fittedPlacement(PORTRAIT, LANDSCAPE, { fit: 'contain', anchorX: 0 }).box?.x).toBe(0);
    expect(fittedPlacement(PORTRAIT, LANDSCAPE, { fit: 'contain', area: { x: 0.5, y: 0, w: 0.5, h: 1 }, anchorX: 1 }).box?.x).toBeCloseTo(1 - w, 4);
  });

  it('fitted cover fills the area and cuts the source around the anchor', () => {
    const area = { x: 0.1, y: 0.1, w: 0.3, h: 0.8 };
    expect(fittedPlacement(LANDSCAPE, LANDSCAPE, { fit: 'cover', area })).toEqual({ box: area });
    const left = fittedPlacement(LANDSCAPE, LANDSCAPE, { fit: 'cover', area, anchorX: 0 });
    expect(left.crop?.x).toBe(0);
    expect(left.crop?.w).toBeCloseTo(defaultCrop(LANDSCAPE, LANDSCAPE, area).w, 4);
  });

  it('corner puts a source-shaped box in each corner', () => {
    const tl = cornerPlacement(LANDSCAPE, LANDSCAPE, { position: 'top-left', width: 0.3 });
    expect(tl).toEqual({ box: { x: 0.02, y: 0.02, w: 0.3, h: 0.3 } });
    expect(cornerPlacement(LANDSCAPE, LANDSCAPE, { position: 'bottom-right', width: 0.3, radius: 0.03 })).toEqual({ box: { x: 0.68, y: 0.68, w: 0.3, h: 0.3 }, radius: 0.03 });
    const square = cornerPlacement(LANDSCAPE, PORTRAIT, { position: 'top-right', width: 0.4, aspect: 1, margin: 0.05 });
    expect(square.box).toEqual({ x: 0.55, y: 0.05, w: 0.4, h: 0.225 });
    expect(square.crop).toBeUndefined();
    const tall = cornerPlacement(PORTRAIT, LANDSCAPE, { position: 'bottom-left', width: 0.9 });
    expect(tall.box!.h).toBeCloseTo(0.96, 4);
    expect(tall.box!.y).toBeCloseTo(0.02, 4);
  });

  it('half fills one side and focus picks the part of the source', () => {
    expect(halfPlacement(LANDSCAPE, LANDSCAPE, { side: 'left' })).toEqual({ box: { x: 0, y: 0, w: 0.5, h: 1 } });
    expect(halfPlacement(LANDSCAPE, LANDSCAPE, { side: 'left', focus: 0 }).crop).toEqual({ x: 0, y: 0, w: 0.5, h: 1 });
    expect(halfPlacement(LANDSCAPE, LANDSCAPE, { side: 'right', focus: 0 })).toEqual({ box: { x: 0.5, y: 0, w: 0.5, h: 1 }, crop: { x: 0.5, y: 0, w: 0.5, h: 1 } });
    expect(halfPlacement(LANDSCAPE, LANDSCAPE, { side: 'bottom', size: 0.9, focus: 1 })).toEqual({ box: { x: 0, y: 0.3, w: 1, h: 0.7 }, crop: { x: 0, y: 0, w: 1, h: 0.7 } });
    expect(halfPlacement(LANDSCAPE, LANDSCAPE, { side: 'top', size: 0.1, focus: 1 }).box).toEqual({ x: 0, y: 0, w: 1, h: 0.3 });
  });
});

describe('legacyPlacement keeps the picture where it was', () => {
  it('a full spine becomes the empty placement', () => {
    expect(expectSamePicture({ kind: 'narrative', source: LANDSCAPE, canvas: LANDSCAPE })).toEqual({});
    expect(legacyPlacement({ kind: 'narrative', source: LANDSCAPE, canvas: LANDSCAPE })).toEqual({});
  });

  it('a punch-in becomes a centred crop', () => {
    const placement = expectSamePicture({ kind: 'narrative', source: LANDSCAPE, canvas: LANDSCAPE, treatment: 'punch-in' });
    expect(placement.box).toBeUndefined();
    expect(placement.crop!.w).toBeCloseTo(1 / 1.221, 3);
  });

  it('source-normalized precise framing', () => {
    const placement = expectSamePicture({
      kind: 'narrative', source: LANDSCAPE, canvas: LANDSCAPE, treatment: 'punch-in',
      preciseFraming: { scale: 1.38, anchorX: 0.5, anchorY: 0.43, coordinateSpace: 'source-normalized' },
    });
    expect(placement.box).toBeUndefined();
    expect(placement.crop!.w).toBeCloseTo(1 / 1.38, 4);
    expect(placement.crop!.y).toBeCloseTo(0.43 - 0.5 / 1.38, 4);
  });

  it('legacy precise framing carried in the transform', () => {
    expectSamePicture({ kind: 'narrative', source: LANDSCAPE, canvas: PORTRAIT, preciseFraming: { scale: 1.6, anchorX: 0.2, anchorY: 0.7 } });
  });

  it('a media framing with scale and offset', () => {
    const placement = expectSamePicture({
      kind: 'narrative', source: LANDSCAPE, canvas: LANDSCAPE,
      mediaFraming: { transform: { scale: 1.38, offsetX: 0, offsetY: 0.19 }, crop: { top: 0, right: 0, bottom: 0, left: 0 }, rounding: 0 },
    });
    expect(placement.box).toBeUndefined();
    expect(placement.crop!.y).toBe(0);
    expect(placement.crop!.h).toBeCloseTo(1 / 1.38, 4);
  });

  for (const treatment of ['corner-tl', 'corner-tr', 'corner-bl', 'corner-br'] as ShotTreatment[]) {
    it(`corner ${treatment}`, () => {
      const placement = expectSamePicture({ kind: 'narrative', source: LANDSCAPE, canvas: LANDSCAPE, treatment });
      expect(placement.crop).toBeUndefined();
      expect(placement.box!.w).toBeCloseTo(0.34, 4);
      expect(placement.radius).toBeCloseTo((54 * 0.34) / 1080, 4);
    });
  }

  for (const treatment of ['split-l', 'split-r', 'split-t', 'split-b'] as ShotTreatment[]) {
    for (const treatCrop of [0, 50, 100]) {
      it(`split ${treatment} with crop ${treatCrop}`, () => {
        const placement = expectSamePicture({ kind: 'narrative', source: LANDSCAPE, canvas: LANDSCAPE, treatment, treatCrop });
        const horizontal = treatment === 'split-l' || treatment === 'split-r';
        expect(horizontal ? placement.box!.w : placement.box!.h).toBeCloseTo(0.5, 4);
        const crop = placement.crop ?? defaultCrop(LANDSCAPE, LANDSCAPE, placement.box);
        expect(horizontal ? crop.x : crop.y).toBeCloseTo((treatCrop / 100) * 0.5, 4);
      });
    }
  }

  it('a split of a landscape source on a portrait canvas', () => {
    expectSamePicture({ kind: 'narrative', source: LANDSCAPE, canvas: PORTRAIT, treatment: 'split-t', treatSize: 30, treatCrop: 20 });
  });

  it('a spine in a layout box with precise cover framing', () => {
    const box = { x: 0.04, y: 0.544, w: 0.246, h: 0.246 };
    const preciseFraming = { scale: 1, anchorX: 0.5, anchorY: 0.5, coordinateSpace: 'source-normalized' as const };
    expect(expectSamePicture({ kind: 'narrative', source: LANDSCAPE, canvas: PORTRAIT, box, preciseFraming }).box).toEqual(box);
    expectSamePicture({ kind: 'narrative', source: LANDSCAPE, canvas: LANDSCAPE, box, preciseFraming: { ...preciseFraming, scale: 1.7, anchorX: 0.3 } });
  });

  it('a portrait source on a landscape canvas narrows the box to the picture', () => {
    const placement = expectSamePicture({ kind: 'narrative', source: PORTRAIT, canvas: LANDSCAPE });
    const w = (1080 * (1080 / 1920)) / 1920;
    expect(placement.box!.w).toBeCloseTo(w, 4);
    expect(placement.box!.x).toBeCloseTo((1 - w) / 2, 4);
    expect(placement.crop).toBeUndefined();
  });

  it('media cover with an anchor', () => {
    const input: LegacyPlacementInput = { kind: 'media', source: LANDSCAPE, canvas: PORTRAIT, box: { x: 0.1, y: 0.2, w: 0.6, h: 0.5 }, fit: 'cover', anchorX: 0.2, anchorY: 0.7 };
    const placement = expectSamePicture(input);
    expect(placement).toEqual(fittedPlacement(LANDSCAPE, PORTRAIT, { fit: 'cover', area: input.box, anchorX: 0.2, anchorY: 0.7 }));
  });

  it('media contain with anchor 0 sits at the left', () => {
    const input: LegacyPlacementInput = { kind: 'media', source: PORTRAIT, canvas: LANDSCAPE, box: { x: 0.2, y: 0.1, w: 0.6, h: 0.8 }, fit: 'contain', anchorX: 0 };
    const placement = expectSamePicture(input);
    expect(placement.box!.x).toBe(0.2);
    expect(placement).toEqual(fittedPlacement(PORTRAIT, LANDSCAPE, { fit: 'contain', area: input.box, anchorX: 0 }));
    expect(expectSamePicture({ ...input, fit: undefined })).toEqual(placement);
  });

  it('media with framing, crop insets and rounding', () => {
    const placement = expectSamePicture({
      kind: 'media', source: LANDSCAPE, canvas: LANDSCAPE, box: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, fit: 'cover',
      mediaFraming: { transform: { scale: 0.8, offsetX: 0.3, offsetY: -0.1 }, crop: { top: 0, right: 0, bottom: 0, left: 0 }, rounding: 40 },
    });
    expect(placement.radius).toBeCloseTo((40 * 0.8) / 1080, 4);
    expectSamePicture({
      kind: 'media', source: PORTRAIT, canvas: PORTRAIT, fit: 'cover', anchorY: 0.1,
      mediaFraming: { transform: { scale: 1.2, offsetX: -0.1, offsetY: 0 }, crop: { top: 0.1, right: 0.2, bottom: 0.05, left: 0.15 }, rounding: 0 },
    });
  });

  it('ignores video treatment fields on media clips', () => {
    expect(legacyPlacement({ kind: 'media', source: LANDSCAPE, canvas: LANDSCAPE, fit: 'cover', treatment: 'corner-br', treatSize: 80 })).toEqual({});
  });

  it('keeps an off-canvas picture total as a tiny box', () => {
    const placement = legacyPlacement({
      kind: 'narrative', source: LANDSCAPE, canvas: LANDSCAPE,
      mediaFraming: { transform: { scale: 1, offsetX: 5, offsetY: 0 }, crop: { top: 0, right: 0, bottom: 0, left: 0 }, rounding: 0 },
    });
    expect(placement.box).toEqual({ x: 0.9999, y: 0.5, w: 0.0001, h: 0.0001 });
    expect(placement.crop).toBeUndefined();
  });
});

describe('describePlacement', () => {
  it('names each preset it was made from', () => {
    expect(describePlacement(fullPlacement(), LANDSCAPE, LANDSCAPE)).toEqual({ kind: 'full' });
    expect(describePlacement(zoomedPlacement(LANDSCAPE, LANDSCAPE, { scale: 2, anchorX: 0.2, anchorY: 0.7 }), LANDSCAPE, LANDSCAPE)).toEqual({ kind: 'zoom', scale: 2, anchorX: 0.2, anchorY: 0.7 });
    expect(describePlacement(zoomedPlacement(LANDSCAPE, PORTRAIT, { scale: 1.5, anchorX: 0.9 }), LANDSCAPE, PORTRAIT)).toEqual({ kind: 'zoom', scale: 1.5, anchorX: 0.9, anchorY: 0.5 });
    for (const position of ['top-left', 'top-right', 'bottom-left', 'bottom-right'] as const) {
      expect(describePlacement(cornerPlacement(LANDSCAPE, PORTRAIT, { position, width: 0.4 }), LANDSCAPE, PORTRAIT)).toEqual({ kind: 'corner', position, width: 0.4 });
    }
    for (const side of ['left', 'right', 'top', 'bottom'] as const) {
      expect(describePlacement(halfPlacement(LANDSCAPE, LANDSCAPE, { side, size: 0.6, focus: 0.2 }), LANDSCAPE, LANDSCAPE)).toEqual({ kind: 'half', side, size: 0.6 });
    }
  });

  it('calls anything else custom', () => {
    expect(describePlacement({ box: { x: 0.2, y: 0.1, w: 0.3, h: 0.6 } }, LANDSCAPE, LANDSCAPE)).toEqual({ kind: 'custom' });
    expect(describePlacement({ crop: { x: 0, y: 0, w: 0.3, h: 0.9 } }, LANDSCAPE, LANDSCAPE)).toEqual({ kind: 'custom' });
    expect(describePlacement({ box: { x: 0.64, y: 0.62, w: 0.34, h: 0.34 }, crop: { x: 0, y: 0, w: 0.5, h: 0.5 } }, LANDSCAPE, LANDSCAPE)).toEqual({ kind: 'custom' });
  });
});

describe('vacancyBox', () => {
  const meets = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  it('is the larger free strip beside a window, above the captions', () => {
    expect(vacancyBox(undefined)).toBeNull();
    expect(vacancyBox({ x: 0, y: 0, w: 1, h: 1 })).toBeNull();
    for (const box of [{ x: 0, y: 0, w: 0.5, h: 1 }, { x: 0.5, y: 0, w: 0.5, h: 1 }, { x: 0, y: 0, w: 1, h: 0.5 }, { x: 0, y: 0.5, w: 1, h: 0.5 }, { x: 0.62, y: 0.62, w: 0.36, h: 0.36 }]) {
      const free = vacancyBox(box)!;
      expect(free).not.toBeNull();
      expect(meets(free, box)).toBe(false);
      expect(free.y + free.h).toBeLessThanOrEqual(0.84 + 1e-9);
    }
    expect(vacancyBox({ x: 0, y: 0, w: 0.5, h: 1 })!.x).toBeGreaterThan(0.5);
  });

  it('gives nothing when no strip is wide enough', () => {
    expect(vacancyBox({ x: 0.1, y: 0.1, w: 0.8, h: 0.8 })).toBeNull();
  });
});

describe('withPlacements converts saved projects', () => {
  const treatments: ShotTreatment[] = ['full', 'punch-in', 'corner-tl', 'corner-tr', 'corner-bl', 'corner-br', 'split-l', 'split-r', 'split-t', 'split-b'];
  const FRAMING = { transform: { scale: 0.8, offsetX: 0.1, offsetY: -0.05 }, crop: { top: 0.05, right: 0.1, bottom: 0, left: 0.02 }, rounding: 30 };

  function legacyDocument(): { document: EditorDocumentV2; expected: Map<string, ClipPlacement> } {
    const base = emptyEditorDocumentV2({ width: 1080, height: 1920 });
    const expected = new Map<string, ClipPlacement>();
    const assets = {
      wide: { id: 'wide', kind: 'video' as const, locator: { remoteUrl: 'https://cdn.example/wide.mp4' }, metadata: { durationSec: 600, width: 1920, height: 1080 } },
      tall: { id: 'tall', kind: 'video' as const, locator: { remoteUrl: 'https://cdn.example/tall.mp4' }, metadata: { durationSec: 600, width: 1080, height: 1920 } },
      still: { id: 'still', kind: 'image' as const, locator: { remoteUrl: 'https://cdn.example/still.png' }, metadata: {} },
    };
    const sizes: Record<string, { width: number; height: number }> = { wide: LANDSCAPE, tall: PORTRAIT, still: PORTRAIT };
    const spine: TimelineClip[] = [];
    let frame = 0;
    const narrative = (id: string, assetId: string, fields: Record<string, unknown>, properties: Record<string, unknown>) => {
      spine.push({ id, kind: 'narrative', assetId, startFrame: frame, durationFrames: 30, enabled: true, sourceInSec: frame / 30, sourceOutSec: frame / 30 + 1, ...fields, properties } as unknown as NarrativeTimelineClip);
      expected.set(id, legacyPlacement({ kind: 'narrative', source: sizes[assetId]!, canvas: PORTRAIT, ...(fields as object), ...(properties as object) } as LegacyPlacementInput));
      frame += 30;
    };
    for (const assetId of ['wide', 'tall']) {
      for (const treatment of treatments) {
        narrative(`${assetId}-${treatment}`, assetId, {}, { treatment });
        narrative(`${assetId}-${treatment}-sized`, assetId, {}, { treatment, treatSize: 70, treatCrop: 20 });
      }
      narrative(`${assetId}-precise`, assetId, {}, { treatment: 'punch-in', preciseFraming: { scale: 2, anchorX: 0.3, anchorY: 0.6 } });
      narrative(`${assetId}-source`, assetId, {}, { treatment: 'full', preciseFraming: { scale: 1.5, anchorX: 0.2, anchorY: 0.5, coordinateSpace: 'source-normalized' } });
      narrative(`${assetId}-framed`, assetId, { mediaFraming: FRAMING }, { treatment: 'split-l' });
      narrative(`${assetId}-boxed`, assetId, { box: { x: 0.55, y: 0.6, w: 0.4, h: 0.3 }, layout: { layout: 'presenter' }, layer: 'above' }, { treatment: 'full', preciseFraming: { scale: 1, anchorX: 0.5, anchorY: 0.4, coordinateSpace: 'source-normalized' } });
    }
    const lane: TimelineClip[] = [];
    let at = 0;
    const media = (id: string, assetId: string, fields: Record<string, unknown>) => {
      lane.push({ id, kind: 'media', assetId, startFrame: at, durationFrames: 30, enabled: true, sourceInSec: 0, sourceOutSec: 1, ...fields } as unknown as MediaTimelineClip);
      expected.set(id, legacyPlacement({ kind: 'media', source: sizes[assetId]!, canvas: PORTRAIT, ...(fields as object) } as LegacyPlacementInput));
      at += 30;
    };
    for (const assetId of ['wide', 'tall', 'still']) {
      for (const fit of [undefined, 'contain', 'cover'] as const) {
        media(`${assetId}-${fit ?? 'none'}`, assetId, { ...(fit ? { fit } : {}), mediaFraming: { transform: { scale: 1, offsetX: 0, offsetY: 0 }, crop: { top: 0, right: 0, bottom: 0, left: 0 }, rounding: 0 } });
        media(`${assetId}-${fit ?? 'none'}-anchored`, assetId, { ...(fit ? { fit } : {}), anchorX: 0.1, anchorY: 0.9, box: { x: 0.1, y: 0.2, w: 0.5, h: 0.4 } });
        media(`${assetId}-${fit ?? 'none'}-framed`, assetId, { ...(fit ? { fit } : {}), mediaFraming: FRAMING, box: { x: 0, y: 0.5, w: 1, h: 0.5 } });
      }
    }
    media('wide-video-settings', 'wide', { fit: 'cover', video: { treatment: 'corner-br', treatSize: 80, preciseFraming: { scale: 2, anchorX: 0.5, anchorY: 0.5 }, audioMuted: true } });
    const document: EditorDocumentV2 = {
      ...base,
      canvas: { ...base.canvas, width: 1080, height: 1920 },
      assets,
      timeline: {
        tracks: [
          { ...base.timeline.tracks[0]!, clips: spine },
          { id: 'broll', type: 'visual', role: 'broll', muted: false, hidden: false, locked: false, syncLocked: false, stackOrder: 1, clips: lane },
        ],
      },
    };
    return { document, expected };
  }

  const placementOf = (clip: TimelineClip): ClipPlacement => {
    const { box, crop, radius } = clip as NarrativeTimelineClip;
    return { ...(box ? { box } : {}), ...(crop ? { crop } : {}), ...(radius ? { radius } : {}) };
  };

  it('gives every clip the placement legacyPlacement computes and drops the old fields', () => {
    const { document, expected } = legacyDocument();
    const converted = withPlacements(document);
    const clips = converted.timeline.tracks.flatMap((track) => track.clips);
    expect(clips).toHaveLength(expected.size);
    for (const clip of clips) {
      expect(placementOf(clip), clip.id).toEqual(expected.get(clip.id));
      const raw = clip as unknown as Record<string, unknown> & { properties?: Record<string, unknown>; video?: Record<string, unknown> };
      for (const key of ['mediaFraming', 'fit', 'anchorX', 'anchorY']) expect(raw[key], `${clip.id}.${key}`).toBeUndefined();
      for (const key of ['treatment', 'treatSize', 'treatCrop', 'preciseFraming']) {
        expect(raw.properties?.[key], `${clip.id}.properties.${key}`).toBeUndefined();
        expect(raw.video?.[key], `${clip.id}.video.${key}`).toBeUndefined();
      }
    }
    const boxed = clips.find((clip) => clip.id === 'wide-boxed') as NarrativeTimelineClip;
    expect((boxed as unknown as { layout?: unknown }).layout).toEqual({ layout: 'presenter' });
    expect((boxed as unknown as { layer?: string }).layer).toBe('above');
    expect((clips.find((clip) => clip.id === 'wide-video-settings') as MediaTimelineClip).video).toEqual({ audioMuted: true });
  });

  it('is idempotent and leaves a converted document as it is', () => {
    const converted = withPlacements(legacyDocument().document);
    expect(withPlacements(converted)).toBe(converted);
    const parsed = parseEditorDocumentV2(converted)!;
    const byId = (document: EditorDocumentV2) => Object.fromEntries(document.timeline.tracks.flatMap((track) => track.clips.map((clip) => [clip.id, placementOf(clip)])));
    expect(byId(parsed)).toEqual(byId(converted));
  });

  it('runs when a saved project is opened', () => {
    const { document, expected } = legacyDocument();
    const parsed = parseEditorDocumentV2(JSON.parse(JSON.stringify(document)))!;
    for (const clip of parsed.timeline.tracks.flatMap((track) => track.clips)) expect(placementOf(clip), clip.id).toEqual(expected.get(clip.id));
  });
});
