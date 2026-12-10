import { studioProviders } from '@pireel/studio-engine/providers';
import { detectScenes } from '@pireel/studio-engine/video-edit/scene-detection';
import { editorSignal } from './editor-lifetime';

type Measure = NonNullable<ReturnType<typeof studioProviders>['measure']>;

async function asked<T>(file: File, ask: (measure: Measure, sig: string, signal?: AbortSignal) => Promise<T | null>): Promise<T | null> {
  const measure = studioProviders().measure;
  const signal = editorSignal();
  const { durableFileSig } = await import('./media');
  const sig = await durableFileSig(file).catch(() => null);
  if (!sig?.startsWith('pireel2:')) return null;
  return ask(measure, sig, signal).catch((error: unknown) => {
    if (signal?.aborted) throw error;
    console.warn('[studio/measure] the host could not measure the file, measuring it here', error);
    return null;
  });
}

export async function sceneCutTimes(file: File, options: { sampleFps?: number } = {}): Promise<number[]> {
  const hosted = await asked(file, (measure, sig, signal) => measure.cuts(sig, signal));
  if (hosted) return hosted;
  return (await detectScenes(file, options).catch(() => [])).map((cut) => cut.timestamp);
}

export function hostFootageShots(file: File, asset: { id: string; kind: 'video' | 'image'; durationSec: number }, perVideo: number) {
  return asked(file, (measure, sig, signal) => measure.footage(sig, asset, perVideo, signal));
}

export function hostSpeechAudio(file: File, range?: { start: number; end: number }) {
  return asked(file, (measure, sig, signal) => measure.speech(sig, range, signal));
}
