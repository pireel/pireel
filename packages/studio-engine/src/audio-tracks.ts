
import { SPLICE_FADE_SEC, VOLUME_DB_MAX, VOLUME_DB_MIN, dbToGain, fadeShape } from './composition-core';
import { mintIdSuffix } from './deterministic-ids';

export interface AudioClip {
  id: string;
  src: string;
  sig?: string;
  label?: string;
  role?: AudioClipRole;
  durationSec?: number;
  startSec?: number;
  volumeDb?: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  speed?: number;
  inSec?: number;
  outSec?: number;
  muted?: boolean;
}

export type AudioClipRole = 'music' | 'narration' | 'sfx' | 'audio';

export const AUDIO_DEFAULT_DB = -18;
export const MUSIC_FADE_IN_SEC = 0.8;
export const MUSIC_FADE_OUT_SEC = 1.5;
export const AUDIO_FADE_MAX_SEC = 10;
export const AUDIO_SPEED_MIN = 0.5;
export const AUDIO_SPEED_MAX = 2;
export const AUDIO_MIN_LEN_SEC = 0.2;
export function audioMinLenSec(c: AudioClip): number {
  const inSec = Math.max(0, c.inSec ?? 0);
  const rest = c.durationSec != null && Number.isFinite(c.durationSec) ? (c.durationSec - inSec) / Math.max(AUDIO_SPEED_MIN, Math.min(AUDIO_SPEED_MAX, c.speed ?? 1)) : Infinity;
  return Math.max(0, Math.min(AUDIO_MIN_LEN_SEC, rest - 1e-6));
}

export function musicPlacementFades(lengthSec: number): { fadeInSec: number; fadeOutSec: number } {
  const span = Math.max(0, lengthSec);
  const fadeInSec = Math.round(Math.min(MUSIC_FADE_IN_SEC, span) * 1000) / 1000;
  return { fadeInSec, fadeOutSec: Math.round(Math.min(MUSIC_FADE_OUT_SEC, Math.max(0, span - fadeInSec)) * 1000) / 1000 };
}

let _audioUid = 0;
export function audioClipId(): string {
  return `aud${mintIdSuffix(() => ({ ordinal: ++_audioUid, suffix: String(Math.floor(performance.now())) }))}`;
}

export function audioClipDefaults(c: AudioClip): Required<Pick<AudioClip, 'startSec' | 'volumeDb' | 'fadeInSec' | 'fadeOutSec' | 'speed' | 'inSec' | 'outSec'>> {
  const inSec = Math.max(0, c.inSec ?? 0);
  const cap = c.durationSec ?? Infinity;
  const outSec = Math.max(inSec, Math.min(cap, c.outSec ?? cap));
  const speed = Math.max(AUDIO_SPEED_MIN, Math.min(AUDIO_SPEED_MAX, c.speed ?? 1));
  const span = Number.isFinite(outSec) ? (outSec - inSec) / speed : Infinity;
  const dryRole = c.role === 'narration' || c.role === 'sfx' || c.role === 'audio';
  const implicitFadeIn = dryRole && inSec > 0.001 ? SPLICE_FADE_SEC : 0;
  const implicitFadeOut = dryRole && Number.isFinite(cap) && outSec < cap - 0.001 ? SPLICE_FADE_SEC : 0;
  const fadeIn = Math.min(Math.max(0, c.fadeInSec ?? implicitFadeIn), AUDIO_FADE_MAX_SEC, span);
  return {
    startSec: Math.max(0, c.startSec ?? 0),
    volumeDb: Math.max(VOLUME_DB_MIN, Math.min(VOLUME_DB_MAX, c.volumeDb ?? AUDIO_DEFAULT_DB)),
    fadeInSec: fadeIn,
    fadeOutSec: Math.min(Math.max(0, c.fadeOutSec ?? implicitFadeOut), AUDIO_FADE_MAX_SEC, Math.max(0, span - fadeIn)),
    speed,
    inSec,
    outSec,
  };
}

export function audioClipWindow(c: AudioClip, totalSec: number): { start: number; end: number } {
  const d = audioClipDefaults(c);
  const start = d.startSec;
  if (!Number.isFinite(d.outSec)) return { start, end: Math.max(start, totalSec) };
  return { start, end: start + (d.outSec - d.inSec) / d.speed };
}

