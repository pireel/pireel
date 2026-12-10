/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import {
  assembleHtml,
  emptyComposition,
  pictureDraw,
  supplementalVisualDraw,
  type Composition,
  type PictureRect,
  type SupplementalVisualMediaClip,
} from '@pireel/studio-engine/composition';
import { placementAtKeys } from '@pireel/studio-engine/placement';
import { cameraMoveKeys } from '@pireel/studio-engine/camera-move';
import { readSpineState, spinePictureDraw } from './client-export';
import { regionPlacement } from './export-visual-media';

const GSAP = readFileSync(resolve(__dirname, '../../studio-engine/src/vendor/gsap.min.js'), 'utf8');
const W = 1080;
const H = 1920;

type PreviewWindow = Window & {
  gsap?: unknown;
  __timelines?: Record<string, { time(t: number): void }>;
  __vidSrc?: { region: PictureRect } | null;
};

const win = () => window as unknown as PreviewWindow;

function runDocument(html: string): void {
  const body = /<div id="root"[^>]*>([\s\S]*)<\/div>\n<script src=/.exec(html)![1]!;
  document.body.innerHTML = `<div id="root" style="position:relative;width:${W}px;height:${H}px">${body}</div>`;
  if (!win().gsap) new Function(GSAP).call(window);
  win().__timelines = {};
  const inline = /<script>\nwindow\.__timelines = [\s\S]*?\n([\s\S]*)\n<\/script>\n<\/body>/.exec(html)![1]!;
  new Function(inline)();
}

const px = (value: string, total: number) => (value.endsWith('%') ? (parseFloat(value) / 100) * total : parseFloat(value));
const close = (actual: PictureRect, expected: PictureRect, digits = 3) => {
  for (const key of ['x', 'y', 'w', 'h'] as const) expect(actual[key], key).toBeCloseTo(expected[key], digits);
};

beforeAll(() => {
  const paint = new Proxy({}, { get: (_target, key) => (key === 'canvas' ? undefined : () => undefined) });
  HTMLCanvasElement.prototype.getContext = function getContext(kind: string) {
    return kind === '2d' ? paint : null;
  } as typeof HTMLCanvasElement.prototype.getContext;
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', { configurable: true, get(this: HTMLElement) { return px(this.style.width || '0', W); } });
  Object.defineProperty(HTMLElement.prototype, 'offsetHeight', { configurable: true, get(this: HTMLElement) { return px(this.style.height || '0', H); } });
});

afterEach(() => {
  document.body.innerHTML = '';
  delete (window as { __hfSpine?: unknown }).__hfSpine;
});

