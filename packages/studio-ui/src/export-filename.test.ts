import { describe, expect, it } from 'vitest';
import { filenameFor } from './use-export';

describe('export file names', () => {
  it('name a picture by its resolution and the sound alone without one', () => {
    expect(filenameFor({ res: 1080, fps: 30, format: 'mp4' }, 'Launch')).toMatch(/^Launch-1080p-\d{6}\.mp4$/);
    expect(filenameFor({ res: 1080, fps: 30, format: 'wav' }, 'Launch')).toMatch(/^Launch-\d{6}\.wav$/);
    expect(filenameFor({ res: 720, fps: 30, format: 'mp3' })).not.toMatch(/720p/);
  });
});
