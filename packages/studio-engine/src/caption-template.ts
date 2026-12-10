import { latinJoin, joinWords, type FxWord } from './caption-fx';
import { displayTextFontCss, isDisplayTextFontId } from './display-text-presets';
import { LOOK_FONT_ROLES, LOOK_LIMITS, lintLookSource, type LookFonts, type LookIssue } from './look';

export const CAPTION_TEMPLATE_LAYOUTS = ['anchor', 'frame'] as const;
export type CaptionTemplateLayout = typeof CAPTION_TEMPLATE_LAYOUTS[number];

export interface CaptionTemplate {
  id: string;
  label: string;
  css: string;
  source: string;
  propsSchema?: Record<string, unknown>;
  fonts?: LookFonts;
  layout?: CaptionTemplateLayout;
}

export type CaptionTemplateProps = Record<string, string | number | boolean>;

const TEMPLATE_ID = /^[a-z][a-z0-9-]{0,39}$/;

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

function schemaOf(value: unknown): { schema?: Record<string, unknown>; issue?: string } {
  let raw = value;
  if (typeof raw === 'string') {
    if (!raw.trim()) return {};
    try { raw = JSON.parse(raw); } catch { return { issue: 'propsSchema is a JSON object string, e.g. {"accent":{"type":"string","format":"color","default":"#ffe600"}}' }; }
  }
  if (raw === undefined || raw === null) return {};
  if (!isRecord(raw)) return { issue: 'propsSchema must be an object of properties' };
  const properties = isRecord(raw.properties) ? raw.properties : raw;
  const fields: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(properties)) {
    if (!isRecord(field)) continue;
    if (!['string', 'number', 'integer', 'boolean'].includes(String(field.type))) return { issue: `propsSchema.${key}: caption template props are scalars (string, number, integer, boolean)` };
    fields[key] = field;
  }
  return Object.keys(fields).length ? { schema: { type: 'object', properties: fields } } : {};
}