describe('preview and export place a picture the same way', () => {
  it('draws a cropped spine piece pushing in and sliding in its box at the same window and region mid-move', () => {
    const box = { x: 0.6, y: 0.68, w: 0.36, h: 0.2 };
    const crop = { x: 0.2, y: 0.05, w: 0.5, h: 0.7 };
    const moved = { x: 0.1, y: 0.1, w: 0.5, h: 0.3 };
    const punch = cameraMoveKeys({ box, crop }, { width: 1920, height: 1080 }, { width: W, height: H }, 30, 120, { preset: 'punch', atFrame: 30, scale: 1.5, anchorX: 0.3, anchorY: 0.7 });
    const keys = [...punch.map(({ frame, ...key }) => ({ atSec: frame / 30, ...key })), { atSec: 0, box }, { atSec: 2, box: moved }];
    const comp: Composition = {
      ...emptyComposition(),
      width: W,
      height: H,
      video: { url: 'blob:talk', durationSec: 4, sourceWidth: 1920, sourceHeight: 1080 },
      shots: [{ id: 's1', srcStart: 0, srcEnd: 4, box, crop, radius: 0.03, placementKeys: keys }],
    };
    runDocument(assembleHtml(comp));
    win().__timelines!.vid!.time(1.1);
    window.dispatchEvent(new MessageEvent('message', { data: { type: 'hf:frame', frame: { width: 960, height: 540, close() {} }, sourceWidth: 1920, sourceHeight: 1080, t: 1.1, elKey: 'main', srcT: 1.1 } }));

    const element = document.getElementById('vidEl')!;
    const previewWindow = { x: px(element.style.left, W), y: px(element.style.top, H), w: px(element.style.width, W), h: px(element.style.height, H) };
    const previewRegion = win().__vidSrc!.region;
    const exported = spinePictureDraw(readSpineState(window), { width: 1920, height: 1080 }, { width: W, height: H });

    close(exported.window, previewWindow);
    close(exported.region, previewRegion);
    expect(exported.radius).toBeCloseTo(parseFloat(element.style.borderRadius), 3);
    const placed = placementAtKeys({ box, crop, radius: 0.03 }, keys.map(({ atSec, ...key }) => ({ frame: atSec, ...key })), 1.1);
    const expected = pictureDraw({ width: 1920, height: 1080 }, { width: W, height: H }, placed);
    close(exported.window, expected.window);
    close(exported.region, expected.region);
    const still = pictureDraw({ width: 1920, height: 1080 }, { width: W, height: H }, { box, crop });
    expect(exported.region.w).toBeLessThan(still.region.w * 0.95);
    expect(exported.region.w).toBeGreaterThan(still.region.w / 1.5);
    expect(exported.window.x).toBeLessThan(box.x * W - 1);
  });

  it('draws a cropped B-roll still with box keys at the same place mid-move', () => {
    const visual: SupplementalVisualMediaClip = {
      clipId: 'still', trackId: 'broll', stackOrder: 2, kind: 'image', source: 'https://cdn.test/still.jpg',
      sourceWidth: 1600, sourceHeight: 900, startSec: 0, endSec: 4, sourceInSec: 0, sourceOutSec: 4, muted: true,
      box: { x: 0.1, y: 0.1, w: 0.4, h: 0.3 },
      crop: { x: 0.2, y: 0.1, w: 0.5, h: 0.6 },
      radius: 0.02,
      keyframes: { placement: [{ atSec: 0, box: { x: 0.1, y: 0.1, w: 0.4, h: 0.3 } }, { atSec: 2, box: { x: 0.5, y: 0.6, w: 0.45, h: 0.25 } }] },
    };
    runDocument(assembleHtml({ ...emptyComposition(), width: W, height: H }, undefined, [], [visual]));
    win().__timelines!['hf-visual-still']!.time(1);

    const wrap = document.getElementById('hf-visual-still')!;
    const media = document.getElementById('hf-visual-still-media')!;
    const previewWindow = { x: px(wrap.style.left, W), y: px(wrap.style.top, H), w: px(wrap.style.width, W), h: px(wrap.style.height, H) };
    const previewPicture = {
      x: previewWindow.x + parseFloat(media.style.left),
      y: previewWindow.y + parseFloat(media.style.top),
      w: parseFloat(media.style.width),
      h: parseFloat(media.style.height),
    };
    const exported = supplementalVisualDraw(visual, 1, { width: 1600, height: 900 }, { width: W, height: H });

    close(exported.window, previewWindow, 2);
    close(regionPlacement(exported, 1600, 900), previewPicture, 2);
    expect(exported.radius).toBeCloseTo(parseFloat(wrap.style.borderRadius), 3);
    close(exported.window, { x: 0.3 * W, y: 0.35 * H, w: 0.425 * W, h: 0.275 * H }, 2);
  });

  it('pushes in on a B-roll still the same way mid-move', () => {
    const keys = cameraMoveKeys({}, { width: 1600, height: 900 }, { width: W, height: H }, 30, 120, { preset: 'in-out', atFrame: 0, scale: 1.4, anchorX: 0.3, anchorY: 0.6 });
    const visual: SupplementalVisualMediaClip = {
      clipId: 'still', trackId: 'broll', stackOrder: 2, kind: 'image', source: 'https://cdn.test/still.jpg',
      sourceWidth: 1600, sourceHeight: 900, startSec: 1, endSec: 5, sourceInSec: 0, sourceOutSec: 4, muted: true,
      keyframes: { placement: keys.map(({ frame, ...key }) => ({ atSec: frame / 30, ...key })) },
    };
    runDocument(assembleHtml({ ...emptyComposition(), width: W, height: H }, undefined, [], [visual]));
    win().__timelines!['hf-visual-still']!.time(0.7);

    const wrap = document.getElementById('hf-visual-still')!;
    const media = document.getElementById('hf-visual-still-media')!;
    const previewWindow = { x: px(wrap.style.left, W), y: px(wrap.style.top, H), w: px(wrap.style.width, W), h: px(wrap.style.height, H) };
    const previewPicture = {
      x: previewWindow.x + parseFloat(media.style.left),
      y: previewWindow.y + parseFloat(media.style.top),
      w: parseFloat(media.style.width),
      h: parseFloat(media.style.height),
    };
    const exported = supplementalVisualDraw(visual, 1.7, { width: 1600, height: 900 }, { width: W, height: H });

    close(exported.window, previewWindow, 2);
    close(regionPlacement(exported, 1600, 900), previewPicture, 2);
    const still = pictureDraw({ width: 1600, height: 900 }, { width: W, height: H }, {});
    const expected = pictureDraw({ width: 1600, height: 900 }, { width: W, height: H }, placementAtKeys({}, keys, 21));
    close(exported.region, expected.region, 3);
    expect(exported.region.w).toBeLessThan(still.region.w - 1);
  });
});
