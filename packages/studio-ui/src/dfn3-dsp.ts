
export const DFN3 = {
  sampleRate: 48_000,
  fftSize: 960,
  hopSize: 480,
  erbBands: 32,
  dfBins: 96,
  dfOrder: 5,
  lookahead: 2,
  minErbFreqs: 2,
  normAlpha: 0.99,
  meanNormInit: [-60, -90] as const,
  unitNormInit: [0.001, 0.0001] as const,
  chunkSeconds: 45,
  overlapMs: 500,
} as const;

const FREQ_BINS = DFN3.fftSize / 2 + 1;

export function vorbisWindow(size: number): Float32Array {
  const w = new Float32Array(size);
  for (let i = 0; i < size; i += 1) {
    const s = Math.sin((Math.PI * (i + 0.5)) / size);
    w[i] = Math.sin((Math.PI / 2) * s * s);
  }
  return w;
}

const freq2erb = (hz: number) => 9.265 * Math.log1p(hz / (24.7 * 9.265));
const erb2freq = (erb: number) => 24.7 * 9.265 * (Math.exp(erb / 9.265) - 1);

export function erbWidths(sr = DFN3.sampleRate, fftSize = DFN3.fftSize, nbBands = DFN3.erbBands, minFreqs = DFN3.minErbFreqs): number[] {
  const freqWidth = sr / fftSize;
  const erbLow = freq2erb(0);
  const erbHigh = freq2erb(sr / 2);
  const step = (erbHigh - erbLow) / nbBands;
  const widths = new Array<number>(nbBands).fill(0);
  let prevFreq = 0;
  let freqOver = 0;
  for (let i = 1; i <= nbBands; i += 1) {
    const f = erb2freq(erbLow + i * step);
    const fb = Math.round(f / freqWidth);
    let nb = fb - prevFreq - freqOver;
    if (nb < minFreqs) {
      freqOver = minFreqs - nb;
      nb = minFreqs;
    } else {
      freqOver = 0;
    }
    widths[i - 1] = nb;
    prevFreq = fb;
  }
  widths[nbBands - 1]! += 1;
  const tooLarge = widths.reduce((sum, w) => sum + w, 0) - (fftSize / 2 + 1);
  if (tooLarge > 0) widths[nbBands - 1]! -= tooLarge;
  return widths;
}


interface Radix2Plan { rev: Uint32Array; cos: Float64Array; sin: Float64Array }

function radix2Plan(n: number): Radix2Plan {
  const rev = new Uint32Array(n);
  for (let i = 1, j = 0; i < n; i += 1) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    rev[i] = j;
  }
  const cos = new Float64Array(n / 2);
  const sin = new Float64Array(n / 2);
  for (let k = 0; k < n / 2; k += 1) {
    cos[k] = Math.cos((2 * Math.PI * k) / n);
    sin[k] = -Math.sin((2 * Math.PI * k) / n);
  }
  return { rev, cos, sin };
}

function radix2(re: Float64Array, im: Float64Array, inverse: boolean, plan: Radix2Plan = radix2Plan(re.length)): void {
  const n = re.length;
  const { rev, cos, sin } = plan;
  for (let i = 1; i < n; i += 1) {
    const j = rev[i]!;
    if (i < j) {
      const r = re[i]!; re[i] = re[j]!; re[j] = r;
      const m = im[i]!; im[i] = im[j]!; im[j] = m;
    }
  }
  const sign = inverse ? -1 : 1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const stride = n / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k += 1) {
        const cRe = cos[k * stride]!;
        const cIm = sign * sin[k * stride]!;
        const a = i + k;
        const b = a + half;
        const tRe = re[b]! * cRe - im[b]! * cIm;
        const tIm = re[b]! * cIm + im[b]! * cRe;
        re[b] = re[a]! - tRe;
        im[b] = im[a]! - tIm;
        re[a] = re[a]! + tRe;
        im[a] = im[a]! + tIm;
      }
    }
  }
}

export class ComplexFft {
  private readonly m: number;
  private readonly chirpRe: Float64Array;
  private readonly chirpIm: Float64Array;
  private readonly bRe: Float64Array;
  private readonly bIm: Float64Array;
  private readonly aRe: Float64Array;
  private readonly aIm: Float64Array;
  private readonly plan: Radix2Plan;

