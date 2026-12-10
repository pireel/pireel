import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { assembleBlockHtml, emptyComposition, newBlock, type Block } from '@pireel/studio-engine/composition';
import { n } from '@pireel/studio-engine/composition-core';
import { PREVIEW_RUNTIME } from './sample-composition';

describe('preview runtime', () => {
  it('contains only syntactically valid inline scripts', () => {
    const scripts = [...PREVIEW_RUNTIME.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
    expect(scripts).toHaveLength(2);
    for (const script of scripts) {
      expect(() => new Function(script)).not.toThrow();
    }
  });

  it('maps a resized generated component through its authored scene clock', () => {
    expect(PREVIEW_RUNTIME).toContain("num(el, 'data-authored-duration', d)");
    expect(PREVIEW_RUNTIME).toContain('local * authored / d');
  });

  it('does not let overflow autofit shrink readable type below the shared floor', () => {
    expect(PREVIEW_RUNTIME).toContain('minReadableFontPx = 24');
    expect(PREVIEW_RUNTIME).toContain('Math.max(rawFit, readableFloor)');
  });

  it('moves component content live while preserving one-shot parent commits', () => {
    expect(PREVIEW_RUNTIME).toContain("nudge.el.style.translate = (nudge.bx + dx)");
    expect(PREVIEW_RUNTIME).toContain("sel2.style.translate = ''");
    expect(PREVIEW_RUNTIME).toContain("post({ type: 'boxDragEnd'");
  });

  it('keeps native media placement and selection on dedicated runtime channels', () => {
    expect(PREVIEW_RUNTIME).toContain("d.type === 'hf:spinePlacement'");
    expect(PREVIEW_RUNTIME).toContain("d.type === 'hf:visualPlacement'");
    expect(PREVIEW_RUNTIME).toContain("d.type === 'hf:pickAt'");
    expect(PREVIEW_RUNTIME).toContain("post({ type: 'selectVisual', clipId:");
    expect(PREVIEW_RUNTIME).toContain("!el.hasAttribute('data-hf-visual-clip')");
  });

  it('keeps selected-media click-through hit testing inside the control runtime scope', () => {
    const scripts = [...PREVIEW_RUNTIME.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((match) => match[1]);
    const controlRuntime = scripts[0]!;
    const pickAt = controlRuntime.slice(controlRuntime.indexOf("d.type === 'hf:pickAt'"), controlRuntime.indexOf("d.type === 'hf:vidTimeline'"));

    expect(controlRuntime).toContain('function closestSelectableComp(el)');
    expect(pickAt).toContain('closestSelectableComp(pe)');
    expect(pickAt).toContain("fpost({ type: 'selectVisual'");
    expect(pickAt).toContain("fpost({ type: 'select'");
  });

  it('hot-swaps media motion timelines without replacing the media node or killing timeline-owned tweens', () => {
    const controlRuntime = [...PREVIEW_RUNTIME.matchAll(/<script>([\s\S]*?)<\/script>/g)][0]![1]!;
    const preview = controlRuntime.slice(
      controlRuntime.indexOf("d.type === 'hf:animPreview'"),
      controlRuntime.indexOf("d.type === 'hf:capStyle'"),
    );

    expect(controlRuntime).toContain("d.type === 'hf:blockTimeline'");
    expect(controlRuntime).toContain('animPreviewTweens[d.id]');
    expect(preview).not.toContain('killTweensOf(apT)');
  });

  it('holds a component whose motion is off at its settled moment for the whole clip', async () => {
    // @ts-expect-error jsdom is a test-only runtime dependency without declarations in this workspace.
    const { JSDOM } = await import('jsdom');
    const gsap = readFileSync(resolve(__dirname, '../../studio-engine/src/vendor/gsap.min.js'), 'utf8');
    const controlRuntime = [...PREVIEW_RUNTIME.matchAll(/<script>([\s\S]*?)<\/script>/g)][0]![1]!;
    const base: Block = {
      ...newBlock('custom', { startSec: 1, durationSec: 4 }),
      id: 'b1',
      slots: { innerHtml: '<span class="t">Hi</span>', timelineBody: "tl.from('#b1 .t',{autoAlpha:0,y:20,duration:0.5},0.1);tl.to('#b1 .t',{autoAlpha:0,duration:0.3},3.6);" },
    };
    const opacityAt = (motion: Block['motion'] | undefined, times: number[]) => {
      const block: Block = { ...base, ...(motion ? { motion } : {}) };
      const { html, timelineBody } = assembleBlockHtml(block, { ...emptyComposition(), blocks: [block] });
      const dom = new JSDOM(`<!doctype html><body><div id="root" data-composition-id="root">${html}</div></body>`, { pretendToBeVisual: true, runScripts: 'outside-only' });
      dom.window.eval(gsap);
      dom.window.eval(`window.__timelines = { b1: (function () { var tl = gsap.timeline({ paused: true }); ${timelineBody}\nreturn tl; })() };`);
      dom.window.eval(controlRuntime);
      const target = dom.window.document.querySelector('#b1 .t') as HTMLElement;
      const out = times.map((time) => {
        dom.window.__hfPreview.seekTimelines(time);
        return target.style.opacity;
      });
      dom.window.close();
      return out;
    };

    expect(opacityAt(undefined, [1, 3, 4.98])).toEqual(['0', '1', '0']);
    expect(opacityAt({ speed: 2, delaySec: 1, off: true }, [1, 3, 4.98])).toEqual(['1', '1', '1']);
  });

  it('holds at the moment a component names as settled, so what it reveals late is shown and its exit is not', async () => {
    // @ts-expect-error jsdom is a test-only runtime dependency without declarations in this workspace.
    const { JSDOM } = await import('jsdom');
    const gsap = readFileSync(resolve(__dirname, '../../studio-engine/src/vendor/gsap.min.js'), 'utf8');
    const controlRuntime = [...PREVIEW_RUNTIME.matchAll(/<script>([\s\S]*?)<\/script>/g)][0]![1]!;
    const shown = (label: string) => {
      const block: Block = {
        ...newBlock('custom', { startSec: 0, durationSec: 4 }),
        id: 'b1',
        motion: { off: true },
        slots: { innerHtml: '<span class="late">3</span>', timelineBody: `tl.from('#b1 .late',{autoAlpha:0,duration:0.2},3.0);tl.to('#b1 .late',{autoAlpha:0,duration:0.3},3.6);${label}` },
      };
      const { html, timelineBody } = assembleBlockHtml(block, { ...emptyComposition(), blocks: [block] });
      const dom = new JSDOM(`<!doctype html><body><div id="root" data-composition-id="root">${html}</div></body>`, { pretendToBeVisual: true, runScripts: 'outside-only' });
      dom.window.eval(gsap);
      dom.window.eval(`window.__timelines = { b1: (function () { var tl = gsap.timeline({ paused: true }); ${timelineBody}\nreturn tl; })() };`);
      dom.window.eval(controlRuntime);
      const target = dom.window.document.querySelector('#b1 .late') as HTMLElement;
      const out = [0, 2, 3.9].map((time) => {
        dom.window.__hfPreview.seekTimelines(time);
        return target.style.opacity;
      });
      dom.window.close();
      return out;
    };

    expect(shown('')).toEqual(['0', '0', '0']);
    expect(shown("tl.addLabel('settled',3.6);")).toEqual(['1', '1', '1']);
  });

  it('forwards a selected-media click to the overlaid component hit inside the iframe', async () => {
    // @ts-expect-error jsdom is a test-only runtime dependency without declarations in this workspace.
    const { JSDOM } = await import('jsdom');
    const controlRuntime = [...PREVIEW_RUNTIME.matchAll(/<script>([\s\S]*?)<\/script>/g)][0]![1]!;
    const dom = new JSDOM(
      '<!doctype html><body><div id="root" data-composition-id="root"><div id="overlay" data-composition-id="overlay"><span id="target"></span></div></div></body>',
      { pretendToBeVisual: true, runScripts: 'outside-only' },
    );
    const postMessage = vi.fn();
    Object.defineProperty(dom.window, 'postMessage', { configurable: true, value: postMessage });
    const target = dom.window.document.getElementById('target')!;
    Object.defineProperty(dom.window.document, 'elementFromPoint', { configurable: true, value: () => target });

    dom.window.eval(controlRuntime);
    postMessage.mockClear();
    dom.window.dispatchEvent(new dom.window.MessageEvent('message', { data: { type: 'hf:pickAt', x: 0.5, y: 0.5 } }));

    expect(postMessage).toHaveBeenCalledWith({ source: 'hf', type: 'select', blockId: 'overlay', part: 'main' }, '*');
    dom.window.close();
  });

  it('shows a frame-aligned layer on exactly its own frames despite millisecond-rounded attributes', async () => {
    // @ts-expect-error jsdom is a test-only runtime dependency without declarations in this workspace.
    const { JSDOM } = await import('jsdom');
    const controlRuntime = [...PREVIEW_RUNTIME.matchAll(/<script>([\s\S]*?)<\/script>/g)][0]![1]!;
    const fps = 30;
    const timing = (start: number, frames: number) => `data-start="${n(start / fps)}" data-duration="${n(frames / fps)}"`;
    const dom = new JSDOM(
      `<!doctype html><body><div id="root" data-composition-id="root">`
        + `<div id="backdrop" data-composition-id="backdrop" ${timing(5207, 83)}></div>`
        + `<div id="early" data-composition-id="early" ${timing(5291, 30)}></div>`
        + `<video id="pip" ${timing(5207, 83)}></video>`
        + `</div></body>`,
      { pretendToBeVisual: true, runScripts: 'outside-only' },
    );
    dom.window.eval(controlRuntime);
    const shown = (id: string, frame: number) => {
      dom.window.__hfPreview.seekTimelines(frame / fps);
      return dom.window.document.getElementById(id)!.style.visibility;
    };

    expect(shown('backdrop', 5206)).toBe('hidden');
    expect(shown('backdrop', 5207)).toBe('visible');
    expect(shown('backdrop', 5289)).toBe('visible');
    expect(shown('backdrop', 5290)).toBe('hidden');
    expect(shown('pip', 5290)).toBe('hidden');
    expect(shown('early', 5290)).toBe('hidden');
    expect(shown('early', 5291)).toBe('visible');
    dom.window.close();
  });

  it('resolves device-local image locators inside image and CSS slots', () => {
    expect(PREVIEW_RUNTIME).toContain("d.type === 'hf:imageFile'");
    expect(PREVIEW_RUNTIME).toContain("'pireel-local-image:' + encodeURIComponent");
    expect(PREVIEW_RUNTIME).toContain("document.querySelectorAll('img[src]')");
    expect(PREVIEW_RUNTIME).toContain("document.querySelectorAll('[style]')");
    expect(PREVIEW_RUNTIME).toContain("document.querySelectorAll('style')");
  });
});
