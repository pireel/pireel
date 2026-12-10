import { BASE_CAPTION_FONT_PX } from './caption-presets';
import { SHARED_SHEET_ATTRIBUTE, compileComponentStyles, sharedSheetPlaceholder } from './component-styles';

import { getTheme, themeVarsCss, varsDeclCss } from './theme';
import { editedDuration, spans } from './trim';
import {
  type Block,
  type Composition,
  transitionWindows,
  escapeAttr,
  isSentenceCaption,
  n,
  pct,
  renderBlock,
  resolveCaptionStyle,
  shotFilterCss,
  videoTrackShots,
  videoFrameTimelineBody,
} from './composition-core';
import { GL_MIXER_SRC, TRANSITION_GLSL, glDirection } from './transition-gl';
import { isLookTemplate, lookFontIds, lookHeadHtml, lookPieceOf } from './look';
import { captionTemplateFontIds, captionTemplateHeadHtml, captionTemplateProps } from './caption-template';
import { SOURCE_BACKDROP_FUNCTION } from './source-framing';
import { PICTURE_DRAW_FUNCTION, PLACEMENT_AT_FUNCTION, isFullBox } from './placement';
import { compositionVisualLayerPlan, type SupplementalVisualMediaClip } from './visual-layer-plan';
import { BLOCK_TEXT_BASELINE_PX } from './block-typography';
import { componentSettledLocalSec } from './component-settle';
import { webFontStylesheetUrls } from './font-library';
import { googleFontsUrl } from './google-fonts';
import { displayFontContext, displayTextFontCss } from './display-text-presets';
import { blockPropsSchema, componentPropsAttrs, componentPropsFontIds, componentPropsInlineCss, parseComponentProps, resolveComponentProps } from './component-props';


export const STUDIO_FONTS_HREF =
  'https://fonts.googleapis.com/css2?family=Noto+Sans+SC:wght@400;500;700;900&family=Noto+Serif+SC:wght@700;900&family=IBM+Plex+Mono:wght@500;600&display=swap';

function seamCaptionYPct(seam: number, scale: number | undefined, height: number) {
  const line = BASE_CAPTION_FONT_PX * (scale ?? 1) * 1.4;
  return seam * 100 + line / 2 / Math.max(1, height) * 100;
}

function usedTransitionGlsl(transitions: readonly { effect: string }[]): Record<string, string> {
  const used: Record<string, string> = {};
  for (const { effect } of transitions) {
    const glsl = (TRANSITION_GLSL as Record<string, string>)[effect];
    if (glsl) used[effect] = glsl;
  }
  return used;
}

