import { afterEach, describe, expect, it } from 'vitest';
import { setStudioProviders, unavailableProviders } from '@pireel/studio-engine/providers';
import { openEditorLifetime } from './editor-lifetime';
import { hostSound } from './host-sound';

describe("a file's sound measured by the host", () => {
  afterEach(() => setStudioProviders(unavailableProviders()));
  const named = (fill: number) => new File([new Uint8Array(800).fill(fill)], 'talk.mp4');

  it('takes what the host measured', async () => {
    setStudioProviders({ ...unavailableProviders(), soundScan: async () => ({ durationSec: 6, peaks: new Float32Array(600).fill(0.5), level: -9, loudness: -10 }) });
    expect((await hostSound(named(1), 'light'))?.durationSec).toBe(6);
  });

  it('leaves the file to the page when the host answers with nothing in it, and asks the host again next time', async () => {
    let asked = 0;
    setStudioProviders({ ...unavailableProviders(), soundScan: async () => { asked += 1; return { durationSec: 1 / 48000, peaks: new Float32Array(200), level: -9, loudness: -10 }; } });
    expect(await hostSound(named(2), 'light')).toBeNull();
    setStudioProviders({ ...unavailableProviders(), soundScan: async () => { asked += 1; return { durationSec: 6, peaks: new Float32Array(0) }; } });
    expect(await hostSound(named(2), 'light')).toBeNull();
    setStudioProviders({ ...unavailableProviders(), soundScan: async () => { asked += 1; throw new Error('ended'); } });
    expect(await hostSound(named(2), 'light')).toBeNull();
    expect(asked).toBe(3);
  });
});

describe("a sound scan the editor no longer waits for", () => {
  afterEach(() => setStudioProviders(unavailableProviders()));

  it('is let go when the editor moves on, and the next editor asks the host afresh', async () => {
    const answers: ((error: unknown) => void)[] = [];
    let asked = 0;
    setStudioProviders({
      ...unavailableProviders(),
      soundScan: async (_sig, _want, signal) => {
        asked += 1;
        if (asked > 1) return { durationSec: 4, peaks: new Float32Array(400).fill(0.2), level: -12, loudness: -14 };
        return new Promise((_resolve, reject) => { signal?.addEventListener('abort', () => answers.push(() => reject(signal.reason)), { once: true }); });
      },
    });
    const file = new File([new Uint8Array(600).fill(9)], 'talk.mp4');
    const close = openEditorLifetime();
    const first = hostSound(file, 'light');
    await new Promise((resolve) => setTimeout(resolve, 10));
    close();
    const reopened = openEditorLifetime();
    expect((await hostSound(file, 'light'))?.durationSec).toBe(4);
    answers.forEach((answer) => answer(undefined));
    await expect(first).rejects.toThrow(/abort/i);
    expect(asked).toBe(2);
    reopened();
  });
});
