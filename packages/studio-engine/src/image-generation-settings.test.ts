import { describe, expect, it } from 'vitest';
import { ANIMATION_ASPECTS, animationFrameCount, animationFrameMs, animationQuality, canvasImageSize, findEquivalentAspect, imageAnimationFor, imageGenerationParams, imageReferenceCap, imageSizeChoices, imageSizeGroupsFor, imageSupportsTransparency, isGptImageModel, normalizeImageSettings, pickImageModel, qualityConfigFor } from './image-generation-settings';

describe('shared image settings', () => {
  it('prefers enabled GPT over catalog order and preserves an explicit choice', () => {
    const models = [{ id: 'nano-banana' }, { id: 'gpt-image' }];
    expect(pickImageModel(models)).toBe('gpt-image');
    expect(pickImageModel(models, 'missing')).toBe('gpt-image');
    expect(pickImageModel(models, 'nano-banana')).toBe('nano-banana');
    expect(pickImageModel([{ id: 'seedream-4' }])).toBe('seedream-4');
    expect(pickImageModel([])).toBe('');
  });
  it('keeps resolution independent from quality and preserves 4K dimensions', () => {
    expect(imageGenerationParams({ modelId: 'gpt-image', size: '3840x2160', quality: 'medium' })).toEqual({ size: '3840x2160', quality: 'medium' });
    expect(imageGenerationParams({ modelId: 'gpt-image', size: '3:4' })).toEqual({ size: '768x1024', quality: 'medium' });
    expect(imageGenerationParams({ modelId: 'gpt-image-2', size: '9:16' })).toEqual({ size: '1440x2560', quality: 'medium' });
  });
  it('converts equivalent aspect and resets incompatible quality when changing models', () => {
    expect(normalizeImageSettings({ modelId: 'nano-banana', size: '3840x2160', quality: 'high' })).toEqual({ modelId: 'nano-banana', size: '16:9', quality: '1k' });
    expect(normalizeImageSettings({ modelId: 'gpt-image', size: '3:4', quality: '4k' })).toEqual({ modelId: 'gpt-image', size: '768x1024', quality: 'medium' });
    expect(imageGenerationParams({ modelId: 'nano-banana', size: '16:9', quality: '4k' })).toEqual({ size: '16:9', quality: '4k' });
  });
});

describe('a picture with no size asked', () => {
  it('takes the shape of the project canvas, from shapes every model and GPT Image accept', () => {
    expect(canvasImageSize(1920, 1080)).toBe('16:9');
    expect(canvasImageSize(1080, 1920)).toBe('9:16');
    expect(canvasImageSize(1080, 1080)).toBe('1:1');
    expect(canvasImageSize(1080, 1350)).toBe('3:4');
    expect(canvasImageSize(1440, 1080)).toBe('4:3');
    expect(canvasImageSize(Number.NaN, 1080)).toBeNull();
    expect([[1920, 1080], [1080, 1920], [1080, 1080], [1080, 1350], [1440, 1080]].map(([w, h]) => canvasImageSize(w!, h!, ANIMATION_ASPECTS))).toEqual(['16:9', '9:16', '1:1', '1:1', '1:1']);
    expect(imageGenerationParams({ modelId: 'gpt-image', size: canvasImageSize(1920, 1080)! }).size).toBe('2560x1440');
    expect(imageGenerationParams({ modelId: 'gpt-image', size: canvasImageSize(1080, 1350)! }).size).toBe('768x1024');
  });
});

