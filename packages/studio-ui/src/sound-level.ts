
const HOP_SEC = 0.2;
const ABS_GATE_DB = -55;
const REL_GATE_DB = 10;

export function levelMeter(sampleRate: number) {
  const hop = Math.max(1, Math.round(HOP_SEC * sampleRate));
  const hops: number[] = [];
  let sum = 0; let filled = 0; let total = 0; let frames = 0;
  return {
    push(channels: readonly Float32Array[]) {
      const count = channels.length;
      const length = channels[0]?.length ?? 0;
      for (let i = 0; i < length; i++) {
        let v = 0;
        for (let c = 0; c < count; c++) v += channels[c]![i]!;
        v /= count;
        sum += v * v; total += v * v; frames += 1;
        if (++filled === hop) { hops.push(sum); sum = 0; filled = 0; }
      }
    },
    db(): number | null {
      if (!frames) return null;
      const powers: number[] = [];
      for (let k = 0; k + 1 < hops.length; k++) powers.push((hops[k]! + hops[k + 1]!) / (2 * hop));
      if (!powers.length) powers.push(total / frames);
      const db = (p: number) => 10 * Math.log10(Math.max(p, 1e-12));
      const absGate = powers.filter((p) => db(p) > ABS_GATE_DB);
      if (!absGate.length) return null;
      const mean1 = absGate.reduce((a, b) => a + b, 0) / absGate.length;
      const relGate = absGate.filter((p) => db(p) > db(mean1) - REL_GATE_DB);
      const kept = relGate.length ? relGate : absGate;
      return Math.round(db(kept.reduce((a, b) => a + b, 0) / kept.length) * 10) / 10;
    },
  };
}

