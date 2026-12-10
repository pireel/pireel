
import { studioProviders, type KeptMedia } from '@pireel/studio-engine/providers';
import { endMediaDownload, noteMediaDownload } from '@pireel/studio-ui/media-downloads';
import type { LocalAssetIndexEntry } from '@pireel/studio-engine/project-types';
import { fileNameFromSig, fileSig, isContentSig, rememberDurableFileSig, sigSize } from '@pireel/studio-ui/media';

export interface SaveLocalVideoOptions {
  pinned?: boolean;
  onProgress?: (fraction: number) => void;
  origin?: 'library' | 'generated';
  source?: string;
}

const PROGRESS_SLICE_BYTES = 16 * 1024 * 1024;

const fileOrigins = new WeakMap<File, string>();
export function markFileOrigin<T extends File>(file: T, origin: string): T {
  fileOrigins.set(file, origin);
  return file;
}
export function fileOrigin(file: File): string | undefined {
  return fileOrigins.get(file);
}

const keptMedia = (): KeptMedia => studioProviders().localBytes.keep;

async function keepFile(kept: KeptMedia, file: File, sig: string, options?: SaveLocalVideoOptions): Promise<boolean> {
  try {
    if ((isContentSig(sig) && (await kept.link(file, sig))) || (await kept.has(sig))) {
      options?.onProgress?.(1);
      return true;
    }
    const aligned = alignFileToSig(file, sig);
    const sink = await kept.open({
      sig, name: aligned.name, type: aligned.type, lastModified: aligned.lastModified, expectedSize: aligned.size,
      ...(options?.origin ? { origin: options.origin } : {}),
      ...(options?.source && /^https?:\/\//.test(options.source) ? { source: options.source.slice(0, 2000) } : {}),
    });
    try {
      for (let at = 0; at < aligned.size; at += PROGRESS_SLICE_BYTES) {
        await sink.write(new Uint8Array(await aligned.slice(at, at + PROGRESS_SLICE_BYTES).arrayBuffer()));
        options?.onProgress?.(Math.min(1, (at + PROGRESS_SLICE_BYTES) / aligned.size));
      }
    } catch (error) {
      await sink.abort().catch(() => {});
      throw error;
    }
    const done = await sink.finish();
    if (done) options?.onProgress?.(1);
    return done;
  } catch (error) {
    console.warn('[studio/local-media] the app could not keep the file', error);
    return false;
  }
}

export function saveLocalVideo(file: File, sig: string, options?: SaveLocalVideoOptions): Promise<boolean> {
  return keepFile(keptMedia(), file, sig, options);
}

interface SaveLocalStreamOptions {
  name: string;
  type?: string;
  expectedSize?: number | null;
  pinned?: boolean;
  origin?: 'library' | 'generated';
  source?: string;
}

async function consumeLocalStream(
  stream: ReadableStream<Uint8Array<ArrayBuffer>>,
  expectedSize: number | null,
  write?: (chunk: Uint8Array<ArrayBuffer>) => Promise<void>,
  onReceived?: (received: number) => void,
): Promise<number> {
  const reader = stream.getReader();
  let received = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      received += value.byteLength;
      onReceived?.(received);
      if (expectedSize != null && received > expectedSize) {
        throw new Error(
          `local fetch size mismatch: expected ${expectedSize}, received more than ${expectedSize}`,
        );
      }
      await write?.(value);
    }
    if (expectedSize != null && received !== expectedSize) {
      throw new Error(`local fetch size mismatch: expected ${expectedSize}, received ${received}`);
    }
    return received;
  } catch (error) {
    try {
      await reader.cancel(error);
    } catch {
    }
    throw error;
  } finally {
    reader.releaseLock();
  }
}

export function saveLocalStream(
  stream: ReadableStream<Uint8Array<ArrayBuffer>>,
  sig: string,
  options: SaveLocalStreamOptions,
): Promise<File> {
  return keepStream(keptMedia(), stream, sig, options);
}

