import { useEffect, useSyncExternalStore } from 'react';
import { studioProviders } from '@pireel/studio-engine/providers';
import type { AgentGenerationModels, AgentGenerationModelsChange } from '@pireel/studio-engine/agent-generation-models';

const NONE: AgentGenerationModels = {};
let picked: AgentGenerationModels = NONE;
const listeners = new Set<() => void>();

const publish = (next: AgentGenerationModels): AgentGenerationModels => {
  picked = next;
  for (const listener of [...listeners]) listener();
  return next;
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export async function refreshAgentGenerationModels(): Promise<AgentGenerationModels> {
  const provider = studioProviders().agentModels;
  return provider ? publish(await provider.get()) : picked;
}

export async function pickAgentGenerationModels(change: AgentGenerationModelsChange): Promise<AgentGenerationModels> {
  const provider = studioProviders().agentModels;
  return provider ? publish(await provider.set(change)) : picked;
}

export function useAgentGenerationModels(): AgentGenerationModels {
  const value = useSyncExternalStore(subscribe, () => picked, () => NONE);
  useEffect(() => {
    void refreshAgentGenerationModels().catch(() => undefined);
    const again = () => { void refreshAgentGenerationModels().catch(() => undefined); };
    window.addEventListener('focus', again);
    return () => window.removeEventListener('focus', again);
  }, []);
  return value;
}
