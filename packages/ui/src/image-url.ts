
function readEnv(viteKey: string): string {
  const fromProcess =
    typeof process !== 'undefined' && process.env ? process.env[viteKey] : undefined;
  if (fromProcess !== undefined) return fromProcess;
  return (
    (import.meta as unknown as { env?: Record<string, string> }).env?.[viteKey] || ''
  );
}
export function imgSourceBase(): string {
  return readEnv('VITE_IMG_SOURCE_BASE').replace(/\/$/, '');
}
const readSourceBase = imgSourceBase;

const OUR_HOSTS = new Set(['cdn.pireel.com', 'img.pireel.com']);

function extractKey(input: string): string | null {
  if (!input) return null;
  if (/^(data|blob):/.test(input)) return null;
  if (input.startsWith('/')) return null;
  if (!input.includes('://')) {
    return input.replace(/^\//, '');
  }
  try {
    const u = new URL(input);
    if (!OUR_HOSTS.has(u.hostname)) return null;
    return u.pathname.replace(/^\//, '').replace(/^cdn-cgi\/image\/[^/]+\//, '');
  } catch {
    return null;
  }
}

export const IMAGE_PRESETS = {
  inline: { w: 56, h: 56 },
  thumb: { w: 192, h: 192 },
  strip: { w: 400, h: 0 },
  list: { w: 960, h: 0 },
  preview: { w: 1024, h: 0 },
  canvas: { w: 1280, h: 0 },
} as const;

export type ImagePreset = keyof typeof IMAGE_PRESETS | 'original';

export function imageThumb(
  url: string | undefined | null,
  preset: ImagePreset,
): string {
  if (!url) return '';
  const key = extractKey(url);
  if (!key) return url;

  const sourceBase = readSourceBase().replace(/\/$/, '');
  if (!sourceBase) return key;

  if (preset === 'original') return `${sourceBase}/${key}`;
  const cfg = IMAGE_PRESETS[preset];
  const opts = [
    `width=${cfg.w}`,
    ...(cfg.h > 0 ? [`height=${cfg.h}`, 'fit=cover'] : []),
    'format=auto',
  ].join(',');
  return `${sourceBase}/cdn-cgi/image/${opts}/${key}`;
}
