import './editor-product-commands';

export interface EditingSkill {
  id: string;
  instruction: string;
  requires?: string;
  otherwise?: string;
}

export const EDITING_SKILLS = [
  { id: 'cover', instruction: 'Automatically create one cover in the independent cover scene (generate_cover). Enabling this capability authorizes cover analysis and generation without another confirmation. Keep cover prompts, frames and results out of the main chat; finish_edit starts it if it has not run.', requires: 'generate_cover', otherwise: 'A cover for this video. It is made in Pireel Studio; offer it as a next step.' },
  { id: 'graphics', instruction: 'Motion graphics designed for this video, timed to the speech.' },
  { id: 'captions', instruction: 'Word-synced captions (set_captions).' },
  { id: 'rough-cut', instruction: 'Cut filler words, false starts, failed retakes and dead air while keeping the meaning: rough_cut makes the first pass.' },
  { id: 'voice-cleanup', instruction: 'Cleaner narration: remove background noise (denoise_audio).' },
  { id: 'b-roll', instruction: 'B-roll where the speech names something that can be shown.' },
  { id: 'sound', instruction: 'Sound effects where a point lands; background music only when the creator asks for it.' },
] as const satisfies readonly EditingSkill[];

export type EditingSkillId = (typeof EDITING_SKILLS)[number]['id'];

export const BRAND_EDITING_SKILL_IDS: readonly EditingSkillId[] = ['cover', 'graphics', 'captions', 'rough-cut', 'b-roll', 'sound'];

export const EDITING_SKILL_IDS: readonly EditingSkillId[] = EDITING_SKILLS.map((skill) => skill.id);

export const OPT_IN_EDITING_SKILL_IDS: readonly EditingSkillId[] = ['graphics', 'b-roll'];

export const withoutOptInSkills = (ids: readonly string[]): string[] =>
  ids.filter((id) => !(OPT_IN_EDITING_SKILL_IDS as readonly string[]).includes(id));

const isVisualSkill = (id: string) => (OPT_IN_EDITING_SKILL_IDS as readonly string[]).includes(id);

export const visualsOn = (ids: readonly string[] | undefined): boolean => (ids ?? []).some(isVisualSkill);

export const withVisuals = (ids: readonly string[], on: boolean): EditingSkillId[] =>
  EDITING_SKILL_IDS.filter((id) => (isVisualSkill(id) ? on : ids.includes(id)));

const VISUALS_INSTRUCTION = 'Graphics and pictures for this video, decided together in one list of what each passage shows. Neither is owed: a passage that needs neither stays on the speaker.';

export const isEditingSkillId = (value: unknown): value is EditingSkillId =>
  typeof value === 'string' && (EDITING_SKILL_IDS as readonly string[]).includes(value);

export function editingSkillsOf(ids: readonly string[] | undefined, tools?: ReadonlySet<string>): { id: string; instruction: string }[] {
  const on = new Set(ids ?? []);
  return EDITING_SKILLS.filter((skill) => on.has(skill.id)).map((skill: EditingSkill) => ({
    id: skill.id,
    instruction: skill.requires && tools && !tools.has(skill.requires) && skill.otherwise ? skill.otherwise : skill.instruction,
  }));
}

export function editingSkillsHint(ids: readonly string[] | undefined, tools?: ReadonlySet<string>): string {
  const on = editingSkillsOf(ids, tools);
  if (!on.length) return '';
  const both = OPT_IN_EDITING_SKILL_IDS.every((id) => on.some((skill) => skill.id === id));
  const lines = on.flatMap((skill) => {
    if (!both || !isVisualSkill(skill.id)) return [`- ${skill.id}: ${skill.instruction}`];
    return skill.id === OPT_IN_EDITING_SKILL_IDS[0] ? [`- ${OPT_IN_EDITING_SKILL_IDS.join(' + ')}: ${VISUALS_INSTRUCTION}`] : [];
  });
  return [
    'Editing capabilities enabled for this project. Use them when useful for a whole-video edit, not as quotas or a requirement to add something from every category. For a narrow request, do only what was asked. The current explicit request takes precedence over brand defaults.',
    ...lines,
  ].join('\n');
}
