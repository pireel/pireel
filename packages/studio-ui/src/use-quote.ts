'use client';
import { editorRequest } from '@pireel/studio-ui/host-request';

import { useEffect, useState } from 'react';


export interface UseQuoteArgs {
  toolId: string;
  modelId?: string;
  params: Record<string, unknown>;
  debounceMs?: number;
}

export function useQuote(args: UseQuoteArgs): number | null {
  const { toolId, modelId, params, debounceMs = 250 } = args;
  const [credits, setCredits] = useState<number | null>(null);
  const paramsKey = JSON.stringify(params);

  useEffect(() => {
    if (toolId === 'image-gen' || toolId === 'video-gen') {
      if (!modelId) {
        setCredits(null);
        return;
      }
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await editorRequest('/api/billing/quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tool_id: toolId, model_id: modelId, params }),
        });
        if (!res.ok) return;
        const j = (await res.json()) as { credits?: number };
        if (!cancelled && typeof j.credits === 'number') setCredits(j.credits);
      } catch {
      }
    }, debounceMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [toolId, modelId, paramsKey, debounceMs]);

  return credits;
}
