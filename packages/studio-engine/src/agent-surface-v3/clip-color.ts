import { COLOR_LIMITS, LUT_REF, normalizeColor } from '@pireel/studio-engine/color-grade';
import { BUILTIN_LUTS, builtinOf } from '@pireel/studio-engine/color-luts';
import type { ColorTriple, ShotFilter } from '@pireel/studio-engine/composition-core';
import type { EditorDocumentV2, TimelineClip } from '@pireel/studio-engine/editor-document/types';

type Input = Record<string, unknown>;

export const CLIP_COLOR_SCALARS = ['exposure', 'temperature', 'tint', 'brightness', 'contrast', 'saturate', 'lutMix'] as const;
export const CLIP_COLOR_TRIPLES = ['lift', 'gamma', 'gain'] as const;
export const CLIP_COLOR_FIELDS = new Set<string>(['clipId', 'copyFrom', 'matchTo', 'reset', 'input', 'lut', ...CLIP_COLOR_SCALARS, ...CLIP_COLOR_TRIPLES]);

export const CAMERA_LUT_REFS = BUILTIN_LUTS.filter((lut) => lut.kind === 'camera').map((lut) => `builtin:${lut.id}`);
export const LOOK_LUT_REFS = BUILTIN_LUTS.filter((lut) => lut.kind === 'look').map((lut) => `builtin:${lut.id}`);

export function clipColorOf(clip: TimelineClip): ShotFilter | null {
  if (clip.kind === 'narrative') return clip.properties.filter ?? null;
  if (clip.kind === 'media') return clip.video?.filter ?? clip.filter ?? null;
  return null;
}

export function lutRefProblem(document: Pick<EditorDocumentV2, 'luts'>, ref: string): string | null {
  if (!LUT_REF.test(ref)) return `${ref} is not a LUT: use builtin:<id> or lut:<id>`;
  if (ref.startsWith('builtin:')) return builtinOf(ref) ? null : `${ref} is not in the library: ${[...CAMERA_LUT_REFS, ...LOOK_LUT_REFS].join(', ')}`;
  const id = ref.slice(4);
  return document.luts?.[id] ? null : `${ref} is not in this project: its LUTs are ${Object.keys(document.luts ?? {}).map((key) => `lut:${key}`).join(', ') || 'none yet (the creator adds one in the clip\'s colour panel; on desktop, import_media takes a .cube file)'}`;
}

const triple = (value: unknown): ColorTriple | null => {
  if (typeof value === 'number' && Number.isFinite(value)) return [value, value, value];
  if (Array.isArray(value) && value.length === 3 && value.every((part) => typeof part === 'number' && Number.isFinite(part))) return value as ColorTriple;
  return null;
};

export function clipColorPatch(document: Pick<EditorDocumentV2, 'luts'>, current: ShotFilter | null, item: Input, source: ShotFilter | null): { color: ShotFilter | null; notes: string[] } | { error: string; path: string } {
  const notes: string[] = [];
  const { portrait: _theirs, effects: _theirEffects, ...base } = item.reset === true ? {} : item.copyFrom !== undefined ? source ?? {} : current ?? {};
  let next: ShotFilter = { ...base, ...(current?.portrait ? { portrait: current.portrait } : {}), ...(current?.effects ? { effects: current.effects } : {}) };
  for (const key of CLIP_COLOR_SCALARS) {
    const value = item[key];
    if (value === undefined) continue;
    if (typeof value !== 'number' || !Number.isFinite(value)) return { error: `${key} is a number`, path: key };
    const [lo, hi] = COLOR_LIMITS[key];
    if (value < lo || value > hi) notes.push(`${key} ${value} held at ${Math.min(hi, Math.max(lo, value))} (range ${lo}…${hi})`);
    next = { ...next, [key]: value };
  }
  for (const key of CLIP_COLOR_TRIPLES) {
    if (item[key] === undefined) continue;
    const value = triple(item[key]);
    if (!value) return { error: `${key} is one number or [r, g, b]`, path: key };
    next = { ...next, [key]: value };
  }
  for (const key of ['input', 'lut'] as const) {
    const value = item[key];
    if (value === undefined) continue;
    if (value === null || value === 'none') {
      const { [key]: _drop, ...rest } = next;
      next = rest;
      continue;
    }
    if (typeof value !== 'string') return { error: `${key} is a LUT ref or "none"`, path: key };
    const problem = lutRefProblem(document, value);
    if (problem) return { error: problem, path: key };
    if (key === 'input' && LOOK_LUT_REFS.includes(value)) notes.push(`${value} is a look, set as the camera LUT: it runs before the grade`);
    if (key === 'lut' && CAMERA_LUT_REFS.includes(value)) notes.push(`${value} converts camera log footage; as the look LUT it runs after the grade, use input for it`);
    next = { ...next, [key]: value };
  }
  return { color: normalizeColor(next), notes };
}

export function describeColor(color: ShotFilter | null): string {
  if (!color) return 'no grade';
  const parts: string[] = [];
  if (color.input) parts.push(`camera ${color.input}`);
  for (const key of CLIP_COLOR_SCALARS) if (color[key] !== undefined && !(key === 'lutMix')) parts.push(`${key} ${color[key]}`);
  for (const key of CLIP_COLOR_TRIPLES) if (color[key]) parts.push(`${key} [${color[key]!.join(', ')}]`);
  if (color.lut) parts.push(`look ${color.lut}${color.lutMix !== undefined ? ` at ${color.lutMix}` : ''}`);
  return parts.join(', ');
}
