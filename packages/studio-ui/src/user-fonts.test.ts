import { afterEach, describe, expect, it, vi } from 'vitest';
import { setStudioProviders, studioProviders, type SavedFont, type StudioProviders } from '@pireel/studio-engine/providers';
import { registerUserFonts, userFontById } from '@pireel/studio-engine/font-library';

const TTF = new Uint8Array([0, 1, 0, 0, ...new Array(60).fill(0)]);
const saved = (id: string, label: string): SavedFont => ({ id, label, family: label, subfamily: 'Regular', format: 'ttf', scripts: ['latin'], weights: [400], italic: false, byteSize: TTF.byteLength, origin: 'computer', createdAt: 1 });

describe('the creator\'s fonts in the page', () => {
  const before = studioProviders();
  afterEach(() => {
    setStudioProviders(before);
    registerUserFonts([]);
  });

  it('turns an agent\'s computer font into one of the creator\'s fonts, once, and leaves other values alone', async () => {
    const upload = vi.fn(async (_file: { fileName: string; origin?: string }) => saved('abcdef0123456789abcdef01', 'Chalkduster'));
    const read = vi.fn(async () => ({ bytes: TTF, fileName: 'Chalkduster.ttf' }));
    setStudioProviders({
      ...before,
      fonts: { list: async () => [], upload, remove: async () => {} },
      computerFonts: { list: async () => [{ family: 'Chalkduster', style: 'Regular', weight: 400, italic: false, scripts: ['latin'], token: 't'.repeat(32) }], read },
    } as StudioProviders);
    const { adoptComputerFontsIn, computerFontHits } = await import('./user-fonts');
    const input = { font: 'local:Chalkduster', texts: [{ fontFamily: 'local:Chalkduster' }, { fontFamily: 'local:Nope' }], clip: 'local:asset_1', note: 'local: words' };
    const out = await adoptComputerFontsIn(input);
    expect(out).toEqual({ font: 'user:abcdef0123456789abcdef01', texts: [{ fontFamily: 'user:abcdef0123456789abcdef01' }, { fontFamily: 'local:Nope' }], clip: 'local:asset_1', note: 'local: words' });
    expect(read).toHaveBeenCalledTimes(1);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0]![0]).toMatchObject({ fileName: 'Chalkduster.ttf', origin: 'computer' });
    expect(userFontById('abcdef0123456789abcdef01')?.label).toBe('Chalkduster');
    expect(await computerFontHits()).toEqual([{ id: 'local:Chalkduster', family: 'Chalkduster', label: 'Chalkduster', source: 'computer', scripts: ['latin'], weights: [400] }]);
  });

  it('keeps the computer font when it cannot join the creator\'s fonts', async () => {
    setStudioProviders({
      ...before,
      fonts: { list: async () => [], upload: async () => { throw new Error('signed_out'); }, remove: async () => {} },
      computerFonts: { list: async () => [{ family: 'Papyrus', style: 'Regular', weight: 400, italic: false, scripts: ['latin'], token: 't'.repeat(32) }], read: async () => ({ bytes: TTF, fileName: 'Papyrus.ttf' }) },
    } as StudioProviders);
    const { adoptComputerFontsIn } = await import('./user-fonts');
    expect(await adoptComputerFontsIn({ font: 'local:Papyrus' })).toEqual({ font: 'local:Papyrus' });
  });
});