  constructor(private readonly n: number) {
    let m = 1;
    while (m < 2 * n - 1) m <<= 1;
    this.m = m;
    this.plan = radix2Plan(m);
    this.chirpRe = new Float64Array(n);
    this.chirpIm = new Float64Array(n);
    for (let k = 0; k < n; k += 1) {
      const angle = (Math.PI * ((k * k) % (2 * n))) / n;
      this.chirpRe[k] = Math.cos(angle);
      this.chirpIm[k] = -Math.sin(angle);
    }
    this.bRe = new Float64Array(m);
    this.bIm = new Float64Array(m);
    this.bRe[0] = this.chirpRe[0]!;
    this.bIm[0] = -this.chirpIm[0]!;
    for (let k = 1; k < n; k += 1) {
      this.bRe[k] = this.bRe[m - k] = this.chirpRe[k]!;
      this.bIm[k] = this.bIm[m - k] = -this.chirpIm[k]!;
    }
    radix2(this.bRe, this.bIm, false, this.plan);
    this.aRe = new Float64Array(m);
    this.aIm = new Float64Array(m);
  }

  transform(re: Float64Array, im: Float64Array, inverse = false): void {
    const { n, m, chirpRe, chirpIm, bRe, bIm, aRe, aIm, plan } = this;
    aRe.fill(0);
    aIm.fill(0);
    for (let k = 0; k < n; k += 1) {
      const cIm = inverse ? -chirpIm[k]! : chirpIm[k]!;
      aRe[k] = re[k]! * chirpRe[k]! - im[k]! * cIm;
      aIm[k] = re[k]! * cIm + im[k]! * chirpRe[k]!;
    }
    radix2(aRe, aIm, false, plan);
    for (let k = 0; k < m; k += 1) {
      const bi = inverse ? -bIm[k]! : bIm[k]!;
      const r = aRe[k]! * bRe[k]! - aIm[k]! * bi;
      const i = aRe[k]! * bi + aIm[k]! * bRe[k]!;
      aRe[k] = r;
      aIm[k] = i;
    }
    radix2(aRe, aIm, true, plan);
    for (let k = 0; k < n; k += 1) {
      const cIm = inverse ? -chirpIm[k]! : chirpIm[k]!;
      const r = aRe[k]! / m;
      const i = aIm[k]! / m;
      re[k] = r * chirpRe[k]! - i * cIm;
      im[k] = r * cIm + i * chirpRe[k]!;
    }
  }
}


export interface Dfn3State {
  analysisMem: Float32Array;
  synthesisMem: Float32Array;
  meanNorm: Float32Array;
  unitNorm: Float32Array;
}

export function createDfn3State(): Dfn3State {
  const overlap = DFN3.fftSize - DFN3.hopSize;
  const meanNorm = new Float32Array(DFN3.erbBands);
  const unitNorm = new Float32Array(DFN3.dfBins);
  const [m0, m1] = DFN3.meanNormInit;
  const [u0, u1] = DFN3.unitNormInit;
  for (let b = 0; b < DFN3.erbBands; b += 1) meanNorm[b] = m0 + ((m1 - m0) * b) / (DFN3.erbBands - 1);
  for (let f = 0; f < DFN3.dfBins; f += 1) unitNorm[f] = u0 + ((u1 - u0) * f) / (DFN3.dfBins - 1);
  return { analysisMem: new Float32Array(overlap), synthesisMem: new Float32Array(overlap), meanNorm, unitNorm };
}

const window = vorbisWindow(DFN3.fftSize);
const widths = erbWidths();
const bandOfBin = (() => {
  const map = new Int16Array(FREQ_BINS);
  let bin = 0;
  widths.forEach((w, band) => {
    for (let j = 0; j < w && bin < FREQ_BINS; j += 1, bin += 1) map[bin] = band;
  });
  return map;
})();

