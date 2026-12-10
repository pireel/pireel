
import { tk } from './contract';
import { color, en, shownWhen, type Field } from './schema';
import type { TypeScale } from './sizing';

export const SURFACE_FIELDS = {
  surface: en(['card', 'none'], 'card', 'card = the component paints its own panel; none = it sits directly on the footage'),
  surfaceColor: shownWhen(color('', 'Panel colour; empty follows the theme'), 'surface', ['card']),
  border: en(['none', 'hairline', 'solid'], 'none', 'Panel outline weight'),
  borderColor: shownWhen(color('', 'Outline colour; empty follows the theme'), 'border', ['hairline', 'solid']),
  radius: en(['sharp', 'soft', 'round', 'pill'], 'round', 'Corner treatment'),
} satisfies Record<string, Field<string>>;

export interface SurfaceProps {
  surface: string;
  surfaceColor: string;
  border: string;
  borderColor: string;
  radius: string;
}

export function radiusCss(p: Pick<SurfaceProps, 'radius'>, s: TypeScale): string {
  if (p.radius === 'sharp') return '0px';
  if (p.radius === 'soft') return `${Math.max(4, Math.round(s.gap * 0.3))}px`;
  if (p.radius === 'pill') return '999px';
  return tk('--sk-radius');
}

export function surfaceCss(p: SurfaceProps, s: TypeScale): string {
  const onCard = p.surface === 'card';
  const bw = p.border === 'hairline' ? Math.max(1, s.rule - 1) : p.border === 'solid' ? s.rule + 1 : 0;
  const outline = bw ? `border:${bw}px solid ${p.borderColor || tk('--sk-line')};` : '';
  if (!onCard) {
    return outline ? `${outline}border-radius:${radiusCss(p, s)};` : '';
  }
  return (
    `background:${p.surfaceColor || tk('--sk-panel')};` +
    `border-radius:${radiusCss(p, s)};` +
    `box-shadow:${tk('--sk-shadow')};` +
    outline
  );
}

export const hasPanel = (p: Pick<SurfaceProps, 'surface'>) => p.surface === 'card';

function lightness(hex: string): number {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map((c) => c + c).join('') : h.slice(0, 6);
  if (full.length < 6) return 1;
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(full.slice(i, i + 2), 16) / 255) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function inkOn(p: Pick<SurfaceProps, 'surface' | 'surfaceColor'>, muted = false): string {
  if (p.surface === 'card' && p.surfaceColor && lightness(p.surfaceColor) < 0.5) {
    return muted ? 'rgb(255 255 255 / 0.68)' : '#f7f6f4';
  }
  if (p.surface === 'card') return muted ? tk('--sk-muted') : tk('--sk-fg');
  return muted ? `var(--sk-ink-muted, ${tk('--sk-muted')})` : `var(--sk-ink, ${tk('--sk-fg')})`;
}

export const SURFACE_SWATCHES: { name: string; value: string }[] = [
  { name: 'Oat', value: '#EDE7DF' },
  { name: 'Blush', value: '#D9C4BE' },
  { name: 'Ochre', value: '#D2BC8E' },
  { name: 'Sage', value: '#A9B5A0' },
  { name: 'Mist', value: '#A3B2C2' },
  { name: 'Lilac', value: '#B0A3B8' },
  { name: 'Clay', value: '#BC8C79' },
  { name: 'Stone', value: '#9A958D' },
  { name: 'Slate', value: '#56555A' },
  { name: 'Ink', value: '#2E2C2B' },
];