describe('the GPT Image family', () => {
  it('shares sizes, qualities and reference limits across its versions', () => {
    for (const id of ['gpt-image', 'gpt-image-2', 'gpt-image-2-6']) {
      expect(isGptImageModel(id)).toBe(true);
      expect(imageSizeGroupsFor(id)).toBe(imageSizeGroupsFor('gpt-image'));
      expect(qualityConfigFor(id)?.default).toBe('medium');
      expect(imageReferenceCap(id)).toBe(16);
    }
    expect(isGptImageModel('nano-banana')).toBe(false);
    expect(isGptImageModel(undefined)).toBe(false);
    expect(imageSizeGroupsFor('nano-banana')).toBeNull();
  });

  it('offers every size the provider makes, in the tier it is charged at', () => {
    const groups = Object.fromEntries(imageSizeGroupsFor('gpt-image')!.map(group => [group.label, group.options.map(option => `${option.value} ${option.aspect}`)]));
    expect(groups).toEqual({
      '1K': ['1024x768 4:3', '768x1024 3:4', '1024x1024 1:1', '1024x1536 2:3', '1536x1024 3:2', '1024x1280 4:5'],
      '2K': ['2560x1440 16:9', '1440x2560 9:16', '2048x1152 16:9', '1152x2048 9:16', '2560x1088 21:9', '1088x2560 9:21'],
      '4K': ['3840x2160 16:9', '2160x3840 9:16', '2048x2048 1:1', '2880x2160 4:3', '2160x2880 3:4'],
    });
  });

  it('keeps the size each ratio already defaulted to and gives the new ratios theirs', () => {
    const valid = imageSizeChoices('gpt-image').map(choice => choice.value);
    expect(Object.fromEntries(['16:9', '9:16', '1:1', '4:3', '3:4', '2:3', '3:2', '4:5', '21:9', '9:21'].map(ratio => [ratio, findEquivalentAspect(ratio, valid)]))).toEqual({
      '16:9': '2560x1440', '9:16': '1440x2560', '1:1': '1024x1024', '4:3': '1024x768', '3:4': '768x1024', '2:3': '1024x1536', '3:2': '1536x1024', '4:5': '1024x1280', '21:9': '2560x1088', '9:21': '1088x2560',
    });
    for (const size of ['2048x2048', '2048x1152', '1152x2048', '2560x1088', '1088x2560', '2880x2160', '2160x2880', '1024x1280']) {
      expect(imageGenerationParams({ modelId: 'gpt-image', size }).size).toBe(size);
    }
  });

  it('carries a new size over to a model that takes ratios', () => {
    expect(normalizeImageSettings({ modelId: 'nano-banana', size: '2048x1152' }).size).toBe('16:9');
    expect(normalizeImageSettings({ modelId: 'nano-banana', size: '2560x1088' }).size).toBe('21:9');
    expect(normalizeImageSettings({ modelId: 'nano-banana', size: '2160x2880' }).size).toBe('3:4');
    expect(normalizeImageSettings({ modelId: 'gpt-image', size: '21:9' }).size).toBe('2560x1088');
  });
});

describe('a transparent background', () => {
  it('is offered by the GPT Image family only', () => {
    expect(imageSupportsTransparency('gpt-image')).toBe(true);
    expect(imageSupportsTransparency('gpt-image-2-6')).toBe(true);
    expect(imageSupportsTransparency('nano-banana')).toBe(false);
    expect(imageSupportsTransparency('seedream-4')).toBe(false);
  });

  it('is asked for only when wanted and the model makes it', () => {
    expect(imageGenerationParams({ modelId: 'gpt-image', size: '1024x1024', transparent: true })).toEqual({ size: '1024x1024', quality: 'medium', background: 'transparent' });
    expect(imageGenerationParams({ modelId: 'gpt-image', size: '1024x1024', transparent: false })).toEqual({ size: '1024x1024', quality: 'medium' });
    expect(imageGenerationParams({ modelId: 'gpt-image', size: '1024x1024' })).toEqual({ size: '1024x1024', quality: 'medium' });
    expect(imageGenerationParams({ modelId: 'nano-banana', size: '1:1', transparent: true })).toEqual({ size: '1:1', quality: '1k' });
  });

  it('is let go when switching to a model without it', () => {
    const gpt = normalizeImageSettings({ modelId: 'gpt-image', size: '1024x1024', transparent: true });
    expect(gpt.transparent).toBe(true);
    expect(normalizeImageSettings({ ...gpt, modelId: 'nano-banana' })).toEqual({ modelId: 'nano-banana', size: '1:1', quality: '1k' });
  });
});

