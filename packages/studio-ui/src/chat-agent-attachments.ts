import type { ChatAgentImage } from '@pireel/studio-ui/chat-agents';

export type AttachmentKind = 'image' | 'video' | 'audio' | 'text' | 'file';

export interface PendingAttachment {
  id: string;
  file: File;
  kind: AttachmentKind;
  preview?: string;
}

export interface PreparedAttachments {
  images: Array<{ name: string; image: ChatAgentImage; preview: string }>;
  media: Array<{ name: string; assetId: string; kind: 'video' | 'audio' | 'image'; durationSec?: number }>;
  texts: Array<{ name: string; content: string; truncated: boolean }>;
  files: Array<{ name: string; path: string }>;
}

export const NO_ATTACHMENTS: PreparedAttachments = { images: [], media: [], texts: [], files: [] };

export const MAX_IMAGE_ATTACHMENTS = 12;
const TEXT_EXTENSIONS = /\.(txt|md|markdown|srt|vtt|csv|json)$/i;
export const MAX_TEXT_CHARS = 120_000;
const MAX_IMAGE_SIDE = 2048;
const PREVIEW_SIDE = 240;

export function attachmentKind(file: Pick<File, 'name' | 'type'>): AttachmentKind {
  if (file.type.startsWith('image/')) return 'image';
  if (file.type.startsWith('video/') || /\.(mp4|mov|m4v|webm|mkv)$/i.test(file.name)) return 'video';
  if (file.type.startsWith('audio/') || /\.(mp3|wav|m4a|aac|flac|ogg)$/i.test(file.name)) return 'audio';
  if (file.type.startsWith('text/') || file.type === 'application/json' || TEXT_EXTENSIONS.test(file.name)) return 'text';
  return 'file';
}

export async function readTextAttachment(file: File): Promise<{ content: string; truncated: boolean }> {
  const text = await file.text();
  return text.length > MAX_TEXT_CHARS ? { content: text.slice(0, MAX_TEXT_CHARS), truncated: true } : { content: text, truncated: false };
}

export function oversizedText(texts: PreparedAttachments['texts']): string | null {
  const cut = texts.find((file) => file.truncated);
  if (cut) return cut.name;
  if (texts.reduce((sum, file) => sum + file.content.length, 0) <= MAX_TEXT_CHARS) return null;
  return texts.reduce((longest, file) => (file.content.length > longest.content.length ? file : longest)).name;
}

export async function prepareImage(file: File): Promise<{ image: ChatAgentImage; preview: string }> {
  const bitmap = await createImageBitmap(file);
  try {
    const png = file.type === 'image/png';
    const image = await encode(bitmap, MAX_IMAGE_SIDE, png ? 'image/png' : 'image/jpeg');
    const preview = await encode(bitmap, PREVIEW_SIDE, 'image/jpeg');
    return { image: { data: image.split(',')[1]!, mimeType: png ? 'image/png' : 'image/jpeg' }, preview };
  } finally {
    bitmap.close();
  }
}

export async function imagePreview(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    return await encode(bitmap, PREVIEW_SIDE, 'image/jpeg');
  } finally {
    bitmap.close();
  }
}

async function encode(bitmap: ImageBitmap, side: number, type: 'image/png' | 'image/jpeg'): Promise<string> {
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d')!;
  if (type === 'image/jpeg') {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
  }
  context.drawImage(bitmap, 0, 0, width, height);
  return canvas.toDataURL(type, 0.9);
}
