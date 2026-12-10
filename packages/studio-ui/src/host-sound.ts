import { studioProviders, type HostSound } from '@pireel/studio-engine/providers';
import { editorSignal } from './editor-lifetime';
import type { SoundMeasure, SoundScan } from './sound-scan';

const LIGHT: SoundMeasure[] = ['peaks', 'level', 'loudness'];
const kept = new Map<string, Promise<SoundScan | null>>();

const hasSound = (scan: SoundScan): boolean => scan.durationSec >= 0.001 && (!scan.peaks || scan.peaks.length > 0);

export async function hostSound(file: Blob, measure: 'light' | 'speech'): Promise<SoundScan | null> {
  const host = studioProviders().soundScan;
  if (!host || !(file instanceof File)) return null;
  const signal = editorSignal();
  const { durableFileSig } = await import('./media');
  const sig = await durableFileSig(file).catch(() => null);
  if (!sig?.startsWith('pireel2:')) return null;
  const key = `${sig}|${measure}`;
  let pending = kept.get(key);
  if (!pending) {
    const asked = host(sig, measure === 'light' ? LIGHT : ['speech'], signal).then((scan) => (scan && hasSound(scan) ? scan : null)).catch((error: unknown) => {
      if (signal?.aborted) throw error;
      console.warn('[studio/sound] the host could not measure the sound, measuring it here', error);
      return null;
    });
    const forget = () => { if (kept.get(key) === asked) kept.delete(key); };
    signal?.addEventListener('abort', forget, { once: true });
    kept.set(key, asked);
    void asked.then((scan) => { if (!scan) forget(); }, forget).finally(() => signal?.removeEventListener('abort', forget));
    pending = asked;
  }
  return pending;
}

export async function openHostSound(file: Blob): Promise<{ sound: HostSound | null } | null> {
  const host = studioProviders().hostSound;
  if (!host || !(file instanceof File)) return null;
  return host.open(file).catch(() => null);
}
