export const MAX_IMAGE_REFERENCES = 16;
export const MAX_VIDEO_REFERENCE_IMAGES = 9;

export type VideoRatio = '16:9' | '9:16' | '1:1' | '4:3' | '3:4' | '21:9';
export type VideoResolution = '480p' | '720p' | '1080p';

export interface VideoModelSpec {
  durations: { min: number; max: number } | { options: readonly number[] };
  resolutions: readonly VideoResolution[];
  resolutionNames?: Partial<Record<VideoResolution, string>>;
  ratios: readonly VideoRatio[];
  frames: { first: boolean; last: boolean; followImage: boolean } | null;
  references: { images: number; videos: number; audios: number; total?: number; videoSeconds?: ReferenceVideoSeconds } | null;
  sound: 'toggle' | 'always' | 'none';
  edit?: VideoTaskSpec;
  extend?: VideoTaskSpec & { directions: readonly ExtendDirection[] };
}

export type VideoTask = 'edit' | 'extend';
export type ExtendDirection = 'after' | 'before' | 'both';

export interface VideoTaskSpec {
  sourceSec: { min: number; max: number };
  references: { images: number; audios: number };
}

export interface ReferenceVideoSeconds {
  min: number;
  max: number;
  total: number;
  billed: boolean;
}

const WIDE: readonly VideoRatio[] = ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'];
const BASIC: readonly VideoRatio[] = ['16:9', '9:16', '1:1'];

const seedance2 = (resolutions: readonly VideoResolution[]): VideoModelSpec => ({
  durations: { min: 4, max: 15 },
  resolutions,
  ratios: WIDE,
  frames: { first: true, last: true, followImage: false },
  references: { images: 9, videos: 3, audios: 3 },
  sound: 'toggle',
});

const minimax = (resolutions: readonly VideoResolution[]): VideoModelSpec => ({
  durations: { min: 4, max: 15 },
  resolutions,
  resolutionNames: { '480p': '480P', '720p': '768P', '1080p': '2K' },
  ratios: WIDE,
  frames: { first: true, last: true, followImage: true },
  references: { images: 9, videos: 3, audios: 3, total: 12 },
  sound: 'always',
});

const kling = (resolution: VideoResolution): VideoModelSpec => ({
  durations: { min: 3, max: 15 },
  resolutions: [resolution],
  ratios: BASIC,
  frames: { first: true, last: true, followImage: true },
  references: null,
  sound: 'toggle',
});

const FALLBACK: VideoModelSpec = {
  durations: { min: 4, max: 15 },
  resolutions: ['480p', '720p', '1080p'],
  ratios: BASIC,
  frames: { first: true, last: false, followImage: false },
  references: null,
  sound: 'none',
};

export const VIDEO_MODEL_SPECS: Readonly<Record<string, VideoModelSpec>> = {
  seedance: seedance2(['480p', '720p']),
  'seedance-mini': seedance2(['480p', '720p']),
  'seedance-pro': seedance2(['480p', '720p', '1080p']),
  'seedance-2-5': {
    durations: { min: 4, max: 30 },
    resolutions: ['480p', '720p', '1080p'],
    ratios: WIDE,
    frames: { first: true, last: true, followImage: true },
    references: { images: 30, videos: 10, audios: 10 },
    sound: 'toggle',
  },
  'minimax-h3': minimax(['480p', '720p', '1080p']),
  'minimax-h3-developer': minimax(['480p', '720p']),
  'wan-2-7': {
    durations: { min: 2, max: 15 },
    resolutions: ['720p', '1080p'],
    ratios: ['16:9', '9:16', '1:1', '4:3', '3:4'],
    frames: { first: true, last: true, followImage: true },
    references: null,
    sound: 'always',
    edit: { sourceSec: { min: 2, max: 10 }, references: { images: 3, audios: 0 } },
  },
  happywan: {
    durations: { min: 2, max: 45 },
    resolutions: ['480p', '720p', '1080p'],
    ratios: WIDE,
    frames: { first: true, last: true, followImage: true },
    references: { images: 50, videos: 10, audios: 10, videoSeconds: { min: 2, max: 45, total: 45, billed: true } },
    sound: 'toggle',
    edit: { sourceSec: { min: 2, max: 45 }, references: { images: 50, audios: 10 } },
    extend: { sourceSec: { min: 2, max: 45 }, references: { images: 50, audios: 10 }, directions: ['after', 'before', 'both'] },
  },
  'kling-v3-std': kling('720p'),
  'kling-v3-pro': kling('1080p'),
  'veo-3-fast': {
    durations: { options: [4, 6, 8] },
    resolutions: ['720p', '1080p'],
    ratios: ['16:9', '9:16'],
    frames: { first: true, last: true, followImage: false },
    references: null,
    sound: 'toggle',
  },
};

export function videoModelSpec(modelId: string | undefined): VideoModelSpec {
  return (modelId && VIDEO_MODEL_SPECS[modelId]) || FALLBACK;
}

export function videoDurationBounds(modelId: string | undefined): { min: number; max: number } {
  const spec = modelId ? VIDEO_MODEL_SPECS[modelId] : undefined;
  if (!spec) return { min: 4, max: 15 };
  const all = videoDurations(spec);
  return { min: all[0]!, max: all[all.length - 1]! };
}

export function videoDurations(spec: VideoModelSpec): number[] {
  if ('options' in spec.durations) return [...spec.durations.options];
  const { min, max } = spec.durations;
  return Array.from({ length: max - min + 1 }, (_, k) => min + k);
}

export function nearestVideoDuration(spec: VideoModelSpec, wanted: number | undefined, fallback = 5): number {
  const all = videoDurations(spec);
  const want = Number.isFinite(wanted) ? (wanted as number) : fallback;
  return all.reduce((best, value) => (Math.abs(value - want) < Math.abs(best - want) ? value : best), all[0]!);
}

export function videoResolutionName(spec: VideoModelSpec, resolution: string): string {
  return spec.resolutionNames?.[resolution as VideoResolution] ?? resolution;
}

export type VideoInput = 'text' | 'frames' | 'references';

export function videoInputs(spec: VideoModelSpec): VideoInput[] {
  return ['text', ...(spec.frames ? ['frames' as const] : []), ...(spec.references ? ['references' as const] : [])];
}

export function billedReferenceVideoSec(modelId: string | undefined, seconds: readonly number[]): number {
  const rule = (modelId && VIDEO_MODEL_SPECS[modelId]?.references?.videoSeconds) || null;
  if (!rule?.billed || !seconds.length) return 0;
  return Math.min(rule.total, Math.ceil(seconds.reduce((sum, value) => sum + value, 0)));
}

export const videoTaskSpec = (modelId: string | undefined, task: VideoTask): VideoTaskSpec | undefined => (modelId ? VIDEO_MODEL_SPECS[modelId]?.[task] : undefined);

export function videoTaskBilledSec(task: VideoTask, sourceSec: number, durationSec: number): number {
  return task === 'edit' ? 2 * Math.max(2, Math.ceil(sourceSec)) : durationSec;
}
