import { DENOISE_RATE, blendPcm, pcm16, pcm16ToFloat } from './denoise-pcm';
import type { ChunkedEnhancer } from './dfn3-dsp';

export const BLEND_BLOCK = DENOISE_RATE * 4;

export type WavWrite = (samples: Float32Array | Uint8Array<ArrayBuffer>) => Promise<void>;

export function sampleQueue() {
  const parts: Float32Array[] = [];
  let head = 0;
  let size = 0;
  return {
    get length() { return size; },
    push(samples: Float32Array) {
      if (!samples.length) return;
      parts.push(samples);
      size += samples.length;
    },
    take(count: number): Float32Array {
      const out = new Float32Array(count);
      let filled = 0;
      while (filled < count && parts.length) {
        const part = parts[0]!;
        const n = Math.min(count - filled, part.length - head);
        out.set(part.subarray(head, head + n), filled);
        filled += n; head += n; size -= n;
        if (head === part.length) { parts.shift(); head = 0; }
      }
      return out;
    },
  };
}

export interface CleanVoicePass {
  push(mono: Float32Array): Promise<void>;
  finish(): Promise<void>;
}

export type CreateEnhancer = (
  total: number,
  write: (samples: Float32Array) => void | Promise<void>,
  onProgress?: (fraction: number) => void,
) => Promise<ChunkedEnhancer>;

export async function cleanVoicePass(
  total: number,
  strength: number,
  writers: { mix: WavWrite; wet: WavWrite | null },
  source: { wet: (at: number, count: number) => Promise<Float32Array> } | { enhancer: CreateEnhancer },
  onProgress?: (fraction: number) => void,
): Promise<CleanVoicePass> {
  const dry = sampleQueue();
  if ('wet' in source) {
    let at = 0;
    const blend = async (count: number) => {
      await writers.mix(blendPcm(dry.take(count), await source.wet(at, count), strength));
      at += count;
      onProgress?.(Math.min(0.99, at / total));
    };
    return {
      async push(mono) {
        dry.push(mono);
        while (dry.length >= BLEND_BLOCK && at + BLEND_BLOCK <= total) await blend(BLEND_BLOCK);
      },
      async finish() {
        while (at < total) await blend(Math.min(BLEND_BLOCK, total - at));
      },
    };
  }
  let writeWet = writers.wet;
  const enhancer = await source.enhancer(total, async (cleaned) => {
    const stored = pcm16(cleaned);
    if (writeWet) await writeWet(stored).catch(() => { writeWet = null; });
    await writers.mix(blendPcm(dry.take(cleaned.length), pcm16ToFloat(stored), strength));
  }, (fraction) => onProgress?.(Math.min(0.99, fraction)));
  return {
    async push(mono) {
      dry.push(mono);
      await enhancer.push(mono);
    },
    finish: () => enhancer.finish(),
  };
}
