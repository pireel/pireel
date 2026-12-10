
export const SCENE_TARGET_LUFS = -16;

export interface Biquad { b0: number; b1: number; b2: number; a1: number; a2: number }

export function kWeightingFilters(rate: number): [Biquad, Biquad] {
  let K = Math.tan(Math.PI * 1681.974450955533 / rate); const Q1 = 0.7071752369554196;
  const Vh = 10 ** (3.999843853973347 / 20); const Vb = Vh ** 0.4996667741545416;
  let a0 = 1 + K / Q1 + K * K;
  const shelf = { b0: (Vh + Vb * K / Q1 + K * K) / a0, b1: 2 * (K * K - Vh) / a0, b2: (Vh - Vb * K / Q1 + K * K) / a0, a1: 2 * (K * K - 1) / a0, a2: (1 - K / Q1 + K * K) / a0 };
  K = Math.tan(Math.PI * 38.13547087602444 / rate); const Q2 = 0.5003270373238773;
  a0 = 1 + K / Q2 + K * K;
  const highPass = { b0: 1, b1: -2, b2: 1, a1: 2 * (K * K - 1) / a0, a2: (1 - K / Q2 + K * K) / a0 };
  return [shelf, highPass];
}

export class LoudnessMeter {
  private readonly step: number;
  private readonly filters: [Biquad, Biquad];
  private readonly state: Float64Array[] = [];
  private readonly power: number[] = [];
  private readonly offset: number[] = [];
  constructor(readonly rate: number, readonly channels: number) {
    this.step = Math.round(rate * .1);
    this.filters = kWeightingFilters(rate);
    for (let c = 0; c < channels; c++) { this.state.push(new Float64Array(6)); this.offset.push(0); }
  }

  push(chunk: readonly Float32Array[]) {
    if (!(this.rate >= 8000)) return;
    const [s, h] = this.filters;
    const sb0 = s.b0, sb1 = s.b1, sb2 = s.b2, sa1 = s.a1, sa2 = s.a2;
    const hb0 = h.b0, hb1 = h.b1, hb2 = h.b2, ha1 = h.a1, ha2 = h.a2;
    const step = this.step;
    const invStep = 1 / step;
    const power = this.power;
    const count = Math.min(this.channels, chunk.length);
    for (let c = 0; c < count; c++) {
      const channel = chunk[c]!;
      const len = channel.length;
      if (!len) continue;
      const st = this.state[c]!;
      let x1 = st[0]!, x2 = st[1]!, y1 = st[2]!, y2 = st[3]!, z1 = st[4]!, z2 = st[5]!;
      const at = this.offset[c]!;
      let blockIdx = Math.floor(at / step);
      let remain = step - (at - blockIdx * step);
      let acc = 0;
      for (let i = 0; i < len; i++) {
        const raw = channel[i]!;
        const x = Number.isFinite(raw) ? raw : 0;
        const y = sb0 * x + sb1 * x1 + sb2 * x2 - sa1 * y1 - sa2 * y2;
        const z = hb0 * y + hb1 * y1 + hb2 * y2 - ha1 * z1 - ha2 * z2;
        x2 = x1; x1 = x; y2 = y1; y1 = y; z2 = z1; z1 = z;
        acc += z * z;
        if (--remain === 0) {
          power[blockIdx] = (power[blockIdx] ?? 0) + acc * invStep;
          blockIdx++;
          remain = step;
          acc = 0;
        }
      }
      if (acc) power[blockIdx] = (power[blockIdx] ?? 0) + acc * invStep;
      st[0] = x1; st[1] = x2; st[2] = y1; st[3] = y2; st[4] = z1; st[5] = z2;
      this.offset[c] = at + len;
    }
  }

  integrated(): number {
    if (!this.channels || !(this.rate >= 8000)) return -Infinity;
    const steps = Math.floor(Math.min(...this.offset) / this.step);
    if (steps < 4) return -Infinity;
    const power = Array.from({ length: steps }, (_, i) => this.power[i] ?? 0);
    const blocks: number[] = [];
    for (let i = 0; i + 4 <= steps; i++) blocks.push((power[i]! + power[i + 1]! + power[i + 2]! + power[i + 3]!) / 4);
    const loudness = (mean: number) => -0.691 + 10 * Math.log10(mean);
    const absolute = blocks.filter(value => value > 0 && loudness(value) > -70);
    if (!absolute.length) return -Infinity;
    const threshold = loudness(absolute.reduce((sum, value) => sum + value, 0) / absolute.length) - 10;
    const gated = absolute.filter(value => loudness(value) > threshold);
    if (!gated.length) return -Infinity;
    return loudness(gated.reduce((sum, value) => sum + value, 0) / gated.length);
  }
}

export function integratedLoudness(channels: readonly Float32Array[], rate: number): number {
  if (!channels.length || !(rate >= 8000)) return -Infinity;
  const length = Math.min(...channels.map(channel => channel.length));
  const meter = new LoudnessMeter(rate, channels.length);
  meter.push(channels.map(channel => channel.subarray(0, length)));
  return meter.integrated();
}

export function loudnessGainDb(measuredLufs: number, target = SCENE_TARGET_LUFS): number | null {
  if (!Number.isFinite(measuredLufs)) return null;
  return Math.round(Math.max(-12, Math.min(24, target - measuredLufs)) * 10) / 10;
}
