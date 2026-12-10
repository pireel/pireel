import type { ChatSkillOption } from './chat-agents';

const asks = new Map<string, readonly ChatSkillOption[]>();
const listeners = new Set<() => void>();

export function askChatSkill(projectId: string, option: ChatSkillOption): void {
  asks.set(projectId, [...(asks.get(projectId) ?? []), option]);
  for (const listener of [...listeners]) listener();
}

export function takeChatSkillAsks(projectId: string): readonly ChatSkillOption[] {
  const taken = asks.get(projectId) ?? [];
  asks.delete(projectId);
  return taken;
}

export function onChatSkillAsk(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
