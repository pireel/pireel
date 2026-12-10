import type { StudioElementRef } from './chat-local-asset-mention';

const asks = new Map<string, readonly StudioElementRef[]>();
const listeners = new Set<() => void>();

export function askChatMention(projectId: string, element: StudioElementRef): void {
  asks.set(projectId, [...(asks.get(projectId) ?? []), element]);
  for (const listener of [...listeners]) listener();
}

export function takeChatMentionAsks(projectId: string): readonly StudioElementRef[] {
  const taken = asks.get(projectId) ?? [];
  asks.delete(projectId);
  return taken;
}

export function onChatMentionAsk(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
