'use client';


import { BufferTarget, StreamTarget, type StreamTargetChunk, type Target } from 'mediabunny';

export interface ExportFileSink {
  target: Target;
  streamed: boolean;
  finish(): Promise<Blob>;
  discard(): Promise<void>;
}

const EXPORT_DIR = 'exports';
const STALE_MS = 24 * 60 * 60 * 1000;

const privateFiles = new WeakMap<Blob, () => Promise<void>>();
const chosenFiles = new WeakSet<Blob>();

export function exportSavedToChosenFile(blob: Blob): boolean {
  return chosenFiles.has(blob);
}

export function releaseExportFile(blob: Blob | null | undefined): void {
  if (!blob) return;
  const remove = privateFiles.get(blob);
  if (!remove) return;
  privateFiles.delete(blob);
  void remove().catch(() => {});
}

export async function exportFileReadable(blob: Blob): Promise<boolean> {
  try {
    await blob.slice(0, 1).arrayBuffer();
    return true;
  } catch {
    return false;
  }
}

const canWriteFiles = () =>
  typeof FileSystemFileHandle !== 'undefined' && typeof FileSystemFileHandle.prototype.createWritable === 'function';

function fileTarget(writable: FileSystemWritableFileStream): Target {
  return new StreamTarget(
    new WritableStream<StreamTargetChunk>({
      write: (chunk) => writable.write(chunk),
    }),
    { chunked: true },
  );
}

async function privateDirectory(): Promise<FileSystemDirectoryHandle | null> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage?.getDirectory || !canWriteFiles()) return null;
    return await (await navigator.storage.getDirectory()).getDirectoryHandle(EXPORT_DIR, { create: true });
  } catch {
    return null;
  }
}

async function clearStalePrivateFiles(directory: FileSystemDirectoryHandle): Promise<void> {
  try {
    const names = (directory as unknown as { keys?: () => AsyncIterable<string> }).keys?.();
    if (!names) return;
    const cutoff = Date.now() - STALE_MS;
    for await (const name of names) {
      try {
        const file = await (await directory.getFileHandle(name)).getFile();
        if (file.lastModified < cutoff) await directory.removeEntry(name);
      } catch {}
    }
  } catch {}
}

async function chosenFileSink(handle: FileSystemFileHandle): Promise<ExportFileSink | null> {
  let writable: FileSystemWritableFileStream;
  let createdHere = false;
  try {
    createdHere = (await handle.getFile()).size === 0;
    writable = await handle.createWritable();
  } catch {
    return null;
  }
  return {
    target: fileTarget(writable),
    streamed: true,
    finish: async () => {
      await writable.close();
      const file = await handle.getFile();
      chosenFiles.add(file);
      return file;
    },
    discard: async () => {
      await writable.abort().catch(() => {});
      if (createdHere) await (handle as FileSystemFileHandle & { remove?: () => Promise<void> }).remove?.().catch(() => {});
    },
  };
}

async function privateFileSink(mime: string, extension: string): Promise<ExportFileSink | null> {
  const directory = await privateDirectory();
  if (!directory) return null;
  void clearStalePrivateFiles(directory);
  const name = `export-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}.${extension}`;
  let writable: FileSystemWritableFileStream;
  let handle: FileSystemFileHandle;
  try {
    handle = await directory.getFileHandle(name, { create: true });
    writable = await handle.createWritable();
  } catch {
    await directory.removeEntry(name).catch(() => {});
    return null;
  }
  const remove = () => directory.removeEntry(name);
  return {
    target: fileTarget(writable),
    streamed: true,
    finish: async () => {
      await writable.close();
      const stored = await handle.getFile();
      const file = stored.type === mime ? stored : new File([stored], name, { type: mime, lastModified: stored.lastModified });
      privateFiles.set(file, remove);
      return file;
    },
    discard: async () => {
      await writable.abort().catch(() => {});
      await remove().catch(() => {});
    },
  };
}

function memorySink(mime: string): ExportFileSink {
  const target = new BufferTarget();
  return {
    target,
    streamed: false,
    finish: async () => new Blob([target.buffer!], { type: mime }),
    discard: async () => {},
  };
}

export async function openExportFileSink(options: { mime: string; extension: string; saveTo?: FileSystemFileHandle | null }): Promise<ExportFileSink> {
  const chosen = options.saveTo && canWriteFiles() ? await chosenFileSink(options.saveTo) : null;
  return chosen ?? (await privateFileSink(options.mime, options.extension)) ?? memorySink(options.mime);
}

export const exportVideoPacketLimit = (frames: number) => frames + 64;
export const exportAudioPacketLimit = (durationSec: number) => Math.ceil((Math.max(0, durationSec) * 48000) / 1024 * 1.5) + 1024;
