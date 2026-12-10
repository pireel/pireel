import { describe, expect, it } from 'vitest';
import { isMouthVisiblyOpen } from './mouth-state';

describe('mouth-state', () => {
  it('requires convincing jaw or lip separation evidence', () => {
    expect(isMouthVisiblyOpen({ jawOpenScore: 0.08, lipApertureRatio: 0.04 })).toBe(false);
    expect(isMouthVisiblyOpen({ jawOpenScore: 0.15, lipApertureRatio: 0.08 })).toBe(true);
    expect(isMouthVisiblyOpen({ jawOpenScore: 0.35, lipApertureRatio: null })).toBe(true);
    expect(isMouthVisiblyOpen({ jawOpenScore: null, lipApertureRatio: 0.15 })).toBe(true);
  });
});
