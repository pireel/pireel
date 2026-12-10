import { describe, expect, it } from 'vitest';
import { chooseHook, openingCheck } from './hook-plan';
import type { MontageFrameSignal } from './montage-plan';

const frame = (overrides: Partial<MontageFrameSignal> = {}): MontageFrameSignal => ({
  shake: 0, pan: 0, people: 1, face: true, front: true, faceH: 0.18, mouth: 0.04, sharp: 0, bright: 0.5, cut: false, ...overrides,
});

describe('chooseHook', () => {
  it('copies a later moment with its sound when the sound is the content', () => {
    expect(chooseHook({ mode: 'talking', narrationLocked: false, sourceSoundLeads: true })).toMatchObject({ kind: 'cold-open', opening: 'face', addsTime: true, repeats: true, textHook: false, confirmFirst: true });
    expect(chooseHook({ mode: 'timeline', narrationLocked: false, sourceSoundLeads: true }).kind).toBe('cold-open');
  });

  it('teases or shows the result first when nothing locks the length', () => {
    expect(chooseHook({ mode: 'beat', narrationLocked: false, sourceSoundLeads: false })).toMatchObject({ kind: 'teaser', addsTime: true });
    expect(chooseHook({ mode: 'process', narrationLocked: false, sourceSoundLeads: false })).toMatchObject({ kind: 'result-first', addsTime: true });
  });

  it('adds no time under a voice-over: a lead shot, or the result as the first beat', () => {
    expect(chooseHook({ mode: 'showcase', narrationLocked: true, sourceSoundLeads: false })).toMatchObject({ kind: 'lead-shot', opening: 'face', addsTime: false, repeats: false, textHook: true });
    expect(chooseHook({ mode: 'timeline', narrationLocked: true, sourceSoundLeads: false })).toMatchObject({ kind: 'lead-shot', addsTime: false });
    expect(chooseHook({ mode: 'product', narrationLocked: true, sourceSoundLeads: false })).toMatchObject({ kind: 'result-first', addsTime: false, repeats: true });
    expect(chooseHook({ mode: 'content', narrationLocked: true, sourceSoundLeads: false, pictureSaysScript: true }).textHook).toBe(false);
  });
});

describe('openingCheck', () => {
  it('checks a built film’s first frame against the floor', () => {
    expect(openingCheck(frame({ bright: 0.02 }), 'subject')).toEqual(['black']);
    expect(openingCheck(frame({ front: false }), 'face')).toEqual(['no-face']);
    expect(openingCheck(frame(), 'face')).toEqual([]);
  });
});