export function videoFrameShim(transitions: { s: number; e: number; cut: number; effect: string; dx: number; dy: number }[], backdrop = false): string {
  return `window.__parentClock = true;
(function(){
  var c = document.getElementById('vidEl');
  if (!c || !c.getContext) return;
  var ctx = c.getContext('2d');
  if (!ctx) return;
  var W = c.width, H = c.height;
  var TRS = ${JSON.stringify(transitions)};
  var MIX = null;
  try { MIX = (${GL_MIXER_SRC})(W, H, ${JSON.stringify(usedTransitionGlsl(transitions))}); } catch (eM) {}
  var liveBmp = null, ghostBmp = null;
  var liveSourceW = 0, liveSourceH = 0, ghostSourceW = 0, ghostSourceH = 0;
  var lastT = -1, ghostAtT = -1, bakedWinCut = -1;
  var liveVer = 0, ghostVer = 0, stagedLiveVer = -1, stagedGhostVer = -1;
  var frozen = null, frozenCut = null, ghostWarned = false;
  var mkStage = function () { var s = document.createElement('canvas'); s.width = W; s.height = H; return s; };
  var stageLive = mkStage(), stageGhost = mkStage();
  var pictureDraw = (${PICTURE_DRAW_FUNCTION});
  var paintBackdrop = ${backdrop ? `(${SOURCE_BACKDROP_FUNCTION})` : 'null'};
  var blurEl = paintBackdrop ? document.getElementById('vidBlur') : null;
  var blurCtx = blurEl && blurEl.getContext ? blurEl.getContext('2d') : null;
  var backdropSample = blurCtx ? document.createElement('canvas') : null;
  var spine = function () { return window.__hfSpine || {}; };
  var regionOf = function (sourceW, sourceH) {
    var S = spine();
    return pictureDraw(sourceW, sourceH, W, H, { box: S.box, crop: S.crop, radius: S.radius }).region;
  };
  var paint = function (g, bmp, sourceW, sourceH) {
    var sw = sourceW || bmp.width, sh = sourceH || bmp.height;
    var r = regionOf(sw, sh);
    var kx = bmp.width / sw, ky = bmp.height / sh;
    g.clearRect(0, 0, W, H);
    g.drawImage(bmp, r.x * kx, r.y * ky, r.w * kx, r.h * ky, 0, 0, W, H);
    return r;
  };
  var paintBlur = function (bmp, sourceW, sourceH) {
    if (!blurCtx) return;
    blurCtx.clearRect(0, 0, blurEl.width, blurEl.height);
    if (!bmp) return;
    paintBackdrop(blurCtx, backdropSample, bmp, sourceW || bmp.width, sourceH || bmp.height, 0, 0, blurEl.width, blurEl.height);
  };
  var cover = function (stage, bmp, sourceW, sourceH) { paint(stage.getContext('2d'), bmp, sourceW, sourceH); return stage; };
  var SL = function () { if (stagedLiveVer !== liveVer) { cover(stageLive, liveBmp, liveSourceW, liveSourceH); stagedLiveVer = liveVer; } return stageLive; };
  var SG = function () { if (stagedGhostVer !== ghostVer) { cover(stageGhost, ghostBmp, ghostSourceW, ghostSourceH); stagedGhostVer = ghostVer; } return stageGhost; };
  var drawPlain = function () { if (liveBmp) paint(ctx, liveBmp, liveSourceW, liveSourceH); };
  var render = function (t) {
    if (!liveBmp || !(t >= 0)) return;
    paintBlur(liveBmp, liveSourceW, liveSourceH);
    var tr = null;
    for (var i = 0; i < TRS.length; i++) { if (t >= TRS[i].s && t <= TRS[i].e) { tr = TRS[i]; break; } }
    if (t < lastT - 0.05 || t > lastT + 0.5) frozenCut = null;
    if (tr && tr.cut >= 0 && lastT >= 0 && lastT < tr.cut && t >= tr.cut) {
      frozen = frozen || mkStage();
      frozen.getContext('2d').clearRect(0, 0, W, H);
      frozen.getContext('2d').drawImage(c, 0, 0);
      frozenCut = tr.cut;
      if (ghostBmp && ghostAtT < tr.cut) { try { ghostBmp.close(); } catch (eX) {} ghostBmp = null; ghostSourceW = 0; ghostSourceH = 0; }
    }
    lastT = t;
    if (!tr) { bakedWinCut = -1; drawPlain(); return; }
    if (bakedWinCut === tr.s) return;
    var p = Math.min(1, Math.max(0, (t - tr.s) / Math.max(1e-3, tr.e - tr.s)));
    if (tr.cut < 0) {
      var LS = SL(), LK = 'L' + liveVer;
      if (MIX && MIX.render(LS, LS, tr.effect, p, tr.dx, tr.dy, LK, LK)) { ctx.clearRect(0, 0, W, H); ctx.drawImage(MIX.canvas, 0, 0, W, H); return; }
      drawPlain();
      return;
    }
    var pre = t < tr.cut;
    var F = pre ? SL() : (ghostBmp ? SG() : (frozenCut === tr.cut ? frozen : null));
    var FK = pre ? 'L' + liveVer : (ghostBmp ? 'G' + ghostVer : 'Z' + frozenCut);
    var T = pre ? (ghostBmp ? SG() : null) : SL();
    var TK = pre ? 'G' + ghostVer : 'L' + liveVer;
    if (!ghostBmp && !ghostWarned) { ghostWarned = true; try { console.warn('[hf] transition ghost frames missing — degraded blending'); } catch (eW) {} }
    if (F && T && MIX && MIX.render(F, T, tr.effect, p, tr.dx, tr.dy, FK, TK)) {
      ctx.clearRect(0, 0, W, H);
      ctx.drawImage(MIX.canvas, 0, 0, W, H);
      return;
    }
    drawPlain();
  };
  var setVidSrc = function (d, w, h) {
    window.__vidSrc = { elKey: d.elKey || 'main', srcT: typeof d.srcT === 'number' ? d.srcT : 0, w: w, h: h, region: regionOf(w, h) };
  };
  var DEFAULT_BOX = { x: 0, y: 0, w: 1, h: 1 };
  var numEq = function (a, b) { return a === b || (typeof a === 'number' && typeof b === 'number' && !isFinite(a) && !isFinite(b)); };
  var lastInit = false, lbx = 0, lby = 0, lbw = 0, lbh = 0, lhc = false, lcx = 0, lcy = 0, lcw = 0, lch = 0;
  window.__hfSpineApply = function (S) {
    S = S || spine();
    var box = S.box || DEFAULT_BOX;
    var r = pictureDraw(1, 1, W, H, { box: box, radius: S.radius }).radius;
    c.style.left = (box.x * 100) + '%';
    c.style.top = (box.y * 100) + '%';
    c.style.width = (box.w * 100) + '%';
    c.style.height = (box.h * 100) + '%';
    c.style.borderRadius = r + 'px';
    var crop = S.crop;
    var hc = !!crop;
    if (
      lastInit
      && numEq(box.x, lbx) && numEq(box.y, lby) && numEq(box.w, lbw) && numEq(box.h, lbh)
      && hc === lhc
      && (!hc || (numEq(crop.x, lcx) && numEq(crop.y, lcy) && numEq(crop.w, lcw) && numEq(crop.h, lch)))
    ) return;
    lastInit = true;
    lbx = box.x; lby = box.y; lbw = box.w; lbh = box.h;
    lhc = hc;
    if (hc) { lcx = crop.x; lcy = crop.y; lcw = crop.w; lch = crop.h; }
    if (!liveBmp || !(lastT >= 0)) return;
    stagedLiveVer = -1; stagedGhostVer = -1;
    try { render(lastT); if (window.__vidSrc) window.__vidSrc.region = regionOf(window.__vidSrc.w, window.__vidSrc.h); } catch (eR) {}
  };
  if (window.__hfSpine) window.__hfSpineApply(window.__hfSpine);
  window.__vidSrc = null;
  window.addEventListener('message', function (e) {
    var d = e.data || {};
    if (d.type === 'hf:seekTimelines') return;
    if (d.type === 'hf:clearFrame') {
      try { if (liveBmp && liveBmp.close) liveBmp.close(); } catch (errCL) {}
      try { if (ghostBmp && ghostBmp.close) ghostBmp.close(); } catch (errCG) {}
      liveBmp = null; ghostBmp = null; liveSourceW = 0; liveSourceH = 0; ghostSourceW = 0; ghostSourceH = 0; frozen = null; frozenCut = null; window.__vidSrc = null;
      try { ctx.clearRect(0, 0, W, H); paintBlur(null); } catch (errCC) {}
      return;
    }
    if (d.type !== 'hf:frame' || !d.frame) return;
    if (d.baked) {
      try {
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(d.frame, 0, 0, W, H);
        var bt = typeof d.t === 'number' ? d.t : lastT;
        lastT = bt;
        for (var bwi = 0; bwi < TRS.length; bwi++) { if (bt >= TRS[bwi].s && bt <= TRS[bwi].e) { bakedWinCut = TRS[bwi].s; break; } }
        setVidSrc(d, Number(d.sourceWidth) || d.frame.width, Number(d.sourceHeight) || d.frame.height);
      } catch (errB) {}
      try { d.frame.close && d.frame.close(); } catch (errB2) {}
      return;
    }
    try {
      if (liveBmp && liveBmp.close) { try { liveBmp.close(); } catch (errC) {} }
      liveBmp = d.frame;
      liveSourceW = Number(d.sourceWidth) || d.frame.width;
      liveSourceH = Number(d.sourceHeight) || d.frame.height;
      liveVer++;
      if (d.frame2) {
        if (ghostBmp && ghostBmp.close) { try { ghostBmp.close(); } catch (errG) {} }
        ghostBmp = d.frame2;
        ghostSourceW = Number(d.sourceWidth2) || d.frame2.width;
        ghostSourceH = Number(d.sourceHeight2) || d.frame2.height;
        ghostVer++;
        ghostAtT = typeof d.t === 'number' ? d.t : lastT;
      } else if (ghostBmp) {
        var t0 = typeof d.t === 'number' ? d.t : lastT;
        var inWin = false;
        for (var wi = 0; wi < TRS.length; wi++) { if (t0 >= TRS[wi].s && t0 <= TRS[wi].e) { inWin = true; break; } }
        if (!inWin) { try { ghostBmp.close(); } catch (errG2) {} ghostBmp = null; ghostSourceW = 0; ghostSourceH = 0; }
      }
      render(typeof d.t === 'number' ? d.t : lastT);
      setVidSrc(d, liveSourceW, liveSourceH);
    } catch (err) {}
  });
})();`;
}

