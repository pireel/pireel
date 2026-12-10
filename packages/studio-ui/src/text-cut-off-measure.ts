import { assembleHtml, validateComposition, type Composition, type SupplementalVisualMediaClip, type VideoShotTimelinePlacement } from '@pireel/studio-engine/composition';
import type { EditorDocumentV2 } from '@pireel/studio-engine/editor-document/types';
import { lookPieceOf } from '@pireel/studio-engine/look';
import { compositionAtMoments } from './client-export';
import { componentSettledAtSec } from '@pireel/studio-engine/component-settle';
import { injectPreviewRuntime } from './sample-composition';
import { isSentenceCaption } from '@pireel/studio-engine/composition-core';
import { cutOffTexts, type TextLine, type TextRect } from './text-cut-off';
import { haloOf, READS_WELL, textContrasts, type FramePixels, type Rgb, type TextInk, type TextOnScreen } from './text-contrast';

const INLINE = new Set(['inline', 'inline-block', 'inline-flex', 'inline-grid', 'inline-table', 'contents', 'ruby', 'ruby-text']);
const BATCH = 12;

type Win = Window & typeof globalThis;

const clips = (value: string) => value !== 'visible' && value !== '';

const CAPTION_PROBES = 8;

let colorPad: CanvasRenderingContext2D | null = null;
const parsedColors = new Map<string, { color: Rgb; alpha: number } | null>();

export function cssColor(value: string): { color: Rgb; alpha: number } | null {
  const key = value.trim();
  if (parsedColors.has(key)) return parsedColors.get(key)!;
  let parsed: { color: Rgb; alpha: number } | null = null;
  if (key && key !== 'none' && (typeof CSS === 'undefined' || CSS.supports('color', key))) {
    if (!colorPad) {
      const canvas = document.createElement('canvas');
      canvas.width = 1;
      canvas.height = 1;
      colorPad = canvas.getContext('2d', { willReadFrequently: true });
    }
    if (colorPad) {
      colorPad.clearRect(0, 0, 1, 1);
      colorPad.fillStyle = key;
      colorPad.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = colorPad.getImageData(0, 0, 1, 1).data;
      parsed = { color: [r!, g!, b!], alpha: a! / 255 };
    }
  }
  parsedColors.set(key, parsed);
  return parsed;
}

function inkOf(cs: CSSStyleDeclaration, opacity: number, fontPx: number, k: number): TextInk | undefined {
  const fill = cssColor(cs.getPropertyValue('-webkit-text-fill-color') || cs.color);
  if (!fill) return undefined;
  const halo = haloOf({
    textShadow: cs.textShadow,
    strokeWidthPx: (parseFloat(cs.getPropertyValue('-webkit-text-stroke-width')) || 0) * k,
    strokeColor: cs.getPropertyValue('-webkit-text-stroke-color'),
    fontPx,
    parseColor: cssColor,
  });
  return { color: fill.color, alpha: fill.alpha * opacity, ...(halo ? { halo: { color: halo.color, alpha: halo.alpha * opacity } } : {}) };
}

function translated(win: Win, style: CSSStyleDeclaration): boolean {
  if (style.transform && style.transform !== 'none') {
    try {
      const matrix = new win.DOMMatrix(style.transform);
      if (Math.abs(matrix.m41) > 1 || Math.abs(matrix.m42) > 1) return true;
    } catch {}
  }
  const translate = (style as CSSStyleDeclaration & { translate?: string }).translate;
  return !!translate && translate !== 'none' && translate.split(/\s+/).some((part) => Math.abs(parseFloat(part)) > 1);
}