export function audioTrimPatch(c: AudioClip, edge: 'left' | 'right', newEdgeSec: number): Pick<AudioClip, 'startSec' | 'inSec' | 'outSec'> {
  const d = audioClipDefaults(c);
  const cap = c.durationSec ?? Infinity;
  if (edge === 'left') {
    const end = Number.isFinite(d.outSec) ? d.startSec + (d.outSec - d.inSec) / d.speed : Infinity;
    const minStart = Math.max(0, d.startSec - d.inSec / d.speed);
    const maxStart = Number.isFinite(end) ? end - AUDIO_MIN_LEN_SEC : d.startSec + (cap - d.inSec) / d.speed - AUDIO_MIN_LEN_SEC;
    const start = Math.max(minStart, Math.min(maxStart, newEdgeSec));
    const inSec = Math.max(0, d.inSec + (start - d.startSec) * d.speed);
    return { startSec: start, inSec, ...(Number.isFinite(d.outSec) ? { outSec: d.outSec } : {}) };
  }
  const minEnd = d.startSec + AUDIO_MIN_LEN_SEC;
  const maxEnd = Number.isFinite(cap) ? d.startSec + (cap - d.inSec) / d.speed : Infinity;
  const end = Math.max(minEnd, Math.min(maxEnd, newEdgeSec));
  return { inSec: d.inSec, outSec: d.inSec + (end - d.startSec) * d.speed };
}

export function splitAudioClipAt(c: AudioClip, atSec: number, newId: () => string): [AudioClip, AudioClip] | null {
  const d = audioClipDefaults(c);
  if (!Number.isFinite(d.outSec)) return null;
  const end = d.startSec + (d.outSec - d.inSec) / d.speed;
  if (atSec < d.startSec + AUDIO_MIN_LEN_SEC || atSec > end - AUDIO_MIN_LEN_SEC) return null;
  const cutSrc = d.inSec + (atSec - d.startSec) * d.speed;
  const head = patchAudioClip(c, { inSec: d.inSec, outSec: cutSrc, fadeOutSec: 0 });
  const tail = patchAudioClip({ ...c, id: newId() }, { startSec: atSec, inSec: cutSrc, outSec: d.outSec, fadeInSec: 0 });
  return [head, tail];
}

export function audioClipGainAt(c: AudioClip, t: number, totalSec: number): number {
  const d = audioClipDefaults(c);
  if (c.muted) return 0;
  const w = audioClipWindow(c, totalSec);
  if (t < w.start || t > w.end) return 0;
  let g = dbToGain(d.volumeDb);
  if (d.fadeInSec > 0) g *= fadeShape((t - w.start) / d.fadeInSec);
  if (d.fadeOutSec > 0) g *= fadeShape((w.end - t) / d.fadeOutSec);
  return g;
}

export function audioClipSrcTimeAt(c: AudioClip, t: number): number | null {
  const d = audioClipDefaults(c);
  const lt = t - d.startSec;
  if (lt < 0) return null;
  const srcT = d.inSec + lt * d.speed;
  if (srcT >= d.outSec) return null;
  return srcT;
}

export function patchAudioClip(cur: AudioClip, patch: Partial<Pick<AudioClip, 'startSec' | 'volumeDb' | 'fadeInSec' | 'fadeOutSec' | 'speed' | 'inSec' | 'outSec' | 'muted'>>): AudioClip {
  const next: AudioClip = { ...cur, ...patch };
  const out: AudioClip = { id: cur.id, src: next.src };
  if (next.sig) out.sig = next.sig;
  if (next.label) out.label = next.label;
  if (next.role) out.role = next.role;
  if (next.durationSec != null) out.durationSec = next.durationSec;
  if (next.startSec) out.startSec = Math.round(Math.max(0, next.startSec) * 100) / 100;
  const db = next.volumeDb != null ? Math.max(VOLUME_DB_MIN, Math.min(VOLUME_DB_MAX, next.volumeDb)) : undefined;
  if (db != null && db !== AUDIO_DEFAULT_DB) out.volumeDb = Math.round(db * 10) / 10;
  const fadeSec = (v: number) => Math.round(Math.max(0, Math.min(AUDIO_FADE_MAX_SEC, v)) * 1000) / 1000;
  const explicitFadeIn = cur.fadeInSec != null || Object.prototype.hasOwnProperty.call(patch, 'fadeInSec');
  const explicitFadeOut = cur.fadeOutSec != null || Object.prototype.hasOwnProperty.call(patch, 'fadeOutSec');
  if (next.fadeInSec != null && (fadeSec(next.fadeInSec) !== 0 || explicitFadeIn)) out.fadeInSec = fadeSec(next.fadeInSec);
  if (next.fadeOutSec != null && (fadeSec(next.fadeOutSec) !== 0 || explicitFadeOut)) out.fadeOutSec = fadeSec(next.fadeOutSec);
  const sp = next.speed != null ? Math.max(AUDIO_SPEED_MIN, Math.min(AUDIO_SPEED_MAX, next.speed)) : undefined;
  if (sp != null && sp !== 1) out.speed = Math.round(sp * 100) / 100;
  if (next.muted) out.muted = true;
  if (next.inSec) out.inSec = Math.round(Math.max(0, next.inSec) * 100) / 100;
  if (next.outSec != null && (next.durationSec == null || Math.abs(next.outSec - next.durationSec) > 0.01)) {
    out.outSec = Math.round(Math.max(0, next.outSec) * 100) / 100;
  }
  return out;
}
