import { colorLutRefs, gradeIsNeutral, type LutLookup } from '@pireel/studio-engine/color-grade';
import { parseCube, type LutData } from '@pireel/studio-engine/color-lut';
import { builtinLut } from '@pireel/studio-engine/color-luts';
import type { ShotFilter } from '@pireel/studio-engine/composition';
import type { EditorDocumentV2, EditorLut } from '@pireel/studio-engine/editor-document/types';
import { studioProviders } from '@pireel/studio-engine/providers';
import { createColorNode, type ColorNode, type ColorSource } from './color-node';

const MAX_CUSTOM_LUTS = 256;
const custom = new Map<string, LutData>();
const loading = new Map<string, Promise<LutData | null>>();
const listeners = new Set<() => void>();

export const lutLookup: LutLookup = (ref) => {
  if (ref.startsWith('builtin:')) return builtinLut(ref.slice(8));
  const hit = custom.get(ref);
  if (!hit) return null;
  custom.delete(ref);
  custom.set(ref, hit);
  return hit;
};

export function onLutsLoaded(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function rememberLut(ref: string, lut: LutData): void {
  custom.delete(ref);
  custom.set(ref, lut);
  while (custom.size > MAX_CUSTOM_LUTS) custom.delete(custom.keys().next().value!);
  for (const listener of listeners) listener();
}

let project: string | null = null;
export function setLutProject(projectId: string | null): void {
  project = projectId;
}

async function lutBytes(entry: EditorLut): Promise<string | null> {
  const providers = studioProviders();
  if (entry.file && project) {
    const text = await providers.projectLuts.read(project, entry.file);
    if (text) return text;
  }
  const sig = entry.locator.localSig;
  if (sig) {
    const local = await providers.localBytes.resolve(sig).catch(() => null);
    if (local instanceof File) return local.text();
    if (local && 'url' in local) return fetch(local.url).then((r) => (r.ok ? r.text() : null)).catch(() => null);
  }
  if (entry.locator.remoteUrl) return fetch(entry.locator.remoteUrl).then((r) => (r.ok ? r.text() : null)).catch(() => null);
  return null;
}

export function loadLut(ref: string, document: Pick<EditorDocumentV2, 'luts'> | null | undefined): Promise<LutData | null> {
  const known = lutLookup(ref);
  if (known) return Promise.resolve(known);
  const entry = ref.startsWith('lut:') ? document?.luts?.[ref.slice(4)] : undefined;
  if (!entry) return Promise.resolve(null);
  const pending = loading.get(ref);
  if (pending) return pending;
  const work = lutBytes(entry)
    .then((text) => (text ? parseCube(text) : null))
    .catch((error: unknown) => {
      console.warn('[studio] a LUT could not be read', ref, error);
      return null;
    })
    .then((lut) => {
      loading.delete(ref);
      if (lut) rememberLut(ref, lut);
      return lut;
    });
  loading.set(ref, work);
  return work;
}

export async function loadLutsFor(colors: Iterable<ShotFilter | null | undefined>, document: Pick<EditorDocumentV2, 'luts'> | null | undefined): Promise<void> {
  const refs = new Set<string>();
  for (const color of colors) for (const ref of colorLutRefs(color)) refs.add(ref);
  await Promise.all([...refs].map((ref) => loadLut(ref, document)));
}

let node: ColorNode | null | undefined;
function colorNode(): ColorNode | null {
  if (node === undefined || node?.lost()) node = createColorNode();
  return node;
}

export function releaseColorNode(options?: { clearLuts?: boolean }): void {
  if (node) node.dispose();
  node = undefined;
  if (options?.clearLuts) custom.clear();
}

export function gradedBitmap(source: ColorSource, width: number, height: number, color: ShotFilter | null | undefined): ImageBitmap | null {
  if (gradeIsNeutral(color)) return null;
  const graded = colorNode()?.bitmap(source, width, height, color, lutLookup) ?? null;
  if (!graded && node?.lost()) node = undefined;
  return graded;
}

export function gradedCanvas(source: ColorSource, width: number, height: number, color: ShotFilter | null | undefined): OffscreenCanvas | HTMLCanvasElement | null {
  if (gradeIsNeutral(color)) return null;
  const current = colorNode();
  if (!current?.render(source, width, height, color, lutLookup)) {
    if (current?.lost()) node = undefined;
    return null;
  }
  return current.canvas;
}

type DrawContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export interface Drawable { draw: (ctx: DrawContext, x: number, y: number, width: number, height: number) => void }

export function gradedDrawable(sample: Drawable, width: number, height: number, color: ShotFilter | null | undefined, stage = new OffscreenCanvas(2, 2)): Drawable {
  if (gradeIsNeutral(color)) return sample;
  const w = Math.max(1, Math.round(width));
  const h = Math.max(1, Math.round(height));
  if (stage.width !== w) stage.width = w;
  if (stage.height !== h) stage.height = h;
  const g = stage.getContext('2d');
  if (!g) return sample;
  g.clearRect(0, 0, w, h);
  sample.draw(g, 0, 0, w, h);
  const graded = gradedCanvas(stage, w, h, color);
  if (!graded) return sample;
  g.clearRect(0, 0, w, h);
  g.drawImage(graded, 0, 0);
  return { draw: (ctx, x, y, dw, dh) => ctx.drawImage(stage, x, y, dw, dh) };
}
