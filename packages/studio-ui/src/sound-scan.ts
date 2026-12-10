import { LoudnessMeter } from '@pireel/studio-engine/loudness-lufs';
import { peakReader } from './audio-peaks';
import { levelMeter } from './sound-level';
import { monoAtRate } from './sound-mono';
import { SPEECH_ACTIVITY_RATE, speechActivityReader, type SpeechActivityAnalysis } from './speech-activity';

export type SoundMeasure = 'peaks' | 'level' | 'loudness' | 'speech';

export interface SoundTrackShape { sampleRate: number; channels: number; frames: number }

export interface SoundScan {
  durationSec: number;
  peaks?: Float32Array;
  level?: number | null;
  loudness?: number | null;
  speech?: SpeechActivityAnalysis;
}

export async function soundScanner(shape: SoundTrackShape, want: readonly SoundMeasure[]): Promise<{ push(channels: readonly Float32Array[]): void; finish(): SoundScan }> {
  const peaks = want.includes('peaks') ? peakReader(shape.frames, shape.sampleRate) : null;
  const level = want.includes('level') ? levelMeter(shape.sampleRate) : null;
  const loudness = want.includes('loudness') ? new LoudnessMeter(shape.sampleRate, shape.channels) : null;
  const speech = want.includes('speech') ? await speechActivityReader() : null;
  const mono = speech ? monoAtRate(shape.sampleRate, SPEECH_ACTIVITY_RATE) : null;
  let finished: SoundScan | null = null;
  return {
    push(channels) {
      peaks?.push(channels);
      level?.push(channels);
      loudness?.push(channels);
      if (speech) speech.push(mono!(channels));
    },
    finish() {
      if (finished) return finished;
      const lufs = loudness?.integrated();
      finished = {
        durationSec: shape.frames / shape.sampleRate,
        ...(peaks ? { peaks: peaks.peaks } : {}),
        ...(level ? { level: level.db() } : {}),
        ...(loudness ? { loudness: lufs != null && Number.isFinite(lufs) ? lufs : null } : {}),
        ...(speech ? { speech: speech.finish() } : {}),
      };
      return finished;
    },
  };
}
