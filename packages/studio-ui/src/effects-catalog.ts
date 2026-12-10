import { EFFECTS_CATALOG_EN } from './messages/en/effects-catalog';
import { EFFECTS_CATALOG_ZH } from './messages/zh/effects-catalog';

export type EffectCategoryId = 'all' | 'spatial' | 'titles' | 'data' | 'camera' | 'look';

export interface VisualEffectItem {
  id: string;
  category: Exclude<EffectCategoryId, 'all'>;
  /** Legacy showcase clips ship separate `-en.mp4` / `-en.jpg` variants. */
  localizedMedia?: boolean;
  /** Emphasized larger span in editorial grid views. */
  featured?: 'hero' | 'wide';
  /** Subtle deterministic tilt (degrees) for photo-wall layouts. */
  tilt: number;
  enTerm: string;
  name: { zh: string; en: string };
  prompt: { zh: string; en: string };
}

export const EFFECT_CATEGORIES: readonly EffectCategoryId[] = [
  'all',
  'spatial',
  'titles',
  'data',
  'camera',
  'look',
] as const;

interface RawEffectDef {
  id: string;
  category: Exclude<EffectCategoryId, 'all'>;
  localizedMedia?: boolean;
  featured?: 'hero' | 'wide';
  tilt: number;
  enTerm: string;
}

const EFFECT_DEFS: readonly RawEffectDef[] = [
  { id: 'agent-orbit', category: 'spatial', localizedMedia: true, featured: 'hero', tilt: -0.9, enTerm: '3D Orbit Carousel' },
  { id: 'mask-reveal-behind', category: 'spatial', tilt: 0.7, enTerm: 'Behind-Subject Mask Reveal' },
  { id: 'lower-third', category: 'titles', tilt: -0.8, enTerm: 'Lower Third' },
  { id: 'hand-match-move', category: 'spatial', tilt: 0.85, enTerm: 'Hand Match Move' },
  { id: 'ots-graphic', category: 'titles', tilt: -0.7, enTerm: 'Over-the-Shoulder OTS' },
  { id: 'quote-highlight', category: 'titles', tilt: 0.65, enTerm: 'Highlighter Sweep' },
  { id: 'comparison-card', category: 'data', tilt: -0.75, enTerm: 'Before / After Matrix' },
  { id: 'line-chart-kpi', category: 'data', featured: 'hero', tilt: 0.6, enTerm: 'Line Chart & KPI Roll-Up' },
  { id: 'node-relation-graph', category: 'data', tilt: -0.55, enTerm: 'Node Relation Graph' },
  { id: 'fade-push', category: 'camera', tilt: 0.6, enTerm: 'Fade & Slow Push-In' },
  { id: 'vhs-glitch', category: 'look', featured: 'hero', tilt: -0.75, enTerm: 'VHS / CRT & Glitch' },
  { id: 'cinema-bars-mono', category: 'camera', tilt: 0.9, enTerm: '2.39:1 Bars & Mono' },
  { id: 'cutout-cards', category: 'spatial', localizedMedia: true, tilt: -0.85, enTerm: 'Foreground Cutout Cards' },
  { id: 'cutout-backdrop', category: 'spatial', localizedMedia: true, tilt: 0.75, enTerm: 'Matte Backdrop Swap' },
  { id: 'color-grade', category: 'look', localizedMedia: true, tilt: -0.65, enTerm: 'LUT Grade & Depth Bokeh' },
  { id: 'captions', category: 'titles', localizedMedia: true, tilt: 0.55, enTerm: 'Bilingual Kinetic Captions' },
  { id: 'b-roll', category: 'camera', localizedMedia: true, tilt: -0.9, enTerm: 'B-Roll & Split-Screen' },
  { id: 'graphics', category: 'data', localizedMedia: true, featured: 'hero', tilt: 0.7, enTerm: 'Motion Data Card' },
  { id: 'rough-cut', category: 'look', localizedMedia: true, tilt: -0.6, enTerm: 'Transcript Rough Cut' },
  { id: 'voice-cleanup', category: 'look', localizedMedia: true, tilt: 0.8, enTerm: 'Voice Isolation & Beat Sync' },
];

// Message keys are camelCase slugs; effect ids are kebab-case.
const catalogKey = (id: string, field: 'name' | 'prompt') =>
  `effectsCatalog.${id.replace(/-([a-z0-9])/g, (_, c: string) => c.toUpperCase())}.${field}`;

export const VISUAL_EFFECT_ITEMS: readonly VisualEffectItem[] = EFFECT_DEFS.map((def) => ({
  ...def,
  name: {
    zh: EFFECTS_CATALOG_ZH[catalogKey(def.id, 'name')] ?? def.enTerm,
    en: EFFECTS_CATALOG_EN[catalogKey(def.id, 'name')] ?? def.enTerm,
  },
  prompt: {
    zh: EFFECTS_CATALOG_ZH[catalogKey(def.id, 'prompt')] ?? '',
    en: EFFECTS_CATALOG_EN[catalogKey(def.id, 'prompt')] ?? '',
  },
}));

export function effectMedia(
  item: Pick<VisualEffectItem, 'id' | 'localizedMedia'>,
  locale: 'zh' | 'en',
): { video: string; thumbVideo: string; poster: string } {
  const suffix = item.localizedMedia && locale === 'en' ? '-en' : '';
  const base = `/studio/editing-skills/${item.id}${suffix}`;
  return {
    video: `${base}.mp4`,
    thumbVideo: `${base}-thumb.mp4`,
    poster: `${base}.jpg`,
  };
}

export function filterVisualEffects(
  category: EffectCategoryId,
  query: string,
): readonly VisualEffectItem[] {
  const words = query.trim().toLocaleLowerCase();
  return VISUAL_EFFECT_ITEMS.filter((item) => {
    if (category !== 'all' && item.category !== category) return false;
    if (!words) return true;
    return (
      item.name.zh.toLocaleLowerCase().includes(words) ||
      item.name.en.toLocaleLowerCase().includes(words) ||
      item.enTerm.toLocaleLowerCase().includes(words) ||
      item.prompt.zh.toLocaleLowerCase().includes(words) ||
      item.prompt.en.toLocaleLowerCase().includes(words)
    );
  });
}
