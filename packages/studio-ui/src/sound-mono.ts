
export function monoAtRate(fromRate: number, toRate: number): (channels: readonly Float32Array[]) => Float32Array {
  const ratio = fromRate / toRate;
  let pos = 0;
  let last = 0;
  return (channels) => {
    const length = channels[0]?.length ?? 0;
    let mono = channels[0] ?? new Float32Array(0);
    if (channels.length > 1) {
      mono = new Float32Array(length);
      for (const channel of channels) for (let i = 0; i < length; i++) mono[i]! += channel[i]! / channels.length;
    }
    if (ratio === 1 || !length) return mono;
    const count = Math.max(0, Math.ceil((length - 1 - pos) / ratio));
    const out = new Float32Array(count);
    for (let k = 0; k < count; k++) {
      const at = pos + k * ratio;
      const index = Math.floor(at);
      const from = index < 0 ? last : mono[index]!;
      out[k] = from + (mono[Math.min(length - 1, index + 1)]! - from) * (at - index);
    }
    pos += count * ratio - length;
    last = mono[length - 1]!;
    return out;
  };
}

export function monoResampler(fromRate: number, toRate: number): { push(channels: readonly Float32Array[]): Float32Array; flush(): Float32Array } {
  const mean = (channels: readonly Float32Array[]): Float32Array => {
    const length = channels[0]?.length ?? 0;
    if (channels.length <= 1) return channels[0] ?? new Float32Array(0);
    const mono = new Float32Array(length);
    for (const channel of channels) for (let i = 0; i < length; i++) mono[i]! += channel[i]! / channels.length;
    return mono;
  };
  if (fromRate === toRate) return { push: (channels) => (channels.length <= 1 ? mean(channels).slice() : mean(channels)), flush: () => new Float32Array(0) };

  const step = fromRate / toRate;
  const cutoff = Math.min(1, toRate / fromRate);
  const half = Math.ceil(16 / cutoff);
  const width = 2 * half;
  const PHASES = 1024;
  const table = new Float32Array((PHASES + 1) * width);
  for (let phase = 0; phase <= PHASES; phase++) {
    let sum = 0;
    for (let tap = 0; tap < width; tap++) {
      const t = phase / PHASES - (tap - half + 1);
      const x = Math.PI * cutoff * t;
      const value = Math.abs(t) >= half ? 0 : (Math.abs(x) < 1e-9 ? 1 : Math.sin(x) / x) * (0.5 + 0.5 * Math.cos((Math.PI * t) / half));
      table[phase * width + tap] = value;
      sum += value;
    }
    for (let tap = 0; tap < width; tap++) table[phase * width + tap]! /= sum;
  }

  let held: Float32Array = new Float32Array(0);
  let heldStart = 0;
  let outIndex = 0;
  const run = (ended: boolean): Float32Array => {
    const end = heldStart + held.length;
    const out: number[] = [];
    for (;;) {
      const at = outIndex * step;
      const whole = Math.floor(at);
      if (ended ? at >= end : whole + half >= end) break;
      const row = Math.round((at - whole) * PHASES) * width;
      const first = whole - half + 1 - heldStart;
      let value = 0;
      for (let tap = 0; tap < width; tap++) {
        const index = first + tap;
        if (index >= 0 && index < held.length) value += held[index]! * table[row + tap]!;
      }
      out.push(value);
      outIndex += 1;
    }
    const keepFrom = Math.max(heldStart, Math.min(end, Math.floor(outIndex * step) - half + 1));
    held = held.slice(keepFrom - heldStart);
    heldStart = keepFrom;
    return Float32Array.from(out);
  };
  return {
    push(channels) {
      const mono = mean(channels);
      const joined = new Float32Array(held.length + mono.length);
      joined.set(held);
      joined.set(mono, held.length);
      held = joined;
      return run(false);
    },
    flush: () => run(true),
  };
}