export function stftAnalysis(audio: Float32Array, state: Dfn3State, fft: ComplexFft): { re: Float32Array; im: Float32Array; frames: number } {
  const { fftSize, hopSize } = DFN3;
  const overlap = fftSize - hopSize;
  const buffer = new Float32Array(state.analysisMem.length + audio.length);
  buffer.set(state.analysisMem, 0);
  buffer.set(audio, state.analysisMem.length);
  const frames = Math.max(0, Math.floor((buffer.length - fftSize) / hopSize) + 1);
  const re = new Float32Array(frames * FREQ_BINS);
  const im = new Float32Array(frames * FREQ_BINS);
  const fr = new Float64Array(fftSize);
  const fi = new Float64Array(fftSize);
  const scale = 1 / fftSize;
  const half = scale / 2;
  for (let f = 0; f < frames; f += 2) {
    const start = f * hopSize;
    const pair = f + 1 < frames;
    for (let i = 0; i < fftSize; i += 1) {
      fr[i] = buffer[start + i]! * window[i]!;
      fi[i] = pair ? buffer[start + hopSize + i]! * window[i]! : 0;
    }
    fft.transform(fr, fi, false);
    const base = f * FREQ_BINS;
    for (let k = 0; k < FREQ_BINS; k += 1) {
      const j = k === 0 ? 0 : fftSize - k;
      re[base + k] = (fr[k]! + fr[j]!) * half;
      im[base + k] = (fi[k]! - fi[j]!) * half;
      if (pair) {
        re[base + FREQ_BINS + k] = (fi[k]! + fi[j]!) * half;
        im[base + FREQ_BINS + k] = (fr[j]! - fr[k]!) * half;
      }
    }
  }
  const consumed = frames * hopSize;
  const rest = buffer.subarray(consumed);
  const mem = new Float32Array(overlap);
  if (rest.length >= overlap) mem.set(rest.subarray(rest.length - overlap));
  else mem.set(rest, overlap - rest.length);
  state.analysisMem = mem;
  return { re, im, frames };
}

export function stftSynthesis(re: Float32Array, im: Float32Array, frames: number, state: Dfn3State, fft: ComplexFft): Float32Array {
  const { fftSize, hopSize } = DFN3;
  const overlap = fftSize - hopSize;
  const out = new Float32Array(frames * hopSize);
  const fr = new Float64Array(fftSize);
  const fi = new Float64Array(fftSize);
  const nyquist = fftSize / 2;
  const frame = new Float32Array(fftSize);
  const addFrame = (f: number, samples: Float64Array) => {
    for (let i = 0; i < fftSize; i += 1) frame[i] = samples[i]! * window[i]!;
    for (let i = 0; i < overlap; i += 1) frame[i] = frame[i]! + state.synthesisMem[i]!;
    out.set(frame.subarray(0, hopSize), f * hopSize);
    const mem = new Float32Array(overlap);
    mem.set(frame.subarray(hopSize, fftSize));
    state.synthesisMem = mem;
  };
  for (let f = 0; f < frames; f += 2) {
    const pair = f + 1 < frames;
    const a = f * FREQ_BINS;
    const b = a + FREQ_BINS;
    for (let k = 0; k <= nyquist; k += 1) {
      const edge = k === 0 || k === nyquist;
      const aRe = re[a + k]!;
      const aIm = edge ? 0 : im[a + k]!;
      const bRe = pair ? re[b + k]! : 0;
      const bIm = pair && !edge ? im[b + k]! : 0;
      fr[k] = aRe - bIm;
      fi[k] = aIm + bRe;
      if (!edge) {
        fr[fftSize - k] = aRe + bIm;
        fi[fftSize - k] = bRe - aIm;
      }
    }
    fft.transform(fr, fi, true);
    addFrame(f, fr);
    if (pair) addFrame(f + 1, fi);
  }
  return out;
}


export function erbFeatures(re: Float32Array, im: Float32Array, frames: number, state: Dfn3State): Float32Array {
  const { erbBands, normAlpha } = DFN3;
  const out = new Float32Array(frames * erbBands);
  for (let t = 0; t < frames; t += 1) {
    const base = t * FREQ_BINS;
    const acc = new Float64Array(erbBands);
    for (let k = 0; k < FREQ_BINS; k += 1) acc[bandOfBin[k]!]! += re[base + k]! * re[base + k]! + im[base + k]! * im[base + k]!;
    for (let b = 0; b < erbBands; b += 1) {
      const x = 10 * Math.log10(acc[b]! / widths[b]! + 1e-10);
      state.meanNorm[b] = x * (1 - normAlpha) + state.meanNorm[b]! * normAlpha;
      out[t * erbBands + b] = (x - state.meanNorm[b]!) / 40;
    }
  }
  return out;
}

