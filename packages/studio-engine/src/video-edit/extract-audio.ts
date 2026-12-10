import type { BufferTarget as BufferTargetType } from 'mediabunny';
import { studioProviders } from '../providers';
import { readHostSound } from './host-sound-read';

export async function extractAudio(file: File, range?: { start: number; end: number }): Promise<Blob> {
  let failure: unknown;
  try {
    return await extractHere(file, range);
  } catch (error) {
    failure = error;
  }
  const hosted = await extractThroughHost(file, range).catch((error: unknown) => {
    console.warn('[extract-audio] the host could not read the sound', error);
    return null;
  });
  if (hosted) return hosted;
  throw failure;
}

async function extractHere(file: File, range?: { start: number; end: number }): Promise<Blob> {
  const { ALL_FORMATS, BlobSource, BufferTarget, Conversion, Input, Mp4OutputFormat, Output, QUALITY_MEDIUM } =
    await import('mediabunny');
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    const audioTrack = await input.getPrimaryAudioTrack();
    if (!audioTrack) throw new Error('The video has no audio track — cannot extract audio');

    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
    const first = range ? Math.max(0, await input.getFirstTimestamp()) : 0;
    const conversion = await Conversion.init({
      input,
      output,
      ...(range ? { trim: { start: first + range.start, end: first + range.end } } : {}),
      video: { discard: true },
      audio: { codec: 'aac', bitrate: QUALITY_MEDIUM },
    });
    await conversion.execute();
    const buf = (output.target as BufferTargetType).buffer!;
    return new Blob([buf], { type: 'audio/mp4' });
  } finally {
    await input.dispose();
  }
}

async function extractThroughHost(file: File, range?: { start: number; end: number }): Promise<Blob | null> {
  const host = studioProviders().hostSound;
  const opened = host ? await host.open(file) : null;
  const sound = opened?.sound;
  if (!sound) return null;
  try {
    const { AudioSample, AudioSampleSource, BufferTarget, Mp4OutputFormat, Output, QUALITY_MEDIUM, canEncodeAudio } = await import('mediabunny');
    const { sampleRate, channels } = sound;
    if (!(await canEncodeAudio('aac', { numberOfChannels: channels, sampleRate, bitrate: QUALITY_MEDIUM }))) return null;
    const output = new Output({ format: new Mp4OutputFormat(), target: new BufferTarget() });
    const source = new AudioSampleSource({ codec: 'aac', bitrate: QUALITY_MEDIUM });
    output.addAudioTrack(source);
    await output.start();
    let first: number | null = range ? 0 : null;
    const any = await readHostSound(sound, async ({ data, index, frames }) => {
      first ??= index;
      const sample = new AudioSample({ data: data.slice(0, frames * channels), format: 'f32', numberOfChannels: channels, sampleRate, timestamp: (index - first) / sampleRate });
      try {
        await source.add(sample);
      } finally {
        sample.close();
      }
    }, range);
    if (!any) {
      await output.cancel();
      return null;
    }
    source.close();
    await output.finalize();
    return new Blob([(output.target as BufferTargetType).buffer!], { type: 'audio/mp4' });
  } finally {
    sound.close();
  }
}
