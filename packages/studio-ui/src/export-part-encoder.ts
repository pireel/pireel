import { EncodedPacket, EncodedVideoPacketSource, Mp4OutputFormat, Output, StreamTarget, type StreamTargetChunk } from 'mediabunny';

export interface PartEncoding {
  format: 'h264' | 'hevc';
  width: number;
  height: number;
  fps: number;
  bitrate: number;
}

export type PartEncoderConfig = VideoEncoderConfig & { hevc?: { format: 'hevc' | 'annexb' } };

export type PartWrite = (position: number, data: Uint8Array) => Promise<void>;

export const PART_KEYFRAME_SEC = 2;
export const PART_ENCODE_QUEUE = 8;
export const PART_MUX_QUEUE = 16;
export const PART_WRITE_CHUNK = 2 * 1024 * 1024;
export const PART_WRITES_IN_FLIGHT = 4;
const HEVC_MAIN_TIER_TOP = 156;

const AVC_LEVELS = [
  { idc: 30, mbps: 40_500, fs: 1_620, kbps: 10_000 },
  { idc: 31, mbps: 108_000, fs: 3_600, kbps: 14_000 },
  { idc: 32, mbps: 216_000, fs: 5_120, kbps: 20_000 },
  { idc: 40, mbps: 245_760, fs: 8_192, kbps: 20_000 },
  { idc: 41, mbps: 245_760, fs: 8_192, kbps: 50_000 },
  { idc: 42, mbps: 522_240, fs: 8_704, kbps: 50_000 },
  { idc: 50, mbps: 589_824, fs: 22_080, kbps: 135_000 },
  { idc: 51, mbps: 983_040, fs: 36_864, kbps: 240_000 },
  { idc: 52, mbps: 2_073_600, fs: 36_864, kbps: 240_000 },
  { idc: 60, mbps: 4_177_920, fs: 139_264, kbps: 240_000 },
  { idc: 61, mbps: 8_355_840, fs: 139_264, kbps: 480_000 },
  { idc: 62, mbps: 16_711_680, fs: 139_264, kbps: 800_000 },
] as const;

const HEVC_LEVELS = [
  { idc: 90, ps: 552_960, sr: 16_588_800, main: 6_000, high: null },
  { idc: 93, ps: 983_040, sr: 33_177_600, main: 10_000, high: null },
  { idc: 120, ps: 2_228_224, sr: 66_846_720, main: 12_000, high: 30_000 },
  { idc: 123, ps: 2_228_224, sr: 133_693_440, main: 20_000, high: 50_000 },
  { idc: 150, ps: 8_912_896, sr: 267_386_880, main: 25_000, high: 100_000 },
  { idc: 153, ps: 8_912_896, sr: 534_773_760, main: 40_000, high: 160_000 },
  { idc: 156, ps: 8_912_896, sr: 1_069_547_520, main: 60_000, high: 240_000 },
  { idc: 180, ps: 35_651_584, sr: 1_069_547_520, main: 60_000, high: 240_000 },
  { idc: 183, ps: 35_651_584, sr: 2_139_095_040, main: 120_000, high: 480_000 },
  { idc: 186, ps: 35_651_584, sr: 4_278_190_080, main: 240_000, high: 800_000 },
] as const;

export function partCodecString(encoding: PartEncoding): string {
  const rate = encoding.bitrate;
  if (encoding.format === 'h264') {
    const wide = Math.ceil(encoding.width / 16);
    const tall = Math.ceil(encoding.height / 16);
    const fs = wide * tall;
    const level = AVC_LEVELS.find((each) => fs <= each.fs && fs * encoding.fps <= each.mbps && Math.max(wide, tall) <= Math.sqrt(8 * each.fs) && rate <= each.kbps * 1250)
      ?? AVC_LEVELS[AVC_LEVELS.length - 1]!;
    return `avc1.6400${level.idc.toString(16).padStart(2, '0')}`;
  }
  const ps = encoding.width * encoding.height;
  const fits = HEVC_LEVELS.filter((level) => {
    const side = Math.sqrt(level.ps * 8);
    return ps <= level.ps && ps * encoding.fps <= level.sr && encoding.width <= side && encoding.height <= side;
  });
  const main = fits.find((level) => level.idc <= HEVC_MAIN_TIER_TOP && rate <= level.main * 1000);
  if (main) return `hvc1.1.6.L${main.idc}.B0`;
  const high = fits.find((level) => level.high !== null && rate <= level.high * 1000);
  return `hvc1.1.6.H${(high ?? HEVC_LEVELS[HEVC_LEVELS.length - 1]!).idc}.B0`;
}

