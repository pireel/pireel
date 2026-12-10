import { stretchedFrames, type StretchInput } from './time-stretch-core';

export interface StretchWasm {
  _main(): void;
  _presetDefault(channels: number, sampleRate: number): void;
  _setBuffers(channels: number, length: number): number;
  _inputLatency(): number;
  _outputLatency(): number;
  _setTransposeSemitones(semitones: number, tonality: number): void;
  _setFormantSemitones(semitones: number, compensation: boolean): void;
  _setFormantBase(base: number): void;
  _seek(inputSamples: number, rate: number): void;
  _process(inputSamples: number, outputSamples: number): void;
  HEAP8: Int8Array;
  exports?: { memory: WebAssembly.Memory };
}

const QUANTUM = 128;
const TONALITY_HZ = 8000;

export async function stretchWithWasm(load: () => Promise<StretchWasm>, { channels, sampleRate, rate }: StretchInput): Promise<Float32Array[]> {
  const inFrames = channels[0]?.length ?? 0;
  const outFrames = stretchedFrames(inFrames, rate);
  if (outFrames === 0 || channels.length === 0) return channels.map(() => new Float32Array(0));
  const wasm = await load();
  wasm._main();
  const count = channels.length;
  wasm._presetDefault(count, sampleRate);
  const bufferLength = wasm._inputLatency() + wasm._outputLatency();
  const pointer = wasm._setBuffers(count, bufferLength);
  const inputAt = (c: number) => pointer + bufferLength * 4 * c;
  const outputAt = (c: number) => pointer + bufferLength * 4 * (c + count);
  const inputLatency = wasm._inputLatency() / sampleRate;
  const outputLatency = wasm._outputLatency() / sampleRate;
  const memory = () => (wasm.exports ? wasm.exports.memory.buffer : wasm.HEAP8.buffer);

  const out = channels.map(() => new Float32Array(outFrames));
  for (let at = 0; at < outFrames; at += QUANTUM) {
    const currentTime = at / sampleRate;
    wasm._setTransposeSemitones(0, TONALITY_HZ / sampleRate);
    wasm._setFormantSemitones(0, false);
    wasm._setFormantBase(0);
    const inputTime = (currentTime + outputLatency) * rate + inputLatency;
    const inputEnd = Math.round(inputTime * sampleRate);
    const heap = memory();
    for (let c = 0; c < count; c++) {
      const buffer = new Float32Array(heap, inputAt(c), bufferLength);
      const source = channels[c % count]!;
      let filled = 0;
      let from = inputEnd - bufferLength;
      if (from < 0) { filled = -from; buffer.fill(0, 0, filled); from = 0; }
      if (from < inFrames && from < inputEnd) {
        const n = Math.min(inFrames - from, inputEnd - from);
        buffer.set(source.subarray(from, from + n), filled);
        filled += n;
      }
      if (filled < bufferLength) buffer.fill(0, filled);
    }
    wasm._seek(bufferLength, rate);
    wasm._process(0, QUANTUM);
    const after = memory();
    const n = Math.min(QUANTUM, outFrames - at);
    for (let c = 0; c < count; c++) out[c]!.set(new Float32Array(after, outputAt(c), n), at);
  }
  return out;
}
