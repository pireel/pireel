import { describe, expect, it } from 'vitest';
import { chatModeOf, generationCall, generationTemplatePrompts, GENERATION_INTENTS } from '@pireel/studio-ui/chat-generation-intent';

describe('chat generation call', () => {
  it('sends the creator\'s text exactly as typed with the panel\'s settings, and no model for a picture', () => {
    const prompt = '一只红色的狐狸，\n在雪地里  奔跑';
    expect(generationCall('image', prompt, { modelId: 'gpt-image', ratio: '9:16', imageSize: '1440x2560', quality: 'high', count: 2 }, { images: ['i1'] })).toEqual({
      intent: 'image', tool: 'generate_image', shown: prompt, count: 2,
      args: { prompt, size: '1440x2560', quality: 'high', referenceImages: ['i1'] },
    });
    expect(generationCall('image', 'x', { ratio: '1:1', count: 9 }).count).toBe(4);
    expect(generationCall('image', 'x', { ratio: '1:1' }).args).toEqual({ prompt: 'x', size: '1:1' });
  });

  it('asks for a transparent background or a looping GIF only on a model that makes one', () => {
    expect(generationCall('image', 'x', { modelId: 'gpt-image', transparent: true }).args).toEqual({ prompt: 'x', transparentBackground: true });
    expect(generationCall('image', 'x', { modelId: 'nano-banana', transparent: true }).args).toEqual({ prompt: 'x' });
    expect(generationCall('image', 'x', { modelId: 'gpt-image-2-6', gif: true, gifFrames: 12, gifFrameMs: 100, transparent: true }).args).toEqual({ prompt: 'x', animation: { frames: 16, frameMs: 100 } });
    expect(generationCall('image', 'x', { modelId: 'gpt-image', gif: true }).args).toEqual({ prompt: 'x' });
  });

  it('sends a video\'s shape, length, sound and its frames, references or the video to change or extend after its end', () => {
    expect(generationCall('video', 'Waves', { ratio: '16:9', resolution: '1080p', durationSec: 10, generateAudio: true }, { firstFrame: 'a1', lastFrame: 'a2', images: ['ignored'] }).args).toEqual({ prompt: 'Waves', aspectRatio: '16:9', resolution: '1080p', durationSec: 10, sound: true, firstFrame: { assetId: 'a1' }, lastFrame: { assetId: 'a2' } });
    expect(generationCall('video', 'Waves', {}, { images: ['i1'], videos: ['v1'], audios: ['s1'] }).args).toEqual({ prompt: 'Waves', referenceImages: ['i1'], referenceVideos: ['v1'], referenceAudios: ['s1'] });
    expect(generationCall('video', 'Night', { durationSec: 6 }, { sourceVideo: 'vid-1', videoTask: 'extend', images: ['i1'] }).args).toEqual({ prompt: 'Night', durationSec: 6, video: { assetId: 'vid-1' }, task: 'extend', extend: 'after' });
    expect(generationCall('video', 'Night', {}, { sourceVideo: 'vid-1', videoTask: 'edit' }).args).toEqual({ prompt: 'Night', video: { assetId: 'vid-1' }, task: 'edit' });
    expect(generationCall('video', 'Night', {}, { sourceVideo: 'vid-1' }).args).toEqual({ prompt: 'Night' });
  });

  it('speaks the text with its voice and named model, and makes music of its length', () => {
    expect(generationCall('speech', 'Hello there', { modelId: 'speech-2.6-turbo', voiceId: 'v_1', durationSec: 60 })).toEqual({ intent: 'speech', tool: 'generate_speech', shown: 'Hello there', count: 1, args: { text: 'Hello there', modelId: 'speech-2.6-turbo', voiceId: 'v_1' } });
    expect(generationCall('music', 'Calm piano', { durationSec: 60, voiceId: 'v_1', modelId: 'music' }).args).toEqual({ prompt: 'Calm piano', kind: 'music', durationSec: 60 });
  });

  it('offers a few localized template prompts per intent, built-in ideas for music and none for speech', () => {
    expect(GENERATION_INTENTS.map((intent) => intent.id)).toEqual(['image', 'video', 'speech', 'music']);
    const image = generationTemplatePrompts('image', 'zh-CN', 3);
    expect(image).toHaveLength(3);
    expect(image.every((template) => template.prompt.length > 0 && template.title.length > 0)).toBe(true);
    expect(generationTemplatePrompts('video', 'en').length).toBeGreaterThan(0);
    expect(generationTemplatePrompts('music', 'en')).toHaveLength(3);
    expect(generationTemplatePrompts('speech', 'en')).toHaveLength(0);
  });
});

it('reads a mode it no longer offers as the agent', () => {
  expect(chatModeOf('element')).toBe('chat');
  expect(chatModeOf(undefined)).toBe('chat');
  expect(chatModeOf('video')).toBe('video');
  expect(chatModeOf('music')).toBe('music');
  expect(chatModeOf('audio')).toBe('speech');
});
