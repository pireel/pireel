import { afterEach, describe, expect, it } from 'vitest';
import { setStudioProviders, unavailableProviders } from '@pireel/studio-engine/providers';
import { soundScanner } from './sound-scan';

const tone = (seconds: number, rate: number, amplitude: number) => Float32Array.from({ length: seconds * rate }, (_, i) => amplitude * Math.sin((2 * Math.PI * 440 * i) / rate));

describe('a track measured in one read', () => {
  it('gives the waveform, level, loudness and speech the page would, from pieces of any size', async () => {
    const rate = 48_000;
    const left = tone(1, rate, 0.5);
    const scanner = await soundScanner({ sampleRate: rate, channels: 2, frames: left.length }, ['peaks', 'level', 'loudness', 'speech']);
    for (let at = 0; at < left.length; at += 1234) scanner.push([left.subarray(at, at + 1234), left.subarray(at, at + 1234)]);
    const scan = scanner.finish();
    expect(scan.durationSec).toBe(1);
    expect(scan.peaks!.length).toBe(200);
    expect(Math.max(...scan.peaks!)).toBeCloseTo(0.5, 2);
    expect(scan.level).toBeCloseTo(20 * Math.log10(0.5 / Math.SQRT2), 0);
    expect(scan.loudness).toBeLessThan(0);
    expect(scan.speech!.frames).toHaveLength(100);
    expect(scanner.finish()).toBe(scan);
  });

  it('reads only what was asked for', async () => {
    const scanner = await soundScanner({ sampleRate: 8000, channels: 1, frames: 8000 }, ['level']);
    scanner.push([tone(1, 8000, 0.1)]);
    expect(Object.keys(scanner.finish()).sort()).toEqual(['durationSec', 'level']);
  });
});

describe("a file's sound measured by the host", () => {
  afterEach(() => setStudioProviders(unavailableProviders()));

  it('comes from the host for a file on this computer, waveform, level and loudness from one read', async () => {
    const { streamVideoLoudness, videoSoundLevelDb, videoSoundPeaks } = await import('./audio-decode');
    const asked: unknown[] = [];
    setStudioProviders({ ...unavailableProviders(), soundScan: async (sig, want) => { asked.push([sig.slice(0, 8), [...want]]); return { durationSec: 2, peaks: Float32Array.of(0.1, 0.2), level: -20, loudness: -18 }; } });
    const file = new File([new Uint8Array(500).fill(3)], 'take.mp4');
    expect(await videoSoundLevelDb(file)).toBe(-20);
    expect(await streamVideoLoudness(file)).toBe(-18);
    expect(await videoSoundPeaks(file)).toEqual({ peaks: Float32Array.of(0.1, 0.2), durationSec: 2 });
    expect(asked).toEqual([['pireel2:', ['peaks', 'level', 'loudness']]]);
  });
});
