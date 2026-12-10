
import type { ToolFrameImage } from '@pireel/studio-engine/prompts';
import { sendToAccount } from '@pireel/studio-ui/cloud-media';
import { durableFileSig } from '@pireel/studio-ui/media-ai';

function decodeDataUrl(dataUrl: string): { bytes: Uint8Array; mimeType: string; base64: string } | null {
  const comma = dataUrl.indexOf(',');
  if (!dataUrl.startsWith('data:') || comma < 0) return null;
  const header = dataUrl.slice(5, comma);
  const base64 = dataUrl.slice(comma + 1);
  const mimeType = header.split(';')[0] || 'image/jpeg';
  try {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return { bytes, mimeType, base64 };
  } catch {
    return null;
  }
}

let inlineDepth = 0;

export async function withInlineToolFrames<T>(run: () => Promise<T>): Promise<T> {
  inlineDepth += 1;
  try {
    return await run();
  } finally {
    inlineDepth -= 1;
  }
}

export async function cloudToolFrame(
  dataUrl: string,
  size?: { width?: number; height?: number },
  options?: { signal?: AbortSignal },
): Promise<ToolFrameImage> {
  const decoded = decodeDataUrl(dataUrl);
  const dims = {
    ...(size?.width ? { width: size.width } : {}),
    ...(size?.height ? { height: size.height } : {}),
  };
  if (!decoded) return { mimeType: 'image/jpeg', data: dataUrl.slice(dataUrl.indexOf(',') + 1), ...dims };
  const inline: ToolFrameImage = { mimeType: decoded.mimeType, data: decoded.base64, ...dims };
  if (typeof fetch !== 'function' || inlineDepth > 0) return inline;
  try {
    const file = new File([decoded.bytes as BlobPart], 'frame.jpg', { type: decoded.mimeType });
    const sig = await durableFileSig(file);
    const stored = await sendToAccount(file, sig, options);
    return stored ? { mimeType: decoded.mimeType, key: stored.key, ...dims } : inline;
  } catch {
    return inline;
  }
}
