
import { studioProviders } from '@pireel/studio-engine/providers';
import { decodableMediaUrl } from './video-frame-decoder';

const POSTER_TIMES_SEC = [0, 0.5, 1, 2];
const POSTER_WIDTH = 480;
const DARK_LUMA = 24;

function meanLuma(ctx: OffscreenCanvasRenderingContext2D, width: number, height: number): number {
  const { data } = ctx.getImageData(0, 0, width, height);
  let total = 0;
  let count = 0;
  for (let at = 0; at < data.length; at += 64) {
    total += 0.299 * data[at]! + 0.587 * data[at + 1]! + 0.114 * data[at + 2]!;
    count += 1;
  }
  return count ? total / count : 0;
}

export async function extractVideoPoster(source: Blob | string): Promise<Blob | null> {
  const hosted = source instanceof File ? await hostPoster(source) : undefined;
  if (hosted !== undefined) return hosted;
  const { ALL_FORMATS, BlobSource, Input, UrlSource, VideoSampleSink } = await import('mediabunny');
  const blob = typeof source === 'string' && source.startsWith('blob:')
    ? await (await fetch(source)).blob()
    : source;
  const input = new Input({
    source: typeof blob === 'string'
      ? new UrlSource(decodableMediaUrl(blob), { requestInit: { credentials: 'same-origin' } })
      : new BlobSource(blob),
    formats: ALL_FORMATS,
  });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return null;
    const width = Math.min(POSTER_WIDTH, track.displayWidth || POSTER_WIDTH);
    const height = Math.max(1, Math.round(width / ((track.displayWidth || 16) / (track.displayHeight || 9))));
    const t0 = Math.max(0, await input.getFirstTimestamp());
    const duration = await input.computeDuration().catch(() => 0);
    const times = POSTER_TIMES_SEC.filter((time, index) => index === 0 || !duration || time < duration - t0);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
    const best = new OffscreenCanvas(width, height);
    const bestCtx = best.getContext('2d') as OffscreenCanvasRenderingContext2D;
    let bestLuma = -1;
    for await (const sample of new VideoSampleSink(track).samplesAtTimestamps(times.map((time) => time + t0))) {
      if (!sample) continue;
      try {
        sample.draw(ctx, 0, 0, width, height);
      } finally {
        sample.close();
      }
      const luma = meanLuma(ctx, width, height);
      if (luma > bestLuma) {
        bestLuma = luma;
        bestCtx.clearRect(0, 0, width, height);
        bestCtx.drawImage(canvas, 0, 0);
      }
      if (luma >= DARK_LUMA) break;
    }
    if (bestLuma < 0) return null;
    return await best.convertToBlob({ type: 'image/webp', quality: 0.8 });
  } finally {
    await input.dispose();
  }
}

async function hostPoster(file: File): Promise<Blob | null | undefined> {
  const host = studioProviders().hostVideo;
  const video = host ? await host.open(file).catch(() => null) : null;
  if (!video) return undefined;
  try {
    const { VideoSample } = await import('mediabunny');
    const rotation = ((Math.round(video.rotation / 90) * 90) % 360 + 360) % 360 as 0 | 90 | 180 | 270;
    const shownWidth = rotation % 180 ? video.height : video.width;
    const shownHeight = rotation % 180 ? video.width : video.height;
    const width = Math.min(POSTER_WIDTH, shownWidth || POSTER_WIDTH);
    const height = Math.max(1, Math.round(width / ((shownWidth || 16) / (shownHeight || 9))));
    const end = video.startTime + video.duration;
    const times = POSTER_TIMES_SEC.map((time) => Math.max(time, video.startTime)).filter((time, index) => index === 0 || time < end);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
    const best = new OffscreenCanvas(width, height);
    const bestCtx = best.getContext('2d') as OffscreenCanvasRenderingContext2D;
    let bestLuma = -1;
    for (const time of times) {
      const { frame, time: shown, duration } = await video.frameAt(time);
      const sample = new VideoSample(frame, { timestamp: shown, duration, rotation });
      try {
        sample.draw(ctx, 0, 0, width, height);
      } finally {
        sample.close();
      }
      const luma = meanLuma(ctx, width, height);
      if (luma > bestLuma) {
        bestLuma = luma;
        bestCtx.clearRect(0, 0, width, height);
        bestCtx.drawImage(canvas, 0, 0);
      }
      if (luma >= DARK_LUMA) break;
    }
    if (bestLuma < 0) return null;
    return await best.convertToBlob({ type: 'image/webp', quality: 0.8 });
  } finally {
    video.close();
  }
}

export async function storeVideoPoster(source: Blob | string, name: string): Promise<string | null> {
  const poster = await extractVideoPoster(source);
  if (!poster) return null;
  const { key } = await studioProviders().uploads.upload(poster, { contentType: 'image/webp', filename: `${name.replace(/[^\w.-]+/g, '_').slice(0, 60) || 'video'}-poster.webp` });
  return key;
}
