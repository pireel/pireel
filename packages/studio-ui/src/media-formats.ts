import { studioProviders } from '@pireel/studio-engine/providers';

export type MediaKind = 'video' | 'image' | 'audio';

const PAGE: Record<MediaKind, readonly string[]> = {
  video: ['mp4', 'mov', 'm4v', 'webm', 'mkv', 'avi'],
  image: ['jpg', 'jpeg', 'png', 'webp', 'gif', 'avif', 'bmp'],
  audio: ['mp3', 'wav', 'm4a', 'aac', 'flac', 'ogg', 'opus'],
};

const HOST: Record<MediaKind, readonly string[]> = {
  video: ['mts', 'm2ts', 'mxf'],
  image: [],
  audio: ['aif', 'aiff'],
};

export const STILL_EXTENSIONS: readonly string[] = ['heic', 'heif'];

export function mediaExtensions(kind: MediaKind): string[] {
  const host = studioProviders();
  return [...PAGE[kind], ...(host.hostVideo ? HOST[kind] : []), ...(kind === 'image' ? STILL_EXTENSIONS : [])];
}

export function needsStill(file: Pick<File, 'name' | 'type'>): boolean {
  const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase();
  return (STILL_EXTENSIONS.includes(extension ?? '') || file.type === 'image/heic' || file.type === 'image/heif');
}

export function mediaKindOfName(name: string): MediaKind | null {
  const extension = /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase();
  if (!extension) return null;
  for (const kind of ['video', 'image', 'audio'] as const) if (mediaExtensions(kind).includes(extension)) return kind;
  return null;
}

export function mediaAccept(...kinds: MediaKind[]): string {
  return kinds.flatMap((kind) => [`${kind}/*`, ...mediaExtensions(kind).map((extension) => `.${extension}`)]).join(',');
}
