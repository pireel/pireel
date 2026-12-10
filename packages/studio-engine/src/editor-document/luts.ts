import { LUT_MAX_SIZE, LUT_MIN_SIZE } from '../color-lut';
import type { EditorDocumentV2, EditorLut } from './types';

export const LUT_ID = /^[a-z0-9][a-z0-9_.-]{0,79}$/i;
export const LUT_PROJECT_FILE = /^luts\/[^/\\]+\.cube$/;

export function editorLutOf(value: unknown): EditorLut | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Partial<EditorLut>;
  if (typeof raw.id !== 'string' || !LUT_ID.test(raw.id)) return null;
  if (typeof raw.label !== 'string' || !raw.label.trim()) return null;
  if (typeof raw.size !== 'number' || !Number.isInteger(raw.size) || raw.size < LUT_MIN_SIZE || raw.size > LUT_MAX_SIZE) return null;
  const locator = raw.locator && typeof raw.locator === 'object' ? raw.locator : null;
  const clean = {
    ...(typeof locator?.localSig === 'string' && locator.localSig ? { localSig: locator.localSig } : {}),
    ...(typeof locator?.cloudKey === 'string' && locator.cloudKey ? { cloudKey: locator.cloudKey } : {}),
    ...(typeof locator?.remoteUrl === 'string' && /^https:\/\//.test(locator.remoteUrl) ? { remoteUrl: locator.remoteUrl } : {}),
  };
  const file = typeof raw.file === 'string' && LUT_PROJECT_FILE.test(raw.file) ? raw.file : undefined;
  if (!Object.keys(clean).length && !file) return null;
  return { id: raw.id, label: raw.label.trim().slice(0, 80), size: raw.size, ...(file ? { file } : {}), locator: clean };
}

export function documentLuts(document: Pick<EditorDocumentV2, 'luts'>): EditorLut[] {
  return Object.values(document.luts ?? {}).flatMap((entry) => {
    const lut = editorLutOf(entry);
    return lut ? [lut] : [];
  });
}

export function lutIdFor(label: string, taken: ReadonlySet<string>): string {
  const base = label.toLowerCase().replace(/\.cube$/i, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'lut';
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  return id;
}
