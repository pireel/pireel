
export interface StretchInput {
  channels: Float32Array[];
  sampleRate: number;
  rate: number;
}

export type TimeStretch = (input: StretchInput) => Promise<Float32Array[]>;

export function stretchedFrames(inputFrames: number, rate: number): number {
  return Math.max(0, Math.round(inputFrames / rate));
}

export const STRETCH_EPS = 1e-3;

export function needsStretch(rate: number): boolean {
  return Number.isFinite(rate) && rate > 0 && Math.abs(rate - 1) > STRETCH_EPS;
}

export const resampleLinear: TimeStretch = async ({ channels, rate }) => {
  const inFrames = channels[0]?.length ?? 0;
  const outFrames = stretchedFrames(inFrames, rate);
  return channels.map((ch) => {
    const out = new Float32Array(outFrames);
    for (let k = 0; k < outFrames; k++) {
      const p = k * rate;
      const i0 = Math.min(inFrames - 1, Math.floor(p));
      const i1 = Math.min(inFrames - 1, i0 + 1);
      const frac = p - Math.floor(p);
      out[k] = ch[i0]! + (ch[i1]! - ch[i0]!) * frac;
    }
    return out;
  });
};

export const STRETCH_TILE_SEC = 90;
export const STRETCH_TILE_OVERLAP_SEC = 0.5;

export function tiledStretch(
  impl: TimeStretch,
  tileSec = STRETCH_TILE_SEC,
  overlapSec = STRETCH_TILE_OVERLAP_SEC,
): TimeStretch {
  return async (input) => {
    const { channels, sampleRate, rate } = input;
    const inFrames = channels[0]?.length ?? 0;
    const tile = Math.max(1, Math.round(tileSec * sampleRate));
    const overlap = Math.max(0, Math.min(Math.round(overlapSec * sampleRate), Math.floor(tile / 4)));
    if (inFrames <= tile + overlap) return impl(input);

    const outFrames = stretchedFrames(inFrames, rate);
    const outs = channels.map(() => new Float32Array(outFrames));
    let start = 0;
    let prevOutEnd = 0;
    while (start < inFrames) {
      const end = Math.min(inFrames, start + tile);
      const piece = await impl({ channels: channels.map((ch) => ch.subarray(start, end)), sampleRate, rate });
      const outStart = Math.round(start / rate);
      const fadeLen = start === 0 ? 0 : Math.max(0, Math.min(prevOutEnd - outStart, piece[0]?.length ?? 0));
      for (let c = 0; c < outs.length; c++) {
        const dst = outs[c]!;
        const src = piece[c] ?? piece[0]!;
        for (let k = 0; k < src.length; k++) {
          const o = outStart + k;
          if (o >= outFrames) break;
          if (k < fadeLen) {
            const w = (k + 1) / (fadeLen + 1);
            dst[o] = dst[o]! * (1 - w) + src[k]! * w;
          } else {
            dst[o] = src[k]!;
          }
        }
      }
      prevOutEnd = outStart + (piece[0]?.length ?? 0);
      if (end >= inFrames) break;
      start = end - overlap;
    }
    return outs;
  };
}

