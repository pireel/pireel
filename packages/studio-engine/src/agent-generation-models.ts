import { pickImageModel } from './image-generation-settings';

export interface AgentGenerationModels {
  imageModelId?: string;
  videoModelId?: string;
  speechModelId?: string;
  musicModelId?: string;
}

export type AgentGenerationModelsChange = { [K in keyof AgentGenerationModels]?: string | null };

export type AgentGenerationKind = 'image' | 'video';

type Listed = { id: string; kind?: string };

const ofKind = <T extends Listed>(kind: AgentGenerationKind, models: readonly T[]) => models.filter((model) => (model.kind ?? kind) === kind);

export type SoundKind = 'speech' | 'music';

export type GenerationPickKind = AgentGenerationKind | SoundKind;

const PICK_KEYS: Record<GenerationPickKind, keyof AgentGenerationModels> = { image: 'imageModelId', video: 'videoModelId', speech: 'speechModelId', music: 'musicModelId' };

export const agentModelKey = (kind: GenerationPickKind): keyof AgentGenerationModels => PICK_KEYS[kind];

export interface PireelSoundModel {
  id: string;
  name: string;
}

export const PIREEL_SPEECH_MODELS: readonly PireelSoundModel[] = [
  { id: 'speech-2.8-hd', name: 'MiniMax Speech 2.8 HD' },
  { id: 'speech-2.8-turbo', name: 'MiniMax Speech 2.8 Turbo' },
  { id: 'speech-2.6-hd', name: 'MiniMax Speech 2.6 HD' },
  { id: 'speech-2.6-turbo', name: 'MiniMax Speech 2.6 Turbo' },
  { id: 'speech-02-hd', name: 'MiniMax Speech 02 HD' },
  { id: 'speech-02-turbo', name: 'MiniMax Speech 02 Turbo' },
  { id: 'elevenlabs-v4', name: 'ElevenLabs v4' },
  { id: 'elevenlabs-v4-turbo', name: 'ElevenLabs v4 Turbo' },
];

export type SpeechFamily = 'minimax' | 'elevenlabs';

export const ELEVENLABS_VOICE_PREFIX = 'elevenlabs:';

export const ELEVENLABS_DEFAULT_SPEECH_MODEL = 'elevenlabs-v4';

export const speechModelFamily = (modelId: string | null | undefined): SpeechFamily => (typeof modelId === 'string' && modelId.startsWith('elevenlabs-') ? 'elevenlabs' : 'minimax');

export const speechVoiceFamily = (voiceId: string | null | undefined): SpeechFamily => (typeof voiceId === 'string' && voiceId.startsWith(ELEVENLABS_VOICE_PREFIX) ? 'elevenlabs' : 'minimax');

export const SPEECH_TEXT_MAX: Readonly<Record<string, number>> = { 'elevenlabs-v4': 2_500, 'elevenlabs-v4-turbo': 2_500 };

const LOCAL_PREFIX = 'local:';

export const LOCAL_SPEECH_MODELS: readonly PireelSoundModel[] = [{ id: 'qwen3-tts', name: 'Qwen3-TTS' }];

export const localSpeechValue = (modelId: string = LOCAL_SPEECH_MODELS[0]!.id): string => `${LOCAL_PREFIX}${modelId}`;

export function localSpeechModelOf(value: string | null | undefined): string | null {
  if (typeof value !== 'string' || !value.startsWith(LOCAL_PREFIX)) return null;
  const id = value.slice(LOCAL_PREFIX.length);
  return LOCAL_SPEECH_MODELS.some((model) => model.id === id) ? id : null;
}

export const PIREEL_MUSIC_MODELS: readonly PireelSoundModel[] = [{ id: 'music', name: 'Lyria 3' }];

export const pireelSoundModels = (kind: SoundKind): readonly PireelSoundModel[] => (kind === 'speech' ? PIREEL_SPEECH_MODELS : PIREEL_MUSIC_MODELS);

export const defaultPireelSoundModel = (kind: SoundKind): string => pireelSoundModels(kind)[0]!.id;

export const isPireelSoundModel = (kind: SoundKind, value: string | null | undefined): value is string => pireelSoundModels(kind).some((model) => model.id === value);

export const AGENT_OWN_GENERATION: Readonly<Record<string, readonly AgentGenerationKind[]>> = {
  codex: ['image'],
  gemini: ['image'],
  antigravity: ['image'],
};

export interface AgentOwnGenerator {
  name?: string;
  ratios?: readonly string[];
}

export const AGENT_OWN_GENERATORS: Readonly<Record<string, Partial<Record<AgentGenerationKind, AgentOwnGenerator>>>> = {
  codex: { image: { name: 'GPT Image 2' } },
  gemini: { image: { name: 'Nano Banana' } },
  antigravity: { image: { name: 'Nano Banana' } },
};

export const ownGenerator = (agentId: string, kind: AgentGenerationKind): AgentOwnGenerator => AGENT_OWN_GENERATORS[agentId]?.[kind] ?? {};

const OWN_PREFIX = 'agent:';

export const ownGenerationValue = (agentId: string, modelId?: string | null): string => `${OWN_PREFIX}${agentId}${modelId ? `:${modelId}` : ''}`;

function ownParts(value: string | null | undefined): { agent: string; model: string | null } | null {
  if (typeof value !== 'string' || !value.startsWith(OWN_PREFIX)) return null;
  const rest = value.slice(OWN_PREFIX.length);
  const at = rest.indexOf(':');
  const agent = at < 0 ? rest : rest.slice(0, at);
  return agent ? { agent, model: at < 0 ? null : rest.slice(at + 1) || null } : null;
}

export function ownGenerationAgent(value: string | null | undefined): string | null {
  return ownParts(value)?.agent ?? null;
}

export function ownGenerationModel(value: string | null | undefined): string | null {
  return ownParts(value)?.model ?? null;
}

export const generatesOwn = (agentId: string, kind: AgentGenerationKind): boolean => Object.prototype.hasOwnProperty.call(AGENT_OWN_GENERATION, agentId) && AGENT_OWN_GENERATION[agentId]!.includes(kind);

export function chosenAgentModel(kind: AgentGenerationKind, preferred: AgentGenerationModels | null | undefined, models: readonly Listed[]): string | undefined {
  const id = preferred?.[agentModelKey(kind)];
  return id && !ownGenerationAgent(id) && ofKind(kind, models).some((model) => model.id === id) ? id : undefined;
}

export function agentDefaultModel(kind: AgentGenerationKind, preferred: AgentGenerationModels | null | undefined, models: readonly Listed[]): string | undefined {
  const own = ofKind(kind, models);
  return chosenAgentModel(kind, preferred, own) ?? ((kind === 'image' ? pickImageModel(own) : own[0]?.id) || undefined);
}

export function markAgentDefaults<T extends Listed & { default?: true }>(models: readonly T[], preferred: AgentGenerationModels | null | undefined): T[] {
  const picks = new Map<string, string>();
  for (const kind of ['image', 'video'] as const) {
    const chosen = chosenAgentModel(kind, preferred, models.filter((model) => model.kind === kind));
    if (chosen) picks.set(kind, chosen);
  }
  if (!picks.size) return [...models];
  return models.map((model) => {
    const pick = model.kind ? picks.get(model.kind) : undefined;
    if (!pick) return model;
    if (model.id === pick) return { ...model, default: true as const };
    const { default: _was, ...rest } = model;
    return rest as T;
  });
}
