import { describe, expect, it } from 'vitest';
import { videoFrameShim } from './assemble';
import { pictureDraw } from './placement';

type Draw = unknown[];

function boot(options: { backdrop?: boolean; spine?: Record<string, unknown>; width?: number; height?: number } = {}) {
  const draws: Draw[] = [];
  const blurDraws: Draw[] = [];
  let onMessage: ((event: { data: Record<string, unknown> }) => void) | undefined;
  const context = (into: Draw[]) => ({
    filter: 'none', fillStyle: '', imageSmoothingEnabled: false, imageSmoothingQuality: 'low',
    clearRect: () => {}, save: () => {}, restore: () => {}, beginPath: () => {}, rect: () => {}, clip: () => {}, fillRect: () => {},
    drawImage: (...args: unknown[]) => { into.push(args); },
  });
  const main = context(draws);
  const W = options.width ?? 1080;
  const H = options.height ?? 1920;
  const style: Record<string, string> = {};
  const mainCanvas = { width: W, height: H, style, getContext: () => main };
  const blurCanvas = { width: W / 4, height: H / 4, getContext: () => context(blurDraws) };
  const documentLike = {
    getElementById: (id: string) => (id === 'vidEl' ? mainCanvas : id === 'vidBlur' && options.backdrop ? blurCanvas : null),
    createElement: () => ({ width: 0, height: 0, getContext: () => context([]) }),
  };
  const windowLike: Record<string, unknown> = {
    ...(options.spine ? { __hfSpine: options.spine } : {}),
    addEventListener: (type: string, listener: (event: { data: Record<string, unknown> }) => void) => { if (type === 'message') onMessage = listener; },
  };
  new Function('window', 'document', videoFrameShim([], !!options.backdrop))(windowLike, documentLike);
  const push = (frame: object, data: Record<string, unknown> = {}) => onMessage?.({ data: { type: 'hf:frame', frame, t: 0, ...data } });
  return { draws, blurDraws, style, window: windowLike, push };
}

describe('the preview frame shim', () => {
  it('parses as injected into the preview frame', () => {
    expect(() => new Function(videoFrameShim([]))).not.toThrow();
  });

  it('fills the window with the source cut to its shape when nothing is placed', () => {
    const shim = boot();
    const frame = { width: 1920, height: 1080, close: () => {} };
    shim.push(frame, { sourceWidth: 1920, sourceHeight: 1080 });
    const { region } = pictureDraw({ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, {});
    expect(shim.draws.at(-1)).toEqual([frame, region.x, region.y, region.w, region.h, 0, 0, 1080, 1920]);
  });

  it('draws the region of the placement from the spine state into the whole element', () => {
    const spine = { box: { x: 0.5, y: 0.5, w: 0.4, h: 0.3 }, crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.5 }, radius: 0.02 };
    const shim = boot({ spine });
    expect(shim.style).toMatchObject({ left: '50%', top: '50%', width: '40%', height: '30%', borderRadius: `${0.02 * 1920}px` });
    const frame = { width: 1920, height: 1080, close: () => {} };
    shim.push(frame, { sourceWidth: 1920, sourceHeight: 1080 });
    const { region } = pictureDraw({ width: 1920, height: 1080 }, { width: 1080, height: 1920 }, spine);
    expect(shim.draws.at(-1)).toEqual([frame, region.x, region.y, region.w, region.h, 0, 0, 1080, 1920]);
    expect(shim.window.__vidSrc).toMatchObject({ w: 1920, h: 1080, region });
  });

  it('maps the region through the frame size when the decoded surface differs from the display size', () => {
    const shim = boot();
    const coded = { width: 1920, height: 1080, close: () => {} };
    shim.push(coded, { sourceWidth: 1080, sourceHeight: 1920 });
    expect(shim.draws.at(-1)).toEqual([coded, 0, 0, 1920, 1080, 0, 0, 1080, 1920]);
  });

  it('redraws the retained frame when the spine state changes, and only then', () => {
    const shim = boot({ spine: { box: { x: 0, y: 0, w: 1, h: 1 }, crop: null, radius: 0 } });
    const frame = { width: 1080, height: 1920, close: () => {} };
    shim.push(frame, { sourceWidth: 1080, sourceHeight: 1920, t: 2 });
    expect(shim.draws).toHaveLength(1);
    const apply = shim.window.__hfSpineApply as (state: Record<string, unknown>) => void;
    const next = { box: { x: 0, y: 0, w: 0.5, h: 1 }, crop: null, radius: 0 };
    shim.window.__hfSpine = next;
    apply(next);
    const { region } = pictureDraw({ width: 1080, height: 1920 }, { width: 1080, height: 1920 }, { box: next.box });
    expect(shim.draws).toHaveLength(2);
    expect(shim.draws[1]).toEqual([frame, region.x, region.y, region.w, region.h, 0, 0, 1080, 1920]);
    apply(next);
    expect(shim.draws).toHaveLength(2);
    expect(shim.style.width).toBe('50%');
  });

  it('paints the blurred copy over the whole canvas only when the backdrop is on', () => {
    const off = boot();
    off.push({ width: 1080, height: 1920, close: () => {} }, { sourceWidth: 1080, sourceHeight: 1920 });
    expect(off.blurDraws).toEqual([]);
    const on = boot({ backdrop: true, spine: { box: { x: 0.2, y: 0.2, w: 0.6, h: 0.3 }, crop: null, radius: 0 } });
    on.push({ width: 1080, height: 1920, close: () => {} }, { sourceWidth: 1080, sourceHeight: 1920 });
    expect(on.blurDraws.length).toBeGreaterThan(0);
    const blurred = on.blurDraws.at(-1)!;
    expect(blurred[1]).toBeLessThan(0);
    expect(blurred[3]).toBeGreaterThan(1080 / 4);
  });
});
