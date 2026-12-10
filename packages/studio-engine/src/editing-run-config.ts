import { brandPreferences, brandStartingSkills, type PlaybookSnapshot } from '@pireel/studio-engine/project-brand-metadata';
import { EDITING_SKILL_IDS } from '@pireel/studio-engine/editing-skills';
export const HOME_VIDEO_EDITING_SKILL = 'auto';

export interface EditingRunConfig {
  brand: PlaybookSnapshot | null;
  skills: string[];
  pauses: 'tight' | 'moderate' | 'natural';
  visual: { headlines: boolean; zoom: boolean; transitions?: boolean };
  steps: Record<'transcribe' | 'pauses' | 'cleanup' | 'captions' | 'denoise' | 'logo' | 'loudness', boolean>;
}

function withoutRetiredSwitches(brand: PlaybookSnapshot): PlaybookSnapshot {
  if (!brand.preferences || !Object.hasOwn(brand.preferences, 'transitions')) return brand;
  const { transitions: _retired, ...preferences } = brand.preferences;
  return { ...brand, preferences };
}

export function resolveEditingRunConfig(input: { brand?: PlaybookSnapshot | null; skills?: readonly string[]; pauses?: EditingRunConfig['pauses'] }): EditingRunConfig {
  const brand = input.brand ? withoutRetiredSwitches(structuredClone(input.brand)) : null;
  const skills = EDITING_SKILL_IDS.filter(id => (input.skills ?? (brand ? brandStartingSkills(brand) : ['rough-cut', 'captions'])).includes(id));
  const on = new Set(skills);
  const pauses = input.pauses ?? brand?.blocks.sound?.pauses ?? 'moderate';
  const visual = brand ? brandPreferences(brand) : { headlines: false, zoom: false };
  return { brand, skills, pauses, visual: { headlines: visual.headlines, zoom: visual.zoom }, steps: {
    transcribe: on.has('rough-cut') || on.has('captions'),
    pauses: on.has('rough-cut') && (brand?.preferences?.pauses ?? pauses !== 'natural'),
    cleanup: on.has('rough-cut') && (brand?.preferences?.cleanup ?? true),
    captions: on.has('captions'), denoise: on.has('voice-cleanup'),
    logo: !!brand && brandPreferences(brand).logo && !!brand.blocks.logo, loudness: !!brand && brandPreferences(brand).loudness && brand.blocks.sound?.lufs !== undefined,
  } };
}
