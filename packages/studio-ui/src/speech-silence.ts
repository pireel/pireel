
import { monoAtRate, readVideoSound } from './audio-decode';
import { hostSound } from './host-sound';
import { FRAME_SAMPLES, planSpeechSilenceCuts, SPEECH_ACTIVITY_RATE, SPEECH_REFERENCE_THRESHOLD, speechActivityReader, summarizeLocalSpeechAudio, type LocalSpeechAudioAssessment, type SpeechActivityAnalysis, type SpeechSilenceCut, type SpeechSilenceOptions } from './speech-activity';

export * from './speech-activity';

const ANALYSIS_RATE = SPEECH_ACTIVITY_RATE;
const REPORT_EVERY_FRAMES = 200;
const activityCache = new WeakMap<File, Promise<SpeechActivityAnalysis>>();

async function analyzeSpeechActivity(file: File, onProgress?: (done: number, total: number) => void): Promise<SpeechActivityAnalysis> {
  const hosted = (await hostSound(file, 'speech'))?.speech;
  if (hosted) return hosted;
  const reader = await speechActivityReader();
  try {
    const shape = await readVideoSound(file, (found) => {
      const frameCount = Math.ceil(((found.frames / found.sampleRate) * ANALYSIS_RATE) / FRAME_SAMPLES);
      const mono = monoAtRate(found.sampleRate, ANALYSIS_RATE);
      let reported = 0;
      onProgress?.(0, frameCount);
      return (channels) => {
        const done = reader.push(mono(channels));
        if (done - reported < REPORT_EVERY_FRAMES) return;
        reported = done;
        onProgress?.(Math.min(done, frameCount), frameCount);
      };
    });
    if (!shape) return { durationSec: 0, frames: [] };
  } finally { reader.finish(); }
  return reader.finish();
}

export async function detectSpeechSilence(file: File, options: SpeechSilenceOptions = {}): Promise<{ cuts: SpeechSilenceCut[]; heardSpeech: boolean }> {
  let pending = activityCache.get(file);
  if (!pending) {
    pending = analyzeSpeechActivity(file, options.onProgress);
    activityCache.set(file, pending);
    void pending.catch(() => activityCache.delete(file));
  }
  const analysis = await pending;
  options.onProgress?.(analysis.frames.length, analysis.frames.length);
  return {
    cuts: planSpeechSilenceCuts(analysis.frames, analysis.durationSec, options),
    heardSpeech: analysis.frames.some((frame) => frame.voiceProbability >= SPEECH_REFERENCE_THRESHOLD && frame.rms > 0),
  };
}

export async function detectSpeechSilenceCuts(file: File, options: SpeechSilenceOptions = {}): Promise<SpeechSilenceCut[]> {
  let pending = activityCache.get(file);
  if (!pending) {
    pending = analyzeSpeechActivity(file, options.onProgress);
    activityCache.set(file, pending);
    void pending.catch(() => activityCache.delete(file));
  }
  const analysis = await pending;
  options.onProgress?.(analysis.frames.length, analysis.frames.length);
  return planSpeechSilenceCuts(analysis.frames, analysis.durationSec, options);
}

export async function assessLocalSpeechAudio(file: File): Promise<LocalSpeechAudioAssessment> {
  let pending = activityCache.get(file);
  if (!pending) {
    pending = analyzeSpeechActivity(file);
    activityCache.set(file, pending);
    void pending.catch(() => activityCache.delete(file));
  }
  const analysis = await pending;
  return summarizeLocalSpeechAudio(analysis.frames, analysis.durationSec);
}