export function partEncoderConfig(encoding: PartEncoding): PartEncoderConfig {
  return {
    codec: partCodecString(encoding),
    width: encoding.width,
    height: encoding.height,
    bitrate: encoding.bitrate,
    bitrateMode: 'variable',
    framerate: encoding.fps,
    hardwareAcceleration: 'prefer-hardware',
    latencyMode: 'quality',
    ...(encoding.format === 'h264' ? { avc: { format: 'avc' as const } } : { hevc: { format: 'hevc' as const } }),
  };
}

export function partFrameTiming(index: number, fps: number): { timestamp: number; duration: number; keyFrame: boolean; seconds: number } {
  const every = Math.max(1, Math.round(fps * PART_KEYFRAME_SEC));
  return {
    timestamp: Math.round((index * 1_000_000) / fps),
    duration: Math.round(1_000_000 / fps),
    keyFrame: index % every === 0,
    seconds: index / fps,
  };
}

function hex(bytes: AllowSharedBufferSource | undefined): string {
  if (!bytes) return '';
  const view = ArrayBuffer.isView(bytes) ? new Uint8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength) : new Uint8Array(bytes);
  return Array.from(view, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

export function partStreamFingerprint(config: VideoDecoderConfig): string {
  const color = config.colorSpace;
  return JSON.stringify({
    codec: config.codec,
    width: config.codedWidth ?? null,
    height: config.codedHeight ?? null,
    color: color ? [color.primaries ?? null, color.transfer ?? null, color.matrix ?? null, color.fullRange ?? null] : null,
    description: hex(config.description),
  });
}

export interface PartMuxer {
  add(data: Uint8Array, type: 'key' | 'delta', index: number, decoderConfig?: VideoDecoderConfig): Promise<void>;
  finish(): Promise<void>;
  cancel(): Promise<void>;
}

const whole = (data: Uint8Array): Uint8Array => (data.byteOffset === 0 && data.byteLength === data.buffer.byteLength ? data : data.slice());

export async function openPartMuxer(spec: { format: 'h264' | 'hevc'; fps: number; write: PartWrite }): Promise<PartMuxer> {
  const target = new StreamTarget(
    new WritableStream<StreamTargetChunk>({ write: (chunk) => spec.write(chunk.position, whole(chunk.data)) }, new CountQueuingStrategy({ highWaterMark: PART_WRITES_IN_FLIGHT })),
    { chunked: true, chunkSize: PART_WRITE_CHUNK },
  );
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
  const source = new EncodedVideoPacketSource(spec.format === 'h264' ? 'avc' : 'hevc');
  output.addVideoTrack(source, { frameRate: spec.fps });
  await output.start();
  return {
    add: (data, type, index, decoderConfig) =>
      source.add(new EncodedPacket(data, type, index / spec.fps, 1 / spec.fps), decoderConfig ? { decoderConfig } : undefined),
    finish: () => output.finalize(),
    cancel: async () => {
      if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel();
    },
  };
}

export async function probePartEncoder(encoding: PartEncoding): Promise<PartEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined' || typeof VideoFrame === 'undefined' || typeof OffscreenCanvas === 'undefined') return null;
  const config = partEncoderConfig(encoding);
  try {
    const support = await VideoEncoder.isConfigSupported(config);
    if (!support.supported) {
      console.info('[export] this computer cannot encode the part on the page', config);
      return null;
    }
    let described = false;
    let failure: unknown = null;
    const encoder = new VideoEncoder({
      output: (_chunk, meta) => { if (meta?.decoderConfig) described = true; },
      error: (error) => { failure ??= error; },
    });
    try {
      encoder.configure(config);
      const canvas = new OffscreenCanvas(encoding.width, encoding.height);
      try {
        canvas.getContext('2d')?.fillRect(0, 0, encoding.width, encoding.height);
        const frame = new VideoFrame(canvas, { timestamp: 0 });
        try {
          encoder.encode(frame, { keyFrame: true });
        } finally {
          frame.close();
        }
        await encoder.flush();
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    } finally {
      if (encoder.state !== 'closed') encoder.close();
    }
    if (failure || !described) throw failure ?? new Error('the encoder gave no stream description');
    return config;
  } catch (error) {
    console.warn('[export] the part cannot be encoded on the page', error);
    return null;
  }
}

export interface PartEncoder {
  frame(canvas: HTMLCanvasElement): Promise<void>;
  finish(): Promise<string>;
  close(): void;
}

export function partEncoder(input: { encoding: PartEncoding; config: PartEncoderConfig; open: () => Promise<PartWrite> }): PartEncoder {
  const { fps, format } = input.encoding;
  let failure: unknown = null;
  let failed!: () => void;
  const stopped = new Promise<void>((resolve) => { failed = resolve; });
  const fail = (error: unknown) => {
    failure ??= error;
    failed();
  };
  let muxer: Promise<PartMuxer> | null = null;
  let muxing: Promise<void> = Promise.resolve();
  let pending = 0;
  let next = 0;
  let described: VideoDecoderConfig | null = null;
  let describedFingerprint = '';
  const indexes = new Map<number, number>();
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      const index = indexes.get(chunk.timestamp);
      indexes.delete(chunk.timestamp);
      if (index === undefined) {
        fail(new Error(`the encoder gave a frame that was not sent (${chunk.timestamp})`));
        return;
      }
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      const decoderConfig = meta?.decoderConfig;
      if (decoderConfig && !described) {
        described = decoderConfig;
        describedFingerprint = partStreamFingerprint(decoderConfig);
      } else if (decoderConfig && described && partStreamFingerprint(decoderConfig) !== describedFingerprint) {
        fail(new Error('the encoder changed its stream within the part'));
        return;
      }
      const opened = muxer;
      pending += 1;
      muxing = muxing
        .then(async () => {
          if (failure) return;
          if (!opened) throw new Error('the part was not open');
          await (await opened).add(data, chunk.type, index, decoderConfig);
        })
        .catch(fail)
        .finally(() => { pending -= 1; });
    },
    error: fail,
  });
  encoder.configure(input.config);

  const room = async () => {
    while (!failure && encoder.state === 'configured' && encoder.encodeQueueSize > PART_ENCODE_QUEUE) {
      await Promise.race([new Promise((resolve) => encoder.addEventListener('dequeue', resolve, { once: true })), stopped]);
    }
    if (!failure && pending > PART_MUX_QUEUE) await muxing;
    if (failure) throw failure;
  };

  return {
    frame(canvas) {
      if (failure) return Promise.reject(failure);
      const index = next;
      const timing = partFrameTiming(index, fps);
      let frame: VideoFrame;
      try {
        frame = new VideoFrame(canvas, { timestamp: timing.timestamp, duration: timing.duration });
      } catch (error) {
        return Promise.reject(error);
      }
      next += 1;
      return (async () => {
        try {
          muxer ??= input.open().then((write) => openPartMuxer({ format, fps, write }));
          await muxer;
          if (failure) throw failure;
          indexes.set(timing.timestamp, index);
          encoder.encode(frame, { keyFrame: timing.keyFrame });
        } finally {
          frame.close();
        }
        await room();
      })();
    },
    async finish() {
      if (failure) throw failure;
      if (!muxer) throw new Error('no picture was sent');
      await encoder.flush();
      await muxing;
      if (failure) throw failure;
      await (await muxer).finish();
      encoder.close();
      return describedFingerprint;
    },
    close() {
      fail(new Error('the part was stopped'));
      if (encoder.state !== 'closed') encoder.close();
      void muxer?.then((opened) => opened.cancel()).catch(() => {});
    },
  };
}