describe('an animated GIF', () => {
  it('is made by GPT Image 2.6 only', () => {
    expect(imageAnimationFor('gpt-image-2-6')).toMatchObject({ format: 'gif', frames: [8, 16, 24, 32], defaultFrames: 8, frameMs: [100, 200, 400], defaultFrameMs: 200, qualities: ['low', 'medium', 'high'], defaultQuality: 'medium' });
    expect(imageAnimationFor('gpt-image-2-6')!.sizes.options.map(option => `${option.value} ${option.aspect}`)).toEqual(['512x512 1:1', '960x544 16:9', '544x960 9:16']);
    for (const id of ['gpt-image', 'gpt-image-2', 'nano-banana', 'seedream-4', undefined]) expect(imageAnimationFor(id)).toBeNull();
  });

  it('rounds a frame count up to the next one it makes, and a frame time into the range it takes', () => {
    expect([1, 8, 9, 16, 17, 24, 25, 32, 33, 64].map(animationFrameCount)).toEqual([8, 8, 16, 16, 24, 24, 32, 32, 32, 32]);
    expect(animationFrameCount(undefined)).toBe(8);
    expect(animationFrameCount('12')).toBe(16);
    expect([5, 20, 104, 105, 200, 2000, 5000].map(animationFrameMs)).toEqual([20, 20, 100, 110, 200, 2000, 2000]);
    expect(animationFrameMs(undefined)).toBe(200);
    expect(['low', 'medium', 'high', 'xhigh', 'max', '4k', undefined].map(animationQuality)).toEqual(['low', 'medium', 'high', 'high', 'high', 'medium', 'medium']);
  });

  it('asks for one frame size of the shape wanted, and never a transparent background', () => {
    const gif = (size: string | undefined, extra: Record<string, unknown> = {}) => imageGenerationParams({ modelId: 'gpt-image-2-6', size, animation: { frames: 12, frameMs: 150 }, ...extra });
    expect(gif('16:9')).toEqual({ size: '960x544', quality: 'medium', output_format: 'gif', frame_count: 16, frame_duration_ms: 150 });
    expect(gif('2560x1440').size).toBe('960x544');
    expect(gif('1440x2560').size).toBe('544x960');
    expect(gif('9:16').size).toBe('544x960');
    expect(gif('1024x1024').size).toBe('512x512');
    expect(gif('4:3').size).toBe('512x512');
    expect(gif(undefined).size).toBe('544x960');
    expect(gif('512x512', { quality: 'max', transparent: true })).toEqual({ size: '512x512', quality: 'high', output_format: 'gif', frame_count: 16, frame_duration_ms: 150 });
    expect(imageGenerationParams({ modelId: 'gpt-image-2-6', size: '1:1', animation: {} })).toEqual({ size: '512x512', quality: 'medium', output_format: 'gif', frame_count: 8, frame_duration_ms: 200 });
  });

  it('offers only the frame sizes and qualities a GIF takes', () => {
    expect(imageSizeChoices('gpt-image-2-6', true).map(choice => choice.value)).toEqual(['512x512', '960x544', '544x960']);
    expect(imageSizeChoices('gpt-image', true)).toEqual(imageSizeChoices('gpt-image'));
    expect(qualityConfigFor('gpt-image-2-6', true)).toEqual({ default: 'medium', options: [{ value: 'low', label: 'Low' }, { value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }] });
    expect(qualityConfigFor('gpt-image', true)).toEqual(qualityConfigFor('gpt-image'));
  });

  it('is let go by a model that does not make one, and stills are untouched', () => {
    expect(imageGenerationParams({ modelId: 'gpt-image', size: '16:9', animation: { frames: 16 } })).toEqual({ size: '2560x1440', quality: 'medium' });
    expect(imageGenerationParams({ modelId: 'gpt-image-2-6', size: '16:9', quality: 'xhigh' })).toEqual({ size: '2560x1440', quality: 'xhigh' });
    const gif = normalizeImageSettings({ modelId: 'gpt-image-2-6', size: '9:16', animation: { frames: 24 } });
    expect(gif).toEqual({ modelId: 'gpt-image-2-6', size: '544x960', quality: 'medium', animation: { frames: 24, frameMs: 200 } });
    expect(normalizeImageSettings({ ...gif, modelId: 'nano-banana' })).toEqual({ modelId: 'nano-banana', size: '9:16', quality: '1k' });
    expect(normalizeImageSettings({ modelId: 'gpt-image-2-6', size: gif.size })).toEqual({ modelId: 'gpt-image-2-6', size: '1440x2560', quality: 'medium' });
  });

  it('leaves every still default where it was', () => {
    for (const id of ['gpt-image', 'gpt-image-2-6']) {
      const valid = imageSizeChoices(id).map(choice => choice.value);
      expect(Object.fromEntries(['16:9', '9:16', '1:1', '4:3', '3:4', '2:3', '3:2', '4:5', '21:9', '9:21'].map(ratio => [ratio, findEquivalentAspect(ratio, valid)]))).toEqual({
        '16:9': '2560x1440', '9:16': '1440x2560', '1:1': '1024x1024', '4:3': '1024x768', '3:4': '768x1024', '2:3': '1024x1536', '3:2': '1536x1024', '4:5': '1024x1280', '21:9': '2560x1088', '9:21': '1088x2560',
      });
      expect(normalizeImageSettings({ modelId: id }).size).toBe('1440x2560');
    }
    expect(normalizeImageSettings({ modelId: 'nano-banana', size: '512x512' }).size).toBe('1:1');
    expect(findEquivalentAspect('960x544', ['9:16', '16:9', '1:1'])).toBe('16:9');
  });
});
