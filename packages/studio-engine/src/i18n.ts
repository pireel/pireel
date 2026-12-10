
export type StudioLocale = string;

let locale: StudioLocale = 'zh';
const CATALOGS: Record<string, Record<string, string>> = { zh: {}, en: {} };
export const missingKeys = new Set<string>();

let source: (() => StudioLocale) | undefined;

export function setStudioLocale(l: StudioLocale): void {
  locale = l;
}
export function setStudioLocaleSource(read: (() => StudioLocale) | undefined): void {
  source = read;
}
export function studioLocale(): StudioLocale {
  return source ? source() : locale;
}

export function registerMessages(l: StudioLocale, dict: Record<string, string>): void {
  Object.assign((CATALOGS[l] ??= {}), dict);
}

export function t(key: string, vars?: Record<string, string | number>): string {
  let msg = CATALOGS[studioLocale()]?.[key];
  if (msg === undefined) {
    missingKeys.add(key);
    msg = CATALOGS.en?.[key] ?? key;
  }
  return vars ? msg.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`)) : msg;
}

export function localized(names: { en: string } & Partial<Record<string, string>>): string {
  return names[studioLocale()] ?? names.en;
}

export function tEnglish(key: string, vars?: Record<string, string | number>): string {
  const msg = CATALOGS.en?.[key] ?? key;
  return vars ? msg.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`)) : msg;
}

import { EN_ENGINE, ZH_ENGINE } from './messages';
registerMessages('zh', ZH_ENGINE);
registerMessages('en', EN_ENGINE);
