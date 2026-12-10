import { t } from './i18n';
import { cjkPartnerFamilyCss, userFontById, userFontCssFamily, userFontFamilyCss, userFontFontId, userFontIdOf, webFontById, webFontFamilyCss, webFontFontId, webFontIdOf } from './font-library';
import { googleFontFamilyCss, googleFontRowOf } from './google-fonts';
export const DISPLAY_TEXT_PRESET_IDS = [
  'clean',
  'editorial',
  'headline',
  'outline',
  'marker',
  'label',
] as const;

export type DisplayTextPresetId = (typeof DISPLAY_TEXT_PRESET_IDS)[number];

export const DISPLAY_TEXT_ANIMATION_IDS = [
  'none',
  'popIn',
  'slideUp',
  'typewriter',
  'wordReveal',
  'wordSlide',
  'highlightPop',
  'highlightBlock',
] as const;

export type DisplayTextAnimationId = (typeof DISPLAY_TEXT_ANIMATION_IDS)[number];

export const DISPLAY_TEXT_FONT_IDS = [
  'preset',
  'sans',
  'serif',
  'mono',
] as const;

export type BuiltInDisplayTextFontId = (typeof DISPLAY_TEXT_FONT_IDS)[number];
export type DisplayTextFontId = BuiltInDisplayTextFontId | `local:${string}` | `web:${string}` | `google:${string}` | `user:${string}`;

const DISPLAY_TEXT_FONT_CSS: Record<BuiltInDisplayTextFontId, string | null> = {
  preset: null,
  sans: '"Noto Sans SC","PingFang SC","Microsoft YaHei",system-ui,sans-serif',
  serif: '"Noto Serif SC","Songti SC",STSong,serif',
  mono: '"IBM Plex Mono","Noto Sans SC",ui-monospace,monospace',
};

export interface DisplayTextPreset {
  id: DisplayTextPresetId;
  label: string;
  description: string;
  defaultAnimation: DisplayTextAnimationId;
}

const preset = (id: DisplayTextPresetId, defaultAnimation: DisplayTextAnimationId): DisplayTextPreset => ({
  id, defaultAnimation, get label() { return t(`engine.textPreset.${id}`); }, get description() { return t(`engine.textPreset.${id}Detail`); },
});

export const DISPLAY_TEXT_PRESETS: readonly DisplayTextPreset[] = [
  preset('clean', 'slideUp'),
  preset('editorial', 'wordReveal'),
  preset('headline', 'popIn'),
  preset('outline', 'wordSlide'),
  preset('marker', 'highlightPop'),
  preset('label', 'highlightBlock'),
] as const;

export const DEFAULT_DISPLAY_TEXT_PRESET: DisplayTextPresetId = 'clean';

export function isDisplayTextPresetId(value: unknown): value is DisplayTextPresetId {
  return typeof value === 'string' && (DISPLAY_TEXT_PRESET_IDS as readonly string[]).includes(value);
}

export function isDisplayTextAnimationId(value: unknown): value is DisplayTextAnimationId {
  return typeof value === 'string' && (DISPLAY_TEXT_ANIMATION_IDS as readonly string[]).includes(value);
}

export function isDisplayTextFontId(value: unknown): value is DisplayTextFontId {
  return typeof value === 'string' && (
    (DISPLAY_TEXT_FONT_IDS as readonly string[]).includes(value)
    || displayTextLocalFontFamily(value) !== null
    || webFontIdOf(value) !== null
    || googleFontRowOf(value) !== null
    || userFontIdOf(value) !== null
  );
}

export function displayTextFontCss(value: unknown): string | null {
  const web = webFontFamilyCss(value) ?? userFontFamilyCss(value);
  if (web) return web;
  const google = googleFontFamilyCss(value);
  if (google) return `${google},${cjkPartnerFamilyCss()},sans-serif`;
  const localFamily = displayTextLocalFontFamily(value);
  if (localFamily) return `"${localFamily.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}",${cjkPartnerFamilyCss()},sans-serif`;
  const builtin = (DISPLAY_TEXT_FONT_IDS as readonly string[]).includes(String(value))
    ? value as BuiltInDisplayTextFontId
    : 'preset';
  return DISPLAY_TEXT_FONT_CSS[builtin];
}

export function displayFontContext(value: unknown): { id: string; family: string; label: string } | null {
  if (!isDisplayTextFontId(value) || value === 'preset') return null;
  const webId = webFontIdOf(value);
  const web = webId ? webFontById(webId) : null;
  if (web) return { id: webFontFontId(web), family: web.family, label: web.label.zh };
  const own = userFontIdOf(value);
  if (own) return { id: userFontFontId(own), family: userFontCssFamily(own), label: userFontById(own)?.label ?? own };
  const google = googleFontRowOf(value);
  if (google) return { id: `google:${google.f}`, family: google.f, label: google.f };
  const local = displayTextLocalFontFamily(value);
  if (local) return { id: value, family: local, label: local };
  return { id: value, family: DISPLAY_TEXT_FONT_CSS[value as BuiltInDisplayTextFontId] ?? value, label: value };
}

export function componentFontSlot(requested: unknown, existing?: unknown): { fontFamily: DisplayTextFontId } | Record<string, never> {
  if (isDisplayTextFontId(requested) && requested !== 'preset') return { fontFamily: requested };
  if (isDisplayTextFontId(existing) && existing !== 'preset') return { fontFamily: existing };
  return {};
}

function hasUnsafeFontFamilyChars(value: string): boolean {
  return Array.from(value).some((char) => {
    const code = char.charCodeAt(0);
    return code <= 31 || code === 127;
  });
}

export function localDisplayTextFontId(family: string): DisplayTextFontId | null {
  const normalized = family.trim();
  if (!normalized || normalized.length > 160 || hasUnsafeFontFamilyChars(normalized)) return null;
  return `local:${encodeURIComponent(normalized)}`;
}

export function displayTextLocalFontFamily(value: unknown): string | null {
  if (typeof value !== 'string' || !value.startsWith('local:')) return null;
  try {
    const family = decodeURIComponent(value.slice(6)).trim();
    return family && family.length <= 160 && !hasUnsafeFontFamilyChars(family) ? family : null;
  } catch {
    return null;
  }
}

export function displayTextPreset(id: unknown): DisplayTextPreset {
  const wanted = isDisplayTextPresetId(id) ? id : DEFAULT_DISPLAY_TEXT_PRESET;
  return DISPLAY_TEXT_PRESETS.find((preset) => preset.id === wanted)!;
}
