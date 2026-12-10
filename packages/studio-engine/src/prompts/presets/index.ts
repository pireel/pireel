
import { GENERAL_PRESET } from '@pireel/studio-engine/prompts/presets/general';
import { type Preset, SPOKEN_PRESET } from '@pireel/studio-engine/prompts/presets/spoken';

export type { Preset };
export { GENERAL_EDITORIAL, GENERAL_PRESET } from '@pireel/studio-engine/prompts/presets/general';
export { SPOKEN_EDITORIAL, SPOKEN_PRESET } from '@pireel/studio-engine/prompts/presets/spoken';

const PRESETS: Record<string, Preset> = {
  [GENERAL_PRESET.id]: GENERAL_PRESET,
  [SPOKEN_PRESET.id]: SPOKEN_PRESET,
};

export const DEFAULT_PRESET_ID = GENERAL_PRESET.id;

export function getPreset(id?: string): Preset {
  return (id && PRESETS[id]) || GENERAL_PRESET;
}

export function listPresets(): Preset[] {
  return Object.values(PRESETS);
}
