import { studioProviders, type HostVideo } from '@pireel/studio-engine/providers';

import '@pireel/studio-engine/video-edit/mediabunny-warnings';
import { ALL_FORMATS, BlobSource, Input, UrlSource, VideoSample, VideoSampleSink, type InputVideoTrack } from 'mediabunny';

export interface DecodedFrame {
  canvas: HTMLCanvasElement;
  timestamp: number;
  duration: number;
  width: number;
  height: number;
  approximate?: boolean;
}

const SEQUENTIAL_WINDOW_SEC = 1.5;

export function decodableMediaUrl(url: string): string {
  if (typeof window === 'undefined') return url;
  try {
    const target = new URL(url, window.location.href);
    if ((target.protocol === 'http:' || target.protocol === 'https:') && target.origin !== window.location.origin) {
      return studioProviders().mediaProxyUrl?.(target.toString()) ?? url;
    }
  } catch {
  }
  return url;
}

export interface FrameCursor {
  frameAt(srcT: number, options?: { near?: boolean }): Promise<DecodedFrame | null>;
  covers(srcT: number): boolean;
  close(): void;
}

class Stage {
  private canvas: HTMLCanvasElement | null = null;
  private timestamp = -1;
  constructor(private readonly width: number, private readonly height: number) {}

  draw(sample: VideoSample, approximate = false): DecodedFrame | null {
    if (!this.canvas) this.canvas = document.createElement('canvas');
    const stage = this.canvas;
    if (stage.width !== this.width) stage.width = this.width;
    if (stage.height !== this.height) stage.height = this.height;
    if (this.timestamp !== sample.timestamp) {
      const context = stage.getContext('2d');
      if (!context) return null;
      context.clearRect(0, 0, this.width, this.height);
      sample.draw(context, 0, 0, this.width, this.height);
      this.timestamp = sample.timestamp;
    }
    return { canvas: stage, timestamp: sample.timestamp, duration: sample.duration, width: this.width, height: this.height, ...(approximate ? { approximate } : {}) };
  }

  clear(): void {
    this.canvas = null;
    this.timestamp = -1;
  }
}

class RequestChain {
  private chain: Promise<unknown> = Promise.resolve();
  private latest = 0;
  closed = false;

  run<T>(work: (current: () => boolean) => Promise<T | null>): Promise<T | null> {
    const request = ++this.latest;
    const current = () => !this.closed && request === this.latest;
    const run = this.chain.then(() => (current() ? work(current) : null));
    this.chain = run.catch(() => undefined);
    return run;
  }

  close(): void {
    this.closed = true;
    this.latest += 1;
  }
}

export class TrackFrameCursor implements FrameCursor {
  private readonly sink: VideoSampleSink;
  private iterator: AsyncGenerator<VideoSample, void, unknown> | null = null;
  private iteratorStart = -1;
  private current: VideoSample | null = null;
  private pending: VideoSample | null = null;
  private readonly stage: Stage;
  private readonly requests = new RequestChain();
  private get closed() { return this.requests.closed; }

  constructor(track: InputVideoTrack, readonly width: number, readonly height: number) {
    this.sink = new VideoSampleSink(track);
    this.stage = new Stage(width, height);
  }

  frameAt(srcT: number): Promise<DecodedFrame | null> {
    return this.requests.run(async (current) => {
      await this.advance(srcT);
      return current() && this.current ? this.stage.draw(this.current) : null;
    });
  }

  covers(srcT: number): boolean {
    const cur = this.current;
    if (!cur) return false;
    if (srcT < cur.timestamp) return false;
    if (this.pending) return srcT < this.pending.timestamp;
    return srcT < cur.timestamp + Math.max(cur.duration, 1 / 120);
  }

  private async advance(srcT: number): Promise<void> {
    if (this.covers(srcT)) return;
    const cur = this.current;
    const forward = !!cur && !!this.iterator && srcT >= cur.timestamp && srcT - cur.timestamp <= SEQUENTIAL_WINDOW_SEC;
    if (!forward) this.restart(srcT);
    for (;;) {
      if (this.pending) {
        if (this.pending.timestamp <= srcT) {
          this.current?.close();
          this.current = this.pending;
          this.pending = null;
          continue;
        }
        break;
      }
      if (!this.iterator) break;
      const next = await this.iterator.next();
      if (this.closed) {
        if (!next.done && next.value) next.value.close();
        return;
      }
      if (next.done || !next.value) {
        this.iterator = null;
        break;
      }
      if (next.value.timestamp <= srcT || !this.current) {
        this.current?.close();
        this.current = next.value;
      } else {
        this.pending = next.value;
        break;
      }
    }
  }

  private restart(srcT: number): void {
    void this.iterator?.return(undefined);
    this.current?.close();
    this.pending?.close();
    this.current = null;
    this.pending = null;
    this.iteratorStart = Math.max(0, srcT);
    this.iterator = this.sink.samples(this.iteratorStart);
  }

