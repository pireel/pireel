export const MASTER_PROCESSOR = 'pireel-master';

export const MASTER_DSP_SOURCE = `
function softClip(v) {
  var a = v < 0 ? -v : v;
  if (a <= 0.8) return v;
  var shaped = 0.8 + (1 - 0.8) * (1 - Math.exp(-(a - 0.8) / (1 - 0.8)));
  return v < 0 ? -shaped : shaped;
}
function Limiter(gain, rate) {
  this.gain = gain;
  this.ceiling = Math.pow(10, -1.5 / 20);
  this.lookahead = Math.max(1, Math.round(.005 * rate));
  this.releaseCoef = 1 - Math.exp(-1 / (.12 * rate));
  this.delayed = new Float32Array(this.lookahead * 2);
  this.boxcar = new Float32Array(this.lookahead).fill(1);
  this.boxSum = this.lookahead;
  this.minIndex = [];
  this.minValue = [];
  this.minHead = 0;
  this.held = 1;
  this.index = 0;
}
Limiter.prototype.process = function (input) {
  var frames = input.length / 2, L = this.lookahead;
  var out = new Float32Array(Math.max(0, Math.min(frames, this.index + frames - (L - 1))) * 2), written = 0;
  for (var k = 0; k < frames; k++) {
    var i = this.index++, l = input[k * 2] * this.gain, r = input[k * 2 + 1] * this.gain;
    var peak = Math.max(Math.abs(l), Math.abs(r)), required = peak > this.ceiling ? this.ceiling / peak : 1;
    while (this.minValue.length > this.minHead && this.minValue[this.minValue.length - 1] >= required) { this.minValue.pop(); this.minIndex.pop(); }
    this.minValue.push(required); this.minIndex.push(i);
    this.delayed[(i % L) * 2] = l; this.delayed[(i % L) * 2 + 1] = r;
    var j = i - (L - 1); if (j < 0) continue;
    while (this.minIndex[this.minHead] < j) this.minHead++;
    if (this.minHead > 4096) { this.minIndex.splice(0, this.minHead); this.minValue.splice(0, this.minHead); this.minHead = 0; }
    var windowMin = this.minValue[this.minHead], b = j % L;
    this.boxSum += windowMin - this.boxcar[b]; this.boxcar[b] = windowMin;
    var target = this.boxSum / L;
    this.held = target <= this.held ? target : this.held + (target - this.held) * this.releaseCoef;
    var slot = (j % L) * 2;
    out[written++] = Math.max(-this.ceiling, Math.min(this.ceiling, this.delayed[slot] * this.held));
    out[written++] = Math.max(-this.ceiling, Math.min(this.ceiling, this.delayed[slot + 1] * this.held));
  }
  return out.subarray(0, written);
};
`;

export const MASTER_WORKLET_SOURCE = `${MASTER_DSP_SOURCE}
registerProcessor('${MASTER_PROCESSOR}', class extends AudioWorkletProcessor {
  constructor() {
    super();
    var self = this;
    this.limiter = null;
    this.ring = new Float32Array(0);
    this.read = 0;
    this.have = 0;
    this.port.onmessage = function (event) {
      var gain = event.data && event.data.gain;
      if (typeof gain !== 'number' || !(gain > 0)) { self.limiter = null; return; }
      if (self.limiter) { self.limiter.gain = gain; return; }
      self.limiter = new Limiter(gain, sampleRate);
      self.ring = new Float32Array((self.limiter.lookahead + 4096) * 2);
      self.read = 0;
      self.have = self.limiter.lookahead - 1;
    };
  }
  process(inputs, outputs) {
    var input = inputs[0], output = outputs[0], left = output[0], right = output[1] || left, n = left.length;
    var inL = input && input[0], inR = input && (input[1] || input[0]), i;
    if (!this.limiter) {
      for (i = 0; i < n; i++) { left[i] = softClip(inL ? inL[i] : 0); if (right !== left) right[i] = softClip(inR ? inR[i] : 0); }
      return true;
    }
    var block = new Float32Array(n * 2);
    for (i = 0; i < n; i++) { block[i * 2] = inL ? inL[i] : 0; block[i * 2 + 1] = inR ? inR[i] : 0; }
    var made = this.limiter.process(block), size = this.ring.length / 2;
    for (i = 0; i < made.length / 2; i++) {
      var at = ((this.read + this.have + i) % size) * 2;
      this.ring[at] = made[i * 2]; this.ring[at + 1] = made[i * 2 + 1];
    }
    this.have += made.length / 2;
    for (i = 0; i < n; i++) {
      if (this.have > 0) {
        left[i] = this.ring[this.read * 2]; if (right !== left) right[i] = this.ring[this.read * 2 + 1];
        this.ring[this.read * 2] = 0; this.ring[this.read * 2 + 1] = 0;
        this.read = (this.read + 1) % size; this.have--;
      } else { left[i] = 0; if (right !== left) right[i] = 0; }
    }
    return true;
  }
});
`;

const loaded = new WeakMap<BaseAudioContext, Promise<boolean>>();

export function loadMasterWorklet(ctx: AudioContext): Promise<boolean> {
  const known = loaded.get(ctx);
  if (known) return known;
  const loading = (async () => {
    if (!ctx.audioWorklet || typeof AudioWorkletNode !== 'function') return false;
    const url = URL.createObjectURL(new Blob([MASTER_WORKLET_SOURCE], { type: 'text/javascript' }));
    try {
      await ctx.audioWorklet.addModule(url);
      return true;
    } catch {
      return false;
    } finally {
      URL.revokeObjectURL(url);
    }
  })();
  loaded.set(ctx, loading);
  return loading;
}

export function masterNode(ctx: AudioContext): AudioWorkletNode {
  return new AudioWorkletNode(ctx, MASTER_PROCESSOR, { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [2], channelCount: 2, channelCountMode: 'explicit', channelInterpretation: 'speakers' });
}