async function keepStream(kept: KeptMedia, stream: ReadableStream<Uint8Array<ArrayBuffer>>, sig: string, options: SaveLocalStreamOptions): Promise<File> {
  const total = options.expectedSize ?? sigSize(sig) ?? null;
  const expectedSize = options.expectedSize ?? null;
  noteMediaDownload(sig, 0, total);
  try {
    const arrived = (received: number) => noteMediaDownload(sig, received, total);
    if (expectedSize != null && (await kept.has(sig))) {
      await consumeLocalStream(stream, expectedSize, undefined, arrived);
    } else {
      const sigParts = sig.split(':');
      const sigMtime = isContentSig(sig) ? Number.NaN : Number(sigParts[sigParts.length - 1]);
      const sink = await kept.open({
        sig,
        name: options.name || 'import',
        type: options.type || 'application/octet-stream',
        lastModified: Number.isSafeInteger(sigMtime) && sigMtime >= 0 ? sigMtime : Date.now(),
        expectedSize,
        ...(options.origin ? { origin: options.origin } : {}),
        ...(options.source && /^https?:\/\//.test(options.source) ? { source: options.source.slice(0, 2000) } : {}),
      });
      try {
        await consumeLocalStream(stream, expectedSize, (chunk) => sink.write(chunk), arrived);
      } catch (error) {
        await sink.abort().catch(() => {});
        throw error;
      }
      if (!(await sink.finish())) throw new Error('local fetch size mismatch: the kept file is not the size expected');
    }
    const file = await loadFromDeviceProvider(sig);
    if (!file) throw new Error('the kept file could not be read back');
    return markFileOrigin(file, 'kept-stream');
  } finally {
    endMediaDownload(sig);
  }
}

export async function hasLocalVideo(sig: string): Promise<boolean> {
  return keptMedia().has(sig).catch(() => false);
}

async function loadFromDeviceProvider(sig: string): Promise<File | null> {
  try {
    const found = await studioProviders().localBytes.resolve(sig);
    if (!found) return null;
    if (found instanceof File) return alignFileToSig(found, sig);
    const response = await fetch(found.url);
    if (!response.ok) return null;
    const bytes = await response.blob();
    return alignFileToSig(new File([bytes], fileNameFromSig(sig) || found.name || 'media', { type: bytes.type === 'application/octet-stream' ? '' : bytes.type }), sig);
  } catch {
    return null;
  }
}

export function loadLocalVideo(sig: string): Promise<File | null> {
  return loadFromDeviceProvider(sig);
}

export interface ResolveAssetBytesOptions {
  deviceOnly?: boolean;
  projectId?: string;
}

type AssetBytesEntry = Pick<LocalAssetIndexEntry, 'assetId' | 'contentSig' | 'cloudKey' | 'label'>;

export async function resolveAssetBytes(entry: AssetBytesEntry, options?: ResolveAssetBytesOptions): Promise<File | null> {
  const sig = entry.contentSig;
  const device = await loadLocalVideo(sig);
  if (device) return device;
  if (options?.deviceOnly || !entry.cloudKey) return null;
  const fetched = await studioProviders().accountMedia.fetch(sig, { cloudKey: entry.cloudKey, label: entry.label });
  if (!fetched) return null;
  const aligned = alignFileToSig(fetched, sig, entry.label);
  await saveLocalVideo(aligned, sig);
  return aligned;
}

export async function resolveAssetPreview(entry: AssetBytesEntry, options?: ResolveAssetBytesOptions): Promise<{ file: File | null; url: string | null }> {
  const file = await resolveAssetBytes(entry, { ...options, deviceOnly: true });
  const url = !file && entry.cloudKey
    ? await studioProviders().accountMedia.previewUrl(entry.contentSig, { cloudKey: entry.cloudKey })
    : null;
  return { file, url };
}

export function loadLocalAssetFile(projectId: string | undefined, entry: AssetBytesEntry): Promise<File | null> {
  return resolveAssetBytes(entry, { projectId });
}

export function alignFileToSig(f: File, sig: string, label?: string): File {
  const size = sigSize(sig);
  if (size != null && f.size !== size) return f;
  if (isContentSig(sig)) {
    if (label && f.name !== label) return rememberDurableFileSig(new File([f], label, { type: f.type, lastModified: f.lastModified }), sig);
    return rememberDurableFileSig(f, sig);
  }
  const p = sig.split(':');
  const mt = Number(p[p.length - 1]);
  if (p.length < 3 || !Number.isFinite(mt)) {
    if (label && f.name !== label) return rememberDurableFileSig(new File([f], label, { type: f.type, lastModified: f.lastModified }), sig);
    return rememberDurableFileSig(f, sig);
  }
  if (fileSig(f) === sig) return rememberDurableFileSig(f, sig);
  return rememberDurableFileSig(
    new File([f], fileNameFromSig(sig), { type: f.type, lastModified: mt }),
    sig,
  );
}

export async function deleteLocalVideo(sig: string): Promise<void> {
  await keptMedia().remove(sig).catch(() => {});
}
