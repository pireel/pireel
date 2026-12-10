let open: AbortController | null = null;

export const editorSignal = (): AbortSignal | undefined => open?.signal;

export function openEditorLifetime(): () => void {
  const mine = new AbortController();
  open = mine;
  return () => {
    if (open === mine) open = null;
    mine.abort();
  };
}
