import '@pireel/studio-engine/video-edit/mediabunny-warnings';

import { ALL_FORMATS, AudioSampleSink, BlobSource, Input } from 'mediabunny';
import type { HostSound } from '@pireel/studio-engine/providers';
import { readHostSound } from '@pireel/studio-engine/video-edit/host-sound-read';
import { peakReader } from './audio-peaks';
import { hostSound, openHostSound } from './host-sound';
import { levelMeter } from './sound-level';
import { monoAtRate, monoResampler } from './sound-mono';

export { monoAtRate, monoResampler };

const ANALYSIS_CH = 2;

export async function decodeAudioFile(blob: Blob): Promise<AudioBuffer> {
  const octx = new OfflineAudioContext(ANALYSIS_CH, 8, 48000);
  try {
    return await octx.decodeAudioData(await blob.arrayBuffer());
  } catch (error) {
    const hosted = await hostAudioBuffer(blob);
    if (hosted) return hosted;
    throw error;
  }
}

async function readHostedSound(
  sound: HostSound,
  open: (shape: SoundShape) => SoundReceiver | Promise<SoundReceiver>,
): Promise<SoundShape | null> {
  const rate = sound.sampleRate;
  const source = sound.channels;
  const chCount = Math.min(ANALYSIS_CH, source);
  const shape: SoundShape = { sampleRate: rate, channels: chCount, frames: Math.max(1, Math.ceil((sound.startTime + sound.duration) * rate)) };
  const receive = await open(shape);
  const push = async (channels: Float32Array[]) => { const waiting = receive(channels); if (waiting) await waiting; };
  let next = 0;
  let held: Float32Array[] = [];
  const any = await readHostSound(sound, async ({ data, index, frames }) => {
    while (index > next) {
      const quiet = Math.min(rate, index - next);
      await push(Array.from({ length: chCount }, () => new Float32Array(quiet)));
      next += quiet;
    }
    const skip = Math.max(0, next - index);
    const length = frames - skip;
    if (length <= 0) return;
    if ((held[0]?.length ?? 0) < length) held = Array.from({ length: chCount }, () => new Float32Array(length));
    for (let c = 0; c < chCount; c++) {
      const out = held[c]!;
      const from = source === 1 ? 0 : Math.min(c, source - 1);
      for (let i = 0; i < length; i++) out[i] = data[(skip + i) * source + from]!;
    }
    await push(held[0]!.length === length ? held : held.map((channel) => channel.subarray(0, length)));
    next = index + frames;
  });
  return any ? shape : null;
}

async function hostAudioBuffer(file: Blob): Promise<AudioBuffer | null | undefined> {
  const hosted = await openHostSound(file);
  if (!hosted) return undefined;
  const sound = hosted.sound;
  if (!sound) return null;
  try {
    const made: { buffer: AudioBuffer | null } = { buffer: null };
    let at = 0;
    const shape = await readHostedSound(sound, (s) => {
      const buffer = new AudioBuffer({ length: s.frames, numberOfChannels: s.channels, sampleRate: s.sampleRate });
      made.buffer = buffer;
      return (channels) => {
        const n = Math.min(channels[0]!.length, s.frames - at);
        if (n > 0) channels.forEach((channel, c) => buffer.copyToChannel((n === channel.length ? channel : channel.subarray(0, n)) as Float32Array<ArrayBuffer>, c, at));
        at += channels[0]!.length;
      };
    });
    return shape ? made.buffer : null;
  } finally {
    sound.close();
  }
}

export interface SoundShape {
  sampleRate: number;
  channels: number;
  frames: number;
}

export type SoundReceiver = (channels: Float32Array[]) => void | Promise<void>;

