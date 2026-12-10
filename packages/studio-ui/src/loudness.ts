
import { VOLUME_DB_MAX, VOLUME_DB_MIN } from '@pireel/studio-engine/composition';
import { levelMeter } from './sound-level';

export { levelMeter };


export const BGM_AUTO_UNDER_DB = 12;

export function measureBufferLoudnessDb(buf: AudioBuffer): number | null {
  const meter = levelMeter(buf.sampleRate);
  meter.push(Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i)));
  return meter.db();
}

export function bgmAutoVolumeDb(narrationDb: number, bgmDb: number): number {
  const v = narrationDb - BGM_AUTO_UNDER_DB - bgmDb;
  return Math.round(Math.max(VOLUME_DB_MIN, Math.min(VOLUME_DB_MAX, v)) * 10) / 10;
}

