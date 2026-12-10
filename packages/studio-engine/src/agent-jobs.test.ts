import { describe, expect, it } from 'vitest';
import { deriveJobKey, jobIds, jobWaitMs } from './agent-jobs';

describe('deriveJobKey', () => {
  it('names the same call the same way whatever the key order, ignoring where it lands', async () => {
    const a = await deriveJobKey('generate_video', { prompt: 'fox', durationSec: 5, referenceImages: ['a', 'b'] });
    const b = await deriveJobKey('generate_video', { referenceImages: ['a', 'b'], durationSec: 5, prompt: 'fox', place: { startFrame: 30 } });
    expect(a).toBe(b);
    expect(a).toMatch(/^args:[a-f0-9]{64}$/);
    expect(await deriveJobKey('generate_video', { prompt: 'fox', durationSec: 6 })).not.toBe(a);
    expect(await deriveJobKey('generate_image', { prompt: 'fox', durationSec: 5, referenceImages: ['a', 'b'] })).not.toBe(a);
  });

  it('uses an explicit key as given', async () => {
    expect(await deriveJobKey('generate_video', { prompt: 'fox', idempotencyKey: ' take-2 ' })).toBe('key:take-2');
  });
});

describe('wait bounds', () => {
  it('waits 45 s by default and never past 50 s', () => {
    expect(jobWaitMs(undefined)).toBe(45_000);
    expect(jobWaitMs(0)).toBe(0);
    expect(jobWaitMs(600)).toBe(50_000);
    expect(jobIds(['a', 'short', 'job-0001', 'job-0001', 7])).toEqual(['job-0001']);
  });
});
