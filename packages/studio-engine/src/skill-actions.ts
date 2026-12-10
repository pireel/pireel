export const STUDIO_CREATE_SKILL_ACTION = 'create-skill' as const;

export type StudioMetaAction = typeof STUDIO_CREATE_SKILL_ACTION;

export function studioMetaActionFromMetadata(metadata: unknown): StudioMetaAction | null {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return null;
  return (metadata as { studioAction?: unknown }).studioAction === STUDIO_CREATE_SKILL_ACTION
    ? STUDIO_CREATE_SKILL_ACTION
    : null;
}