  close(): void {
    this.requests.close();
    void this.iterator?.return(undefined);
    this.iterator = null;
    this.current?.close();
    this.pending?.close();
    this.current = null;
    this.pending = null;
    this.stage.clear();
  }
}

class HostFrameCursor implements FrameCursor {
  private video: HostVideo | null;
  private current: VideoSample | null = null;
  private approximate = false;
  private readonly stage: Stage;
  private readonly requests = new RequestChain();

  constructor(first: HostVideo | null, private readonly open: () => Promise<HostVideo | null>, readonly width: number, readonly height: number) {
    this.video = first;
    this.stage = new Stage(width, height);
  }

  frameAt(srcT: number, options?: { near?: boolean }): Promise<DecodedFrame | null> {
    const near = options?.near === true;
    return this.requests.run(async (current) => {
      if (!this.shows(srcT)) {
        const read = await this.read(srcT, near);
        if (!read) return null;
        if (this.requests.closed) { read.close(); return null; }
        this.current?.close();
        this.current = read;
        this.approximate = near && !this.shows(srcT, true);
      }
      return current() && this.current ? this.stage.draw(this.current, this.approximate) : null;
    });
  }

  covers(srcT: number): boolean {
    return !this.approximate && this.shows(srcT);
  }

  private shows(srcT: number, any = false): boolean {
    const cur = this.current;
    return (any || !this.approximate) && !!cur && srcT >= cur.timestamp && srcT < cur.timestamp + Math.max(cur.duration, 1 / 120);
  }

  private async read(srcT: number, near: boolean, again = true): Promise<VideoSample | null> {
    if (!this.video) {
      const opened = await this.open();
      if (this.requests.closed) {
        opened?.close();
        return null;
      }
      this.video = opened;
    }
    const video = this.video;
    if (!video) return null;
    try {
      const { frame, time, duration } = await video.frameAt(srcT, near ? { near } : undefined);
      return new VideoSample(frame, { timestamp: time, duration, rotation: quarterTurn(video.rotation) });
    } catch (error) {
      video.close();
      this.video = null;
      if (again && !this.requests.closed) return this.read(srcT, near, false);
      throw error;
    }
  }

  close(): void {
    this.requests.close();
    this.current?.close();
    this.current = null;
    this.approximate = false;
    this.video?.close();
    this.video = null;
    this.stage.clear();
  }
}

const quarterTurn = (degrees: number) => ((Math.round(degrees / 90) * 90) % 360 + 360) % 360 as 0 | 90 | 180 | 270;

export class SourceFrameDecoder {
  private readonly cursors = new Set<FrameCursor>();
  private closed = false;

  get hosted(): boolean {
    return 'host' in this.reader;
  }

  private constructor(
    private readonly reader: { input: Input; track: InputVideoTrack } | { host: { first: HostVideo | null; open: () => Promise<HostVideo | null> } },
    readonly width: number,
    readonly height: number,
    readonly durationSec: number,
  ) {}

  static async open(source: File | string): Promise<SourceFrameDecoder | null> {
    const hosted = typeof source === 'string' ? null : await SourceFrameDecoder.openHosted(source);
    if (hosted) return hosted;
    if (typeof VideoDecoder === 'undefined') return null;
    const input = new Input({
      source: typeof source === 'string' ? new UrlSource(decodableMediaUrl(source)) : new BlobSource(source),
      formats: ALL_FORMATS,
    });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) {
        void input.dispose();
        return null;
      }
      const duration = await track.computeDuration();
      return new SourceFrameDecoder({ input, track }, track.displayWidth, track.displayHeight, duration);
    } catch {
      void input.dispose();
      return null;
    }
  }

  private static async openHosted(file: File): Promise<SourceFrameDecoder | null> {
    const host = studioProviders().hostVideo;
    if (!host) return null;
    const { durableFileSig } = await import('./media');
    const sig = await durableFileSig(file).catch(() => null);
    if (!sig) return null;
    const open = () => host.open(sig).catch(() => null);
    const first = await open();
    if (!first) return null;
    const sideways = quarterTurn(first.rotation) % 180 !== 0;
    return new SourceFrameDecoder(
      { host: { first, open } },
      sideways ? first.height : first.width,
      sideways ? first.width : first.height,
      first.startTime + first.duration,
    );
  }

  cursor(): FrameCursor {
    let cursor: FrameCursor;
    if ('host' in this.reader) {
      const { host } = this.reader;
      cursor = new HostFrameCursor(host.first, host.open, this.width, this.height);
      host.first = null;
    } else {
      cursor = new TrackFrameCursor(this.reader.track, this.width, this.height);
    }
    this.cursors.add(cursor);
    return cursor;
  }

  release(cursor: FrameCursor): void {
    cursor.close();
    this.cursors.delete(cursor);
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    for (const cursor of this.cursors) cursor.close();
    this.cursors.clear();
    if ('host' in this.reader) this.reader.host.first?.close();
    else void this.reader.input.dispose();
  }
}