function timelineScript(id: string, body: string): string {
  return (
    `(function(){ var tl = gsap.timeline({ paused: true }); ` +
    `try { new Function('tl', 'window', 'document', ${JSON.stringify(body)})(tl, window, document); } catch (e) { console.warn('[hf] timeline error', ${JSON.stringify(id)}, e); } ` +
    `window.__timelines[${JSON.stringify(id)}] = tl; })();`
  );
}

export function customHasSurface(templateId: string, innerHtml: string): boolean {
  return templateId === 'custom' && (innerHtml.includes('data-hf-surface') || /background\s*:[^;{}]*var\(--panel\)/.test(innerHtml));
}

export function blockBgCss(bg: string, surfaceOnly: boolean): string {
  let ink = '';
  const hex = /^#([0-9a-fA-F]{6})/.exec(bg);
  if (hex) {
    const v = parseInt(hex[1]!, 16);
    const lum = (0.2126 * ((v >> 16) & 255) + 0.7152 * ((v >> 8) & 255) + 0.0722 * (v & 255)) / 255;
    ink =
      lum > 0.55
        ? '--fg:#15171c;--muted:rgba(21,23,28,0.62);--line:rgba(21,23,28,0.16);--panel-2:rgba(21,23,28,0.06);--grid:rgba(21,23,28,0.10);'
        : '--fg:#f5f6f8;--muted:rgba(245,246,248,0.66);--line:rgba(255,255,255,0.18);--panel-2:rgba(255,255,255,0.09);--grid:rgba(255,255,255,0.13);';
  }
  return `--panel:${escapeAttr(bg)};--paper:${escapeAttr(bg)};${ink}${surfaceOnly ? '' : `background:${escapeAttr(bg)};`}`;
}

export function assembleBlockHtml(b: Block, comp: Composition): { html: string; timelineBody: string } {
  return assembleBlockWith(b, comp, comp.captionStyle ? resolveCaptionStyle(comp) : undefined);
}

export function blockBackdrop(comp: Composition, atSec: number): 'footage' | 'page' {
  const shots = comp.shots ?? [];
  if (!shots.length) return 'footage';
  const playing = spans(shots).find((span) => atSec >= span.editedStart && atSec < span.editedEnd) ?? spans(shots).at(-1);
  return isFullBox(playing?.clip.box) ? 'footage' : 'page';
}

