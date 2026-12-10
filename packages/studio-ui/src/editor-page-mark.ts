import { useEffect } from 'react';

const MARK = 'data-editor-page';
let mounted = 0;

export function useEditorPageMark(active = true): void {
  useEffect(() => {
    if (!active) return;
    mounted += 1;
    document.body.setAttribute(MARK, '');
    return () => {
      mounted -= 1;
      if (!mounted) document.body.removeAttribute(MARK);
    };
  }, [active]);
}
