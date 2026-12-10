import type { Source } from 'mediabunny';
import type { Thumbnail } from './types';

interface ThumbOpts {
  width?: number;
  height?: number;
  quality?: number;
  onThumb?: (thumb: Thumbnail) => void;
  keyframes?: boolean;
  signal?: AbortSignal;
  within?: ReadonlyArray<readonly [number, number]>;
}

async function extractFromSource(
  source: Source,
  timestamps: number[],
  opts: ThumbOpts,
  firstFrame = false,
): Promise<Thumbnail[]> {
  const targetW = opts.width ?? 240;
  const quality = opts.quality ?? 0.75;

  const { ALL_FORMATS, Input, VideoSampleSink } = await import('mediabunny');
  const input = new Input({ source, formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) return [];

    const aspect = track.displayWidth / track.displayHeight;
    const targetH = opts.height ?? Math.round(targetW / aspect);

    const t0 = Math.max(0, await input.getFirstTimestamp());
    const sink = new VideoSampleSink(track);
    const canvas = new OffscreenCanvas(targetW, targetH);
    const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;

    const out: Thumbnail[] = [];
    const picture = async (sample: Awaited<ReturnType<typeof sink.getSample>>) => {
      if (!sample) return;
      try {
        sample.draw(ctx, 0, 0, targetW, targetH);
        const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality });
        const thumb: Thumbnail = {
          timestamp: sample.timestamp - t0,
          url: URL.createObjectURL(blob),
          blob,
        };
        out.push(thumb);
        opts.onThumb?.(thumb);
      } finally {
        sample.close();
      }
    };
    const sampleTimes = firstFrame ? [await track.getFirstTimestamp()] : timestamps.map((t) => t + t0);
    if (!firstFrame && opts.keyframes) {
      const { EncodedPacketSink } = await import('mediabunny');
      const packets = new EncodedPacketSink(track);
      const taken = new Set<number>();
      for (let index = 0; index < sampleTimes.length && !opts.signal?.aborted; index += 1) {
        const at = sampleTimes[index]!;
        const range = opts.within?.[index];
        const from = range ? range[0] + t0 : -Infinity;
        const to = range ? range[1] + t0 : Infinity;
        const key = await packets.getKeyPacket(at, { metadataOnly: true });
        let near = at;
        if (key && key.timestamp >= from) near = key.timestamp;
        else {
          const next = key ? await packets.getNextKeyPacket(key, { metadataOnly: true }) : null;
          if (next && next.timestamp < to) near = next.timestamp;
        }
        if (taken.has(near)) continue;
        taken.add(near);
        await picture(await sink.getSample(near));
      }
      return out;
    }
    for await (const sample of sink.samplesAtTimestamps(sampleTimes)) await picture(sample);
    return out;
  } finally {
    await input.dispose();
  }
}

const quarterTurn = (degrees: number) => ((Math.round(degrees / 90) * 90) % 360 + 360) % 360 as 0 | 90 | 180 | 270;

async function hostThumbnails(file: File, timestamps: number[], opts: ThumbOpts, first: boolean): Promise<Thumbnail[] | null> {
  const host = (await import('../providers')).studioProviders().hostVideo;
  const video = host ? await host.open(file).catch(() => null) : null;
  if (!video) return null;
  try {
    const { VideoSample } = await import('mediabunny');
    const sideways = quarterTurn(video.rotation) % 180 !== 0;
    const aspect = sideways ? video.height / video.width : video.width / video.height;
    const targetW = opts.width ?? 240;
    const targetH = opts.height ?? Math.round(targetW / aspect);
    const canvas = new OffscreenCanvas(targetW, targetH);
    const ctx = canvas.getContext('2d') as OffscreenCanvasRenderingContext2D;
    const out: Thumbnail[] = [];
    for (const at of first ? [video.startTime] : timestamps) {
      if (opts.signal?.aborted) break;
      const { frame, time, duration } = await video.frameAt(at);
      const sample = new VideoSample(frame, { timestamp: time, duration, rotation: quarterTurn(video.rotation) });
      try {
        sample.draw(ctx, 0, 0, targetW, targetH);
        const blob = await canvas.convertToBlob({ type: 'image/jpeg', quality: opts.quality ?? 0.75 });
        const thumb: Thumbnail = { timestamp: time, url: URL.createObjectURL(blob), blob };
        out.push(thumb);
        opts.onThumb?.(thumb);
      } finally {
        sample.close();
      }
    }
    return out;
  } finally {
    video.close();
  }
}

export async function extractThumbnails(
  file: File,
  timestamps: number[],
  opts: ThumbOpts = {},
): Promise<Thumbnail[]> {
  const hosted = await hostThumbnails(file, timestamps, opts, false);
  if (hosted) return hosted;
  const { BlobSource } = await import('mediabunny');
  return extractFromSource(new BlobSource(file), timestamps, opts);
}

export async function extractFirstThumbnail(file: File, opts: ThumbOpts = {}): Promise<Thumbnail[]> {
  const hosted = await hostThumbnails(file, [], opts, true);
  if (hosted) return hosted;
  const { BlobSource } = await import('mediabunny');
  return extractFromSource(new BlobSource(file), [], opts, true);
}

export async function extractThumbnailsFromUrl(
  url: string,
  timestamps: number[],
  opts: ThumbOpts = {},
): Promise<Thumbnail[]> {
  const { UrlSource } = await import('mediabunny');
  return extractFromSource(
    new UrlSource(url, { requestInit: { credentials: 'same-origin' } }),
    timestamps,
    opts,
  );
}