export function blockInItsBox(b: Block, W: number, H: number, backdrop?: string): Block {
  if (isLookTemplate(b.templateId)) {
    return { ...b, slots: { ...b.slots, piece: lookPieceOf(b.templateId), boxW: Math.round(((b.contentBox ?? b.box)?.w ?? 1) * W), boxH: Math.round(((b.contentBox ?? b.box)?.h ?? 1) * H) } };
  }
  if (!b.templateId.startsWith('kit:')) return b;
  return {
    ...b,
    slots: {
      ...b.slots,
      boxW: Math.round((b.box?.w ?? 0.86) * W),
      boxH: Math.round((b.box?.h ?? 0.3) * H),
      canvasW: W,
      canvasH: H,
      ...(b.slots.backdrop === 'page' || b.slots.backdrop === 'footage' ? {} : backdrop ? { backdrop } : {}),
    },
  };
}

type SharedSheets = Map<string, { css: string; uses: number }>;

function placeSharedSheets(body: string[], shared: SharedSheets): string {
  let head = '';
  const inline = new Map<string, string>();
  for (const [key, sheet] of shared) {
    if (sheet.uses > 1) head += sheet.css;
    else inline.set(key, sheet.css);
  }
  const mark = new RegExp(sharedSheetPlaceholder('([\\w-]+)'), 'g');
  const prefix = sharedSheetPlaceholder('').slice(0, 5);
  for (let index = 0; index < body.length; index += 1) {
    if (!body[index]!.includes(prefix)) continue;
    body[index] = body[index]!.replace(mark, (_mark, key: string) => (inline.has(key) ? `<style>${inline.get(key)}</style>` : ''));
  }
  return head;
}

const cueOrders = new WeakMap<readonly Block[], Map<string, number>>();

function cueOrder(comp: Composition): Map<string, number> {
  let order = cueOrders.get(comp.blocks);
  if (!order) {
    order = new Map(comp.blocks.filter(isSentenceCaption).sort((a, b) => a.startSec - b.startSec).map((block, index) => [block.id, index]));
    cueOrders.set(comp.blocks, order);
  }
  return order;
}

function captionTemplateSlot(b: Block, comp: Composition, cs: ReturnType<typeof resolveCaptionStyle>): Record<string, unknown> {
  if (!cs.template) return {};
  const order = cueOrder(comp);
  return { captionTemplate: { props: captionTemplateProps(cs.template, cs.templateProps), layout: cs.template.layout ?? 'anchor', index: order.get(b.id) ?? 0, count: Math.max(1, order.size), canvasH: comp.height } };
}

