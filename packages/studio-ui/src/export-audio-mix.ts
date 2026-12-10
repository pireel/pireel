import { AudioSample, AudioSampleSink } from 'mediabunny';
import type { InputAudioTrack } from 'mediabunny';
import { mixPcm, MIX_CH, MIX_RATE, type MixPcmArgs, type PcmPiece, type PcmSource } from './audio-mix-core';
import { defaultTimeStretch } from './time-stretch';

export * from './audio-mix-core';

export function trackPcm(track: InputAudioTrack): PcmSource {
  return (from, to) => (async function* (): AsyncGenerator<PcmPiece> {
    for await (const sample of new AudioSampleSink(track).samples(from, to)) {
      let piece: PcmPiece;
      try {
        const data = new Float32Array(sample.numberOfFrames * sample.numberOfChannels);
        sample.copyTo(data, { planeIndex: 0, format: 'f32' });
        piece = { data, timestamp: sample.timestamp, sampleRate: sample.sampleRate, numberOfChannels: sample.numberOfChannels, numberOfFrames: sample.numberOfFrames };
      } finally {
        sample.close();
      }
      yield piece;
    }
  })();
}

export async function mixAudioTrack(args: Omit<MixPcmArgs, 'sources' | 'push' | 'stretch'> & {
  audioTracks: Map<string, InputAudioTrack>;
  push: (sample: AudioSample) => Promise<void>;
  stretch?: MixPcmArgs['stretch'];
}): Promise<void> {
  const { audioTracks, push, stretch, ...rest } = args;
  await mixPcm({
    ...rest,
    sources: new Map([...audioTracks].map(([key, track]) => [key, trackPcm(track)])),
    stretch: stretch ?? defaultTimeStretch,
    push: (data, timestamp) => push(new AudioSample({ data, format: 'f32', numberOfChannels: MIX_CH, sampleRate: MIX_RATE, timestamp })),
  });
}
