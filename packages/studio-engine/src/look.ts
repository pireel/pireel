
import { registerTemplate, type Slots } from './composition-core';
import { displayTextFontCss, isDisplayTextFontId } from './display-text-presets';

export const LOOK_TEMPLATE_PREFIX = 'look:';

export interface LookPiece {
  label: string;
  source: string;
  propsSchema?: Record<string, unknown>;
}

export interface DocumentLook {
  id: string;
  css: string;
  pieces: Record<string, LookPiece>;
  notes?: string;
  fonts?: LookFonts;
}

export const LOOK_FONT_ROLES = ['display', 'body'] as const;
export type LookFonts = Partial<Record<typeof LOOK_FONT_ROLES[number], string>>;

export function lookFontIds(look: DocumentLook | undefined): string[] {
  return look?.fonts ? LOOK_FONT_ROLES.flatMap((role) => look.fonts?.[role] ? [look.fonts[role]!] : []) : [];
}

export const LOOK_LIMITS = { pieces: 12, sourceChars: 20_000, cssChars: 40_000, notesChars: 4_000 } as const;

export interface LookIssue {
  path: string;
  message: string;
}

const PIECE_ID = /^[a-z][a-z0-9-]{0,39}$/;

const FORBIDDEN: Array<[RegExp, string]> = [
  [/\bfetch\s*\(|\bXMLHttpRequest\b|\bWebSocket\b|\bEventSource\b|\bnavigator\s*\.\s*sendBeacon/, 'no network access'],
  [/\bimport\s*\(|\bimportScripts\b|<\s*script\b/i, 'no loading scripts'],
  [/\beval\s*\(|\bnew\s+Function\b|\bFunction\s*\(/, 'no evaluating code'],
  [/\bsetTimeout\b|\bsetInterval\b|\brequestAnimationFrame\b|\bqueueMicrotask\b/, 'no timers: animate on the timeline'],
  [/\bMath\s*\.\s*random\b|\bDate\s*\.\s*now\b|\bnew\s+Date\b|\bperformance\s*\.\s*now\b/, 'no clock or randomness: every frame must depend on time only (seed any pseudo-randomness)'],
  [/\blocalStorage\b|\bsessionStorage\b|\bindexedDB\b|\bdocument\s*\.\s*cookie\b/, 'no storage'],
  [/\bwindow\s*\.\s*(parent|top|opener)\b|\bpostMessage\s*\(/, 'no reaching outside the component'],
  [/<\s*(iframe|video|audio|canvas|object|embed)\b|\bgetContext\s*\(/i, 'no embedded media, frames or canvas: build with HTML, CSS and SVG'],
  [/@import\b|@font-face\b|url\s*\(\s*['"]?\s*(https?:|\/\/)/i, 'no external styles, fonts or images'],
];

export function lintLookSource(source: string, path = 'source'): LookIssue[] {
  const issues: LookIssue[] = [];
  if (!source.trim()) return [{ path, message: 'empty piece source' }];
  if (source.length > LOOK_LIMITS.sourceChars) issues.push({ path, message: `piece source over ${LOOK_LIMITS.sourceChars} characters` });
  if (!/^\s*(function\b|\(|[A-Za-z_$][\w$]*\s*=>)/.test(source)) {
    issues.push({ path, message: 'the source must be a function expression: function (props, ctx) { return { html, animate(tl, el, ctx) {…} }; }' });
  }
  for (const [pattern, message] of FORBIDDEN) if (pattern.test(source)) issues.push({ path, message });
  return issues;
}

const isRecord = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

function propsSchemaOf(value: unknown): Record<string, unknown> | undefined {
  if (!isRecord(value)) return undefined;
  const properties = isRecord(value.properties) ? value.properties : value;
  const fields = Object.fromEntries(Object.entries(properties).filter(([, field]) => isRecord(field)));
  return Object.keys(fields).length ? { type: 'object', properties: fields } : undefined;
}

export function normalizeLook(value: unknown): { look: DocumentLook; issues: [] } | { look: null; issues: LookIssue[] } {
  const issues: LookIssue[] = [];
  if (!value || typeof value !== 'object' || Array.isArray(value)) return { look: null, issues: [{ path: 'look', message: 'look must be an object' }] };
  const raw = value as Record<string, unknown>;
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim().slice(0, 64) : '';
  if (!id) issues.push({ path: 'look.id', message: 'look.id is required' });
  const css = typeof raw.css === 'string' ? raw.css : '';
  if (css.length > LOOK_LIMITS.cssChars) issues.push({ path: 'look.css', message: `css over ${LOOK_LIMITS.cssChars} characters` });
  for (const [pattern, message] of FORBIDDEN.slice(-1)) if (pattern.test(css)) issues.push({ path: 'look.css', message });
  if (/<\s*\/?\s*style\b/i.test(css)) issues.push({ path: 'look.css', message: 'css is plain stylesheet text, without <style> tags' });
  const piecesRaw = raw.pieces && typeof raw.pieces === 'object' && !Array.isArray(raw.pieces) ? (raw.pieces as Record<string, unknown>) : null;
  const pieces: Record<string, LookPiece> = {};
  if (!piecesRaw || !Object.keys(piecesRaw).length) issues.push({ path: 'look.pieces', message: 'at least one piece is required' });
  else {
    const entries = Object.entries(piecesRaw);
    if (entries.length > LOOK_LIMITS.pieces) issues.push({ path: 'look.pieces', message: `at most ${LOOK_LIMITS.pieces} pieces` });
    for (const [pieceId, pieceRaw] of entries.slice(0, LOOK_LIMITS.pieces)) {
      const path = `look.pieces.${pieceId}`;
      if (!PIECE_ID.test(pieceId)) { issues.push({ path, message: 'piece ids are lowercase words joined by hyphens (e.g. item-card)' }); continue; }
      const piece = pieceRaw && typeof pieceRaw === 'object' ? (pieceRaw as Record<string, unknown>) : {};
      const source = typeof piece.source === 'string' ? piece.source : '';
      issues.push(...lintLookSource(source, `${path}.source`));
      const schema = propsSchemaOf(piece.propsSchema);
      pieces[pieceId] = {
        label: typeof piece.label === 'string' && piece.label.trim() ? piece.label.trim().slice(0, 40) : pieceId,
        source,
        ...(schema ? { propsSchema: schema } : {}),
      };
    }
  }
  const fonts: LookFonts = {};
  if (raw.fonts !== undefined) {
    const fontsRaw = raw.fonts && typeof raw.fonts === 'object' && !Array.isArray(raw.fonts) ? (raw.fonts as Record<string, unknown>) : null;
    if (!fontsRaw) issues.push({ path: 'look.fonts', message: 'fonts is { display?, body? } of font ids' });
    for (const [role, value] of Object.entries(fontsRaw ?? {})) {
      if (!(LOOK_FONT_ROLES as readonly string[]).includes(role)) issues.push({ path: `look.fonts.${role}`, message: 'fonts has only display and body' });
      else if (value === undefined || value === null || value === '') continue;
      else if (!isDisplayTextFontId(value) || value === 'preset') issues.push({ path: `look.fonts.${role}`, message: 'not a font id: web:<id> from get_state.fonts, google:<Family> from search_assets kind font, local:<family>, sans, serif or mono' });
      else fonts[role as keyof LookFonts] = value;
    }
  }
  if (issues.length) return { look: null, issues };
  const notes = typeof raw.notes === 'string' && raw.notes.trim() ? raw.notes.trim().slice(0, LOOK_LIMITS.notesChars) : undefined;
  return { look: { id, css, pieces, ...(notes ? { notes } : {}), ...(Object.keys(fonts).length ? { fonts } : {}) }, issues: [] };
}

function scopedCss(css: string, fonts: LookFonts | undefined): string {
  const display = fonts?.display ? displayTextFontCss(fonts.display) : null;
  const body = fonts?.body ? displayTextFontCss(fonts.body) : null;
  const tokens = display || body
    ? `:scope { ${display ? `--font-display: ${display}; ` : ''}${body ? `--font-body: ${body}; font-family: var(--font-body); ` : ''}}\n`
    : '';
  return `@scope (.look-piece) {\n${tokens}${css.replace(/:root\b/g, ':scope')}\n}`;
}

export function lookHeadHtml(look: DocumentLook | undefined): string {
  if (!look) return '';
  const register = Object.entries(look.pieces)
    .map(([pieceId, piece]) =>
      `try { P[${JSON.stringify(pieceId)}] = new Function('window', 'document', 'return (' + ${JSON.stringify(piece.source)} + ')')(window, document); } catch (e) { console.warn('[look] piece failed to compile', ${JSON.stringify(pieceId)}, e); }`)
    .join('\n');
  const script = `window.__look = { id: ${JSON.stringify(look.id)}, pieces: {} };
(function (P) {
${register}
})(window.__look.pieces);
window.__look.run = function (pieceId, props, el, tl, ctx) {
  var make = window.__look.pieces[pieceId];
  if (!make || !el) return;
  try {
    var built = make(props || {}, ctx) || {};
    el.innerHTML = built.html || '';
    if (built.animate) built.animate(tl, el, ctx);
  } catch (e) { console.warn('[look] piece failed', pieceId, e); }
};`.replace(/<\/script/gi, '<\\/script');
  return `<style data-look="${look.id.replace(/[^\w-]/g, '')}">\n${scopedCss(look.css, look.fonts).replace(/<\/style/gi, '<\\/style')}\n</style>\n<script>\n${script}\n</script>\n`;
}

const num = (value: unknown, fallback: number) => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : fallback);

function renderLookInstance(slots: Slots, blockId: string, durationSec = 3): { innerHtml: string; timelineBody: string } {
  const pieceId = typeof slots.piece === 'string' ? slots.piece : '';
  const props = slots.props && typeof slots.props === 'object' ? slots.props : {};
  const words = Array.isArray(slots.words) ? slots.words : [];
  const ctx = { width: num(slots.boxW, 1080), height: num(slots.boxH, 1920), duration: durationSec, words };
  return {
    innerHtml: `<div class="look-piece" data-look-piece="${pieceId.replace(/[^a-z0-9-]/g, '')}" style="position:absolute;inset:0"></div>`,
    timelineBody:
      `if (window.__look && window.__look.run) window.__look.run(${JSON.stringify(pieceId)}, ${JSON.stringify(props)}, ` +
      `document.querySelector('#${blockId} .look-piece'), tl, ${JSON.stringify(ctx)});`,
  };
}

registerTemplate({
  id: 'look',
  name: 'engine.template.look',
  kind: 'custom',
  defaultTrackIndex: 2,
  slots: {},
  render: (slots, blockId, _startSec, durationSec) => renderLookInstance(slots, blockId, durationSec),
});

export function isLookTemplate(templateId: string): boolean {
  return templateId.startsWith(LOOK_TEMPLATE_PREFIX);
}

export function lookPieceOf(templateId: string): string | null {
  return isLookTemplate(templateId) ? templateId.slice(LOOK_TEMPLATE_PREFIX.length) : null;
}
