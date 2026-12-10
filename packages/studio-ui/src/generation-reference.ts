
import { imageThumb } from '@pireel/ui/image-url';
import type { EditorMediaAsset } from '@pireel/studio-engine/editor-document';
import type { LocalAssetIndexEntry } from '@pireel/studio-engine/project-dto';
import { resolveLocalAssetReference } from '@pireel/studio-ui/studio-tool-input-references';

export interface GenerationReferenceDeps {
  localAssets: readonly LocalAssetIndexEntry[];
  documentAssets: Readonly<Record<string, EditorMediaAsset>>;
  presign: (key: string) => Promise<string | null>;
}

const FETCHABLE = /^(https?:|data:)/i;

async function keyToUrl(key: string, deps: GenerationReferenceDeps): Promise<string | null> {
  if (key.startsWith('studio-src/')) return deps.presign(key);
  return imageThumb(key, 'original');
}

export async function resolveGenerationReferences(
  refs: unknown,
  deps: GenerationReferenceDeps,
  max: number,
): Promise<{ urls: string[]; unresolved: string[] }> {
  const urls: string[] = [];
  const unresolved: string[] = [];
  const list = Array.isArray(refs) ? refs.filter((value): value is string => typeof value === 'string' && value.trim().length > 0).slice(0, max) : [];
  for (const raw of list) {
    const ref = raw.trim();
    if (FETCHABLE.test(ref)) {
      urls.push(ref);
      continue;
    }
    const local = resolveLocalAssetReference(ref, deps.localAssets);
    if (local?.cloudKey) {
      const url = await keyToUrl(local.cloudKey, deps);
      if (url) {
        urls.push(url);
        continue;
      }
    }
    const bare = ref.startsWith('local:') ? ref.slice('local:'.length) : ref.replace(/^@/, '');
    const asset = deps.documentAssets[bare] ?? (local ? deps.documentAssets[local.assetId] : undefined);
    if (asset?.locator.cloudKey) {
      const url = await keyToUrl(asset.locator.cloudKey, deps);
      if (url) {
        urls.push(url);
        continue;
      }
    }
    if (asset?.locator.remoteUrl && FETCHABLE.test(asset.locator.remoteUrl)) {
      urls.push(asset.locator.remoteUrl);
      continue;
    }
    unresolved.push(ref);
  }
  return { urls, unresolved };
}

export function unresolvedReferenceRefusal(unresolved: readonly string[]): { ok: false; error: string; data: { fix: string; unresolvedReferences: string[] } } | null {
  if (!unresolved.length) return null;
  return {
    ok: false,
    error: 'unresolved_generation_reference',
    data: {
      fix: `Nothing was started or charged. Not an asset of this project with a file, nor a URL: ${unresolved.map((ref) => `"${ref}"`).join(', ')}. Pass an asset id from get_state or a URL, or leave it out if the creator agrees.`,
      unresolvedReferences: [...unresolved],
    },
  };
}

export async function resolveGenerationSourceFrame(
  value: unknown,
  deps: {
    assets: Readonly<Record<string, EditorMediaAsset>>;
    load: (asset: EditorMediaAsset) => Promise<{ file: File | null; reason?: string }>;
    capture: (file: File, sourceSec: number, width: number) => Promise<Blob | null>;
    upload: (blob: Blob) => Promise<string | null>;
    signal?: AbortSignal;
  },
): Promise<{ url: string; assetId: string; sourceSec: number }> {
  const frame = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const assetId = typeof frame.assetId === 'string' ? frame.assetId : '';
  const asset = deps.assets[assetId];
  const sourceSec = frame.sourceSec;
  if (!asset || asset.kind !== 'video') throw new Error('sourceFrame needs an actual project video assetId.');
  if (typeof sourceSec !== 'number' || !Number.isFinite(sourceSec) || sourceSec < 0 || asset.metadata.durationSec !== undefined && sourceSec >= asset.metadata.durationSec) throw new Error('sourceFrame.sourceSec must be within the video source, not timeline frames.');
  deps.signal?.throwIfAborted();
  const source = await deps.load(asset);
  if (!source.file) throw new Error(source.reason || 'Source video bytes are unavailable; restore this file before generating its cover.');
  const blob = await deps.capture(source.file, sourceSec, Math.min(1920, asset.metadata.width || 1280));
  deps.signal?.throwIfAborted();
  if (!blob) throw new Error('Could not decode the selected source frame. No generation was started.');
  const url = await deps.upload(blob);
  deps.signal?.throwIfAborted();
  if (!url || !/^https?:\/\//i.test(url)) throw new Error('Could not prepare a fetchable source frame. No generation was started.');
  return { url, assetId, sourceSec };
}

export interface GenerationEdgeFrameDeps {
  timelineFrames: number;
  composed: (frame: number) => Promise<Blob | null>;
  source: (value: { assetId: string; sourceSec: number }) => Promise<string>;
  reference: (ref: string) => Promise<string | null>;
  upload: (blob: Blob) => Promise<string | null>;
}

export function planGenerationEdgeFrame(name: 'firstFrame' | 'lastFrame', value: unknown, deps: GenerationEdgeFrameDeps): (() => Promise<string>) | undefined {
  if (value === undefined || value === null) return undefined;
  const given = typeof value === 'object' ? value as Record<string, unknown> : {};
  if ([given.frame, given.assetId, given.image].filter((part) => part !== undefined).length !== 1) throw new Error(`${name} takes exactly one of frame, assetId (+sourceSec) or image.`);
  if (given.frame !== undefined) {
    const frame = given.frame;
    if (typeof frame !== 'number' || !Number.isInteger(frame) || frame < 0) throw new Error(`${name}.frame is a timeline frame number.`);
    if (frame >= deps.timelineFrames) throw new Error(`${name}.frame ${frame} is past the end of the timeline (${deps.timelineFrames} frames; the last one is ${Math.max(0, deps.timelineFrames - 1)}).`);
    return async () => {
      const blob = await deps.composed(frame);
      if (!blob) throw new Error(`${name}: the picture at frame ${frame} could not be rendered.`);
      const url = await deps.upload(blob);
      if (!url || !FETCHABLE.test(url)) throw new Error(`${name}: the picture at frame ${frame} could not be prepared for the generator.`);
      return url;
    };
  }
  if (given.sourceSec !== undefined) {
    const { assetId, sourceSec } = given;
    if (typeof assetId !== 'string' || typeof sourceSec !== 'number') throw new Error(`${name}: assetId is a project video and sourceSec a number of source seconds.`);
    return () => deps.source({ assetId, sourceSec });
  }
  const ref = given.assetId ?? given.image;
  if (typeof ref !== 'string' || !ref.trim()) throw new Error(`${name}: pass an image asset id, a URL or a file path.`);
  return async () => {
    const url = await deps.reference(ref.trim());
    if (!url) throw new Error(`${name}: "${ref}" is not an image of this project with a file, nor a URL.`);
    return url;
  };
}

export async function resolveGenerationEdgeFrame(name: 'firstFrame' | 'lastFrame', value: unknown, deps: GenerationEdgeFrameDeps): Promise<string | undefined> {
  return planGenerationEdgeFrame(name, value, deps)?.();
}
