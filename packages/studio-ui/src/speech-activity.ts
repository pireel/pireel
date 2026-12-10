

const ANALYSIS_RATE = 48_000;
export const FRAME_SAMPLES = 480;
const DEFAULT_MINIMUM_PAUSE_SEC = 0.4;
const DEFAULT_SPEECH_PADDING_SEC = 0.15;
const DEFAULT_BRIDGE_GAP_SEC = 0.05;
const VOICE_PROBABILITY_THRESHOLD = 0.35;
export const SPEECH_REFERENCE_THRESHOLD = 0.5;
const QUIET_TO_SPEECH_RATIO = 0.25;
const MINIMUM_QUIET_CEILING_RMS = 10 ** (-40 / 20);
const MAXIMUM_QUIET_CEILING_RMS = 10 ** (-22 / 20);

export interface SpeechActivityFrame {
  fromSec: number;
  toSec: number;
  voiceProbability: number;
  rms: number;
}

export interface SpeechSilenceOptions {
  onProgress?: (done: number, total: number) => void;
  minimumPauseSec?: number;
  speechPaddingSec?: number;
  bridgeGapSec?: number;
}

export interface ResolvedSpeechSilenceOptions {
  minimumPauseSec: number;
  speechPaddingSec: number;
  bridgeGapSec: number;
}

export interface SpeechSilenceCut {
  fromSec: number;
  toSec: number;
}

export interface SpeechActivityAnalysis {
  durationSec: number;
  frames: SpeechActivityFrame[];
}

export type LocalSpeechAudioClass = 'no-audio' | 'effectively-silent' | 'non-speech-or-noise' | 'speech-likely';

