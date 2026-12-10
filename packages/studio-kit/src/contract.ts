
export interface RenderResult {
  html: string;
  timeline: string;
}

export interface RenderCtx {
  box: { w: number; h: number };
  canvas: { w: number; h: number };
  lang?: string;
  backdrop?: 'footage' | 'page';
  durationSec?: number;
  textScale?: number;
}

export const THEME_TOKENS = [
  '--sk-fg',
  '--sk-muted',
  '--sk-accent',
  '--sk-accent-2',
  '--sk-panel',
  '--sk-panel-2',
  '--sk-line',
  '--sk-radius',
  '--sk-shadow',
  '--sk-font-head',
  '--sk-font-num',
] as const;

export type ThemeToken = (typeof THEME_TOKENS)[number];

export function tk(token: ThemeToken): string {
  const fallback: Record<ThemeToken, string> = {
    '--sk-fg': '#16181d',
    '--sk-muted': '#6b7280',
    '--sk-accent': '#2f6bff',
    '--sk-accent-2': '#ff5c7a',
    '--sk-panel': '#ffffff',
    '--sk-panel-2': '#eef1f6',
    '--sk-line': '#d7dbe2',
    '--sk-radius': '20px',
    '--sk-shadow': '0 12px 40px rgb(10 14 25 / 0.14)',
    '--sk-font-head':
      "'Inter', 'SF Pro Display', 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif",
    '--sk-font-num':
      "'Inter', 'SF Pro Display', 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif",
  };
  return `var(${token}, ${fallback[token]})`;
}

export function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function escJs(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, ' ');
}
