export const DENOISE_RATE = 48000;
export const DENOISE_DEFAULT_STRENGTH = 0.6;

export function blendPcm(dry: Float32Array, wet: Float32Array, strength: number): Float32Array {
  const s = Math.max(0, Math.min(1, strength));
  const n = Math.min(dry.length, wet.length);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = dry[i]! * (1 - s) + wet[i]! * s;
  return out;
}

export const WAV_HEADER_BYTES = 44;

export function wavMonoHeader(samples: number, sampleRate: number = DENOISE_RATE): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(WAV_HEADER_BYTES);
  const v = new DataView(bytes.buffer);
  const str = (o: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i));
  };
  str(0, 'RIFF');
  v.setUint32(4, 36 + samples * 2, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, sampleRate, true);
  v.setUint32(28, sampleRate * 2, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  str(36, 'data');
  v.setUint32(40, samples * 2, true);
  return bytes;
}

export function pcm16(pcm: Float32Array): Uint8Array<ArrayBuffer> {
  const bytes = new Uint8Array(pcm.length * 2);
  const v = new DataView(bytes.buffer);
  for (let i = 0; i < pcm.length; i++) {
    const x = Math.max(-1, Math.min(1, pcm[i]!));
    v.setInt16(i * 2, Math.round(x * 32767), true);
  }
  return bytes;
}

export function pcm16ToFloat(bytes: Uint8Array): Float32Array {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength - (bytes.byteLength % 2));
  const out = new Float32Array(v.byteLength / 2);
  for (let i = 0; i < out.length; i++) out[i] = v.getInt16(i * 2, true) / 32768;
  return out;
}

export function encodeWavMono(pcm: Float32Array, sampleRate: number = DENOISE_RATE): Blob {
  return new Blob([wavMonoHeader(pcm.length, sampleRate), pcm16(pcm)], { type: 'audio/wav' });
}

export function wavMonoSamples(file: Blob): number | null {
  const bytes = file.size - WAV_HEADER_BYTES;
  return bytes >= 0 && bytes % 2 === 0 ? bytes / 2 : null;
}

export async function readWavMono(file: Blob, from: number, count: number): Promise<Float32Array> {
  const start = WAV_HEADER_BYTES + from * 2;
  return pcm16ToFloat(new Uint8Array(await file.slice(start, start + count * 2).arrayBuffer()));
}
