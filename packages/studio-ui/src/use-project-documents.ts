import { useEffect, useState } from 'react';
import { studioProviders, type ProjectDocumentEntry } from '@pireel/studio-engine/providers';

const EMPTY_DOCUMENTS: readonly ProjectDocumentEntry[] = [];
const RELOAD_MS = 200;

export function useProjectDocuments(projectId: string | null | undefined): readonly ProjectDocumentEntry[] {
  const [entries, setEntries] = useState<readonly ProjectDocumentEntry[]>(EMPTY_DOCUMENTS);

  useEffect(() => {
    const documents = studioProviders().documents;
    if (!documents || !projectId) {
      setEntries(EMPTY_DOCUMENTS);
      return;
    }
    let mounted = true;
    let turn = 0;
    const load = async () => {
      const current = ++turn;
      const listed = await documents.list(projectId).catch(() => null);
      if (!mounted || current !== turn || !listed) return;
      setEntries(listed);
    };
    void load();
    let timer: ReturnType<typeof setTimeout> | null = null;
    const stop = documents.watch(projectId, () => {
      if (timer) return;
      timer = setTimeout(() => {
        timer = null;
        void load();
      }, RELOAD_MS);
    });
    return () => {
      mounted = false;
      stop();
      if (timer) clearTimeout(timer);
    };
  }, [projectId]);

  return entries;
}
