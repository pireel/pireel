import { ALL_FORMATS, BufferSource, EncodedPacketSink, Input } from 'mediabunny';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PART_ENCODE_QUEUE,
  partCodecString,
  partEncoder,
  partEncoderConfig,
  partFrameTiming,
  partStreamFingerprint,
  probePartEncoder,
  type PartEncoding,
} from './export-part-encoder';

const AVC_DESCRIPTION = Uint8Array.from('01640028ffe1001127640028ac56501e0089f966a02020204001000428ee3cb0fdf8f800'.match(/../g)!.map((pair) => parseInt(pair, 16)));
const BT709 = { primaries: 'bt709', transfer: 'bt709', matrix: 'bt709', fullRange: false } as const;

class FakeFrame {
  readonly timestamp: number;
  readonly duration: number;
  closed = false;
  constructor(_source: unknown, init: { timestamp: number; duration?: number }) {
    this.timestamp = init.timestamp;
    this.duration = init.duration ?? 0;
  }
  close() { this.closed = true; }
}

class FakeEncoder extends EventTarget {
  static made: FakeEncoder[] = [];
  static autoRelease = true;
  static failConfigure = false;
  state: 'unconfigured' | 'configured' | 'closed' = 'unconfigured';
  config: VideoEncoderConfig | null = null;
  queue: { timestamp: number; keyFrame: boolean }[] = [];
  sent: { timestamp: number; keyFrame: boolean }[] = [];
  private described = false;
  constructor(private readonly init: VideoEncoderInit) {
    super();
    FakeEncoder.made.push(this);
  }
  get encodeQueueSize() { return this.queue.length; }
  configure(config: VideoEncoderConfig) {
    this.config = config;
    this.state = 'configured';
    if (FakeEncoder.failConfigure) queueMicrotask(() => this.init.error(new DOMException('no encoder', 'NotSupportedError')));
  }
  encode(frame: FakeFrame, options?: { keyFrame?: boolean }) {
    const entry = { timestamp: frame.timestamp, keyFrame: options?.keyFrame ?? false };
    this.queue.push(entry);
    this.sent.push(entry);
    if (FakeEncoder.autoRelease) this.release(this.queue.length);
  }
  release(count: number) {
    for (const entry of this.queue.splice(0, count)) {
      const bytes = new Uint8Array(64).fill(entry.timestamp % 251);
      const chunk = { timestamp: entry.timestamp, type: entry.keyFrame ? 'key' : 'delta', byteLength: bytes.byteLength, copyTo: (into: Uint8Array) => into.set(bytes) };
      const meta = this.described ? {} : { decoderConfig: { codec: this.config!.codec, codedWidth: this.config!.width, codedHeight: this.config!.height, description: AVC_DESCRIPTION, colorSpace: BT709 } };
      this.described = true;
      this.init.output(chunk as unknown as EncodedVideoChunk, meta as EncodedVideoChunkMetadata);
      this.dispatchEvent(new Event('dequeue'));
    }
  }
  async flush() {
    if (FakeEncoder.failConfigure) throw new DOMException('no encoder', 'NotSupportedError');
    this.release(this.queue.length);
  }
  close() { this.state = 'closed'; }
  static isConfigSupported = vi.fn(async (config: VideoEncoderConfig) => ({ supported: true, config }));
}

class FakeOffscreenCanvas {
  constructor(readonly width: number, readonly height: number) {}
  getContext() { return { fillRect: () => {} }; }
}

