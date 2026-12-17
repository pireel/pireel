import { availableWebFonts, fontStylesheetUrlFor, userFontIdOf, webFontCssUrl } from '@pireel/studio-engine/font-library';
import { googleFontRowOf, googleFontsUrl } from '@pireel/studio-engine/google-fonts';
import { displayFontContext } from '@pireel/studio-engine/display-text-presets';

const stylesheetReady = new Map<string, Promise<void>>();
const LOAD_TIMEOUT_MS = 15_000;

export function ensureWebFontStylesheet(id: string): Promise<void> {
  const known = stylesheetReady.get(id);
  if (known) return known;
  const href = webFontCssUrl(id);
  if (!href || typeof document === 'undefined') return Promise.resolve();
  const existing = document.querySelector<HTMLLinkElement>(`link[data-web-font="${id}"]`);
  const ready = new Promise<void>((resolve) => {
    if (existing) {
      if (existing.sheet) resolve();
      else {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener('error', () => resolve(), { once: true });
      }
      return;
    }
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.webFont = id;
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => resolve(), { once: true });
    document.head.appendChild(link);
  });
  stylesheetReady.set(id, ready);
  return ready;
}

export function ensureFontStylesheet(fontId: string): Promise<void> {
  const row = googleFontRowOf(fontId);
  if (!row && !userFontIdOf(fontId)) {
    const webId = fontId.startsWith('web:') ? fontId.slice(4) : null;
    return webId ? ensureWebFontStylesheet(webId) : Promise.resolve();
  }
  const href = fontStylesheetUrlFor(fontId);
  if (!href) return Promise.resolve();
  const known = stylesheetReady.get(href);
  if (known) return known;
  if (typeof document === 'undefined') return Promise.resolve();
  const ready = new Promise<void>((resolve) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    link.dataset.fontId = fontId;
    link.addEventListener('load', () => resolve(), { once: true });
    link.addEventListener('error', () => resolve(), { once: true });
    document.head.appendChild(link);
  });
  stylesheetReady.set(href, ready);
  return ready;
}

const previewLinked = new Set<string>();

export function ensureGoogleFontPreview(family: string): void {
  if (typeof document === 'undefined' || previewLinked.has(family)) return;
  previewLinked.add(family);
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = googleFontsUrl(`https://fonts.googleapis.com/css2?family=${encodeURIComponent(family).replace(/%20/g, '+')}&text=${encodeURIComponent(family)}&display=swap`);
  link.dataset.googleFontPreview = family;
  document.head.appendChild(link);
}

export async function loadFont(fontId: string, sample?: string): Promise<void> {
  const context = displayFontContext(fontId);
  if (!context || (!fontId.startsWith('web:') && !fontId.startsWith('google:') && !fontId.startsWith('user:'))) return;
  await ensureFontStylesheet(fontId);
  if (typeof document === 'undefined' || !document.fonts?.load) return;
  const text = (sample?.trim() || context.label).slice(0, 2_000);
  await Promise.race([
    document.fonts.load(`16px "${context.family}"`, text).catch(() => {}),
    new Promise<void>((resolve) => setTimeout(resolve, LOAD_TIMEOUT_MS)),
  ]);
}

export function ensureWebFontStylesheets(): void {
  if (typeof document === 'undefined') return;
  for (const font of availableWebFonts()) void ensureWebFontStylesheet(font.id);
}