export function specFeatures(re: Float32Array, im: Float32Array, frames: number, state: Dfn3State): { re: Float32Array; im: Float32Array } {
  const { dfBins, normAlpha } = DFN3;
  const outRe = new Float32Array(frames * dfBins);
  const outIm = new Float32Array(frames * dfBins);
  for (let t = 0; t < frames; t += 1) {
    for (let f = 0; f < dfBins; f += 1) {
      const r = re[t * FREQ_BINS + f]!;
      const i = im[t * FREQ_BINS + f]!;
      state.unitNorm[f] = Math.hypot(r, i) * (1 - normAlpha) + state.unitNorm[f]! * normAlpha;
      const norm = Math.sqrt(Math.max(state.unitNorm[f]!, 1e-10));
      outRe[t * dfBins + f] = r / norm;
      outIm[t * dfBins + f] = i / norm;
    }
  }
  return { re: outRe, im: outIm };
}

export function shiftLookahead(data: Float32Array, perFrame: number, frames: number, lookahead = DFN3.lookahead): Float32Array {
  if (lookahead <= 0 || frames <= lookahead) return data;
  const out = new Float32Array(data.length);
  out.set(data.subarray(lookahead * perFrame));
  return out;
}


export type Dfn3Graphs = (erb: Float32Array, spec: Float32Array, frames: number) => Promise<{ mask: Float32Array; coefs: Float32Array }>;

async function enhanceCore(samples: Float32Array, state: Dfn3State, fft: ComplexFft, graphs: Dfn3Graphs): Promise<Float32Array> {
  const { fftSize, hopSize, erbBands, dfBins, dfOrder, lookahead } = DFN3;
  const padded = new Float32Array(samples.length + fftSize);
  padded.set(samples);
  const { re, im, frames } = stftAnalysis(padded, state, fft);
  if (!frames) return new Float32Array(0);

  const erb = shiftLookahead(erbFeatures(re, im, frames, state), erbBands, frames, lookahead);
  const spec = specFeatures(re, im, frames, state);
  const specRe = shiftLookahead(spec.re, dfBins, frames, lookahead);
  const specIm = shiftLookahead(spec.im, dfBins, frames, lookahead);
  const featSpec = new Float32Array(2 * frames * dfBins);
  featSpec.set(specRe, 0);
  featSpec.set(specIm, frames * dfBins);

  const { mask, coefs } = await graphs(erb, featSpec, frames);

  const outRe = new Float32Array(re.length);
  const outIm = new Float32Array(im.length);
  for (let t = 0; t < frames; t += 1) {
    const base = t * FREQ_BINS;
    for (let k = 0; k < FREQ_BINS; k += 1) {
      const g = mask[t * erbBands + bandOfBin[k]!]!;
      outRe[base + k] = re[base + k]! * g;
      outIm[base + k] = im[base + k]! * g;
    }
  }
  const padBefore = dfOrder - 1 - DFN3.lookahead;
  for (let t = 0; t < frames; t += 1) {
    for (let f = 0; f < dfBins; f += 1) {
      let sumRe = 0;
      let sumIm = 0;
      for (let n = 0; n < dfOrder; n += 1) {
        const srcT = t + n - padBefore;
        if (srcT < 0 || srcT >= frames) continue;
        const c = ((t * dfBins + f) * dfOrder + n) * 2;
        const wRe = coefs[c]!;
        const wIm = coefs[c + 1]!;
        const xRe = re[srcT * FREQ_BINS + f]!;
        const xIm = im[srcT * FREQ_BINS + f]!;
        sumRe += xRe * wRe - xIm * wIm;
        sumIm += xIm * wRe + xRe * wIm;
      }
      outRe[t * FREQ_BINS + f] = sumRe;
      outIm[t * FREQ_BINS + f] = sumIm;
    }
  }
  const raw = stftSynthesis(outRe, outIm, frames, state, fft);
  const trimStart = fftSize - hopSize;
  const trimEnd = Math.min(trimStart + samples.length, raw.length);
  return trimEnd > trimStart ? raw.slice(trimStart, trimEnd) : new Float32Array(0);
}