function stubCodecs() {
  FakeEncoder.made = [];
  FakeEncoder.autoRelease = true;
  FakeEncoder.failConfigure = false;
  FakeEncoder.isConfigSupported.mockClear();
  vi.stubGlobal('VideoEncoder', FakeEncoder);
  vi.stubGlobal('VideoFrame', FakeFrame);
  vi.stubGlobal('OffscreenCanvas', FakeOffscreenCanvas);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

function memoryFile() {
  const writes: { position: number; data: Uint8Array }[] = [];
  return {
    writes,
    write: async (position: number, data: Uint8Array) => { writes.push({ position, data: data.slice() }); },
    bytes() {
      const size = Math.max(0, ...writes.map((each) => each.position + each.data.byteLength));
      const out = new Uint8Array(size);
      for (const each of writes) out.set(each.data, each.position);
      return out;
    },
  };
}

const HD: PartEncoding = { format: 'h264', width: 1920, height: 1080, fps: 30, bitrate: 24_900_000 };

describe('part encoder config', () => {
  it('asks for hardware, VBR at the export bitrate, length-prefixed samples and a level that holds the rate', () => {
    expect(partEncoderConfig(HD)).toEqual({
      codec: 'avc1.640028',
      width: 1920,
      height: 1080,
      bitrate: 24_900_000,
      bitrateMode: 'variable',
      framerate: 30,
      hardwareAcceleration: 'prefer-hardware',
      latencyMode: 'quality',
      avc: { format: 'avc' },
    });
    expect(partEncoderConfig({ ...HD, format: 'hevc', bitrate: 18_700_000 })).toMatchObject({ codec: 'hvc1.1.6.L123.B0', hevc: { format: 'hevc' } });
    expect(partEncoderConfig({ ...HD, format: 'hevc', bitrate: 18_700_000 })).not.toHaveProperty('avc');
  });

  it('picks the level from the frame size, the rate and the bitrate', () => {
    expect(partCodecString({ format: 'h264', width: 1280, height: 720, fps: 30, bitrate: 11_100_000 })).toBe('avc1.64001f');
    expect(partCodecString({ format: 'h264', width: 1080, height: 1920, fps: 30, bitrate: 24_900_000 })).toBe('avc1.640028');
    expect(partCodecString({ format: 'h264', width: 1920, height: 1080, fps: 60, bitrate: 49_800_000 })).toBe('avc1.64002a');
    expect(partCodecString({ format: 'h264', width: 3840, height: 2160, fps: 30, bitrate: 99_500_000 })).toBe('avc1.640033');
    expect(partCodecString({ format: 'hevc', width: 1280, height: 720, fps: 30, bitrate: 4_000_000 })).toBe('hvc1.1.6.L93.B0');
    expect(partCodecString({ format: 'hevc', width: 3840, height: 2160, fps: 30, bitrate: 74_600_000 })).toBe('hvc1.1.6.H150.B0');
  });

  it('starts each part at zero with exact frame times and a keyframe first and every two seconds', () => {
    expect(partFrameTiming(0, 30)).toEqual({ timestamp: 0, duration: 33_333, keyFrame: true, seconds: 0 });
    expect(partFrameTiming(1, 30)).toMatchObject({ timestamp: 33_333, keyFrame: false, seconds: 1 / 30 });
    expect(partFrameTiming(2, 30)).toMatchObject({ timestamp: 66_667 });
    expect(partFrameTiming(59, 30).keyFrame).toBe(false);
    expect(partFrameTiming(60, 30).keyFrame).toBe(true);
    expect(partFrameTiming(50, 25).keyFrame).toBe(true);
  });

  it('fingerprints what concatenation depends on', () => {
    const config = { codec: 'avc1.640029', codedWidth: 1920, codedHeight: 1080, description: AVC_DESCRIPTION, colorSpace: BT709 };
    expect(partStreamFingerprint(config)).toBe(partStreamFingerprint({ ...config, description: AVC_DESCRIPTION.slice() }));
    expect(partStreamFingerprint(config)).not.toBe(partStreamFingerprint({ ...config, description: AVC_DESCRIPTION.slice(0, -1) }));
    expect(partStreamFingerprint(config)).not.toBe(partStreamFingerprint({ ...config, colorSpace: { ...BT709, matrix: 'smpte170m' } }));
  });
});

describe('probePartEncoder', () => {
  it('says yes only after a real frame came out with a stream description', async () => {
    stubCodecs();
    expect(await probePartEncoder(HD)).toEqual(partEncoderConfig(HD));
    expect(FakeEncoder.made[0]!.state).toBe('closed');
    FakeEncoder.isConfigSupported.mockResolvedValueOnce({ supported: false, config: partEncoderConfig(HD) });
    expect(await probePartEncoder(HD)).toBeNull();
    FakeEncoder.failConfigure = true;
    expect(await probePartEncoder(HD)).toBeNull();
  });

  it('says no where the page has no encoder', async () => {
    expect(await probePartEncoder(HD)).toBeNull();
  });
});

describe('partEncoder', () => {
  const SMALL: PartEncoding = { format: 'h264', width: 64, height: 36, fps: 30, bitrate: 1_000_000 };
  const canvas = {} as HTMLCanvasElement;

  it('streams a playable MP4 of every frame at exact times, keyframes where asked', async () => {
    stubCodecs();
    const file = memoryFile();
    const open = vi.fn(async () => file.write);
    const encoder = partEncoder({ encoding: SMALL, config: partEncoderConfig(SMALL), open });
    for (let i = 0; i < 70; i += 1) await encoder.frame(canvas);
    const stream = await encoder.finish();
    expect(open).toHaveBeenCalledTimes(1);
    expect(stream).toBe(partStreamFingerprint({ codec: partEncoderConfig(SMALL).codec, codedWidth: 64, codedHeight: 36, description: AVC_DESCRIPTION, colorSpace: BT709 }));
    const sent = FakeEncoder.made[0]!.sent;
    expect(sent.filter((each) => each.keyFrame).map((each) => each.timestamp)).toEqual([0, 2_000_000]);

    const input = new Input({ source: new BufferSource(file.bytes()), formats: ALL_FORMATS });
    const track = (await input.getPrimaryVideoTrack())!;
    expect(await track.getCodecParameterString()).toBe('avc1.640028');
    expect(await track.getColorSpace()).toEqual(BT709);
    const packets: { timestamp: number; duration: number; type: string }[] = [];
    for await (const packet of new EncodedPacketSink(track).packets()) packets.push({ timestamp: packet.timestamp, duration: packet.duration, type: packet.type });
    expect(packets).toHaveLength(70);
    packets.forEach((packet, index) => {
      expect(packet.timestamp).toBeCloseTo(index / 30, 9);
      expect(packet.duration).toBeCloseTo(1 / 30, 9);
    });
    expect(packets.flatMap((packet, index) => (packet.type === 'key' ? [index] : []))).toEqual([0, 60]);
    expect(await input.computeDuration()).toBeCloseTo(70 / 30, 9);
  });

  it('holds the next frame back while the encoder queue is full', async () => {
    stubCodecs();
    FakeEncoder.autoRelease = false;
    const file = memoryFile();
    const encoder = partEncoder({ encoding: SMALL, config: partEncoderConfig(SMALL), open: async () => file.write });
    for (let i = 0; i < PART_ENCODE_QUEUE; i += 1) await encoder.frame(canvas);
    let through = false;
    const held = encoder.frame(canvas).then(() => { through = true; });
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(through).toBe(false);
    FakeEncoder.made[0]!.release(1);
    await held;
    expect(through).toBe(true);
    FakeEncoder.autoRelease = true;
    await encoder.finish();
  });

  it('fails the next frame once the encoder fails, and stops on close', async () => {
    stubCodecs();
    const file = memoryFile();
    const encoder = partEncoder({ encoding: SMALL, config: partEncoderConfig(SMALL), open: async () => file.write });
    await encoder.frame(canvas);
    (FakeEncoder.made[0] as unknown as { init: VideoEncoderInit }).init.error(new DOMException('gone', 'EncodingError'));
    await expect(encoder.frame(canvas)).rejects.toThrow('gone');
    await expect(encoder.finish()).rejects.toThrow('gone');
    const other = partEncoder({ encoding: SMALL, config: partEncoderConfig(SMALL), open: async () => file.write });
    await other.frame(canvas);
    other.close();
    expect(FakeEncoder.made[1]!.state).toBe('closed');
    await expect(other.frame(canvas)).rejects.toThrow('stopped');
  });

  it('fails the part when the encoder changes its stream description within it', async () => {
    stubCodecs();
    const file = memoryFile();
    const encoder = partEncoder({ encoding: SMALL, config: partEncoderConfig(SMALL), open: async () => file.write });
    await encoder.frame(canvas);
    const fake = FakeEncoder.made[0]! as unknown as { described: boolean; config: VideoEncoderConfig };
    fake.described = false;
    fake.config = { ...fake.config, codec: 'avc1.640033' };
    await expect(encoder.frame(canvas)).rejects.toThrow('changed its stream');
  });

  it('opens nothing when the first frame cannot be opened, and reports why', async () => {
    stubCodecs();
    const encoder = partEncoder({ encoding: SMALL, config: partEncoderConfig(SMALL), open: async () => { throw new Error('the export was stopped'); } });
    await expect(encoder.frame(canvas)).rejects.toThrow('the export was stopped');
    expect(FakeEncoder.made[0]!.sent).toHaveLength(0);
  });
});
