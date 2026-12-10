import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('editor product commands', () => {
  it('are kept by production builds', () => {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { sideEffects: string[] };
    expect(pkg.sideEffects).toEqual(expect.arrayContaining(['**/editor-product-commands.ts', '**/editor-product-commands.js']));
  });
});