function assembleBlockWith(b: Block, comp: Composition, cs: ReturnType<typeof resolveCaptionStyle> | undefined, shared?: SharedSheets): { html: string; timelineBody: string; sheetKeys?: string[] } {
  const { width: W, height: H } = comp;

    const kitBase = blockInItsBox(b, W, H, blockBackdrop(comp, b.startSec));
    const capBase = isSentenceCaption(kitBase)
      ? { ...kitBase, slots: { ...kitBase.slots, canvasW: comp.width, ...(comp.captionStyle?.sub?.lang ? {} : { sub: undefined }) } }
      : kitBase;
    const rb =
      cs && isSentenceCaption(b)
        ? { ...capBase, slots: { ...capBase.slots, preset: cs.preset, ...(cs.animation != null ? { animation: cs.animation } : {}), ...(cs.sub?.animation != null ? { subAnimation: cs.sub.animation } : {}), yPct: typeof capBase.slots.splitSeam === 'number' ? seamCaptionYPct(capBase.slots.splitSeam, cs.scale, comp.height) : cs.yPct, xPct: cs.xPct ?? 50, wPct: cs.wPct ?? 56, scale: cs.scale, ...(cs.hPct ? { hPct: cs.hPct } : {}), ...(cs.color != null ? { color: cs.color } : {}), ...(cs.emphasis != null ? { emphasis: cs.emphasis } : {}), ...(cs.bg !== undefined ? { bg: cs.bg } : {}), ...(cs.bold != null ? { bold: cs.bold } : {}), ...(cs.font != null ? { font: cs.font } : {}), ...(cs.accentColor != null ? { accentColor: cs.accentColor } : {}), ...(cs.strokeColor != null ? { strokeColor: cs.strokeColor } : {}), ...(cs.strokeWidth != null ? { strokeWidth: cs.strokeWidth } : {}), ...(cs.sub?.preset != null ? { subPreset: cs.sub.preset } : {}), ...(cs.sub?.color != null ? { subColor: cs.sub.color } : {}), ...(cs.sub?.bg !== undefined ? { subBg: cs.sub.bg } : {}), ...(cs.sub?.bold != null ? { subBold: cs.sub.bold } : {}), ...(cs.sub?.font != null ? { subFont: cs.sub.font } : {}), ...(cs.sub?.yPct != null ? { subYPct: cs.sub.yPct } : {}), ...(cs.sub?.xPct != null ? { subXPct: cs.sub.xPct } : {}), ...(cs.sub?.wPct != null ? { subWPct: cs.sub.wPct } : {}), ...(cs.sub?.scale != null ? { subScale: cs.sub.scale } : {}), ...(cs.sub?.hPct != null ? { subHPct: cs.sub.hPct } : {}), ...captionTemplateSlot(b, comp, cs) } }
        : capBase;
    const rendered = renderBlock(rb);
    const compiled = compileComponentStyles(rendered.innerHtml, b.id, { share: !!shared });
    const innerHtml = compiled.html;
    for (const sheet of compiled.sheets ?? []) {
      const known = shared!.get(sheet.key);
      if (known) known.uses += 1;
      else shared!.set(sheet.key, { css: sheet.css, uses: 1 });
    }
    const sheetAttr = compiled.sheets?.length ? ` ${SHARED_SHEET_ATTRIBUTE}="${compiled.sheets.map((sheet) => sheet.key).join(' ')}"` : '';
    const { timelineBody } = rendered;
    const fit = b.autoFit !== false && b.fitScale && b.fitScale < 0.999 ? `transform:scale(${n(b.fitScale)});transform-origin:center center;` : '';
    const scaleCss = typeof b.scale === 'number' && Math.abs(b.scale - 1) > 0.005 ? `scale:${n(b.scale)};` : '';
    const hasSurface = customHasSurface(b.templateId, innerHtml + (compiled.sheets ?? []).map((sheet) => sheet.css).join(''));
    const bgCss = b.bg ? blockBgCss(b.bg, hasSurface) : '';
    const frame: string[] = [];
    if (b.border) frame.push(`border:3px solid ${escapeAttr(b.border)};`);
    if (typeof b.radius === 'number' && b.radius > 0) frame.push(`border-radius:${n(b.radius)}px;`);
    else if ((b.bg || b.border) && b.box) frame.push('border-radius:var(--radius,24px);');
    if (typeof b.opacity === 'number' && b.opacity < 0.995) frame.push(`opacity:${n(Math.max(0.05, b.opacity))};`);
    if (typeof b.rotation === 'number' && Math.abs(b.rotation) > 0.01) frame.push(`transform:rotate(${n(b.rotation)}deg);transform-origin:center center;`);
    const authoredDuration = b.templateId === 'custom' && typeof b.slots.authoredDurationSec === 'number' && Number.isFinite(b.slots.authoredDurationSec) && b.slots.authoredDurationSec > 0
      ? `data-authored-duration="${n(b.slots.authoredDurationSec)}" `
      : '';
    const propSpecs = b.templateId === 'custom' ? parseComponentProps(blockPropsSchema(b)).specs : [];
    const propValues = propSpecs.length ? resolveComponentProps(propSpecs, b.slots.props) : null;
    const propsCss = propValues ? componentPropsInlineCss(propSpecs, propValues) : '';
    const propsAttrs = propValues ? ` ${componentPropsAttrs(propSpecs, propValues)}` : '';
    const attrs =
      `id="${b.id}" data-composition-id="${b.id}" ${b.box ? 'data-hf-box="1" ' : ''}${b.autoFit === false ? 'data-hf-nofit="1" ' : ''}` +
      authoredDuration +
      (b.motion?.off ? `data-hf-hold="${n(componentSettledLocalSec(b))}" ` : '') +
      `data-start="${n(b.startSec)}" data-duration="${n(b.durationSec)}" data-track-index="${b.trackIndex}" ` +
      `data-width="${W}" data-height="${H}"${propsAttrs}${sheetAttr}`;
    const displayFontCss = b.templateId === 'custom' && displayFontContext(b.slots.fontFamily) ? displayTextFontCss(b.slots.fontFamily) : null;
    const varDecls = `${b.vars ? varsDeclCss(b.vars) : ''}${displayFontCss ? `--font-display:${displayFontCss};` : ''}`;
    const varsTag = varDecls ? `<style>#${b.id}{${varDecls}}</style>\n` : '';
    let html: string;
    if (b.box) {
      const cb = b.contentBox ?? b.box;
      const pos = `left:${pct(b.box.x)};top:${pct(b.box.y)};width:${pct(b.box.w)};height:${pct(b.box.h)};`;
      const rel = `left:${pct((cb.x - b.box.x) / b.box.w)};top:${pct((cb.y - b.box.y) / b.box.h)};width:${pct(cb.w / b.box.w)};height:${pct(cb.h / b.box.h)};`;
      html =
        `<div class="comp" ${attrs} style="position:absolute;${propsCss}${pos}overflow:hidden;${frame.join('')}">\n${varsTag}` +
        `<div data-hf-content style="position:absolute;${rel}${bgCss}${scaleCss}${fit}">\n${innerHtml}\n</div>\n</div>`;
    } else {
      const pe = isSentenceCaption(b) ? 'pointer-events:none;' : '';
      html = `<div class="comp" ${attrs} style="position:absolute;${propsCss}inset:0;${pe}${bgCss}${frame.join('')}${scaleCss}${fit}">\n${varsTag}${innerHtml}\n</div>`;
    }
    return { html, timelineBody: withMotionTiming(timelineBody, b.motion), ...(compiled.sheets?.length ? { sheetKeys: compiled.sheets.map((sheet) => sheet.key) } : {}) };
}

export function withMotionTiming(body: string, motion: Block['motion']): string {
  if (motion?.off) return body;
  const speed = motion?.speed && Number.isFinite(motion.speed) ? Math.min(4, Math.max(0.25, motion.speed)) : 1;
  const delay = motion?.delaySec && Number.isFinite(motion.delaySec) ? Math.max(0, motion.delaySec) : 0;
  if (!body.trim() || (speed === 1 && delay === 0)) return body;
  return `var __hfInner = gsap.timeline();\n(function (tl) {\n${body}\n})(__hfInner);\n__hfInner.timeScale(${speed});\ntl.add(__hfInner, ${delay});`;
}

