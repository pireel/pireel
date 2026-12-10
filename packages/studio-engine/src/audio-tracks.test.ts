import { describe, expect, it } from 'vitest';
import {
  AUDIO_DEFAULT_DB,
  AUDIO_MIN_LEN_SEC,
  MUSIC_FADE_IN_SEC,
  MUSIC_FADE_OUT_SEC,
  type AudioClip,
  audioClipDefaults,
  audioClipGainAt,
  audioClipSrcTimeAt,
  audioClipWindow,
  audioTrimPatch,
  splitAudioClipAt,
  patchAudioClip,
  musicPlacementFades,
} from './audio-tracks';
import { dbToGain, fadeShape } from './composition';

const clip = (over: Partial<AudioClip> = {}): AudioClip => ({ id: 'a1', src: 'blob:x', ...over });

describe('音轨片段(多轨 NLE 语义:无循环/无 duck,位置+淡入淡出+变速)', () => {
  it('renders no fade a clip does not store, music included; placing music writes fades that fit', () => {
    expect(audioClipDefaults(clip({ durationSec: 10 }))).toMatchObject({ fadeInSec: 0, fadeOutSec: 0 });
    expect(audioClipDefaults(clip({ durationSec: 10, role: 'music' }))).toMatchObject({ fadeInSec: 0, fadeOutSec: 0 });
    expect(audioClipGainAt(clip({ durationSec: 10, role: 'music' }), 0.01, 60)).toBeCloseTo(dbToGain(AUDIO_DEFAULT_DB), 5);
    expect(musicPlacementFades(30)).toEqual({ fadeInSec: MUSIC_FADE_IN_SEC, fadeOutSec: MUSIC_FADE_OUT_SEC });
    expect(musicPlacementFades(2)).toEqual({ fadeInSec: 0.8, fadeOutSec: 1.2 });
    expect(musicPlacementFades(0.5)).toEqual({ fadeInSec: 0.5, fadeOutSec: 0 });
    expect(audioClipDefaults(clip({ durationSec: 10, role: 'narration' }))).toMatchObject({ fadeInSec: 0, fadeOutSec: 0 });
    expect(audioClipDefaults(clip({ durationSec: 10, role: 'sfx' }))).toMatchObject({ fadeInSec: 0, fadeOutSec: 0 });
    expect(audioClipDefaults(clip({ durationSec: 10, role: 'narration', inSec: 2, outSec: 8 })))
      .toMatchObject({ fadeInSec: 0.03, fadeOutSec: 0.03 });
    expect(audioClipDefaults(clip({ durationSec: 10, role: 'narration', fadeInSec: 0.2, fadeOutSec: 0.3 })))
      .toMatchObject({ fadeInSec: 0.2, fadeOutSec: 0.3 });
  });
  it('窗口=起点+曲长/速度,一遍播完不循环;起点前后增益 0、源时间 null', () => {
    const c = clip({ startSec: 10, durationSec: 30 });
    expect(audioClipWindow(c, 120)).toEqual({ start: 10, end: 40 });
    expect(audioClipGainAt(c, 5, 120)).toBe(0);
    expect(audioClipSrcTimeAt(c, 5)).toBeNull();
    expect(audioClipSrcTimeAt(c, 15)).toBe(5);
    expect(audioClipSrcTimeAt(c, 41)).toBeNull();
    expect(audioClipGainAt(c, 41, 120)).toBe(0);
  });

  it('变速:窗口按速度缩放,timeline→source 映射乘 speed', () => {
    const c = clip({ startSec: 10, durationSec: 30, speed: 2 });
    expect(audioClipWindow(c, 120)).toEqual({ start: 10, end: 25 });
    expect(audioClipSrcTimeAt(c, 20)).toBe(20);
    const slow = clip({ durationSec: 10, speed: 0.5 });
    expect(audioClipWindow(slow, 120)).toEqual({ start: 0, end: 20 });
    expect(audioClipSrcTimeAt(slow, 10)).toBe(5);
  });

  it('增益:默认 -18dB 档位,淡入以窗口起点为原点、淡出贴窗口末尾', () => {
    const c = clip({ startSec: 10, durationSec: 30, fadeInSec: MUSIC_FADE_IN_SEC, fadeOutSec: 2 });
    const base = dbToGain(AUDIO_DEFAULT_DB);
    expect(audioClipGainAt(c, 10 + MUSIC_FADE_IN_SEC / 2, 120)).toBeCloseTo(base / 2, 5);
    expect(audioClipGainAt(c, 20, 120)).toBeCloseTo(base, 5);
    expect(audioClipGainAt(c, 39, 120)).toBeCloseTo(base / 2, 5);
  });

  it('audioTrimPatch:左把手连 in 点一起走(尾巴不动)、右把手改 out 点;都夹在素材边界与最短长度内', () => {
    const c = clip({ startSec: 10, durationSec: 30 });
    expect(audioTrimPatch(c, 'left', 15)).toMatchObject({ startSec: 15, inSec: 5 });
    expect(audioTrimPatch(c, 'left', 2).startSec).toBe(10);
    expect(audioTrimPatch(c, 'right', 25)).toMatchObject({ outSec: 15 });
    expect(audioTrimPatch(c, 'right', 99).outSec).toBe(30);
    expect(audioTrimPatch(c, 'right', 10).outSec).toBeCloseTo(AUDIO_MIN_LEN_SEC, 5);
    const fast = clip({ startSec: 10, durationSec: 30, speed: 2 });
    expect(audioTrimPatch(fast, 'left', 12)).toMatchObject({ startSec: 12, inSec: 4 });
  });

  it('剪过的片段:窗口=(out−in)/速度,源时间从 in 起、到 out 止', () => {
    const c = clip({ startSec: 10, durationSec: 30, inSec: 5, outSec: 20 });
    expect(audioClipWindow(c, 120)).toEqual({ start: 10, end: 25 });
    expect(audioClipSrcTimeAt(c, 10)).toBe(5);
    expect(audioClipSrcTimeAt(c, 24.9)).toBeCloseTo(19.9, 5);
    expect(audioClipSrcTimeAt(c, 25)).toBeNull();
    expect(audioClipGainAt(c, 26, 120)).toBe(0);
  });

  it('淡化=smoothstep 平滑曲线(时间轴画的就是这条增益曲线),两端相切于 0/1、中点仍是一半', () => {
    const c = clip({ startSec: 0, durationSec: 30, fadeInSec: 2, fadeOutSec: 2 });
    const base = dbToGain(AUDIO_DEFAULT_DB);
    expect(fadeShape(0)).toBe(0);
    expect(fadeShape(1)).toBe(1);
    expect(fadeShape(0.5)).toBe(0.5);
    expect(fadeShape(0.25)).toBeLessThan(0.25);
    expect(fadeShape(0.75)).toBeGreaterThan(0.75);
    expect(audioClipGainAt(c, 1, 60)).toBeCloseTo(base * 0.5, 5);
    expect(audioClipGainAt(c, 0.5, 60)).toBeCloseTo(base * fadeShape(0.25), 5);
    expect(audioClipGainAt(c, 29, 60)).toBeCloseTo(base * 0.5, 5);
  });

  it('淡入淡出永不重叠:淡入吃片段长度、淡出吃剩下的;拉长片段后存的值原样恢复', () => {
    const short = clip({ durationSec: 2, fadeInSec: 0.8, fadeOutSec: 1.5 });
    const ds = audioClipDefaults(short);
    expect(ds.fadeInSec).toBe(0.8);
    expect(ds.fadeOutSec).toBeCloseTo(1.2, 5);
    expect(ds.fadeInSec + ds.fadeOutSec).toBeCloseTo(2, 5);
    expect(audioClipDefaults({ ...short, durationSec: 30 }).fadeOutSec).toBe(1.5);
    expect(audioClipDefaults(clip({ durationSec: 2, speed: 2, fadeInSec: 0.8 })).fadeInSec).toBe(0.8);
    const fast = audioClipDefaults(clip({ durationSec: 2, speed: 2, fadeInSec: 5 }));
    expect(fast.fadeInSec).toBe(1);
    expect(fast.fadeOutSec).toBe(0);
  });

  it('左端裁剪后音频不会在片段内滑动:起点与入点同一精度落库(0.01)', () => {
    const c = clip({ startSec: 10, durationSec: 30 });
    const p = audioTrimPatch(c, 'left', 15.037);
    const saved = patchAudioClip(c, p);
    const moved = (saved.startSec ?? 0) - 10;
    const consumed = saved.inSec ?? 0;
    expect(Math.abs(moved - consumed)).toBeLessThan(0.011);
  });

  it('splitAudioClipAt:切点变成前半的出点/后半的入点,时间轴上纹丝不动;内侧淡化归零;太靠边不切', () => {
    const c = clip({ startSec: 10, durationSec: 30, fadeInSec: 0.8, fadeOutSec: 1.5 });
    const r = splitAudioClipAt(c, 20, () => 'a2')!;
    expect(r).toBeTruthy();
    const [head, tail] = r;
    expect(head.outSec).toBe(10);
    expect(tail.id).toBe('a2');
    expect(tail.startSec).toBe(20);
    expect(tail.inSec).toBe(10);
    expect(tail.outSec).toBeUndefined();
    expect(audioClipWindow(head, 120)).toEqual({ start: 10, end: 20 });
    expect(audioClipWindow(tail, 120)).toEqual({ start: 20, end: 40 });
    expect(head.fadeOutSec).toBe(0);
    expect(tail.fadeInSec).toBe(0);
    expect(audioClipDefaults(head).fadeInSec).toBe(0.8);
    expect(splitAudioClipAt(c, 10.05, () => 'x')).toBeNull();
    expect(splitAudioClipAt(c, 39.95, () => 'x')).toBeNull();
  });

  it('静音:增益恒 0 但音量与淡化原样保留,解除即回来', () => {
    const c = clip({ durationSec: 40, startSec: 10, volumeDb: -6 });
    const muted = patchAudioClip(c, { muted: true });
    expect(muted.muted).toBe(true);
    expect(muted.volumeDb).toBe(-6);
    expect(audioClipGainAt(muted, 25, 60)).toBe(0);
    const back = patchAudioClip(muted, { muted: false });
    expect('muted' in back).toBe(false);
    expect(audioClipGainAt(back, 25, 60)).toBeCloseTo(audioClipGainAt(c, 25, 60), 10);
  });

  it('patchAudioClip:默认值摘字段(-18dB/speed 1 不落库),钳位后仍等默认也摘;写下的淡化原样保留', () => {
    const c = clip({ sig: 's', label: '轻快', durationSec: 30 });
    const same = patchAudioClip(c, { volumeDb: AUDIO_DEFAULT_DB, speed: 1 });
    expect(same).toEqual({ id: 'a1', src: 'blob:x', sig: 's', label: '轻快', durationSec: 30 });
    expect(patchAudioClip(c, { fadeInSec: MUSIC_FADE_IN_SEC }).fadeInSec).toBe(MUSIC_FADE_IN_SEC);
    const changed = patchAudioClip(c, { volumeDb: -24.04, speed: 1.256, fadeOutSec: 3, startSec: 12.34 });
    expect(changed.volumeDb).toBe(-24);
    expect(changed.speed).toBe(1.26);
    expect(changed.fadeOutSec).toBe(3);
    expect(changed.startSec).toBe(12.34);
    const clamped = patchAudioClip(c, { speed: 9 });
    expect(clamped.speed).toBe(2);
    const narration = patchAudioClip(clip({ role: 'narration' }), { fadeInSec: 0, fadeOutSec: 0 });
    expect(narration).toEqual({ id: 'a1', src: 'blob:x', role: 'narration', fadeInSec: 0, fadeOutSec: 0 });
    expect(patchAudioClip(narration, { fadeInSec: 0.2 })).toMatchObject({ role: 'narration', fadeInSec: 0.2 });
  });

  it('旁白连续分割的内侧边缘显式保持零淡化', () => {
    const source = clip({ role: 'narration', durationSec: 20 });
    const [head, tail] = splitAudioClipAt(source, 10, () => 'narration-tail')!;
    expect(head.fadeOutSec).toBe(0);
    expect(tail.fadeInSec).toBe(0);
    expect(audioClipDefaults(head).fadeOutSec).toBe(0);
    expect(audioClipDefaults(tail).fadeInSec).toBe(0);
  });
});
