import { afterEach, describe, expect, it, vi } from 'vitest';
import { setStudioProviders, unavailableProviders } from '@pireel/studio-engine/providers';
import { videoSoundPeaks, videoSoundSummary } from './audio-decode';

afterEach(() => {
  setStudioProviders(unavailableProviders());
});

describe('videoSoundSummary', () => {
  it('reuses cached host soundScan for peaks and level without reading full file bytes', async () => {
    const peaks = new Float32Array(200).fill(0.4);
    const soundScan = vi.fn(async () => ({ durationSec: 2640, peaks, level: -14.2, loudness: -14.0 }));
    setStudioProviders({ ...unavailableProviders(), soundScan });

    const file = new File([new Uint8Array(400 * 1024)], 'long-video.mov', { type: 'video/quicktime' });
    const arrayBufferSpy = vi.spyOn(file, 'arrayBuffer');

    const first = await videoSoundSummary(file);
    const second = await videoSoundPeaks(file);

    expect(first).toEqual({ peaks, level: -14.2, durationSec: 2640 });
    expect(second).toEqual({ peaks, durationSec: 2640 });
    expect(soundScan).toHaveBeenCalledTimes(1);
    expect(arrayBufferSpy).not.toHaveBeenCalled();
  });
});
