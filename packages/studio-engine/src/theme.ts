
import { THEME_GENERAL_BRIEF } from './prompts';

export type ThemeId = 'general';

export interface Theme {
  id: ThemeId;
  name: string;
  background: string;
  vars: Record<string, string>;
  captions: boolean;
  brief: string;
}

const SANS = '"Noto Sans SC","PingFang SC","Microsoft YaHei",system-ui,-apple-system,"Segoe UI",sans-serif';
const MONO = '"IBM Plex Mono",ui-monospace,"SF Mono","Roboto Mono",Menlo,monospace';

export const GENERAL_THEME: Theme = {
  id: 'general',
  name: '通用',
  background: '#f5f3ee',
  captions: false,
  vars: {
    paper: '#f5f3ee',
    fg: '#16140f',
    muted: 'rgba(22,20,15,0.56)',
    accent: '#d8472f',
    'accent-2': '#1f5fd0',
    panel: '#ffffff',
    'panel-2': '#ece8df',
    line: 'rgba(22,20,15,0.16)',
    grid: 'rgba(22,20,15,0.07)',
    up: '#1f8f4e',
    down: '#d8472f',
    'font-head': SANS,
    'font-body': SANS,
    'font-num': MONO,
    radius: '14px',
    shadow: '0 10px 34px rgba(20,18,12,0.14)',
  },
  brief: THEME_GENERAL_BRIEF,
};

export const THEMES: Record<ThemeId, Theme> = { general: GENERAL_THEME };

export function getTheme(id: ThemeId | undefined): Theme {
  return (id && THEMES[id]) || GENERAL_THEME;
}

function withAlpha(color: string, alphaHex: string): string {
  const m3 = /^#([0-9a-fA-F])([0-9a-fA-F])([0-9a-fA-F])$/.exec(color.trim());
  if (m3) return `#${m3[1]}${m3[1]}${m3[2]}${m3[2]}${m3[3]}${m3[3]}${alphaHex}`;
  if (/^#[0-9a-fA-F]{6}$/.test(color.trim())) return `${color.trim()}${alphaHex}`;
  return color;
}

export function effectiveThemeVars(theme: Theme, palette?: Record<string, string>): Record<string, string> {
  return { ...theme.vars, ...(palette ?? {}) };
}

export function varsDeclCss(vars: Record<string, string>): string {
  const all = { ...vars };
  for (const k of ['panel', 'panel-2']) {
    if (all[k]) all[k] = withAlpha(all[k], 'e6');
  }
  return Object.entries(all)
    .map(([k, v]) => `--${k}: ${v};`)
    .join(' ');
}

export function themeVarsCss(theme: Theme, palette?: Record<string, string>): string {
  return varsDeclCss(effectiveThemeVars(theme, palette));
}

export function themeForLlm(theme: Theme, palette?: Record<string, string>): string {
  const all = { ...theme.vars, ...(palette ?? {}) };
  const tokens = Object.entries(all)
    .map(([k, v]) => `--${k}: ${v};`)
    .join('\n');
  return `${theme.brief}

## Design tokens (use via var(--name); colors are DERIVED FROM THE FOOTAGE — do NOT invent other colors or fonts)
${tokens}
root background: ${theme.background}`;
}