export function textLinesIn(win: Win, container: Element, stop: Element): { groups: string[]; lines: TextLine[] } {
  const styles = new Map<Element, CSSStyleDeclaration>();
  const style = (el: Element) => {
    let known = styles.get(el);
    if (!known) { known = win.getComputedStyle(el); styles.set(el, known); }
    return known;
  };
  const opacity = new Map<Element, number>();
  const opacityOf = (el: Element): number => {
    const known = opacity.get(el);
    if (known !== undefined) return known;
    const cs = style(el);
    const own = cs.display === 'none' ? 0 : parseFloat(cs.opacity || '1');
    const value = (Number.isFinite(own) ? own : 1) * (el === container || !el.parentElement ? 1 : opacityOf(el.parentElement));
    opacity.set(el, value);
    return value;
  };
  const canvas = stop.getBoundingClientRect();
  const visibleOf = new Map<Element, { visible: TextRect | null; clipper: Element | null }>();
  const regionOf = (from: Element): { visible: TextRect | null; clipper: Element | null } => {
    const known = visibleOf.get(from);
    if (known) return known;
    let left = canvas.left;
    let top = canvas.top;
    let right = canvas.right;
    let bottom = canvas.bottom;
    let clipper: Element | null = null;
    for (let el: Element | null = from; el; el = el === stop ? null : el.parentElement) {
      const cs = style(el);
      const x = clips(cs.overflowX);
      const y = clips(cs.overflowY);
      if (!x && !y) continue;
      clipper ??= el;
      const r = el.getBoundingClientRect();
      const html = el as HTMLElement;
      const k = html.offsetWidth > 0 ? r.width / html.offsetWidth : 1;
      const border = (side: string) => (parseFloat(cs.getPropertyValue(`border-${side}-width`)) || 0) * k;
      if (x) { left = Math.max(left, r.left + border('left')); right = Math.min(right, r.right - border('right')); }
      if (y) { top = Math.max(top, r.top + border('top')); bottom = Math.min(bottom, r.bottom - border('bottom')); }
    }
    const region = { visible: right - left > 0.5 && bottom - top > 0.5 ? { x: left, y: top, w: right - left, h: bottom - top } : null, clipper };
    visibleOf.set(from, region);
    return region;
  };
  const groupIndex = new Map<Element, number>();
  const groups: string[] = [];
  const lines: TextLine[] = [];
  const doc = container.ownerDocument;
  const walker = doc.createTreeWalker(container, win.NodeFilter.SHOW_TEXT);
  const range = doc.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (!node.nodeValue?.trim()) continue;
    const parent = node.parentElement;
    if (!parent || parent.tagName === 'STYLE' || parent.tagName === 'SCRIPT' || parent instanceof win.SVGElement) continue;
    if (style(parent).visibility !== 'visible' || opacityOf(parent) < 0.1) continue;
    let owner: Element = parent;
    while (owner !== container && owner.parentElement && INLINE.has(style(owner).display)) owner = owner.parentElement;
    let group = groupIndex.get(owner);
    if (group === undefined) {
      group = groups.length;
      groups.push(owner.textContent ?? '');
      groupIndex.set(owner, group);
    }
    const { visible, clipper } = regionOf(parent);
    let moved = false;
    for (let el: Element | null = parent; el && el !== clipper; el = el === stop ? null : el.parentElement) {
      if (translated(win, style(el))) { moved = true; break; }
    }
    const cs = style(parent);
    const html = parent as HTMLElement;
    const shown = parent.getBoundingClientRect().height;
    const k = html.offsetHeight > 0 && shown > 0 ? shown / html.offsetHeight : 1;
    const fontPx = (parseFloat(cs.fontSize) || 0) * k;
    const spacingPx = (parseFloat(cs.letterSpacing) || 0) * k;
    const ink = inkOf(cs, opacityOf(parent), fontPx, k);
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) {
      if (r.width < 0.5 || r.height < 0.5) continue;
      lines.push({ group, rect: { x: r.left, y: r.top, w: r.width, h: r.height }, visible, fontPx, spacingPx, moved, ...(ink ? { ink } : {}) });
    }
  }
  return { groups, lines };
}

function loadPage(html: string, width: number, height: number): Promise<HTMLIFrameElement> {
  return new Promise((resolve, reject) => {
    const iframe = document.createElement('iframe');
    iframe.style.cssText = `position:absolute;left:${-(width + 1000)}px;top:0;width:${width}px;height:${height}px;border:0;`;
    iframe.srcdoc = html;
    iframe.addEventListener('load', () => resolve(iframe), { once: true });
    iframe.addEventListener('error', () => { iframe.remove(); reject(new Error('the page did not load')); }, { once: true });
    document.body.appendChild(iframe);
  });
}

interface TextProbe { blockId: string; atSec: number }
interface MeasuredText { groups: string[]; lines: TextLine[] }

const fromOrigin = (rect: TextRect, origin: DOMRect): TextRect => ({ x: rect.x - origin.left, y: rect.y - origin.top, w: rect.w, h: rect.h });

export async function measureText(opts: {
  comp: Composition;
  videoPlacements?: readonly VideoShotTimelinePlacement[];
  visualMediaClips?: readonly SupplementalVisualMediaClip[];
  probes: readonly TextProbe[];
}): Promise<Record<string, MeasuredText>> {
  const out: Record<string, MeasuredText> = {};
  if (!opts.probes.length || validateComposition(opts.comp).length) return out;
  for (let start = 0; start < opts.probes.length; start += BATCH) {
    const batch = opts.probes.slice(start, start + BATCH);
    const shown = compositionAtMoments(opts.comp, batch.map((probe) => probe.atSec));
    const iframe = await loadPage(injectPreviewRuntime(assembleHtml(shown, undefined, opts.videoPlacements, opts.visualMediaClips)), opts.comp.width, opts.comp.height);
    try {
      const win = iframe.contentWindow as (Win & { __hfPreview?: { seekTimelines(t: number): void } }) | null;
      const doc = iframe.contentDocument;
      const root = doc?.getElementById('root');
      if (!win || !doc || !root || !win.__hfPreview) continue;
      await doc.fonts.ready;
      for (const probe of batch) {
        win.__hfPreview.seekTimelines(probe.atSec);
        const container = doc.getElementById(probe.blockId);
        if (!container) continue;
        for (let pass = 0; pass < 4; pass += 1) {
          container.getBoundingClientRect();
          await doc.fonts.ready;
          if (doc.fonts.status === 'loaded') break;
        }
        const origin = root.getBoundingClientRect();
        const { groups, lines } = textLinesIn(win, container, root);
        if (lines.length) out[probe.blockId] = { groups, lines: lines.map((line) => ({ ...line, rect: fromOrigin(line.rect, origin), visible: line.visible ? fromOrigin(line.visible, origin) : null })) };
      }
    } finally {
      iframe.remove();
    }
  }
  return out;
}