export function normalizeCaptionTemplate(value: unknown): { template: CaptionTemplate; issues: [] } | { template: null; issues: LookIssue[] } {
  if (!isRecord(value)) return { template: null, issues: [{ path: 'template', message: 'template must be an object: { id, label, css, source, propsSchema, fonts, layout }' }] };
  const issues: LookIssue[] = [];
  const id = typeof value.id === 'string' ? value.id.trim() : '';
  if (!TEMPLATE_ID.test(id)) issues.push({ path: 'template.id', message: 'template ids are lowercase words joined by hyphens (e.g. pop-box)' });
  const css = typeof value.css === 'string' ? value.css : '';
  if (css.length > LOOK_LIMITS.cssChars) issues.push({ path: 'template.css', message: `css over ${LOOK_LIMITS.cssChars} characters` });
  if (/@import\b|@font-face\b|url\s*\(\s*['"]?\s*(https?:|\/\/)/i.test(css)) issues.push({ path: 'template.css', message: 'no external styles, fonts or images' });
  if (/<\s*\/?\s*style\b/i.test(css)) issues.push({ path: 'template.css', message: 'css is plain stylesheet text, without <style> tags' });
  const source = typeof value.source === 'string' ? value.source : '';
  issues.push(...lintLookSource(source, 'template.source'));
  const schema = schemaOf(value.propsSchema);
  if (schema.issue) issues.push({ path: 'template.propsSchema', message: schema.issue });
  const fonts: LookFonts = {};
  if (value.fonts !== undefined && value.fonts !== null) {
    if (!isRecord(value.fonts)) issues.push({ path: 'template.fonts', message: 'fonts is { display?, body? } of font ids' });
    for (const [role, font] of Object.entries(isRecord(value.fonts) ? value.fonts : {})) {
      if (!(LOOK_FONT_ROLES as readonly string[]).includes(role)) issues.push({ path: `template.fonts.${role}`, message: 'fonts has only display and body' });
      else if (font === undefined || font === null || font === '') continue;
      else if (!isDisplayTextFontId(font) || font === 'preset') issues.push({ path: `template.fonts.${role}`, message: 'not a font id: web:<id> from get_state.fonts, google:<Family> from search_assets kind font, local:<family>, sans, serif or mono' });
      else fonts[role as keyof LookFonts] = font;
    }
  }
  const layout = value.layout === undefined || value.layout === null ? undefined : value.layout;
  if (layout !== undefined && !(CAPTION_TEMPLATE_LAYOUTS as readonly unknown[]).includes(layout)) issues.push({ path: 'template.layout', message: 'layout is anchor (the caption box the creator positions) or frame (the whole picture)' });
  if (issues.length) return { template: null, issues };
  const label = typeof value.label === 'string' && value.label.trim() ? value.label.trim().slice(0, 40) : id;
  return {
    template: {
      id, label, css, source,
      ...(schema.schema ? { propsSchema: schema.schema } : {}),
      ...(Object.keys(fonts).length ? { fonts } : {}),
      ...(layout === 'frame' ? { layout: 'frame' as const } : {}),
    },
    issues: [],
  };
}

export function captionTemplatePropsIssue(value: unknown): string | null {
  if (!isRecord(value)) return 'templateProps must be an object of scalar values';
  for (const [key, prop] of Object.entries(value)) {
    if (!/^[A-Za-z_][\w-]{0,39}$/.test(key)) return `templateProps key ${key} is not a property name`;
    if (!['string', 'number', 'boolean'].includes(typeof prop)) return `templateProps.${key} must be a string, number or boolean`;
    if (typeof prop === 'string' && prop.length > 400) return `templateProps.${key} is over 400 characters`;
    if (typeof prop === 'number' && !Number.isFinite(prop)) return `templateProps.${key} must be finite`;
  }
  return null;
}

export function captionTemplateDefaults(template: CaptionTemplate | undefined): CaptionTemplateProps {
  const properties = isRecord(template?.propsSchema?.properties) ? template!.propsSchema!.properties as Record<string, Record<string, unknown>> : {};
  const out: CaptionTemplateProps = {};
  for (const [key, field] of Object.entries(properties)) {
    const fallback = field.default;
    if (typeof fallback === 'string' || typeof fallback === 'number' || typeof fallback === 'boolean') out[key] = fallback;
  }
  return out;
}

export function captionTemplateProps(template: CaptionTemplate | undefined, stored: unknown): CaptionTemplateProps {
  const own = isRecord(stored) ? Object.fromEntries(Object.entries(stored).filter(([, value]) => ['string', 'number', 'boolean'].includes(typeof value))) as CaptionTemplateProps : {};
  return { ...captionTemplateDefaults(template), ...own };
}

export function captionTemplateFontIds(template: CaptionTemplate | undefined): string[] {
  return template?.fonts ? LOOK_FONT_ROLES.flatMap((role) => template.fonts?.[role] ? [template.fonts[role]!] : []) : [];
}

function scopedCss(css: string, fonts: LookFonts | undefined, fallbackFont: string | undefined): string {
  const fallback = fallbackFont ? displayTextFontCss(fallbackFont) : null;
  const display = (fonts?.display ? displayTextFontCss(fonts.display) : null) ?? fallback;
  const body = (fonts?.body ? displayTextFontCss(fonts.body) : null) ?? fallback;
  const tokens = display || body
    ? `:scope { ${display ? `--font-display: ${display}; ` : ''}${body ? `--font-body: ${body}; font-family: var(--font-body); ` : ''}}\n`
    : '';
  return `@scope (.caption-template) {\n${tokens}${css.replace(/:root\b/g, ':scope')}\n}`;
}

export function captionTemplateHeadHtml(template: CaptionTemplate | undefined, fallbackFont?: string): string {
  if (!template) return '';
  const script = `window.__captionTemplate = { id: ${JSON.stringify(template.id)}, make: null };
try { window.__captionTemplate.make = new Function('window', 'document', 'return (' + ${JSON.stringify(template.source)} + ')')(window, document); } catch (e) { console.warn('[caption template] failed to compile', ${JSON.stringify(template.id)}, e); }
window.__captionTemplate.run = function (props, el, tl, ctx) {
  var make = window.__captionTemplate.make;
  if (!make || !el) return;
  try {
    var built = make(props || {}, ctx) || {};
    el.innerHTML = built.html || '';
    if (built.animate) built.animate(tl, el, ctx);
    if (built.frame) {
      var words = ctx.words || [];
      var step = function (t) {
        var active = -1;
        for (var i = 0; i < words.length; i++) if (words[i].start <= t + 1e-6) active = i;
        ctx.active = active;
        ctx.time = t;
        built.frame(t, el, ctx);
      };
      var clock = { t: 0 };
      tl.to(clock, { t: ctx.duration, duration: ctx.duration, ease: 'none', immediateRender: false, onUpdate: function () { step(clock.t); } }, 0);
      step(0);
    }
  } catch (e) { console.warn('[caption template] failed', ${JSON.stringify(template.id)}, e); }
};`.replace(/<\/script/gi, '<\\/script');
  return `<style data-caption-template="${template.id.replace(/[^\w-]/g, '')}">\n${scopedCss(template.css, template.fonts, fallbackFont).replace(/<\/style/gi, '<\\/style')}\n</style>\n<script>\n${script}\n</script>\n`;
}

export interface CaptionTemplateWord {
  text: string;
  start: number;
  end: number;
  line: number;
  space: boolean;
  emphasis: boolean;
  color?: string;
}

export interface CaptionTemplateContext {
  width: number;
  height: number;
  canvas: { width: number; height: number };
  fontSize: number;
  duration: number;
  text: string;
  words: CaptionTemplateWord[];
  lines: string[];
  sub: string;
  index: number;
  count: number;
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;

export function captionTemplateContext(input: {
  words: FxWord[];
  lines: FxWord[][];
  durationSec: number;
  canvas: { width: number; height: number };
  box: { xPct: number; yPct: number; wPct: number; scale: number };
  layout: CaptionTemplateLayout;
  fontSize: number;
  sub?: string;
  index: number;
  count: number;
}): CaptionTemplateContext {
  const start = input.words[0]?.start ?? 0;
  const lineOf = new Map<FxWord, number>();
  input.lines.forEach((line, index) => line.forEach((word) => lineOf.set(word, index)));
  const words = input.words.map((word, index): CaptionTemplateWord => {
    const next = input.words[index + 1];
    const color = word.decoration?.color && /^#[0-9a-f]{6}$/i.test(word.decoration.color) ? word.decoration.color : undefined;
    return {
      text: word.text,
      start: round3(Math.max(0, word.start - start)),
      end: round3(Math.max(0, word.end - start)),
      line: lineOf.get(word) ?? 0,
      space: !!next && latinJoin(word.text, next.text),
      emphasis: !!word.emphasis || !!word.decoration?.highlight,
      ...(color ? { color } : {}),
    };
  });
  const frame = input.layout === 'frame';
  return {
    width: frame ? input.canvas.width : Math.round(input.canvas.width * input.box.wPct / 100),
    height: frame ? input.canvas.height : Math.round(input.canvas.height * input.box.yPct / 100),
    canvas: input.canvas,
    fontSize: input.fontSize,
    duration: round3(Math.max(0.04, input.durationSec)),
    text: joinWords(input.words.map((word) => word.text)),
    words,
    lines: input.lines.map((line) => joinWords(line.map((word) => word.text))),
    sub: input.sub ?? '',
    index: input.index,
    count: input.count,
  };
}

const pct = (value: number) => `${round3(value)}%`;

export function captionTemplateHost(layout: CaptionTemplateLayout, box: { xPct: number; yPct: number; wPct: number }, fontSize: number): string {
  const place = layout === 'frame'
    ? 'position:absolute;inset:0;'
    : `position:absolute;left:${pct(box.xPct)};bottom:${pct(100 - box.yPct)};width:${pct(box.wPct)};transform:translateX(-50%);`;
  return `<div class="caption-template" style="${place}font-size:${fontSize}px;line-height:1.2;text-align:center;pointer-events:auto"></div>`;
}

export function captionTemplateView(style: { template?: CaptionTemplate; templateProps?: unknown } | undefined): { id: string; label: string; layout: CaptionTemplateLayout; props: CaptionTemplateProps } | undefined {
  const template = style?.template;
  if (!template) return undefined;
  return { id: template.id, label: template.label, layout: template.layout ?? 'anchor', props: captionTemplateProps(template, style?.templateProps) };
}

type TemplateBuild = { html?: unknown; animate?: (tl: unknown, el: Element, ctx: unknown) => void; frame?: (t: number, el: Element, ctx: unknown) => void } | undefined | null;
export type CaptionTemplateMake = (props: unknown, ctx: unknown) => TemplateBuild;

const PROBE_LINES: Array<Array<[string, number, number]>> = [
  [['Hello', 0, 0.32], ['there', 0.36, 0.8]],
  [['这', 0, 0.2], ['是', 0.2, 0.4], ['一条', 0.4, 0.8], ['更长', 0.8, 1.2], ['的', 1.2, 1.35], ['字幕', 1.35, 1.8], ['Pireel', 1.9, 2.4], ['2026', 2.5, 3]],
];

export function captionTemplateProbeContexts(canvas: { width: number; height: number }): CaptionTemplateContext[] {
  return PROBE_LINES.map((rows, index) => {
    const words = rows.map(([text, start, end], position) => ({ text, start, end, ...(position === rows.length - 1 ? { emphasis: true } : {}) }));
    return captionTemplateContext({
      words, lines: [words], durationSec: rows[rows.length - 1]![2] + 0.3, canvas,
      box: { xPct: 50, yPct: 80, wPct: 80, scale: 1 }, layout: 'anchor', fontSize: 64, index, count: PROBE_LINES.length,
    });
  });
}

const squash = (text: string) => text.replace(/\s+/g, '');

export function captionTemplateProbeIssues(make: CaptionTemplateMake | null | undefined, props: CaptionTemplateProps, host: () => HTMLElement, inertTimeline: unknown, canvas: { width: number; height: number }): LookIssue[] {
  if (typeof make !== 'function') return [{ path: 'template.source', message: 'the source did not compile to a function' }];
  const issues: LookIssue[] = [];
  for (const ctx of captionTemplateProbeContexts(canvas)) {
    const el = host();
    const sample = ctx.text;
    try {
      const built = make(props, { ...ctx, words: ctx.words.map((word) => ({ ...word })) });
      if (!built || typeof built.html !== 'string' || !built.html.trim()) {
        issues.push({ path: 'template.source', message: `it returned no html for the caption "${sample}"` });
        continue;
      }
      el.innerHTML = built.html;
      built.animate?.(inertTimeline, el, ctx);
      const missing = new Set<string>();
      const times = built.frame ? ctx.words.map((word) => word.start + 0.01) : [ctx.duration];
      for (const [position, t] of times.entries()) {
        if (built.frame) built.frame(t, el, { ...ctx, active: position, time: t });
        const shown = squash(el.textContent ?? '');
        const due = built.frame ? [ctx.words[position]!] : ctx.words;
        for (const word of due) if (!shown.includes(squash(word.text))) missing.add(word.text);
      }
      if (missing.size) issues.push({ path: 'template.source', message: `the caption "${sample}" does not show ${[...missing].map((word) => `"${word}"`).join(', ')}: draw every word from ctx.words (or ctx.text), never fixed wording` });
    } catch (error) {
      issues.push({ path: 'template.source', message: `it threw on the caption "${sample}": ${error instanceof Error ? error.message : String(error)}` });
    }
  }
  return issues;
}
