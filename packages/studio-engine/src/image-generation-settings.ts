export interface QualityOpt {
  value: string;
  label: string;
}

export interface QualityConfig {
  default: string;
  options: QualityOpt[];
}

const QUALITY_BY_MODEL: Record<string, QualityConfig> = {
  'gpt-image': {
    default: 'medium',
    options: [
      { value: 'low', label: 'Low' },
      { value: 'medium', label: 'Medium' },
      { value: 'high', label: 'High' },
      { value: 'xhigh', label: 'XHigh' },
      { value: 'max', label: 'Max' },
    ],
  },
  'nano-banana': {
    default: '1k',
    options: [
      { value: '1k', label: '1K' },
      { value: '2k', label: '2K' },
      { value: '4k', label: '4K' },
    ],
  },
  'nano-banana-2-lite': {
    default: '1k',
    options: [{ value: '1k', label: '1K' }],
  },
  'seedream-4': {
    default: '2k',
    options: [
      { value: '2k', label: '2K' },
      { value: '3k', label: '3K' },
      { value: '4k', label: '4K' },
    ],
  },
};

const GPT_IMAGE_FAMILY: ReadonlySet<string> = new Set(['gpt-image', 'gpt-image-2', 'gpt-image-2-6']);

export function isGptImageModel(modelId: string | null | undefined): boolean {
  return !!modelId && GPT_IMAGE_FAMILY.has(modelId);
}

export function imageSupportsTransparency(modelId: string | null | undefined): boolean {
  return isGptImageModel(modelId);
}

export function qualityConfigFor(modelId: string, animated = false): QualityConfig | null {
  const config = QUALITY_BY_MODEL[isGptImageModel(modelId) ? 'gpt-image' : modelId] ?? null;
  const animation = animated ? imageAnimationFor(modelId) : null;
  return config && animation ? { default: animation.defaultQuality, options: config.options.filter(option => animation.qualities.includes(option.value)) } : config;
}

export interface SizeOption {
  value: string;
  aspect: string;
  resolution: string;
}
export interface SizeGroup {
  label: string;
  options: SizeOption[];
}

const GPT_IMAGE_SIZE_GROUPS: SizeGroup[] = [
  {
    label: '1K',
    options: [
      { value: '1024x768', aspect: '4:3', resolution: '1024×768' },
      { value: '768x1024', aspect: '3:4', resolution: '768×1024' },
      { value: '1024x1024', aspect: '1:1', resolution: '1024×1024' },
      { value: '1024x1536', aspect: '2:3', resolution: '1024×1536' },
      { value: '1536x1024', aspect: '3:2', resolution: '1536×1024' },
      { value: '1024x1280', aspect: '4:5', resolution: '1024×1280' },
    ],
  },
  {
    label: '2K',
    options: [
      { value: '2560x1440', aspect: '16:9', resolution: '2560×1440' },
      { value: '1440x2560', aspect: '9:16', resolution: '1440×2560' },
      { value: '2048x1152', aspect: '16:9', resolution: '2048×1152' },
      { value: '1152x2048', aspect: '9:16', resolution: '1152×2048' },
      { value: '2560x1088', aspect: '21:9', resolution: '2560×1088' },
      { value: '1088x2560', aspect: '9:21', resolution: '1088×2560' },
    ],
  },
  {
    label: '4K',
    options: [
      { value: '3840x2160', aspect: '16:9', resolution: '3840×2160' },
      { value: '2160x3840', aspect: '9:16', resolution: '2160×3840' },
      { value: '2048x2048', aspect: '1:1', resolution: '2048×2048' },
      { value: '2880x2160', aspect: '4:3', resolution: '2880×2160' },
      { value: '2160x2880', aspect: '3:4', resolution: '2160×2880' },
    ],
  },
];

export function imageSizeGroupsFor(modelId: string): SizeGroup[] | null {
  return isGptImageModel(modelId) ? GPT_IMAGE_SIZE_GROUPS : null;
}

export interface ImageAnimationSpec {
  format: 'gif';
  sizes: SizeGroup;
  frames: readonly number[];
  defaultFrames: number;
  frameMs: readonly number[];
  defaultFrameMs: number;
  qualities: readonly string[];
  defaultQuality: string;
}

const GIF_ANIMATION: ImageAnimationSpec = {
  format: 'gif',
  sizes: {
    label: 'GIF',
    options: [
      { value: '512x512', aspect: '1:1', resolution: '512×512' },
      { value: '960x544', aspect: '16:9', resolution: '960×544' },
      { value: '544x960', aspect: '9:16', resolution: '544×960' },
    ],
  },
  frames: [8, 16, 24, 32],
  defaultFrames: 8,
  frameMs: [100, 200, 400],
  defaultFrameMs: 200,
  qualities: ['low', 'medium', 'high'],
  defaultQuality: 'medium',
};

const ANIMATED_IMAGE_MODELS: ReadonlySet<string> = new Set(['gpt-image-2-6']);

export function imageAnimationFor(modelId: string | null | undefined): ImageAnimationSpec | null {
  return modelId && ANIMATED_IMAGE_MODELS.has(modelId) ? GIF_ANIMATION : null;
}

export const ANIMATION_ASPECTS: readonly string[] = GIF_ANIMATION.sizes.options.map(option => option.aspect);

export function animationFrameCount(value: unknown): number {
  const frames = GIF_ANIMATION.frames;
  const asked = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
  if (!Number.isFinite(asked)) return GIF_ANIMATION.defaultFrames;
  return frames.find(count => count >= asked) ?? frames[frames.length - 1]!;
}

