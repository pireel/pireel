
import { needsStretch, resampleLinear, stretchedFrames, tiledStretch, type TimeStretch } from './time-stretch-core';

export * from './time-stretch-core';

export const signalsmithStretch: TimeStretch = async ({ channels, sampleRate, rate }) => {
  const inFrames = channels[0]?.length ?? 0;
  const outFrames = stretchedFrames(inFrames, rate);
  if (outFrames === 0 || channels.length === 0) return channels.map(() => new Float32Array(0));
  const { default: SignalsmithStretch } = await import('signalsmith-stretch');
  const ctx = new OfflineAudioContext(channels.length, outFrames, sampleRate);
  const node = await SignalsmithStretch(ctx, { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [channels.length] });
  await node.addBuffers(channels.map((ch) => ch.slice()));
  node.connect(ctx.destination);
  await node.schedule({ output: 0, input: 0, rate, active: true });
  const rendered = await ctx.startRendering();
  return channels.map((_, i) => rendered.getChannelData(Math.min(i, rendered.numberOfChannels - 1)).slice());
};

export function canStretchOffline(): boolean {
  return typeof OfflineAudioContext === 'function' && typeof AudioWorkletNode === 'function';
}

let warnedFallback = false;
export const defaultTimeStretch: TimeStretch = async (input) => {
  if (!needsStretch(input.rate)) return input.channels.map((ch) => ch.slice());
  if (canStretchOffline()) {
    try {
      return await tiledStretch(signalsmithStretch)(input);
    } catch (e) {
      if (!warnedFallback) {
        warnedFallback = true;
        console.warn('[export] pitch-preserving stretch unavailable, falling back to linear resample (pitch will shift):', e);
      }
    }
  }
  return resampleLinear(input);
};