export interface LocalSpeechAudioAssessment {
  classification: LocalSpeechAudioClass;
  hasAudio: boolean;
  audible: boolean;
  speechLikely: boolean;
  audibleSec: number;
  speechSec: number;
  speechFraction: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const roundMs = (value: number) => Math.round(value * 1000) / 1000;
const finiteOr = (value: number | undefined, fallback: number) => (Number.isFinite(value) ? value! : fallback);
const AUDIBLE_RMS = 10 ** (-55 / 20);

export function summarizeLocalSpeechAudio(
  frames: readonly SpeechActivityFrame[],
  durationSec: number,
): LocalSpeechAudioAssessment {
  if (!frames.length || !Number.isFinite(durationSec) || durationSec <= 0) {
    return {
      classification: 'no-audio', hasAudio: false, audible: false, speechLikely: false,
      audibleSec: 0, speechSec: 0, speechFraction: 0,
    };
  }
  const audible = frames.filter((frame) => frame.rms > AUDIBLE_RMS);
  const audibleSec = audible.reduce((total, frame) => total + Math.max(0, frame.toSec - frame.fromSec), 0);
  if (audibleSec < Math.max(0.1, durationSec * 0.01)) {
    return {
      classification: 'effectively-silent', hasAudio: true, audible: false, speechLikely: false,
      audibleSec: roundMs(audibleSec), speechSec: 0, speechFraction: 0,
    };
  }
  const voiced = audible.filter((frame) => frame.voiceProbability >= SPEECH_REFERENCE_THRESHOLD);
  const speechSec = voiced.reduce((total, frame) => total + Math.max(0, frame.toSec - frame.fromSec), 0);
  const speechFraction = audibleSec > 0 ? speechSec / audibleSec : 0;
  const minimumSpeechSec = Math.min(0.35, Math.max(0.15, durationSec * 0.02));
  const speechLikely = speechSec >= minimumSpeechSec && speechFraction >= 0.03;
  return {
    classification: speechLikely ? 'speech-likely' : 'non-speech-or-noise',
    hasAudio: true,
    audible: true,
    speechLikely,
    audibleSec: roundMs(audibleSec),
    speechSec: roundMs(speechSec),
    speechFraction: Math.round(speechFraction * 1000) / 1000,
  };
}

export function resolveSpeechSilenceOptions(options: SpeechSilenceOptions = {}): ResolvedSpeechSilenceOptions {
  return {
    minimumPauseSec: clamp(finiteOr(options.minimumPauseSec, DEFAULT_MINIMUM_PAUSE_SEC), 0.25, 3),
    speechPaddingSec: clamp(finiteOr(options.speechPaddingSec, DEFAULT_SPEECH_PADDING_SEC), 0, 0.5),
    bridgeGapSec: clamp(finiteOr(options.bridgeGapSec, DEFAULT_BRIDGE_GAP_SEC), 0, 0.25),
  };
}

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

export function planSpeechSilenceCuts(
  frames: readonly SpeechActivityFrame[],
  durationSec: number,
  options: SpeechSilenceOptions = {},
): SpeechSilenceCut[] {
  if (!frames.length || !Number.isFinite(durationSec) || durationSec <= 0) return [];
  const { minimumPauseSec, speechPaddingSec, bridgeGapSec } = resolveSpeechSilenceOptions(options);
  const speechRms = frames
    .filter((frame) => frame.voiceProbability >= SPEECH_REFERENCE_THRESHOLD && frame.rms > 0)
    .map((frame) => frame.rms);
  if (!speechRms.length) return [];
  const allRms = frames.filter((frame) => frame.rms > 0).map((frame) => frame.rms);
  const reference = median(speechRms) ?? median(allRms) ?? 0;
  const quietCeiling = clamp(
    reference * QUIET_TO_SPEECH_RATIO,
    MINIMUM_QUIET_CEILING_RMS,
    MAXIMUM_QUIET_CEILING_RMS,
  );
  const dead = frames.map((frame) => (
    frame.voiceProbability < VOICE_PROBABILITY_THRESHOLD && frame.rms <= quietCeiling
  ));

  for (let index = 0; index < dead.length;) {
    if (dead[index]) {
      index += 1;
      continue;
    }
    const start = index;
    while (index < dead.length && !dead[index]) index += 1;
    const end = index;
    if (start === 0 || end === dead.length || !dead[start - 1] || !dead[end]) continue;
    const gapSec = frames[end - 1]!.toSec - frames[start]!.fromSec;
    if (gapSec <= bridgeGapSec + 1e-6) dead.fill(true, start, end);
  }

  const cuts: SpeechSilenceCut[] = [];
  for (let index = 0; index < dead.length;) {
    if (!dead[index]) {
      index += 1;
      continue;
    }
    const startIndex = index;
    while (index < dead.length && dead[index]) index += 1;
    const endIndex = index - 1;
    const pauseFrom = Math.max(0, frames[startIndex]!.fromSec);
    const pauseTo = Math.min(durationSec, frames[endIndex]!.toSec);
    if (pauseTo - pauseFrom + 1e-6 < minimumPauseSec) continue;
    const touchesHead = pauseFrom <= frames[0]!.toSec - frames[0]!.fromSec + 1e-6;
    const touchesTail = durationSec - pauseTo <= frames[endIndex]!.toSec - frames[endIndex]!.fromSec + 1e-6;
    const fromSec = touchesHead ? 0 : pauseFrom + speechPaddingSec;
    const toSec = touchesTail ? durationSec : pauseTo - speechPaddingSec;
    if (toSec - fromSec < 0.05) continue;
    cuts.push({ fromSec: roundMs(fromSec), toSec: roundMs(toSec) });
  }
  return cuts;
}

export const SPEECH_ACTIVITY_RATE = ANALYSIS_RATE;

export async function speechActivityReader() {
  const { default: factory } = await import('@jitsi/rnnoise-wasm/dist/rnnoise-sync');
  const mod = await factory();
  const state = mod._rnnoise_create();
  const inputPointer = mod._malloc(FRAME_SAMPLES * 4);
  const outputPointer = mod._malloc(FRAME_SAMPLES * 4);
  const inputFrame = new Float32Array(FRAME_SAMPLES);
  const frames: SpeechActivityFrame[] = [];
  let filled = 0; let squareSum = 0; let samples = 0; let closed = false;
  const flush = () => {
    if (!filled) return;
    inputFrame.fill(0, filled);
    mod.HEAPF32.set(inputFrame, inputPointer >> 2);
    const voiceProbability = mod._rnnoise_process_frame(state, outputPointer, inputPointer);
    const fromSample = samples - filled;
    frames.push({ fromSec: fromSample / ANALYSIS_RATE, toSec: samples / ANALYSIS_RATE, voiceProbability, rms: Math.sqrt(squareSum / filled) });
    filled = 0; squareSum = 0;
  };
  return {
    frames,
    push(pcm: Float32Array): number {
      for (let index = 0; index < pcm.length; index++) {
        const sample = pcm[index]!;
        squareSum += sample * sample;
        inputFrame[filled++] = sample * 32767;
        samples += 1;
        if (filled === FRAME_SAMPLES) flush();
      }
      return frames.length;
    },
    finish(): SpeechActivityAnalysis {
      if (!closed) {
        closed = true; flush();
        mod._free(inputPointer); mod._free(outputPointer); mod._rnnoise_destroy(state);
      }
      return { durationSec: samples / ANALYSIS_RATE, frames };
    },
  };
}

