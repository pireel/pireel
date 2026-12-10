import type { CaptionStyle } from './composition-core';
import { BRAND_EDITING_SKILL_IDS, withoutOptInSkills } from './editing-skills';
export const PLAYBOOK_SCHEMA = 3;
export const BRAND_PREFERENCE_IDS = ['cover','pauses','cleanup','denoise','broll','graphics','sound','zoom','headlines','logo','intro','outro','music','loudness'] as const;
export const BRAND_PROMPT_FEATURES = ['cover','headlines','broll','graphics','sound','zoom'] as const;
export type BrandPreferenceId = typeof BRAND_PREFERENCE_IDS[number];
export type BrandPreferences = Partial<Record<BrandPreferenceId, boolean>> & { layout?: boolean; transitions?: boolean };
export type BrandPromptFeature = typeof BRAND_PROMPT_FEATURES[number];
export interface BrandFeatureTheme { background?: string; foreground?: string; accent?: string; font?: string }
export interface BrandFeatureSetting { prompt?: string; theme?: BrandFeatureTheme }
export type BrandFeatureSettings = Partial<Record<BrandPromptFeature, BrandFeatureSetting>>;
export type BrandPlatform = 'douyin' | 'tiktok' | 'youtube' | 'bilibili' | 'xiaohongshu' | 'upload';
export type Confidence = 'high' | 'medium' | 'low';
export type Corner = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
export interface BrandAudio { key: string; kind: 'audio'; durationSec: number; name?: string; id?: string }
export interface BrandReusableMedia { intro?: BrandAsset; outro?: BrandAsset; music?: BrandAudio[] }
export interface BrandAsset { key: string; kind: 'image' | 'video'; width: number; height: number; durationSec?: number }
export interface Evidence { videos: string[]; frames?: { video: string; sec: number; key?: string }[]; confidence: Confidence }
export interface Prose { text?: string; evidence?: Evidence }
export interface BrandCover {
  frame?: string; design?: string;
  referenceKeys?: string[];
  evidence?: Evidence;
}
export type Technique = Prose & { references?: BrandAsset[] };
export interface BrandBlocks {
  portrait?: Prose;
  captions?: Prose & { on: boolean; style?: Partial<CaptionStyle>; accent?: 'keywords' | 'numbers' | 'current_word' | null };
  overlay_text?: Technique & { font?: string; fontLike?: string };
  logo?: BrandAsset & { corner: Corner; widthPct: number; opacity: number; evidence?: Evidence };
  sound?: Prose & { lufs?: number; pauses?: 'tight' | 'moderate' | 'natural' };
  layout?: Technique;
  transitions?: Technique;
  camera?: Technique;
  graphics?: Technique;
  illustrations?: Technique;
  footage?: Technique;
  pacing?: Prose;
  structure?: Prose;
  assets?: Technique;
  cover?: BrandCover;
}
export type BlockId = keyof BrandBlocks;
export interface BrandPlaybook {
  schema: typeof PLAYBOOK_SCHEMA;
  id: string;
  name: string;
  version: number;
  method: string;
  source: {
    platform: BrandPlatform; account?: string;
    videos: { id: string; title?: string; sourceUrl?: string; durationSec: number; coverKey?: string; width?: number; height?: number }[];
    preview?: BrandAsset & { cleaned: boolean; textLeft?: boolean };
  };
  blocks: BrandBlocks;
  style?: { text: string; references?: BrandAsset[] };
  preferences?: BrandPreferences;
  settings?: BrandFeatureSettings;
  media?: BrandReusableMedia;
  skills?: string[];
  skillId?: string;
  notes?: { evidence?: string; gaps?: string[] };
}
export type PlaybookSnapshot = Omit<BrandPlaybook, 'source'>;

export const DEFAULT_BRAND_SKILL_ID = 'auto';
export const brandSkillOf = (brand: Pick<BrandPlaybook, 'skillId'>) => brand.skillId ?? DEFAULT_BRAND_SKILL_ID;

type BrandSettings = Pick<BrandPlaybook, 'blocks' | 'skills' | 'preferences' | 'media'>;

