import type { HostSound } from '../providers';

const PIECE_SEC = 4;

export interface HostSoundPiece {
  data: Float32Array;
  index: number;
  frames: number;
}

export async function readHostSound(
  sound: HostSound,
  receive: (piece: HostSoundPiece) => void | Promise<void>,
  range?: { start: number; end: number },
): Promise<boolean> {
  const rate = sound.sampleRate;
  const channels = sound.channels;
  const start = Math.max(0, range?.start ?? 0);
  const last = range ? Math.round((range.end - start) * rate) : Number.POSITIVE_INFINITY;
  let time = start;
  let any = false;
  while (Number.isFinite(last) ? Math.round((time - start) * rate) < last : true) {
    const piece = await sound.read(time, range ? Math.min(PIECE_SEC, range.end - time) : PIECE_SEC);
    if (!piece || piece.frames <= 0) break;
    let index = Math.round((piece.time - start) * rate);
    let data = piece.data;
    let frames = piece.frames;
    if (index < 0) {
      const drop = Math.min(frames, -index);
      data = data.subarray(drop * channels);
      frames -= drop;
      index = 0;
    }
    if (index + frames > last) {
      frames = Math.max(0, last - index);
      data = data.subarray(0, frames * channels);
    }
    if (frames > 0) {
      await receive({ data, index, frames });
      any = true;
    }
    const next = piece.time + piece.frames / rate;
    if (next <= time) break;
    time = next;
  }
  return any;
}
