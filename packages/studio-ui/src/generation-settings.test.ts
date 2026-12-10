import { describe, expect, it } from 'vitest';
import { generationRequest, withKnownModel } from '@pireel/studio-ui/generation-settings';

const models = [{ id: 'seedream', name: 'Seedream' }, { id: 'gpt-image', name: 'GPT Image' }];

describe('generationRequest', () => {
  it('maps image settings to the create call the quote also prices', () => {
    expect(generationRequest('image', { ratio: '1:1', count: 2, quality: 'high' }, models)).toEqual({ toolId: 'image-gen', modelId: 'gpt-image', params: { n: 2, size: '1024x1024', quality: 'high' } });
    expect(generationRequest('image', { modelId: 'gpt-image', ratio: '16:9' }, models).params.size).toBe('2560x1440');
  });
  it('preserves the selected 4K size in the quoted generation request', () => {
    expect(generationRequest('image', { imageSize: '3840x2160', quality: 'high' }, models).params).toEqual({ n: 1, size: '3840x2160', quality: 'high' });
  });
  it('sends the new GPT Image sizes as chosen', () => {
    for (const size of ['2048x2048', '2560x1088', '1024x1280', '2160x2880']) expect(generationRequest('image', { imageSize: size }, models).params.size).toBe(size);
  });
  it('asks for a transparent background only of a model that makes one', () => {
    expect(generationRequest('image', { modelId: 'gpt-image', imageSize: '1024x1024', transparent: true }, models).params).toEqual({ n: 1, size: '1024x1024', quality: 'medium', background: 'transparent' });
    expect(generationRequest('image', { modelId: 'gpt-image', imageSize: '1024x1024', transparent: false }, models).params).not.toHaveProperty('background');
    expect(generationRequest('image', { modelId: 'seedream', ratio: '1:1', transparent: true }, models).params).not.toHaveProperty('background');
  });
  it('asks for an animated GIF only of a model that makes one, in a frame size, with no background', () => {
    const gifModels = [...models, { id: 'gpt-image-2-6', name: 'GPT Image 2.6' }];
    expect(generationRequest('image', { modelId: 'gpt-image-2-6', imageSize: '1440x2560', quality: 'xhigh', gif: true, gifFrames: 24, gifFrameMs: 400, transparent: true }, gifModels).params).toEqual({ n: 1, size: '544x960', quality: 'high', output_format: 'gif', frame_count: 24, frame_duration_ms: 400 });
    expect(generationRequest('image', { modelId: 'gpt-image-2-6', ratio: '16:9', gif: true }, gifModels).params).toEqual({ n: 1, size: '960x544', quality: 'medium', output_format: 'gif', frame_count: 8, frame_duration_ms: 200 });
    expect(generationRequest('image', { modelId: 'gpt-image-2-6', imageSize: '1440x2560', gif: false, gifFrames: 24 }, gifModels).params).toEqual({ n: 1, size: '1440x2560', quality: 'medium' });
    const switched = generationRequest('image', { modelId: 'gpt-image', imageSize: '544x960', gif: true, gifFrames: 24, gifFrameMs: 400 }, gifModels).params;
    expect(switched).toEqual({ n: 1, size: '1440x2560', quality: 'medium' });
  });
  it('maps video and audio settings', () => {
    expect(generationRequest('video', { durationSec: 10, resolution: '1080p', ratio: '16:9' }, [{ id: 'kling', name: 'Kling' }])).toEqual({ toolId: 'video-gen', modelId: 'kling', params: { duration_sec: '10', count: 1, resolution: '1080p', aspect_ratio: '16:9', generate_audio: false } });
    expect(generationRequest('speech', { durationSec: 3 }, []).toolId).toBe('speech-gen-unquoted');
    expect(generationRequest('music', { durationSec: 90 }, []).toolId).toBe('music-gen');
  });
  it('drops a remembered model of another kind', () => {
    expect(withKnownModel({ modelId: 'kling' }, models).modelId).toBeUndefined();
    expect(withKnownModel({ modelId: 'gpt-image' }, models).modelId).toBe('gpt-image');
  });
});