export function animationFrameMs(value: unknown): number {
  const asked = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
  if (!Number.isFinite(asked)) return GIF_ANIMATION.defaultFrameMs;
  return Math.max(20, Math.min(2000, Math.round(asked / 10) * 10));
}

export function animationQuality(value: unknown): string {
  if (value === 'xhigh' || value === 'max') return 'high';
  return typeof value === 'string' && GIF_ANIMATION.qualities.includes(value) ? value : GIF_ANIMATION.defaultQuality;
}

export const ASPECT_EQUIVALENCE_GROUPS: readonly (readonly string[])[] = [
  ['1:1', '1024x1024', '3072x3072', '2048x2048', '512x512'],
  ['4:5', '1024x1280'],
  ['5:4'],
  ['9:16', '1440x2560', '2160x3840', '1152x2048', '544x960'],
  ['16:9', '2560x1440', '3840x2160', '2048x1152', '960x544'],
  ['3:2', '1536x1024'],
  ['2:3', '1024x1536'],
  ['4:3', '1024x768', '2880x2160'],
  ['3:4', '768x1024', '2160x2880'],
  ['21:9', '2560x1088'],
  ['9:21', '1088x2560'],
] as const;

export function findEquivalentAspect(
  current: string,
  valid: readonly string[],
): string | null {
  if (valid.includes(current)) return current;
  const group = ASPECT_EQUIVALENCE_GROUPS.find((g) => g.includes(current));
  if (!group) return null;
  return valid.find((v) => group.includes(v)) ?? null;
}


export const DEFAULT_IMAGE_MODEL = 'gpt-image';
export const DEFAULT_IMAGE_ASPECTS = ['9:16', '1:1', '3:4', '4:3', '16:9', '2:3', '3:2', '21:9'];

const IMAGE_REFERENCE_CAPS: Record<string, number> = { 'gpt-image': 16, 'nano-banana': 14, 'nano-banana-2-lite': 14, 'seedream-4': 14 };

export function imageReferenceCap(modelId: string | undefined): number {
  return (modelId && IMAGE_REFERENCE_CAPS[isGptImageModel(modelId) ? 'gpt-image' : modelId]) || 14;
}
export function canvasImageSize(width: number, height: number, aspects: readonly string[] = DEFAULT_IMAGE_ASPECTS): string | null {
  if (!(Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0)) return null;
  const ratio = width / height;
  const off = (aspect: string) => {
    const [w, h] = aspect.split(':').map(Number);
    return Math.abs(Math.log(ratio / (w! / h!)));
  };
  return [...aspects].sort((a, b) => off(a) - off(b))[0]!;
}
export function pickImageModel(models: readonly { id: string }[], requested?: string | null): string {
  return (requested && models.some(model => model.id === requested) ? requested : models.find(model => model.id === DEFAULT_IMAGE_MODEL)?.id ?? models.find(model => model.id === 'gpt-image-2')?.id ?? models[0]?.id) || '';
}
export interface ImageAnimation { frames: number; frameMs: number }
export interface ImageSettings { modelId: string; size: string; quality: string; transparent?: true; animation?: ImageAnimation }
export function imageSizeChoices(modelId: string, animated = false) {
  const animation = animated ? imageAnimationFor(modelId) : null;
  if (animation) return animation.sizes.options.map(option => ({ ...option, tier: animation.sizes.label }));
  return imageSizeGroupsFor(modelId)?.flatMap(group => group.options.map(option => ({ ...option, tier: group.label }))) ?? DEFAULT_IMAGE_ASPECTS.map(aspect => ({ value: aspect, aspect, resolution: '', tier: '' }));
}
export interface ImageSettingsInput { modelId: string; size?: string; quality?: string; transparent?: boolean; animation?: { frames?: number; frameMs?: number } }
export function normalizeImageSettings(input: ImageSettingsInput): ImageSettings {
  const animated = !!input.animation && !!imageAnimationFor(input.modelId);
  const choices = imageSizeChoices(input.modelId, animated);
  const quality = qualityConfigFor(input.modelId, animated);
  const size = findEquivalentAspect(input.size || '9:16', choices.map(choice => choice.value)) ?? (animated ? GIF_ANIMATION.sizes.options[0]!.value : choices[0]!.value);
  return { modelId: input.modelId, size,
    quality: animated ? animationQuality(input.quality) : quality?.options.some(option => option.value === input.quality) ? input.quality! : quality?.default ?? '',
    ...(animated ? { animation: { frames: animationFrameCount(input.animation!.frames), frameMs: animationFrameMs(input.animation!.frameMs) } }
      : input.transparent === true && imageSupportsTransparency(input.modelId) ? { transparent: true as const } : {}) };
}
export interface ImageGenerationParams { size: string; quality?: string; background?: 'transparent'; output_format?: 'gif'; frame_count?: number; frame_duration_ms?: number }
export function imageGenerationParams(input: ImageSettingsInput): ImageGenerationParams {
  const settings = normalizeImageSettings(input);
  if (settings.animation) return { size: settings.size, quality: settings.quality, output_format: 'gif', frame_count: settings.animation.frames, frame_duration_ms: settings.animation.frameMs };
  return { size: settings.size, ...(settings.quality ? { quality: settings.quality } : {}), ...(settings.transparent ? { background: 'transparent' as const } : {}) };
}
