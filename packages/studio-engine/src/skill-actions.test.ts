import { describe, expect, it } from 'vitest';
import { STUDIO_CREATE_SKILL_ACTION, studioMetaActionFromMetadata } from './skill-actions';

describe('Studio meta actions', () => {
  it('accepts only the explicit Create Skill action', () => {
    expect(studioMetaActionFromMetadata({ studioAction: STUDIO_CREATE_SKILL_ACTION }))
      .toBe(STUDIO_CREATE_SKILL_ACTION);
    expect(studioMetaActionFromMetadata({ studioAction: 'delete-project' })).toBeNull();
    expect(studioMetaActionFromMetadata('create-skill')).toBeNull();
  });
});
