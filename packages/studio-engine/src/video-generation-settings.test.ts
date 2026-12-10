import { describe, expect, it } from 'vitest';
import { billedReferenceVideoSec, videoTaskBilledSec, videoTaskSpec, nearestVideoDuration, videoDurationBounds, videoDurations, videoInputs, videoModelSpec, videoResolutionName, VIDEO_MODEL_SPECS } from './video-generation-settings';

describe('what each video model takes', () => {
  it('knows every video model in the catalog', () => {
    expect(Object.keys(VIDEO_MODEL_SPECS).sort()).toEqual(['happywan', 'kling-v3-pro', 'kling-v3-std', 'minimax-h3', 'minimax-h3-developer', 'seedance', 'seedance-2-5', 'seedance-mini', 'seedance-pro', 'veo-3-fast', 'wan-2-7']);
  });

  it('gives each model its own lengths', () => {
    expect(videoDurations(videoModelSpec('veo-3-fast'))).toEqual([4, 6, 8]);
    expect([videoDurations(videoModelSpec('seedance-2-5'))[0], videoDurations(videoModelSpec('seedance-2-5')).at(-1)]).toEqual([4, 30]);
    expect(videoDurations(videoModelSpec('wan-2-7'))[0]).toBe(2);
    expect(videoDurations(videoModelSpec('kling-v3-std'))[0]).toBe(3);
    expect(nearestVideoDuration(videoModelSpec('veo-3-fast'), 12)).toBe(8);
    expect(nearestVideoDuration(videoModelSpec('veo-3-fast'), 5)).toBe(4);
    expect(nearestVideoDuration(videoModelSpec('seedance'), 40)).toBe(15);
    expect(nearestVideoDuration(videoModelSpec('seedance'), undefined)).toBe(5);
    expect(nearestVideoDuration(videoModelSpec('seedance'), Number.NaN, 10)).toBe(10);
    expect(nearestVideoDuration(videoModelSpec('happywan'), 45)).toBe(45);
    expect(nearestVideoDuration(videoModelSpec('happywan'), 1)).toBe(2);
  });

  it('bounds the length a model is made and billed at by its own range, and by 4-15 s for a model it has not heard of', () => {
    expect(videoDurationBounds('happywan')).toEqual({ min: 2, max: 45 });
    expect(videoDurationBounds('seedance-2-5')).toEqual({ min: 4, max: 30 });
    expect(videoDurationBounds('veo-3-fast')).toEqual({ min: 4, max: 8 });
    expect(videoDurationBounds('new-model')).toEqual({ min: 4, max: 15 });
    expect(videoDurationBounds(undefined)).toEqual({ min: 4, max: 15 });
  });

  it('bills the seconds of reference videos only for a model that is billed for them, rounded up and capped', () => {
    expect(billedReferenceVideoSec('happywan', [12.2, 8.3])).toBe(21);
    expect(billedReferenceVideoSec('happywan', [30, 20])).toBe(45);
    expect(billedReferenceVideoSec('happywan', [])).toBe(0);
    expect(billedReferenceVideoSec('seedance-2-5', [10])).toBe(0);
    expect(billedReferenceVideoSec(undefined, [10])).toBe(0);
  });

  it('says which models change or extend an existing video, from how long a source, and what each bills', () => {
    expect(videoTaskSpec('happywan', 'edit')).toEqual({ sourceSec: { min: 2, max: 45 }, references: { images: 50, audios: 10 } });
    expect(videoModelSpec('happywan').extend?.directions).toEqual(['after', 'before', 'both']);
    expect(videoTaskSpec('wan-2-7', 'edit')?.sourceSec).toEqual({ min: 2, max: 10 });
    expect([videoTaskSpec('wan-2-7', 'extend'), videoTaskSpec('seedance-2-5', 'edit'), videoTaskSpec(undefined, 'edit')]).toEqual([undefined, undefined, undefined]);
    expect([videoTaskBilledSec('edit', 7.2, 10), videoTaskBilledSec('edit', 1.5, 10), videoTaskBilledSec('extend', 7.2, 6)]).toEqual([16, 4, 6]);
  });

  it('says which models let the clip have its own sound or not', () => {
    expect(['seedance', 'seedance-2-5', 'veo-3-fast', 'kling-v3-std', 'kling-v3-pro', 'happywan'].map((id) => videoModelSpec(id).sound)).toEqual(Array(6).fill('toggle'));
    expect(['minimax-h3', 'minimax-h3-developer', 'wan-2-7'].map((id) => videoModelSpec(id).sound)).toEqual(['always', 'always', 'always']);
  });

  it('says which inputs a model can start from', () => {
    expect(videoInputs(videoModelSpec('seedance-pro'))).toEqual(['text', 'frames', 'references']);
    expect(videoInputs(videoModelSpec('kling-v3-pro'))).toEqual(['text', 'frames']);
    expect(videoModelSpec('minimax-h3').references).toMatchObject({ images: 9, videos: 3, audios: 3, total: 12 });
    expect(videoModelSpec('wan-2-7').frames).toMatchObject({ first: true, last: true });
    expect(videoModelSpec('happywan')).toMatchObject({ frames: { first: true, last: true, followImage: true }, references: { images: 50, videos: 10, audios: 10, videoSeconds: { min: 2, max: 45, total: 45, billed: true } }, ratios: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'] });
  });

  it('names a resolution the way the model renders it, and keeps one shape and size where the model has only one', () => {
    expect(videoResolutionName(videoModelSpec('minimax-h3'), '720p')).toBe('768P');
    expect(videoResolutionName(videoModelSpec('seedance'), '720p')).toBe('720p');
    expect(videoModelSpec('kling-v3-std').resolutions).toEqual(['720p']);
    expect(videoModelSpec('veo-3-fast').ratios).toEqual(['16:9', '9:16']);
  });

  it('falls back to the common ground for a model it has not heard of', () => {
    expect(videoModelSpec('new-model')).toMatchObject({ durations: { min: 4, max: 15 }, references: null });
    expect(videoModelSpec(undefined).ratios).toEqual(['16:9', '9:16', '1:1']);
  });
});
