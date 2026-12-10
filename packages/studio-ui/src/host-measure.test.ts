import { afterEach, describe, expect, it } from 'vitest';
import { setStudioProviders, unavailableProviders } from '@pireel/studio-engine/providers';
import { editorSignal, openEditorLifetime } from './editor-lifetime';
import { hostFootageShots, hostSpeechAudio, sceneCutTimes } from './host-measure';

describe("the measuring service's calls answered by the host", () => {
  afterEach(() => setStudioProviders(unavailableProviders()));
  const file = new File([new Uint8Array(800).fill(5)], 'interview.mp4');

  it('asks the host for a file on this computer by its content identity', async () => {
    const asked: string[] = [];
    setStudioProviders({
      ...unavailableProviders(),
      measure: {
        cuts: async (sig) => { asked.push(`cuts ${sig.slice(0, 8)}`); return [1.5, 4]; },
        footage: async (_sig, asset, perVideo) => { asked.push(`footage ${asset.id} ${perVideo}`); return [{ id: 'a-0', assetId: 'a', start: 0, end: 2, frames: [] }]; },
        speech: async (_sig, range) => { asked.push(`speech ${range?.start}`); return { bytes: new Uint8Array(3), offset: 2, mime: 'audio/mp4' }; },
      },
    });
    expect(await sceneCutTimes(file)).toEqual([1.5, 4]);
    expect(await hostFootageShots(file, { id: 'a', kind: 'video', durationSec: 9 }, 4)).toHaveLength(1);
    expect((await hostSpeechAudio(file, { start: 2, end: 5 }))?.offset).toBe(2);
    expect(asked).toEqual(['cuts pireel2:', 'footage a 4', 'speech 2']);
  });

  it('leaves the file to the page when the host has none of it', async () => {
    setStudioProviders({ ...unavailableProviders(), measure: { cuts: async () => null, footage: async () => null, speech: async () => { throw new Error('ended'); } } });
    expect(await hostFootageShots(file, { id: 'a', kind: 'video', durationSec: 9 }, 4)).toBeNull();
    expect(await hostSpeechAudio(file)).toBeNull();
  });
});
const untilLeft = (signal?: AbortSignal) => new Promise<never>((_resolve, reject) => { signal?.addEventListener('abort', () => reject(signal.reason), { once: true }); });

describe('a measure the editor no longer waits for', () => {
  afterEach(() => setStudioProviders(unavailableProviders()));
  const file = new File([new Uint8Array(700).fill(4)], 'talk.mp4');

  it("is asked under the open editor, let go when it moves on, and not measured in the page instead", async () => {
    const signals: (AbortSignal | undefined)[] = [];
    setStudioProviders({
      ...unavailableProviders(),
      measure: {
        cuts: (_sig, signal) => { signals.push(signal); return untilLeft(signal); },
        footage: (_sig, _asset, _perVideo, signal) => { signals.push(signal); return untilLeft(signal); },
        speech: (_sig, _range, signal) => { signals.push(signal); return untilLeft(signal); },
      },
    });
    const close = openEditorLifetime();
    const editor = editorSignal();
    const asked = [sceneCutTimes(file), hostFootageShots(file, { id: 'a', kind: 'video', durationSec: 9 }, 2), hostSpeechAudio(file)];
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(signals).toEqual([editor, editor, editor]);
    close();
    for (const ask of asked) await expect(ask).rejects.toThrow(/abort/i);
    expect(editorSignal()).toBeUndefined();
  });
});
