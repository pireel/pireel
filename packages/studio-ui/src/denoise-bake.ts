
import { monoResampler, readVideoSound } from './audio-decode';
import { cleanVoicePass, type WavWrite } from './clean-voice';
import { DENOISE_RATE, WAV_HEADER_BYTES, pcm16, readWavMono, wavMonoHeader, wavMonoSamples } from './denoise';
import { loadLocalVideo, saveLocalStream } from './local-media';
import { isContentSig } from './media';
import { studioProviders } from '@pireel/studio-engine/providers';

const keyFor = (prefix: string, sig: string) => prefix + (isContentSig(sig) ? sig : sig.replace(/:/g, '~'));
export const cleanedVoiceWetKey = (sig: string) => keyFor('dnwet:dfn3:', sig);
export const cleanedVoiceMixKey = (sig: string, strength: number) => keyFor(`dnmix:dfn3:${strength}:`, sig);

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((onResolve, onReject) => { resolve = onResolve; reject = onReject; });
  promise.catch(() => {});
  return { promise, resolve, reject };
}

export async function writeWavMono(
  key: string,
  total: number,
  name: string,
  produce: (write: WavWrite) => Promise<void>,
  sampleRate: number = DENOISE_RATE,
): Promise<File> {
  let controller!: ReadableStreamDefaultController<Uint8Array<ArrayBuffer>>;
  let wake: (() => void) | null = null;
  let dropped = false;
  const stream = new ReadableStream<Uint8Array<ArrayBuffer>>({
    start(opened) { controller = opened; },
    pull() { wake?.(); wake = null; },
    cancel() { dropped = true; wake?.(); wake = null; },
  }, { highWaterMark: 4 * 1024 * 1024, size: (chunk) => chunk.byteLength });
  const saved = saveLocalStream(stream, key, { name, type: 'audio/wav', expectedSize: WAV_HEADER_BYTES + total * 2 });
  saved.catch(() => {});
  const send = async (bytes: Uint8Array<ArrayBuffer>) => {
    if (dropped) throw new Error('the file could not be written');
    controller.enqueue(bytes);
    if ((controller.desiredSize ?? 1) <= 0) await new Promise<void>((resolve) => { wake = resolve; });
  };
  try {
    await send(wavMonoHeader(total, sampleRate));
    await produce((samples) => send(samples instanceof Float32Array ? pcm16(samples) : samples));
    controller.close();
    return await saved;
  } catch (error) {
    try { controller.error(error); } catch {}
    const diskError = await saved.then(() => null, (reason: unknown) => reason);
    throw dropped && diskError ? diskError : error;
  }
}

export interface CleanedVoiceOptions {
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
  enhancer?: typeof import('./dfn3-denoise').dfn3Enhancer;
}

export async function bakeCleanedVoice(source: File, sig: string, strength: number, options: CleanedVoiceOptions = {}): Promise<File | null> {
  const mixKey = cleanedVoiceMixKey(sig, strength);
  const kept = await loadLocalVideo(mixKey);
  if (kept && wavMonoSamples(kept)) { options.onProgress?.(1); return kept; }
  if (!options.enhancer && isContentSig(sig)) {
    const made = await studioProviders().cleanVoice({ sig, strength, wetKey: cleanedVoiceWetKey(sig), mixKey }, { onProgress: options.onProgress, signal: options.signal })
      .catch((error: unknown) => {
        console.warn('[studio/denoise] the host could not clean the voice, cleaning it here', error);
        return null;
      });
    options.signal?.throwIfAborted();
    if (made === 'no-sound') return null;
    const file = made === 'done' ? await loadLocalVideo(mixKey) : null;
    if (file && wavMonoSamples(file)) { options.onProgress?.(1); return file; }
  }
  const wetKept = await loadLocalVideo(cleanedVoiceWetKey(sig));
  options.signal?.throwIfAborted();

  const intake = deferred<(mono: Float32Array) => Promise<void>>();
  const trackOver = deferred<void>();
  let resampler: ReturnType<typeof monoResampler> | null = null;
  let mix: Promise<File> | null = null;

  const bake = (total: number, wet: File | null) => writeWavMono(mixKey, total, 'denoised.wav', async (writeMix) => {
    if (wet) {
      const pass = await cleanVoicePass(total, strength, { mix: writeMix, wet: null }, { wet: (at, count) => readWavMono(wet, at, count) }, options.onProgress);
      intake.resolve((mono) => pass.push(mono));
      await trackOver.promise;
      await pass.finish();
      return;
    }
    const wetWriter = deferred<WavWrite | null>();
    const wetOver = deferred<void>();
    void writeWavMono(cleanedVoiceWetKey(sig), total, 'wet.wav', (write) => { wetWriter.resolve(write); return wetOver.promise; })
      .catch(() => wetWriter.resolve(null));
    try {
      const enhancer = options.enhancer ?? (await import('./dfn3-denoise')).dfn3Enhancer;
      const pass = await cleanVoicePass(total, strength, { mix: writeMix, wet: await wetWriter.promise }, { enhancer }, options.onProgress);
      intake.resolve((mono) => pass.push(mono));
      await trackOver.promise;
      await pass.finish();
      wetOver.resolve();
    } catch (error) {
      wetOver.reject(error);
      throw error;
    }
  });

  try {
    const shape = await readVideoSound(source, (found) => {
      const total = Math.max(1, Math.round((found.frames / found.sampleRate) * DENOISE_RATE));
      const toMono = resampler = monoResampler(found.sampleRate, DENOISE_RATE);
      mix = bake(total, wetKept && wavMonoSamples(wetKept) === total ? wetKept : null);
      mix.catch((error: unknown) => intake.reject(error));
      return async (channels) => {
        options.signal?.throwIfAborted();
        await (await intake.promise)(toMono.push(channels));
      };
    });
    const writing = mix as Promise<File> | null;
    if (!writing) return null;
    if (!shape) throw new NoSound();
    const tail = (resampler as ReturnType<typeof monoResampler> | null)?.flush();
    if (tail?.length) await (await intake.promise)(tail);
    trackOver.resolve();
    const file = await writing;
    options.onProgress?.(1);
    return file;
  } catch (error) {
    trackOver.reject(error);
    await (mix as Promise<File> | null)?.catch(() => {});
    if (error instanceof NoSound) return null;
    throw error;
  }
}

class NoSound extends Error {}