export function visualLayoutScript(width: number, height: number): string {
  return `(function(){
  var pictureDraw = (${PICTURE_DRAW_FUNCTION});
  var W = ${n(width)}, H = ${n(height)};
  var layout = function (wrap) {
    if (!wrap || !wrap.querySelector) return;
    var media = wrap.querySelector('[data-hf-visual-media]');
    if (!media) return;
    var image = media.tagName === 'IMG';
    var sw = image ? media.naturalWidth : media.width, sh = image ? media.naturalHeight : media.height;
    if (!(sw > 0 && sh > 0)) { sw = Number(wrap.getAttribute('data-source-width')) || 0; sh = Number(wrap.getAttribute('data-source-height')) || 0; }
    var ww = wrap.offsetWidth, wh = wrap.offsetHeight;
    if (!(sw > 0 && sh > 0 && ww > 0 && wh > 0)) return;
    var p = wrap.__hfPlacement;
    if (!p) { try { p = JSON.parse(wrap.getAttribute('data-hf-placement') || '{}'); } catch (eP) { p = {}; } wrap.__hfPlacement = p; }
    var d = pictureDraw(sw, sh, W, H, { box: { x: 0, y: 0, w: ww / W, h: wh / H }, crop: p.crop, radius: p.radius });
    var kx = d.window.w / d.region.w, ky = d.window.h / d.region.h;
    media.style.left = (-d.region.x * kx) + 'px';
    media.style.top = (-d.region.y * ky) + 'px';
    media.style.width = (sw * kx) + 'px';
    media.style.height = (sh * ky) + 'px';
    wrap.style.borderRadius = d.radius + 'px';
  };
  window.__hfVisualLayout = layout;
  window.__hfPlacementAt = (${PLACEMENT_AT_FUNCTION});
  var wraps = document.querySelectorAll('[data-hf-visual-clip]');
  var resized = window.ResizeObserver ? new window.ResizeObserver(function (entries) { for (var i = 0; i < entries.length; i++) layout(entries[i].target); }) : null;
  var redrawn = window.MutationObserver ? new window.MutationObserver(function (records) { for (var i = 0; i < records.length; i++) layout(records[i].target.parentNode); }) : null;
  for (var i = 0; i < wraps.length; i++) {
    var wrap = wraps[i];
    layout(wrap);
    if (resized) resized.observe(wrap);
    var media = wrap.querySelector('[data-hf-visual-media]');
    if (!media) continue;
    if (media.tagName === 'IMG') media.addEventListener('load', (function (target) { return function () { layout(target); }; })(wrap));
    else if (redrawn) redrawn.observe(media, { attributes: true, attributeFilter: ['width', 'height'] });
  }
})();`;
}

