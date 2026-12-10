// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { setStudioLocale } from '@pireel/studio-ui/i18n';
import type { GenerationParams } from '@pireel/studio-ui/chat-generation-intent';
import { GenerationCreditsBadge, GenerationDurationChip, GenerationSettingsChip, usePicturedSettings } from '@pireel/studio-ui/chat-generation-params';

const mocks = vi.hoisted(() => ({ quote: vi.fn(() => null) }));
vi.mock('@pireel/studio-ui/use-quote', () => ({ useQuote: mocks.quote }));
vi.mock('@pireel/studio-ui/shell-context', () => ({
  useStudioShell: () => ({ modelParams: {
    qualityConfigFor: () => ({ default: 'medium', options: [{ value: 'medium', label: 'Medium' }, { value: 'high', label: 'High' }] }),
    videoResolutionOptions: () => ['720p', '1080p'],
    videoDurationOptions: () => ['5', '10'],
  } }),
}));

describe('generation composer settings', () => {
  let root: Root;
  let host: HTMLDivElement;
  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    mocks.quote.mockClear();
    setStudioLocale('zh');
    HTMLElement.prototype.scrollIntoView = vi.fn();
    HTMLElement.prototype.hasPointerCapture = vi.fn(() => false);
    HTMLElement.prototype.releasePointerCapture = vi.fn();
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
  });

  const models = [{ id: 'gpt-image', name: 'GPT Image' }, { id: 'nano-banana', name: 'Nano Banana' }, { id: 'gpt-image-2-6', name: 'GPT Image 2.6' }];
  let selected: GenerationParams = {};
  function Harness({ initial, intent = 'image', onChange }: { initial: GenerationParams; intent?: 'image' | 'video'; onChange?: (next: GenerationParams) => void }) {
    const [params, setParams] = useState<GenerationParams>(initial);
    selected = params;
    const settings = usePicturedSettings(intent, params, models, null, (next) => { onChange?.(next); setParams(next); });
    return createElement('div', null,
      settings ? createElement(GenerationSettingsChip, { settings, onUseTemplate() {} }) : null,
      settings?.duration ? createElement(GenerationDurationChip, { duration: settings.duration }) : null,
      createElement(GenerationCreditsBadge, { intent, params, models, compact: true }));
  }
  const render = async (initial: GenerationParams, onChange?: (next: GenerationParams) => void) => {
    await act(async () => root.render(createElement(Harness, { initial, onChange })));
  };
  const chip = () => host.querySelector<HTMLButtonElement>('[data-generation-settings]')!;
  const open = async () => act(async () => chip().click());
  const section = (id: string) => document.querySelector<HTMLElement>(`[data-generation-section="${id}"]`);
  const labels = (id: string) => [...(section(id)?.querySelectorAll('button') ?? [])].map((button) => button.textContent);
  const press = async (id: string, label: string) => {
    const button = [...section(id)!.querySelectorAll<HTMLButtonElement>('button')].find((item) => item.textContent === label)!;
    await act(async () => button.click());
  };
  const switchNamed = (name: string) => [...document.querySelectorAll('[role=switch]')].find(element => document.querySelector(`label[for="${element.id}"]`)?.textContent === name) as HTMLElement | undefined;

  it('preserves a supported saved quality when image settings reopen', async () => {
    const onChange = vi.fn();
    await render({ modelId: 'gpt-image', quality: 'high', ratio: '9:16', imageSize: '1440x2560' }, onChange);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('replaces an unsupported quality with the selected model default', async () => {
    const onChange = vi.fn();
    await render({ modelId: 'gpt-image', quality: 'old-quality' }, onChange);
    expect(onChange).toHaveBeenCalledWith({ modelId: 'gpt-image', quality: 'medium', ratio: '9:16', imageSize: '1440x2560' });
  });

  it('shows a Pireel image model as titled sections, ratio drawn in its shape, then resolution, quality and count, and sums them up on the chip', async () => {
    await render({ modelId: 'gpt-image', ratio: '9:16', imageSize: '1440x2560', quality: 'medium', count: 2 });
    expect(chip().textContent).toBe('9:16 · 2K · 2');
    await open();
    expect([...document.querySelectorAll('[data-generation-section]')].map((element) => element.getAttribute('data-generation-section'))).toEqual(['ratio', 'resolution', 'quality', 'count']);
    expect([...document.querySelectorAll('[data-generation-section] > div:first-child')].map((element) => element.textContent)).toEqual(['画面比例', '分辨率', '质量', '生成数量']);
    expect(labels('ratio')).toEqual(expect.arrayContaining(['4:5', '21:9', '9:21', '1:1', '16:9']));
    const wide = section('ratio')!.querySelector<HTMLElement>('button[aria-label="16:9"] [data-ratio-glyph]')!;
    expect([wide.style.width, wide.style.height]).toEqual(['14px', '8px']);
    expect(section('ratio')!.querySelector('button[aria-pressed="true"]')!.textContent).toBe('9:16');
    expect(labels('resolution')).toEqual(['1440×2560', '1152×2048', '4K']);
    expect(labels('quality')).toEqual(['低', '中', '高', '超高', '极致']);
    expect(labels('count')).toEqual(['1', '2', '4']);
    expect(document.querySelector('[data-floating-layer] select, [data-floating-layer] [role=combobox]')).toBeNull();
    await press('resolution', '4K');
    expect(selected.imageSize).toBe('2160x3840');
    expect(chip().textContent).toBe('9:16 · 4K · 2');
    await press('count', '4');
    expect(selected.count).toBe(4);
    await press('ratio', '1:1');
    expect(selected).toMatchObject({ ratio: '1:1', imageSize: '2048x2048' });
    expect(section('ratio')).not.toBeNull();
  });

  it('offers a model\'s quality tiers as its resolution when it has no pixel sizes', async () => {
    await render({ modelId: 'nano-banana', ratio: '1:1', quality: '2k' });
    expect(chip().textContent).toBe('1:1 · 2K · 1');
    await open();
    expect(labels('resolution')).toEqual(['1K', '2K', '4K']);
    expect(section('quality')).toBeNull();
  });

  it('offers a transparent background as a switch for GPT Image only, and quotes what it asks for', async () => {
    await render({ modelId: 'gpt-image', ratio: '1:1', imageSize: '1024x1024' });
    await open();
    await act(async () => switchNamed('透明背景')!.click());
    expect(selected.transparent).toBe(true);
    expect(mocks.quote).toHaveBeenLastCalledWith(expect.objectContaining({ toolId: 'image-gen', params: expect.objectContaining({ background: 'transparent' }) }));
    await act(async () => root.unmount());
    root = createRoot(host);
    await render({ modelId: 'nano-banana', ratio: '1:1', imageSize: '1:1' });
    await open();
    expect(switchNamed('透明背景')).toBeUndefined();
  });

  it('offers an animated GIF as a switch for GPT Image 2.6 only, with frame sizes, frames and speed, and quotes what it asks for', async () => {
    await render({ modelId: 'gpt-image-2-6', ratio: '9:16', imageSize: '1440x2560', quality: 'xhigh' });
    await open();
    expect(section('gif-frames')).toBeNull();
    await act(async () => switchNamed('动图 (GIF)')!.click());
    expect(selected.gif).toBe(true);
    expect(switchNamed('透明背景')).toBeUndefined();
    expect(mocks.quote).toHaveBeenLastCalledWith(expect.objectContaining({ toolId: 'image-gen', modelId: 'gpt-image-2-6', params: { n: 1, size: '544x960', quality: 'high', output_format: 'gif', frame_count: 8, frame_duration_ms: 200 } }));
    expect(labels('ratio')).toEqual(['1:1', '16:9', '9:16']);
    expect(labels('quality')).toEqual(['低', '中', '高']);
    expect(labels('gif-speed')).toEqual(['快', '标准', '慢']);
    expect(labels('gif-frames')).toEqual(['8', '16', '24', '32']);
    expect(section('resolution')).toBeNull();
    await press('gif-frames', '16');
    expect(selected.gifFrames).toBe(16);
    expect(mocks.quote).toHaveBeenLastCalledWith(expect.objectContaining({ params: expect.objectContaining({ output_format: 'gif', frame_count: 16 }) }));
    await act(async () => switchNamed('动图 (GIF)')!.click());
    expect(selected.gif).toBe(false);
    expect(switchNamed('透明背景')).toBeTruthy();
    expect(mocks.quote).toHaveBeenLastCalledWith(expect.objectContaining({ params: { n: 1, size: '1440x2560', quality: 'xhigh' } }));
    await act(async () => root.unmount());
    root = createRoot(host);
    mocks.quote.mockClear();
    await render({ modelId: 'gpt-image', ratio: '9:16', imageSize: '544x960', gif: true, gifFrames: 24 });
    await open();
    expect(switchNamed('动图 (GIF)')).toBeUndefined();
    expect(mocks.quote).toHaveBeenLastCalledWith(expect.objectContaining({ modelId: 'gpt-image', params: { n: 1, size: '1440x2560', quality: 'medium' } }));
  });

  it('shows the price as a small figure with the full words for screen readers', async () => {
    mocks.quote.mockReturnValue(6 as never);
    await render({ modelId: 'gpt-image', ratio: '1:1', imageSize: '1024x1024' });
    const price = host.querySelector<HTMLElement>('[data-generation-cost]')!;
    expect(price.textContent).toBe('✦ 6');
    expect(price.getAttribute('aria-label')).toBe('约 6 积分');
    mocks.quote.mockReturnValue(null as never);
  });

  it('quotes the same sound and square aspect choices sent to the video agent', async () => {
    await act(async () => root.render(createElement(GenerationCreditsBadge, {
      intent: 'video', params: { modelId: 'video-model', ratio: '1:1', generateAudio: true, durationSec: 10 },
      models: [{ id: 'video-model', name: 'Video' }],
    })));
    expect(mocks.quote).toHaveBeenLastCalledWith(expect.objectContaining({
      toolId: 'video-gen', params: expect.objectContaining({ generate_audio: true, aspect_ratio: '1:1', duration_sec: '10' }),
    }));
  });
});
