import { describe, expect, it, vi } from 'vitest';

vi.mock('./host-request', () => ({ editorRequest: vi.fn() }));

const { generationJobOf, generationRecord } = await import('./generation-details');

describe('how a generated file was made', () => {
  it('knows which files were generated, by the job in their id', () => {
    expect(generationJobOf('gen_cre_8f2k_0')).toBe('cre_8f2k');
    expect(generationJobOf('gen_a_b_c_12')).toBe('a_b_c');
    expect(generationJobOf('asset_video_x')).toBeNull();
    expect(generationJobOf(null)).toBeNull();
  });

  it('reads the prompt as the creator wrote it, the model and settings, and what it started from', () => {
    expect(generationRecord({ prompt: 'expanded by the service', params: { user_prompt: 'A slow push in', model_id: 'seedance', duration_sec: '5', aspect_ratio: '9:16', resolution: '720p', first_frame_image: 'https://f/a.jpg', last_frame_image: 'https://f/z.jpg' } })).toEqual({
      prompt: 'A slow push in', facts: ['seedance', '5s', '9:16', '720p'], first: 'https://f/a.jpg', last: 'https://f/z.jpg', references: { images: 0, videos: 0, audios: 0 },
    });
    expect(generationRecord({ prompt: 'A cup', params: { model_id: 'gpt-image', size: '1024x1024', quality: 'high', reference_images: ['a', 'b'] } })).toEqual({
      prompt: 'A cup', facts: ['gpt-image', '1024x1024', 'high'], references: { images: 2, videos: 0, audios: 0 },
    });
  });

  it('remembers a picture was made on a transparent background', () => {
    expect(generationRecord({ prompt: 'A sticker', params: { model_id: 'gpt-image', size: '1024x1024', quality: 'high', background: 'transparent' } })).toEqual({
      prompt: 'A sticker', facts: ['gpt-image', '1024x1024', 'high'], transparent: true, references: { images: 0, videos: 0, audios: 0 },
    });
    expect(generationRecord({ prompt: 'A cup', params: { model_id: 'gpt-image', background: 'opaque' } })).not.toHaveProperty('transparent');
  });

  it('remembers a picture was made as an animated GIF, and how many frames it has', () => {
    expect(generationRecord({ prompt: 'A waving cat', params: { model_id: 'gpt-image-2-6', size: '512x512', quality: 'medium', output_format: 'gif', frame_count: 16, frame_duration_ms: 200, background: 'transparent' } })).toEqual({
      prompt: 'A waving cat', facts: ['gpt-image-2-6', '512x512', 'medium'], gif: { frames: 16 }, references: { images: 0, videos: 0, audios: 0 },
    });
    expect(generationRecord({ prompt: 'A waving cat', params: { output_format: 'gif' } })).toMatchObject({ gif: { frames: null } });
    expect(generationRecord({ prompt: 'A cup', params: { model_id: 'gpt-image', frame_count: 16 } })).not.toHaveProperty('gif');
  });

  it('shows nothing for a file with no record of how it was made', () => {
    expect(generationRecord(null)).toBeNull();
    expect(generationRecord({ params: {} })).toBeNull();
  });
});
