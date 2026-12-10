import { afterEach, describe, expect, it, vi } from 'vitest';
import { setStudioProviders, studioProviders } from '@pireel/studio-engine/providers';
import { sourceFullRange } from './source-range';

const previous = studioProviders();
afterEach(() => setStudioProviders(previous));

describe('a source\'s range flag', () => {
  it('comes from the app\'s probe of the file, once per file', async () => {
    const hostProbe = vi.fn(async (sig: string) => ({ durationSec: 1, width: 2, height: 2, hasVideo: true, hasAudio: false, ...(sig.includes('full') ? { fullRange: true } : {}) }));
    setStudioProviders({ ...previous, hostProbe });
    const full = new File(['a'], 'full.mp4');
    const video = new File(['b'], 'video.mp4');
    const media = await import('./media');
    media.rememberDurableFileSig(full, 'sig-full');
    media.rememberDurableFileSig(video, 'sig-video');
    vi.spyOn(media, 'durableFileSig').mockImplementation(async (file: File) => (file === full ? 'sig-full' : 'sig-video'));
    expect(await sourceFullRange(full)).toBe(true);
    expect(await sourceFullRange(full)).toBe(true);
    expect(await sourceFullRange(video)).toBe(false);
    expect(hostProbe).toHaveBeenCalledTimes(2);
  });

  it('reads as video range when nothing can say', async () => {
    setStudioProviders({ ...previous, hostProbe: async () => null });
    expect(await sourceFullRange(new File(['not a video'], 'x.mp4'))).toBe(false);
  });
});