export interface ChunkedEnhancer {
  push(samples: Float32Array): Promise<void>;
  finish(): Promise<void>;
}

export function chunkedEnhancer(
  total: number,
  enhance: (samples: Float32Array) => Promise<Float32Array>,
  write: (samples: Float32Array) => void | Promise<void>,
  onProgress?: (fraction: number) => void,
  rate: number = DFN3.sampleRate,
): ChunkedEnhancer {
  const chunkSamples = DFN3.chunkSeconds * rate;
  const single = total <= chunkSamples;
  const overlap = Math.max(1, Math.floor((DFN3.overlapMs * rate) / 1000));
  const numChunks = single ? 1 : Math.max(2, Math.ceil((total - overlap) / (chunkSamples - overlap)));
  const chunkSize = single ? total : Math.max(overlap + 1, Math.floor((total + overlap * (numChunks - 1) + numChunks - 1) / numChunks));
  const hop = chunkSize - overlap;
  const buffer = new Float32Array(chunkSize);
  let filled = 0;
  let offset = 0;
  let taken = 0;
  let written = 0;
  let prevTail: Float32Array | null = null;
  let chunkIndex = 0;
  let closed = total <= 0;

  const emit = async (data: Float32Array) => {
    const count = Math.min(data.length, total - written);
    if (count <= 0) return;
    written += count;
    await write(data.subarray(0, count));
  };

  const runChunk = async () => {
    const enhanced = await enhance(buffer.subarray(0, filled));
    if (single) {
      await emit(enhanced);
      closed = true;
      return;
    }
    if (!prevTail) {
      const keepEnd = Math.max(0, enhanced.length - overlap);
      await emit(enhanced.subarray(0, keepEnd));
      prevTail = enhanced.slice(keepEnd);
    } else {
      const effective = Math.min(overlap, enhanced.length, prevTail.length);
      const mixed = new Float32Array(effective);
      for (let i = 0; i < effective; i += 1) {
        const tt = i / Math.max(effective - 1, 1);
        mixed[i] = prevTail[i]! * Math.cos((tt * Math.PI) / 2) + enhanced[i]! * Math.sin((tt * Math.PI) / 2);
      }
      await emit(mixed);
      if (prevTail.length > effective) await emit(prevTail.subarray(effective));
      const midEnd = Math.max(effective, enhanced.length - overlap);
      await emit(enhanced.subarray(effective, midEnd));
      prevTail = enhanced.slice(midEnd);
    }
    chunkIndex += 1;
    onProgress?.(Math.min(0.99, chunkIndex / numChunks));
    offset += hop;
    if (offset >= total || total - offset < overlap * 2) {
      closed = true;
      return;
    }
    buffer.copyWithin(0, hop, filled);
    filled -= hop;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
  };

  const push = async (samples: Float32Array) => {
    let read = 0;
    while (read < samples.length && !closed && taken < total) {
      const want = Math.min(chunkSize, total - offset) - filled;
      const count = Math.min(want, samples.length - read, total - taken);
      buffer.set(samples.subarray(read, read + count), filled);
      filled += count; read += count; taken += count;
      if (filled === Math.min(chunkSize, total - offset)) await runChunk();
    }
  };

  return {
    push,
    async finish() {
      const quiet = new Float32Array(Math.min(chunkSize, 1 << 16));
      while (!closed && taken < total) await push(quiet.subarray(0, Math.min(quiet.length, total - taken)));
      if (prevTail) await emit(prevTail);
      prevTail = null;
      while (written < total) await emit(quiet.subarray(0, Math.min(quiet.length, total - written)));
      onProgress?.(1);
    },
  };
}

export function dfn3EnhancerWith(graphs: Dfn3Graphs) {
  return async (total: number, write: (samples: Float32Array) => void | Promise<void>, onProgress?: (fraction: number) => void): Promise<ChunkedEnhancer> => {
    const fft = new ComplexFft(DFN3.fftSize);
    const state = createDfn3State();
    return chunkedEnhancer(total, (samples) => enhanceCore(samples, state, fft, graphs), write, onProgress);
  };
}