export function graphicClipsOnScreen(document: EditorDocumentV2, only?: readonly string[]) {
  const fps = document.canvas.fps;
  const wanted = only ? new Set(only) : null;
  const captions = document.semantics.managedCaptionTrackId;
  return document.timeline.tracks.flatMap((track) => (track.hidden || track.id === captions ? [] : track.clips.flatMap((clip) => {
    if (clip.kind !== 'graphic' || clip.enabled === false || (wanted && !wanted.has(clip.id))) return [];
    const startSec = clip.startFrame / fps;
    const durationSec = clip.durationFrames / fps;
    return [{ id: clip.id, block: clip.block, atSec: componentSettledAtSec({ startSec, durationSec, motion: clip.block.motion }) }];
  })));
}

export type CaptureBehindText = (atSec: number, css: string) => Promise<FramePixels | null>;

export function hiddenTextCss(blockId: string): string {
  const id = `[id="${blockId.replace(/["\\]/g, '\\$&')}"]`;
  return `${id}, ${id} * { -webkit-text-fill-color: transparent !important; text-shadow: none !important; -webkit-text-stroke-color: transparent !important; text-decoration-color: transparent !important; }`;
}

export function captionMoments(comp: Composition, count = CAPTION_PROBES): Array<{ id: string; atSec: number }> {
  const cues = comp.blocks.filter(isSentenceCaption).sort((a, b) => a.startSec - b.startSec);
  if (!cues.length) return [];
  const picked = cues.length <= count ? cues : Array.from({ length: count }, (_, index) => cues[Math.floor(((index + 0.5) * cues.length) / count)]!);
  return [...new Set(picked)].map((cue) => ({ id: cue.id, atSec: cue.startSec + cue.durationSec * 0.6 }));
}

export async function textOnScreen(
  document: EditorDocumentV2,
  timeline: { composition: Composition; placements?: readonly VideoShotTimelinePlacement[]; visualMediaClips?: readonly SupplementalVisualMediaClip[] },
  capture: CaptureBehindText | null,
  only?: readonly string[],
  options: { captions?: boolean } = {},
): Promise<TextOnScreen> {
  const graphics = graphicClipsOnScreen(document, only);
  const captions = options.captions ? captionMoments(timeline.composition) : [];
  if (!graphics.length && !captions.length) return { cutOff: [], lowContrast: [], captions: [] };
  const { width: W, height: H } = timeline.composition;
  const fps = document.canvas.fps;
  const measured = await measureText({
    comp: timeline.composition,
    videoPlacements: timeline.placements,
    visualMediaClips: timeline.visualMediaClips,
    probes: [...graphics.map((graphic) => ({ blockId: graphic.id, atSec: graphic.atSec })), ...captions.map((cue) => ({ blockId: cue.id, atSec: cue.atSec }))],
  });
  const behind = async (blockId: string, atSec: number) => {
    const text = measured[blockId];
    if (!capture || !text?.lines.some((line) => line.ink)) return [];
    const pixels = await capture(atSec, hiddenTextCss(blockId)).catch(() => null);
    return pixels ? textContrasts(text.groups, text.lines, pixels) : [];
  };
  const out: TextOnScreen = { cutOff: [], lowContrast: [], captions: [] };
  for (const graphic of graphics) {
    const text = measured[graphic.id];
    if (!text) continue;
    const piece = lookPieceOf(graphic.block.templateId) ?? graphic.block.label ?? graphic.block.templateId;
    const frame = Math.round(graphic.atSec * fps);
    const cut = cutOffTexts(text.groups, text.lines);
    if (cut.length) {
      const box = graphic.block.box ?? { x: 0, y: 0, w: 1, h: 1 };
      out.cutOff.push({ clipId: graphic.id, piece, frame, box: { x: box.x * W, y: box.y * H, w: box.w * W, h: box.h * H }, texts: cut });
    }
    const low = (await behind(graphic.id, graphic.atSec)).filter((reading) => reading.ratio < READS_WELL).sort((a, b) => a.ratio - b.ratio);
    if (low.length) out.lowContrast.push({ clipId: graphic.id, piece, frame, texts: low });
  }
  for (const cue of captions) {
    const worst = (await behind(cue.id, cue.atSec)).sort((a, b) => a.ratio - b.ratio)[0];
    if (worst && worst.ratio < READS_WELL) out.captions.push({ ...worst, frame: Math.round(cue.atSec * fps) });
  }
  return out;
}
