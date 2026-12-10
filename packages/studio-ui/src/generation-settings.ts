import { editorRequest } from '@pireel/studio-ui/host-request';
import { pickImageModel, imageGenerationParams } from '@pireel/studio-engine/image-generation-settings';
import { useEffect, useState } from 'react';
import type { GenerationIntent, GenerationParams } from '@pireel/studio-ui/chat-generation-intent';


const GEN_PARAMS_KEY = 'pireel:studio:gen-params';

const keyFor = (kind?: string) => (kind ? `${GEN_PARAMS_KEY}:${kind}` : GEN_PARAMS_KEY);

export function loadGenerationParams(kind?: string): GenerationParams {
  try {
    const raw = localStorage.getItem(keyFor(kind));
    const parsed = raw ? (JSON.parse(raw) as unknown) : null;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as GenerationParams) : {};
  } catch {
    return {};
  }
}

export function saveGenerationParams(params: GenerationParams, kind?: string): void {
  try { localStorage.setItem(keyFor(kind), JSON.stringify(params)); } catch {}
}

export type GenerationModel = { id: string; name: string };

export async function fetchGenerationModels(kind: 'image' | 'video'): Promise<GenerationModel[]> {
  const r = await editorRequest(`/api/models?kind=${kind}`);
  const j = (r.ok ? await r.json() : null) as { models?: Array<{ id?: string; name?: string }> } | null;
  if (!Array.isArray(j?.models)) throw new Error('generation model list unavailable');
  return j.models.filter((m): m is { id: string; name?: string } => typeof m?.id === 'string').map((m) => ({ id: m.id, name: m.name ?? m.id }));
}

export function useGenerationModels(intent: GenerationIntent | null, onLoaded?: (models: GenerationModel[]) => void): GenerationModel[] {
  const [models, setModels] = useState<GenerationModel[]>([]);
  useEffect(() => {
    if (intent !== 'image' && intent !== 'video') {
      setModels([]);
      return;
    }
    let cancelled = false;
    void fetchGenerationModels(intent)
      .then((next) => {
        if (cancelled) return;
        setModels(next);
        onLoaded?.(next);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- refetch per kind only
  }, [intent]);
  return models;
}

export function withKnownModel(params: GenerationParams, models: GenerationModel[]): GenerationParams {
  return params.modelId && !models.some((model) => model.id === params.modelId) ? { ...params, modelId: undefined } : params;
}

export type GenerationToolId = 'image-gen' | 'video-gen' | 'music-gen' | 'speech-gen-unquoted';

export interface GenerationRequest {
  toolId: GenerationToolId;
  modelId: string;
  params: Record<string, unknown>;
}

export function generationRequest(intent: GenerationIntent, params: GenerationParams, models: GenerationModel[]): GenerationRequest {
  const modelId = intent === 'image' ? pickImageModel(models, params.modelId) : intent === 'video' ? (params.modelId ?? models[0]?.id ?? '') : '';
  const ratio = params.ratio ?? '9:16';
  if (intent === 'image') {
    return { toolId: 'image-gen', modelId, params: { n: Math.min(4, Math.max(1, params.count ?? 1)), ...imageGenerationParams({ modelId, size: params.imageSize || ratio, quality: params.quality, transparent: params.transparent, ...(params.gif ? { animation: { frames: params.gifFrames, frameMs: params.gifFrameMs } } : {}) }) } };
  }
  if (intent === 'video') {
    return { toolId: 'video-gen', modelId, params: { duration_sec: String(params.durationSec ?? 5), count: 1, resolution: params.resolution ?? '720p', aspect_ratio: ratio, generate_audio: params.generateAudio ?? false } };
  }
  if (intent === 'music') return { toolId: 'music-gen', modelId, params: { tier: 'song', duration_sec: params.durationSec ?? 60 } };
  return { toolId: 'speech-gen-unquoted', modelId, params: {} };
}
