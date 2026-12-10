import { afterEach, describe, expect, it } from 'vitest';
import { setStudioProviders, unavailableProviders, type HostVideo } from '@pireel/studio-engine/providers';
import { mediaAccept, mediaKindOfName } from './media-formats';

const withHost = () => setStudioProviders({ ...unavailableProviders(), hostVideo: { open: async (): Promise<HostVideo | null> => null } });

describe('media formats', () => {
  afterEach(() => setStudioProviders(unavailableProviders()));

  it('knows the formats only a host reads only when there is one', () => {
    setStudioProviders(unavailableProviders());
    expect(mediaKindOfName('clip.MOV')).toBe('video');
    expect(mediaKindOfName('camera.mxf')).toBeNull();
    expect(mediaAccept('video')).not.toContain('.mxf');
    withHost();
    expect(mediaKindOfName('camera.mxf')).toBe('video');
    expect(mediaKindOfName('show.M2TS')).toBe('video');
    expect(mediaKindOfName('mix.aiff')).toBe('audio');
    expect(mediaKindOfName('old.wmv')).toBeNull();
    expect(mediaKindOfName('notes.txt')).toBeNull();
    expect(mediaAccept('video', 'audio').split(',')).toEqual(expect.arrayContaining(['video/*', 'audio/*', '.mxf', '.mkv', '.aif']));
  });
});

describe('photos a host turns into JPEGs', () => {
  afterEach(() => setStudioProviders(unavailableProviders()));

  it('takes HEIC, which the host makes JPEGs of', async () => {
    const { needsStill } = await import('./media-formats');
    setStudioProviders(unavailableProviders());
    expect(mediaKindOfName('IMG_0001.HEIC')).toBe('image');
    expect(mediaAccept('image').split(',')).toEqual(expect.arrayContaining(['.heic', '.heif']));
    expect(needsStill({ name: 'IMG_0001.HEIC', type: '' })).toBe(true);
    expect(needsStill({ name: 'photo', type: 'image/heif' })).toBe(true);
    expect(needsStill({ name: 'photo.jpg', type: 'image/jpeg' })).toBe(false);
  });
});
