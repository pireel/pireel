
import { color, num, type Field } from './schema';
import { SURFACE_FIELDS } from './surface';

export const PROPERTY_GROUPS = ['layout', 'content', 'style', 'surface', 'motion'] as const;
export type PropertyGroup = (typeof PROPERTY_GROUPS)[number];

function font(description: string): Field<string> {
  return {
    jsonSchema: { type: 'string', format: 'font', maxLength: 120, default: '', description },
    fallback: '',
    coerce: (v) => (typeof v === 'string' ? v.trim().slice(0, 120) : undefined),
  };
}

function percent(f: Field<number>): Field<number> {
  return { ...f, jsonSchema: { ...f.jsonSchema, 'x-display': 'percent' } };
}

export const STYLE_FIELDS = {
  accent: color('', 'Accent colour; empty follows the theme'),
  ink: color('', 'Text colour; empty is light over footage and the theme ink on a page'),
  font: font('Display typeface; empty follows the theme'),
  textScale: percent(num(0.7, 1.5, 1, 'Type size, relative to the designed size')),
} satisfies Record<string, Field<unknown>>;

const MOTION_KEYS = new Set(['motion', 'pace']);

export function inGroup<T>(f: Field<T>, group: PropertyGroup): Field<T> {
  return { ...f, jsonSchema: { ...f.jsonSchema, 'x-group': group } };
}

export function groupOf(key: string, schema?: { format?: unknown; type?: unknown; 'x-group'?: unknown }): PropertyGroup {
  const declared = schema?.['x-group'];
  if (typeof declared === 'string' && (PROPERTY_GROUPS as readonly string[]).includes(declared)) return declared as PropertyGroup;
  if (key === 'variant') return 'layout';
  if (key in STYLE_FIELDS) return 'style';
  if (key in SURFACE_FIELDS) return 'surface';
  if (MOTION_KEYS.has(key)) return 'motion';
  if (schema?.format === 'color' || schema?.format === 'font') return 'style';
  return 'content';
}
