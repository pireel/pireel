
import { localizedTemplatePrompt, TEMPLATES_BY_TYPE } from '@pireel/studio-ui/gen-templates';
import { t } from '@pireel/studio-ui/i18n';
import { animationFrameCount, animationFrameMs, imageAnimationFor, imageSupportsTransparency } from '@pireel/studio-engine/image-generation-settings';

export type GenerationIntent = 'image' | 'video' | 'speech' | 'music';
export type ChatMode = 'chat' | GenerationIntent;

export function chatModeOf(value: string | null | undefined): ChatMode {
  if (value === 'audio') return 'speech';
  return value === 'image' || value === 'video' || value === 'speech' || value === 'music' ? value : 'chat';
}

export interface GenerationParams {
  modelId?: string;
  ratio?: '9:16' | '16:9' | '1:1' | '3:4' | '4:3' | '2:3' | '3:2' | '21:9' | '4:5' | '9:21';
  imageSize?: string;
  transparent?: boolean;
  gif?: boolean;
  gifFrames?: number;
  gifFrameMs?: number;
  count?: number;
  quality?: string;
  resolution?: string;
  durationSec?: number;
  voiceId?: string;
  generateAudio?: boolean;
}

export const MUSIC_DURATION_OPTIONS = [30, 60, 120, 180] as const;

export const GENERATION_INTENTS: readonly { id: GenerationIntent; label: string }[] = [
  { id: 'image', label: 'chatGen.intentImage' },
  { id: 'video', label: 'chatGen.intentVideo' },
  { id: 'speech', label: 'chatGen.intentSpeech' },
  { id: 'music', label: 'chatGen.intentMusic' },
];

export const RATIO_OPTIONS: readonly NonNullable<GenerationParams['ratio']>[] = ['9:16', '16:9', '1:1'];
export const IMAGE_COUNT_OPTIONS = [1, 2, 4] as const;
export const VIDEO_DURATION_OPTIONS = [5, 10, 15] as const;

export interface GenerationReferences {
  images?: readonly string[];
  videos?: readonly string[];
  audios?: readonly string[];
  firstFrame?: string;
  lastFrame?: string;
  sourceVideo?: string;
  videoTask?: 'edit' | 'extend';
  extendDirection?: 'after' | 'before' | 'both';
}

export type ChatGenerationTool = 'generate_image' | 'generate_video' | 'generate_speech' | 'generate_audio';

export interface ChatGenerationRequest {
  intent: GenerationIntent;
  tool: ChatGenerationTool;
  args: Record<string, unknown>;
  shown: string;
  count: number;
}

const TOOLS: Record<GenerationIntent, ChatGenerationTool> = { image: 'generate_image', video: 'generate_video', speech: 'generate_speech', music: 'generate_audio' };

export function generationCall(intent: GenerationIntent, prompt: string, params: GenerationParams, references: GenerationReferences = {}): ChatGenerationRequest {
  const args: Record<string, unknown> = intent === 'speech' ? { text: prompt } : { prompt };
  if (intent === 'image') {
    const size = params.imageSize || params.ratio;
    if (size) args.size = size;
    if (params.quality) args.quality = params.quality;
    if (params.gif === true && imageAnimationFor(params.modelId)) args.animation = { frames: animationFrameCount(params.gifFrames), frameMs: animationFrameMs(params.gifFrameMs) };
    else if (params.transparent && imageSupportsTransparency(params.modelId)) args.transparentBackground = true;
    if (references.images?.length) args.referenceImages = [...references.images];
  } else if (intent === 'video') {
    if (params.ratio) args.aspectRatio = params.ratio;
    if (params.resolution) args.resolution = params.resolution;
    if (params.durationSec) args.durationSec = params.durationSec;
    if (params.generateAudio !== undefined) args.sound = params.generateAudio;
    if (references.sourceVideo && references.videoTask) {
      args.video = { assetId: references.sourceVideo };
      args.task = references.videoTask;
      if (references.videoTask === 'extend') args.extend = references.extendDirection ?? 'after';
    } else if (references.firstFrame) {
      args.firstFrame = { assetId: references.firstFrame };
      if (references.lastFrame) args.lastFrame = { assetId: references.lastFrame };
    } else {
      if (references.images?.length) args.referenceImages = [...references.images];
      if (references.videos?.length) args.referenceVideos = [...references.videos];
      if (references.audios?.length) args.referenceAudios = [...references.audios];
    }
  } else if (intent === 'speech') {
    if (params.modelId) args.modelId = params.modelId;
    if (params.voiceId) args.voiceId = params.voiceId;
  } else {
    args.kind = 'music';
    if (params.durationSec) args.durationSec = params.durationSec;
  }
  return { intent, tool: TOOLS[intent], args, shown: prompt, count: intent === 'image' ? Math.min(4, Math.max(1, params.count ?? 1)) : 1 };
}

export interface GenerationTemplateCard {
  id: string;
  title: string;
  prompt: string;
  image?: string;
  video?: string;
}

export function generationTemplates(intent: GenerationIntent, locale: string, limit = 24): GenerationTemplateCard[] {
  if (intent === 'speech') return [];
  if (intent === 'music') {
    const keys = ['chatGen.musicIdea1', 'chatGen.musicIdea2', 'chatGen.musicIdea3'];
    return keys.slice(0, limit).map((key) => {
      const prompt = t(key);
      return { id: key, title: prompt.slice(0, 24), prompt };
    });
  }
  const source = TEMPLATES_BY_TYPE[intent] ?? [];
  return source.slice(0, limit).map((template) => {
    const prompt = localizedTemplatePrompt(template, locale);
    return {
      id: template.id,
      title: template.title ? t(template.title) : prompt.slice(0, 24),
      prompt,
      ...(template.image ? { image: template.image } : {}),
      ...(template.video ? { video: template.video } : {}),
    };
  });
}

export const generationTemplatePrompts = (intent: GenerationIntent, locale: string, limit = 6) =>
  generationTemplates(intent, locale, limit).map(({ id, title, prompt }) => ({ id, title, prompt }));
