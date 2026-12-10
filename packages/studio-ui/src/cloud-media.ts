import { editorRequest } from '@pireel/studio-ui/host-request';
import { imageThumb } from '@pireel/ui/image-url';
import { materializeRemoteMedia } from '@pireel/studio-ui/remote-media';

export interface SendToAccountOptions {
  onProgress?: (fraction: number) => void;
  signal?: AbortSignal;
}

function putWithProgress(url: string, file: File, headers: Record<string, string>, options?: SendToAccountOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (options?.signal?.aborted) { resolve(false); return; }
    if (typeof XMLHttpRequest === 'undefined') {
      editorRequest(url, { method: 'PUT', headers, body: file, signal: options?.signal })
        .then((response) => resolve(response.ok))
        .catch(() => resolve(false));
      return;
    }
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', url);
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && event.total > 0) options?.onProgress?.(Math.min(1, event.loaded / event.total));
    };
    xhr.onload = () => resolve(xhr.status >= 200 && xhr.status < 300);
    xhr.onerror = () => resolve(false);
    xhr.onabort = () => resolve(false);
    options?.signal?.addEventListener('abort', () => xhr.abort(), { once: true });
    xhr.send(file);
  });
}

const mediaContentType = (file: File): string => {
  if (file.type.startsWith('video/') || file.type.startsWith('audio/') || file.type.startsWith('image/')) return file.type;
  const extension = file.name.split('.').pop()?.toLowerCase();
  const types: Record<string, string> = {
    jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp',
    gif: 'image/gif', avif: 'image/avif', bmp: 'image/bmp',
    mp3: 'audio/mpeg', m4a: 'audio/mp4', wav: 'audio/wav', aac: 'audio/aac',
    flac: 'audio/flac', ogg: 'audio/ogg', opus: 'audio/ogg',
    mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', m4v: 'video/mp4',
    mkv: 'video/x-matroska', avi: 'video/x-msvideo',
  };
  if (extension && types[extension]) return types[extension]!;
  return 'video/mp4';
};

const PUT_ATTEMPTS = 4;

async function postMedia(body: Record<string, unknown>, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const response = await editorRequest('/api/studio/media', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal });
  const result = await response.json().catch(() => ({})) as Record<string, unknown>;
  if (!response.ok) throw new Error(`media ${String(body.action)}: ${typeof result.error === 'string' ? result.error : `HTTP ${response.status}`}`);
  return result;
}

async function putWithRetry(url: string, body: File, headers: Record<string, string>, options: SendToAccountOptions | undefined) {
  for (let attempt = 1; attempt <= PUT_ATTEMPTS; attempt++) {
    options?.signal?.throwIfAborted();
    if (await putWithProgress(url, body, headers, options)) return;
    if (attempt < PUT_ATTEMPTS) await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** (attempt - 1)));
  }
  options?.signal?.throwIfAborted();
  throw new Error(`upload failed after ${PUT_ATTEMPTS} attempts`);
}

export async function sendToAccount(file: File, sig: string, options?: SendToAccountOptions): Promise<{ key: string } | null> {
  try {
    const contentType = mediaContentType(file);
    const j = await postMedia({ action: 'put', sig, size: file.size, content_type: contentType }, options?.signal) as { key: string; url?: string; already?: boolean; content_type?: string };
    if (j.already) {
      options?.onProgress?.(1);
      return { key: j.key };
    }
    if (!j.url) return null;
    await putWithRetry(j.url, file, { 'Content-Type': j.content_type ?? contentType, 'Cache-Control': 'public, max-age=2592000, immutable' }, options);
    return { key: j.key };
  } catch (error) {
    if (!options?.signal?.aborted) console.warn('[cloud-media] the file could not be sent', error instanceof Error ? error.message : error);
    return null;
  }
}

export async function accountMediaPreviewUrl(sig: string, options: { cloudKey: string }): Promise<string | null> {
  if (!options.cloudKey.startsWith('studio-src/')) return imageThumb(options.cloudKey, 'original');
  try {
    const response = await editorRequest('/api/studio/media', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'get', sig, key: options.cloudKey }),
    });
    if (!response.ok) return null;
    const result = await response.json() as { url?: string };
    return typeof result.url === 'string' ? result.url : null;
  } catch {
    return null;
  }
}

export async function fetchAccountMedia(sig: string, options: { cloudKey: string; label?: string }): Promise<File | null> {
  try {
    if (!options.cloudKey.startsWith('studio-src/')) {
      const materialized = await materializeRemoteMedia(imageThumb(options.cloudKey, 'original'), {
        sig,
        name: options.label || options.cloudKey.split('/').pop() || 'media',
      });
      return materialized.file;
    }
    const r = await editorRequest('/api/studio/media', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'get', sig, key: options.cloudKey }),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { url: string; content_type?: string };
    const type = j.content_type && /^(video|audio|image)\//.test(j.content_type) ? j.content_type : 'video/mp4';
    const materialized = await materializeRemoteMedia(j.url, {
      sig,
      name: options.label || (type.startsWith('image/') ? 'media.png' : type.startsWith('audio/') ? 'media.m4a' : 'media.mp4'),
      type,
    });
    return materialized.file;
  } catch {
    return null;
  }
}
