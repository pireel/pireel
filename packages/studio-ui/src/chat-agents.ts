import type { ChatGenerationRequest } from '@pireel/studio-ui/chat-generation-intent';
import { createContext, useSyncExternalStore, type ComponentType, type ReactNode } from 'react';
import { STUDIO_AGENT_MODELS, type StudioAgentModelId } from '@pireel/studio-engine/agent-models';

export type ChatAgentStatus = 'connected' | 'working' | 'signed-out' | 'missing' | 'unknown';

export interface ChatAgentOption {
  id: string;
  name: string;
  icon?: string;
  status: ChatAgentStatus;
  installable?: true;
  models?: readonly ChatAgentModel[];
  model?: string;
}

export interface ChatAgentModel {
  id: string;
  name: string;
  description?: string;
}

export interface ChatAgents {
  list(): readonly ChatAgentOption[];
  subscribe(listener: () => void): () => void;
  loaded(): boolean;
  Conversation: ComponentType<{
    projectId: string; agentId: string; model?: string; startPrompt?: string | null; onStartPromptSent?: () => void;
    effort?: ChatAgentEffort;
    onControls?: (controls: ChatAgentControls | null) => void;
    composer: (box: ChatAgentBox) => ReactNode;
    empty?: (box: ChatAgentBox) => ReactNode;
    render?: ChatAgentRender;
  }>;
  Unavailable?: ComponentType<{ onPick(agentId: string): void }>;
  pireelModels?(): readonly StudioAgentModelId[] | null;
  connect?(agentId: string): Promise<void>;
  install?(agentId: string): Promise<void>;
  cancel?(agentId: string): void;
  lastAgent?(projectId: string): Promise<string | null>;
}

export interface ChatAgentImage {
  data: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp';
}

export interface ChatAgentControls {
  canReset: boolean;
  busy: boolean;
  reset(): void;
  history?: {
    chats: readonly ChatAgentChatSummary[];
    activeId: string;
    open(id: string): void;
  };
}

export interface ChatAgentChatSummary {
  id: string;
  title: string;
  busy: boolean;
  updatedAt: number;
}

export interface ChatAgentAttachment {
  kind: 'image' | 'video' | 'audio' | 'text' | 'file';
  name: string;
  preview?: string;
}

export interface ChatAgentMessage {
  shown: string;
  text: string;
  images: ChatAgentImage[];
  turn?: string[];
  attachments?: ChatAgentAttachment[];
  skills?: string[];
  firstEdit?: boolean;
}

export interface ChatSkillOption {
  name: string;
  title: string;
  line: string;
  pireel?: boolean;
  image?: string;
  kind?: 'method' | 'ability' | 'theme';
  preview?: { video: string; poster?: string };
  prompt?: { text: string; blank?: string };
}

export interface ChatAgentToolStep {
  name: string;
  input: Record<string, unknown>;
  output?: unknown;
  state: 'running' | 'done' | 'error';
  error?: string;
}

export interface ChatAgentRender {
  toolCard(step: ChatAgentToolStep, key: string): ReactNode;
  userText(text: string): ReactNode;
  fill(text: string): void;
}

export interface ChatAgentBox {
  busy: boolean;
  ready: boolean;
  placeholder: string;
  fresh: boolean;
  send(message: ChatAgentMessage): void;
  generate?(request: ChatGenerationRequest, attachments?: readonly ChatAgentAttachment[]): void;
  stop(): void;
  skills?: { list(): Promise<readonly ChatSkillOption[]> };
  queue?: {
    items: readonly { id: string; text: string }[];
    sendNow(id: string): void;
    remove(id: string): void;
  };
}

let provided: ChatAgents | null = null;
const EMPTY: readonly ChatAgentOption[] = [];

export function provideChatAgents(agents: ChatAgents | null): void {
  provided = agents;
}

export function chatAgents(): ChatAgents | null {
  return provided;
}

export function useChatAgentOptions(): readonly ChatAgentOption[] {
  return useSyncExternalStore(
    (listener) => provided?.subscribe(listener) ?? (() => {}),
    () => provided?.list() ?? EMPTY,
    () => EMPTY,
  );
}

export const PIREEL_CHAT_AGENT = 'pireel';

export interface ChatAgentChoice {
  value: string;
  pick(agentId: string, model?: string): void;
  model?: StudioAgentModelId;
  agentModel?: string;
  effort?: ChatAgentEffort;
  pickEffort?(effort: ChatAgentEffort): void;
}

export type ChatAgentEffort = 'low' | 'medium' | 'high';
export const CHAT_AGENT_EFFORTS: readonly ChatAgentEffort[] = ['low', 'medium', 'high'];

const EFFORT_KEY = 'pireel-chat-effort';

export function rememberedChatEffort(): ChatAgentEffort {
  try {
    const saved = localStorage.getItem(EFFORT_KEY);
    return CHAT_AGENT_EFFORTS.includes(saved as ChatAgentEffort) ? (saved as ChatAgentEffort) : 'high';
  } catch {
    return 'high';
  }
}

export function rememberChatEffort(effort: ChatAgentEffort): void {
  try {
    localStorage.setItem(EFFORT_KEY, effort);
  } catch {
  }
}

export const ChatAgentChoiceContext = createContext<ChatAgentChoice | null>(null);

const choiceKey = (projectId: string) => `pireel-chat-agent:${projectId}`;

export function rememberedChatAgent(projectId: string): string {
  return chosenChatAgent(projectId) ?? PIREEL_CHAT_AGENT;
}

export function chosenChatAgent(projectId: string): string | null {
  try {
    return localStorage.getItem(choiceKey(projectId));
  } catch {
    return null;
  }
}

const MODEL_KEY = 'pireel-chat-model';

export function rememberedChatModel(): StudioAgentModelId | null {
  try {
    const saved = localStorage.getItem(MODEL_KEY);
    return saved && STUDIO_AGENT_MODELS.some((model) => model.id === saved) ? (saved as StudioAgentModelId) : null;
  } catch {
    return null;
  }
}

export function rememberChatModel(model: StudioAgentModelId): void {
  try {
    localStorage.setItem(MODEL_KEY, model);
  } catch {
  }
}

const agentModelKey = (agentId: string) => `pireel-chat-agent-model:${agentId}`;

export function rememberedChatAgentModel(agentId: string): string | null {
  try {
    return localStorage.getItem(agentModelKey(agentId)) || null;
  } catch {
    return null;
  }
}

export function rememberChatAgentModel(agentId: string, modelId: string): void {
  try {
    localStorage.setItem(agentModelKey(agentId), modelId);
  } catch {
  }
}

export function rememberChatAgent(projectId: string, agentId: string): void {
  try {
    if (agentId === PIREEL_CHAT_AGENT) localStorage.removeItem(choiceKey(projectId));
    else localStorage.setItem(choiceKey(projectId), agentId);
  } catch {
  }
}
