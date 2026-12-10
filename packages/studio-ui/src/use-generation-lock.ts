'use client';


import { useCallback, useRef, useState } from 'react';
import { toast } from '@pireel/ui/toast';
import { t } from './i18n';

export function useGenerationLock() {
  const [genIds, setGenIds] = useState<ReadonlySet<string>>(() => new Set());
  const genIdsRef = useRef<ReadonlySet<string>>(genIds);
  const markGenerating = useCallback((ids: readonly string[], on: boolean) => {
    if (!ids.length) return;
    const next = new Set(genIdsRef.current);
    for (const id of ids) {
      if (on) next.add(id);
      else next.delete(id);
    }
    genIdsRef.current = next;
    setGenIds(next);
  }, []);
  const genLockToast = useCallback((id: string): boolean => {
    if (!genIdsRef.current.has(id)) return false;
    toast.info(t('workbench.elementStillGenerating'));
    return true;
  }, []);
  return { genIds, genIdsRef, markGenerating, genLockToast };
}