export function assembleHtml(
  comp: Composition,
  gsapSrc = '/vendor/gsap.min.js',
  videoPlacements?: readonly import('./composition-core').VideoShotTimelinePlacement[],
  supplementalVisuals: readonly SupplementalVisualMediaClip[] = [],
): string {
  const { width: W, height: H } = comp;
  const theme = getTheme(comp.theme);
  const body: string[] = [];
  const scripts: string[] = [];

  const videoShots = videoTrackShots(comp);
  const placedVideoShots = videoPlacements === undefined
    ? videoShots
    : videoShots.filter((shot) => videoPlacements.some((placement) => placement.shotId === shot.id));
  const spineHtml: string[] = [];
  if (placedVideoShots.length) {
    const editedDur = videoPlacements !== undefined
      ? Math.max(...videoPlacements.map((placement) => placement.endSec))
      : editedDuration(placedVideoShots);
    if (comp.backdrop === 'blur') body.push(`<canvas id="vidBlur" width="${n(Math.max(2, Math.round(comp.width / 4)))}" height="${n(Math.max(2, Math.round(comp.height / 4)))}" style="position:absolute;left:0;top:0;width:100%;height:100%;pointer-events:none;"></canvas>`);
    spineHtml.push(
      `<canvas id="vidEl" data-composition-id="vid" width="${n(comp.width)}" height="${n(comp.height)}" data-start="0" data-duration="${n(editedDur)}" data-track-index="0" ` +
        `style="position:absolute;left:0;top:0;width:100%;height:100%;will-change:left,top,width,height;"></canvas>`,
    );
    const windows = transitionWindows(comp.transitions, placedVideoShots, videoPlacements);
    scripts.push(
      videoFrameShim(
        windows.map((tr) => {
          const [dx, dy] = glDirection(tr.dir);
          return { s: tr.start, e: tr.end, cut: tr.cut ?? -1, effect: tr.effect, dx, dy };
        }),
        comp.backdrop === 'blur',
      ),
    );
    const frameBody = videoFrameTimelineBody(placedVideoShots, videoPlacements, windows);
    if (frameBody) {
      scripts.push(timelineScript('vid', frameBody));
    }
  }
  if (!placedVideoShots.length && supplementalVisuals.some((visual) => visual.kind === 'video')) {
    scripts.push('window.__parentClock = true;');
  }

  const renderVisual = (visual: SupplementalVisualMediaClip) => {
    const id = `hf-visual-${visual.clipId}`;
    const duration = Math.max(0, visual.endSec - visual.startSec);
    const placement = JSON.stringify({ ...(visual.crop ? { crop: visual.crop } : {}), ...(visual.radius ? { radius: visual.radius } : {}) });
    const sized = visual.sourceWidth && visual.sourceHeight ? `data-source-width="${n(visual.sourceWidth)}" data-source-height="${n(visual.sourceHeight)}" ` : '';
    const common = `id="${escapeAttr(id)}" data-composition-id="${escapeAttr(id)}" data-hf-visual-clip="${escapeAttr(visual.clipId)}" data-start="${n(visual.startSec)}" ` +
      `data-duration="${n(duration)}" data-track-index="${n(visual.stackOrder)}" data-hf-visual-track="${escapeAttr(visual.trackId)}" ${sized}data-hf-placement="${escapeAttr(placement)}"`;
    const box = visual.box ?? { x: 0, y: 0, w: 1, h: 1 };
    const wrapStyle = `position:absolute;left:${n(box.x * 100)}%;top:${n(box.y * 100)}%;width:${n(box.w * 100)}%;height:${n(box.h * 100)}%;` +
      `overflow:hidden;opacity:${n(visual.opacity ?? 1)};will-change:left,top,width,height,opacity;`;
    const mediaStyle = `position:absolute;left:0;top:0;width:100%;height:100%;max-width:none;max-height:none;filter:${visual.kind === 'image' ? shotFilterCss(visual.filter) : 'none'};`;
    if (visual.kind === 'image') {
      body.push(`<div class="comp hf-native-visual" ${common} style="${wrapStyle}"><img id="${escapeAttr(`${id}-media`)}" data-hf-visual-media src="${escapeAttr(visual.source)}" alt="" style="${mediaStyle}" /></div>`);
    } else {
      const width = visual.sourceWidth && visual.sourceHeight ? visual.sourceWidth : 16;
      const height = visual.sourceWidth && visual.sourceHeight ? visual.sourceHeight : 9;
      body.push(
        `<div class="hf-native-visual" ${common} style="${wrapStyle}"><canvas class="hf-native-canvas" id="${escapeAttr(`${id}-media`)}" data-hf-visual-media width="${n(width)}" height="${n(height)}" ` +
        `data-source-in="${n(visual.sourceInSec)}" data-source-out="${n(visual.sourceOutSec)}" style="${mediaStyle}"></canvas></div>`,
      );
    }
    const motion: string[] = [`var el=document.getElementById(${JSON.stringify(id)});`];
    const placementKeys = visual.keyframes?.placement?.length ? visual.keyframes.placement.map(({ atSec, ...key }) => ({ frame: atSec, ...key })) : [];
    if (placementKeys.length) {
      const base = { box, ...(visual.crop ? { crop: visual.crop } : {}), ...(visual.radius ? { radius: visual.radius } : {}) };
      motion.push(`var K=${JSON.stringify(placementKeys)},B=${JSON.stringify(base)};`);
      motion.push(`var place=function(){if(!window.__hfPlacementAt)return;var p=window.__hfPlacementAt(B,K,tl.time()),b=p.box||{x:0,y:0,w:1,h:1};` +
        `el.style.left=(b.x*100)+'%';el.style.top=(b.y*100)+'%';el.style.width=(b.w*100)+'%';el.style.height=(b.h*100)+'%';` +
        `el.__hfPlacement=p.crop?{crop:p.crop,radius:B.radius}:{radius:B.radius};if(window.__hfVisualLayout)window.__hfVisualLayout(el);};`);
      motion.push(`tl.set({},{},${n(duration)});tl.eventCallback('onUpdate',place);`);
    }
    const opacityRows = visual.keyframes?.opacity?.length ? [...visual.keyframes.opacity].sort((a, b) => a.atSec - b.atSec) : [];
    if (opacityRows.length) {
      let previous = { atSec: 0, value: visual.opacity ?? 1 };
      motion.push(`tl.set(el,{opacity:${n(previous.value)}},0);`);
      for (const row of opacityRows) {
        const at = Math.max(0, Math.min(duration, row.atSec));
        if (at <= previous.atSec + 1e-9) motion.push(`tl.set(el,{opacity:${n(row.value)}},${n(at)});`);
        else motion.push(`tl.to(el,{duration:${n(at - previous.atSec)},ease:'none',opacity:${n(row.value)}},${n(previous.atSec)});`);
        previous = { ...row, atSec: at };
      }
    }
    if (motion.length > 1) scripts.push(timelineScript(id, motion.join('')));
  };

  const layerPlan = compositionVisualLayerPlan(comp.blocks, supplementalVisuals, spineHtml.length ? comp.spineStackOrder ?? 0 : undefined);
  const cs = comp.captionStyle ? resolveCaptionStyle(comp) : undefined;
  const sharedSheets: SharedSheets = new Map();
  const keyed: Array<{ at: number; block: Block; keys: string[] }> = [];
  const renderOne = (b: Block) => {
    const r = assembleBlockWith(b, comp, cs, sharedSheets);
    if (r.sheetKeys) keyed.push({ at: body.length, block: b, keys: r.sheetKeys });
    body.push(r.html);
    scripts.push(timelineScript(b.id, r.timelineBody));
  };
  for (const layer of layerPlan) {
    if (layer.kind === 'spine') body.push(...spineHtml);
    else if (layer.kind === 'media') for (const visual of layer.visuals) renderVisual(visual);
    else for (const block of layer.blocks) renderOne(block);
  }

  if (supplementalVisuals.length) scripts.push(visualLayoutScript(W, H));
  const documentBg = placedVideoShots.length || supplementalVisuals.length ? 'transparent' : '#000000';
  const webFontLinks = webFontStylesheetUrls([
    comp.captionStyle?.font,
    comp.captionStyle?.sub?.font,
    ...comp.blocks.map((block) => block.slots?.fontFamily),
    ...comp.blocks.flatMap((block) => componentPropsFontIds(block)),
    ...lookFontIds(comp.look),
    ...captionTemplateFontIds(comp.captionStyle?.template),
  ]).map((href) => `<link href="${href}" rel="stylesheet" />\n`).join('');
  for (const entry of keyed) {
    if (!entry.keys.every((key) => sharedSheets.get(key)?.uses === 1)) continue;
    body[entry.at] = assembleBlockWith(entry.block, comp, cs).html;
    for (const key of entry.keys) sharedSheets.delete(key);
  }
  const sharedCss = placeSharedSheets(body, sharedSheets);
  return `<!doctype html>
<html lang="zh">
<head>
<meta charset="utf-8" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="${googleFontsUrl(STUDIO_FONTS_HREF)}" rel="stylesheet" />
${webFontLinks}<style>
  * { margin: 0; box-sizing: border-box; }
  html, body { width: ${W}px; height: ${H}px; overflow: hidden; background: ${documentBg}; }
  #root { position: relative; width: ${W}px; height: ${H}px; background: ${documentBg}; overflow: hidden;
    ${themeVarsCss(theme, comp.palette)} font-family: var(--font-body); color: var(--fg); }
  .comp { position: absolute; font-size: ${BLOCK_TEXT_BASELINE_PX}px; }
  /* media-slot placeholder: not rendered by default (clean export), shown only in editor mode (body.hf-editor) */
  .hf-ph { position:absolute; inset:0; display:none; flex-direction:column; align-items:center; justify-content:center; gap:14px;
    border:3px dashed rgba(255,255,255,0.34); border-radius:24px; color:rgba(255,255,255,0.72); background:rgba(255,255,255,0.05); }
  body.hf-editor .hf-ph { display:flex; }
  .hf-ph-plus { font-size:96px; font-weight:300; line-height:1; }
  .hf-ph-tip { font-size:34px; text-align:center; line-height:1.3; font-family:var(--font-body); }
</style>
${lookHeadHtml(comp.look)}${captionTemplateHeadHtml(comp.captionStyle?.template, comp.captionStyle?.font)}${sharedCss ? `<style data-hf-shared-sheets>${sharedCss}</style>\n` : ''}</head>
<body>
<div id="root" data-composition-id="root" data-start="0" data-width="${W}" data-height="${H}">
${body.join('\n')}
</div>
<script src="${escapeAttr(gsapSrc)}"></script>
<script>
window.__timelines = window.__timelines || {};
${scripts.join('\n')}
</script>
</body>
</html>`;
}