export function brandPreferences(brand: BrandSettings): Record<BrandPreferenceId, boolean> {
  const skills = new Set(brand.skills ?? []);
  const b = brand.blocks;
  const { layout: _reservedLayout, transitions: _retiredTransitions, ...preferences } = brand.preferences ?? {};
  return {
    cover: !!b.cover?.referenceKeys?.length,
    pauses: skills.has('rough-cut') && b.sound?.pauses !== 'natural',
    cleanup: skills.has('rough-cut'), denoise: skills.has('voice-cleanup'),
    broll: skills.has('b-roll'), graphics: skills.has('graphics'),
    sound: skills.has('sound'), zoom: false, headlines: !!b.overlay_text?.font,
    logo: !!b.logo, loudness: b.sound?.lufs !== undefined,
    intro: !!brand.media?.intro, outro: !!brand.media?.outro, music: Array.isArray(brand.media?.music) ? brand.media.music.length > 0 : !!brand.media?.music,
    ...preferences,
  };
}

export function brandEditingSkills(brand: BrandSettings): string[] {
  const p = brandPreferences(brand);
  return [
    ...(p.cover ? ['cover'] : []),
    ...(p.graphics ? ['graphics'] : []),
    ...(brand.blocks.captions?.on ? ['captions'] : []),
    ...(p.pauses || p.cleanup ? ['rough-cut'] : []),
    ...(p.denoise ? ['voice-cleanup'] : []),
    ...(p.broll ? ['b-roll'] : []), ...(p.sound ? ['sound'] : []),
  ];
}

export const brandStartingSkills = (brand: BrandSettings): string[] => withoutOptInSkills(brandEditingSkills(brand));

type ConfiguredBrand = Pick<BrandPlaybook, 'blocks' | 'preferences' | 'skills' | 'media' | 'settings'>;

export function activeBrandSetting(brand: ConfiguredBrand, id: BrandPromptFeature): BrandFeatureSetting | undefined {
  return brandPreferences(brand)[id] ? brand.settings?.[id] : undefined;
}
export function brandFeaturePrompt(brand: ConfiguredBrand, id: BrandPromptFeature): string | null {
  const setting = activeBrandSetting(brand, id);
  if (!setting) return null;
  const theme = setting.theme;
  const tokens = theme ? Object.entries(theme).filter(([, value]) => value).map(([key, value]) => `${key}: ${value}`).join('; ') : '';
  return [tokens ? `Use this feature's configured theme: ${tokens}.` : '', setting.prompt?.trim()].filter(Boolean).join('\n') || null;
}
export function brandGraphicsStyle(brand: ConfiguredBrand & Partial<Pick<BrandPlaybook, 'style'>>): string | null { return brandFeaturePrompt(brand, 'graphics'); }

export function brandCoverReferenceKeys(brand: Pick<BrandPlaybook, 'blocks'> & Partial<Pick<BrandPlaybook, 'source'>>): string[] {
  if (brand.blocks.cover?.referenceKeys !== undefined) return brand.blocks.cover.referenceKeys;
  return [...new Set((brand.source?.videos ?? []).flatMap(video => video.coverKey ? [video.coverKey] : []))].slice(0, 8);
}

export function activeBrandCover(brand: ConfiguredBrand): BrandCover | undefined {
  if (!brandPreferences(brand).cover) return undefined;
  return { referenceKeys: brand.blocks.cover?.referenceKeys, ...(brandFeaturePrompt(brand, 'cover') ? { design: brandFeaturePrompt(brand, 'cover')! } : {}) };
}

export function readPlaybookSnapshot(value: unknown): PlaybookSnapshot {
  const item = value as Record<string, unknown> | null;
  const ok = !!item && typeof item === 'object' && !Array.isArray(item) && item.schema === PLAYBOOK_SCHEMA && typeof item.id === 'string' && !!item.id
    && typeof item.name === 'string' && !!item.name.trim() && Number.isInteger(item.version) && typeof item.method === 'string'
    && !!item.blocks && typeof item.blocks === 'object' && !Array.isArray(item.blocks);
  if (!ok) throw new Error('Invalid brand: needs schema, id, name, version, method and blocks');
  if (item.skills !== undefined && (!Array.isArray(item.skills) || item.skills.some(id => !(BRAND_EDITING_SKILL_IDS as readonly unknown[]).includes(id)))) throw new Error(`Invalid brand skills: ${BRAND_EDITING_SKILL_IDS.join(' / ')}`);
  for (const key of ['preferences', 'settings', 'media'] as const) if (item[key] !== undefined && (!item[key] || typeof item[key] !== 'object' || Array.isArray(item[key]))) throw new Error(`Invalid brand ${key}`);
  const { source: _source, ...snapshot } = item as unknown as BrandPlaybook;
  return snapshot;
}
