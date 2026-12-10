
import { type Composition, normalizeSourceCanvasSize } from '@pireel/studio-engine/composition';
import { spans as clipSpans } from '@pireel/studio-engine/trim';

export const REF_WIDTH = 1080;
export function normalizeDims(w: number, h: number): { width: number; height: number } {
  return normalizeSourceCanvasSize(w, h);
}

export function shotSpan(c: Composition, sid: string): { editedStart: number; shotLen: number } | null {
  const shots = c.shots ?? [];
  const shot = shots.find((s) => s.id === sid);
  if (!shot) return null;
  const sp = clipSpans(shots).find((x) => x.clip.id === sid);
  const editedStart = sp?.editedStart ?? 0;
  const shotLen = sp ? sp.editedEnd - sp.editedStart : Math.max(0.1, shot.srcEnd - shot.srcStart);
  return { editedStart, shotLen };
}
