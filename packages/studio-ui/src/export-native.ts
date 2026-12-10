import type { NativeExportJob } from '@pireel/studio-engine/providers';

export interface SoundPiece {
  timestamp: number;
  sampleRate: number;
  numberOfChannels: number;
  numberOfFrames: number;
  interleaved(): Float32Array;
}

export interface NativeSoundWriter {
  add(piece: SoundPiece): Promise<void>;
  close(): Promise<void>;
}

const MAX_SILENCE_CHUNK = 48000 * 10;

export function nativeSoundWriter(job: Pick<NativeExportJob, 'audio'>, chunkFrames = 48000): NativeSoundWriter {
  let rate = 0;
  let channels = 0;
  let position = 0;
  let held: Float32Array[] = [];
  let heldFrames = 0;

  const flush = async () => {
    if (!heldFrames) return;
    const out = new Float32Array(heldFrames * channels);
    let at = 0;
    for (const part of held) {
      out.set(part, at);
      at += part.length;
    }
    held = [];
    heldFrames = 0;
    await job.audio(out, rate, channels);
  };
  const hold = async (part: Float32Array) => {
    if (!part.length) return;
    held.push(part);
    heldFrames += part.length / channels;
    position += part.length / channels;
    if (heldFrames >= chunkFrames) await flush();
  };

  return {
    async add(piece) {
      if (!rate) {
        rate = piece.sampleRate;
        channels = piece.numberOfChannels;
      }
      if (piece.sampleRate !== rate || piece.numberOfChannels !== channels) throw new Error('the export sound changed its format');
      const start = Math.round(piece.timestamp * rate);
      for (let gap = start - position; gap > 0; gap = start - position) await hold(new Float32Array(Math.min(gap, MAX_SILENCE_CHUNK) * channels));
      const data = piece.interleaved();
      const skip = Math.max(0, Math.min(piece.numberOfFrames, position - start));
      await hold(skip ? data.subarray(skip * channels) : data);
    },
    close: flush,
  };
}
