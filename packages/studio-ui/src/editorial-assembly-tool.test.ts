import { describe, expect, it } from 'vitest';
import { healAssetId } from './editorial-assembly-tool';

describe('healAssetId', () => {
  it('heals a garbled asset id to its one near-miss, and leaves unknown or ambiguous ids alone', () => {
    const street = 'local_0123456789ab-street';
    expect(healAssetId('local_0123456789ab-strXXt', new Set([street]))).toBe(street);
    expect(healAssetId(street, new Set([street]))).toBe(street);
    expect(healAssetId('local_99999999-x', new Set([street]))).toBeNull();
    expect(healAssetId('local_0123456789ab-zz', new Set([street, 'local_0123456789ab-beach']))).toBeNull();
  });
});