const TRANSPARENT_CSS = 'background:transparent !important;';

export function previewMiniComp(comp: Composition, block: Block): Composition {
  return {
    width: comp.width,
    height: comp.height,
    theme: comp.theme,
    video: null,
    blocks: [{ ...block, startSec: 0 }],
    shots: [],
    ...(comp.palette ? { palette: comp.palette } : {}),
    ...(comp.captionStyle ? { captionStyle: comp.captionStyle } : {}),
  };
}

export function blockPreviewDoc(comp: Composition, block: Block, opts: { loop?: boolean | 'hover'; ground?: 'stage' | 'checker' } = {}): string {
  const mini = previewMiniComp(comp, block);
  const at = Math.min(block.durationSec - 0.06, Math.max(1.0, block.durationSec * 0.85));
  let html = assembleHtml(mini);
  if (opts.ground === 'checker') html = html.replace('</head>', `<style>html, body, #root { ${TRANSPARENT_CSS} }</style></head>`);
  const bootT = opts.loop === true ? 0 : Math.max(0, at);
  html = html.replace('</head>', `<script>window.__hfBootT=${n(bootT)};</script></head>`);
  if (opts.loop) {
    const HOLD = 1.2;
    const cycle = Math.max(0.5, at) + HOLD;
    const auto = opts.loop === true;
    return `${html}\n<script>(function(){var playing=${auto ? 'true' : 'false'};var once=false;var t0=performance.now();
function tick(){if(playing){var e=(performance.now()-t0)/1000;var t=once?Math.min(e,${n(at)}):e%${n(cycle)};if(t>${n(at)})t=${n(at)};try{window.__hfPreview&&window.__hfPreview.seek(t);}catch(err){}if(once&&e>=${n(at)})playing=false;}requestAnimationFrame(tick);}
window.addEventListener('message',function(e){var d=e&&e.data;if(!d||d.type!=='hf-loop')return;if(d.on){t0=performance.now();once=!!d.once;playing=true;}else{playing=false;once=false;try{window.__hfPreview&&window.__hfPreview.seek(${n(at)});}catch(err){}}});
(function start(){if(!window.__hfPreview){setTimeout(start,16);return;}t0=performance.now();tick();})();})();</script>`;
  }
  return html;
}