export async function readVideoSound(
  file: Blob,
  open: (shape: SoundShape) => SoundReceiver | Promise<SoundReceiver>,
): Promise<SoundShape | null> {
  const hosted = await openHostSound(file);
  if (hosted) {
    if (!hosted.sound) return null;
    try {
      return await readHostedSound(hosted.sound, open);
    } finally {
      hosted.sound.close();
    }
  }
  const input = new Input({ source: new BlobSource(file, { useStreamReader: false }), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track) return null;
    const rate = track.sampleRate;
    const chCount = Math.min(ANALYSIS_CH, track.numberOfChannels);
    const shape: SoundShape = { sampleRate: rate, channels: chCount, frames: Math.max(1, Math.ceil((await track.computeDuration()) * rate)) };
    const receive = await open(shape);
    const push = async (channels: Float32Array[]) => { const waiting = receive(channels); if (waiting) await waiting; };
    let next = 0;
    let any = false;
    let since = performance.now();
    let held: Float32Array[] = [];
    for await (const sample of new AudioSampleSink(track).samples()) {
      const frames = sample.numberOfFrames;
      const srcCh = sample.numberOfChannels;
      const at = Math.round(sample.timestamp * rate);
      const skip = Math.max(0, next - at);
      const length = frames - skip;
      if (length > 0) {
        if ((held[0]?.length ?? 0) < length) held = Array.from({ length: chCount }, () => new Float32Array(length));
        for (let c = 0; c < chCount; c++) {
          sample.copyTo(held[c]!, { planeIndex: srcCh === 1 ? 0 : Math.min(c, srcCh - 1), format: 'f32-planar', frameOffset: skip, frameCount: length });
        }
      }
      sample.close();
      while (at > next) {
        const quiet = Math.min(rate, at - next);
        await push(Array.from({ length: chCount }, () => new Float32Array(quiet)));
        next += quiet;
      }
      if (length > 0) {
        await push(held[0]!.length === length ? held : held.map((channel) => channel.subarray(0, length)));
        next = at + frames;
        any = true;
      }
      if (performance.now() - since > 8) {
        await new Promise((r) => setTimeout(r, 0));
        since = performance.now();
      }
    }
    return any ? shape : null;
  } finally {
    await input.dispose();
  }
}

export async function videoSoundSummary(file: Blob): Promise<{ peaks: Float32Array; level: number | null; durationSec: number } | null> {
  const hosted = await hostSound(file, 'light');
  if (hosted?.peaks) return { peaks: hosted.peaks, level: hosted.level ?? null, durationSec: hosted.durationSec };
  let reader: ReturnType<typeof peakReader> | undefined;
  let meter: ReturnType<typeof levelMeter> | undefined;
  const shape = await readVideoSound(file, (found) => {
    reader = peakReader(found.frames, found.sampleRate);
    meter = levelMeter(found.sampleRate);
    return (channels) => {
      reader!.push(channels);
      meter!.push(channels);
    };
  });
  return shape && reader && meter
    ? { peaks: reader.peaks, level: meter.db(), durationSec: shape.frames / shape.sampleRate }
    : null;
}

export async function videoSoundPeaks(file: Blob): Promise<{ peaks: Float32Array; durationSec: number } | null> {
  const hosted = await hostSound(file, 'light');
  if (hosted?.peaks) return { peaks: hosted.peaks, durationSec: hosted.durationSec };
  let reader: ReturnType<typeof peakReader> | undefined;
  const shape = await readVideoSound(file, (found) => (reader = peakReader(found.frames, found.sampleRate)).push);
  return shape && reader ? { peaks: reader.peaks, durationSec: shape.frames / shape.sampleRate } : null;
}

export async function videoSoundLevelDb(file: Blob): Promise<number | null> {
  const hosted = await hostSound(file, 'light');
  if (hosted && hosted.level !== undefined) return hosted.level;
  let meter: ReturnType<typeof levelMeter> | undefined;
  const shape = await readVideoSound(file, (found) => (meter = levelMeter(found.sampleRate)).push);
  return shape && meter ? meter.db() : null;
}

export async function streamVideoLoudness(file: Blob): Promise<number | null> {
  const hosted = await hostSound(file, 'light');
  if (hosted && hosted.loudness !== undefined) return hosted.loudness;
  const { LoudnessMeter } = await import('@pireel/studio-engine/loudness-lufs');
  let meter: InstanceType<typeof LoudnessMeter> | undefined;
  const shape = await readVideoSound(file, (found) => {
    const opened = meter = new LoudnessMeter(found.sampleRate, found.channels);
    return (channels) => opened.push(channels);
  });
  if (!shape || !meter) return null;
  const lufs = meter.integrated();
  return Number.isFinite(lufs) ? lufs : null;
}

export async function toMono(buf: AudioBuffer, rate: number): Promise<Float32Array> {
  if (buf.numberOfChannels === 1 && buf.sampleRate === rate) return buf.getChannelData(0).slice();
  const frames = Math.max(1, Math.round((buf.length / buf.sampleRate) * rate));
  const octx = new OfflineAudioContext(1, frames, rate);
  const src = octx.createBufferSource();
  src.buffer = buf;
  src.connect(octx.destination);
  src.start();
  const out = await octx.startRendering();
  return out.getChannelData(0).slice();
}

