export const STUDIO_AUTO_SKILL_ID = 'auto' as const;

export type StudioScenarioSkillDefinitionId = string;
export type StudioScenarioSkillId = typeof STUDIO_AUTO_SKILL_ID | StudioScenarioSkillDefinitionId;

export interface StudioScenarioSkill {
  id: StudioScenarioSkillDefinitionId;
  title: string;
  description: string;
  markdown: string;
  directs?: true;
}

export interface StudioScenarioSkillRegistry {
  list(): readonly StudioScenarioSkill[];
  get(id: string): StudioScenarioSkill | null;
}

export type StudioScenarioSkillConflictPolicy = 'error' | 'replace';

export interface StudioScenarioSkillRegistryLayer {
  source: string;
  registry: StudioScenarioSkillRegistry;
  onConflict?: StudioScenarioSkillConflictPolicy;
}
