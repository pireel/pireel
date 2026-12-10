import {
  ALL_FORMATS,
  BlobSource,
  Input,
  VideoSample,
  VideoSampleSink,
} from 'mediabunny';
import { studioProviders, type HostVideo } from '@pireel/studio-engine/providers';
import { t } from './i18n';
import { sourceFullRange } from './source-range';

const ITERATOR_SEEK_GAP_SEC = 2;
const SEEK_BACK_PAD_SEC = 0.1;

export interface SourceRig {
  input: Input | null;
  video: Awaited<ReturnType<Input['getPrimaryVideoTrack']>>;
  audio: Awaited<ReturnType<Input['getPrimaryAudioTrack']>>;
  host?: { video: HostVideo; cur: VideoSample | null; at: number };
  hasSound: boolean;
  denoised?: File;
  sink?: VideoSampleSink | null;
  from?: number;
  to?: number;
  lastSrcT?: number;
  it: AsyncIterator<VideoSample> | null;
  cur: VideoSample | null;
  pending: VideoSample | null;
  sw: number;
  sh: number;
  fullRange?: boolean;
}

export async function openSource(
  file: File,
  from: number,
  to: number,
  options: { decodeHere?: boolean; needAudio?: boolean; needVideo?: boolean } = {},
): Promise<SourceRig> {
  const needAudio = options.needAudio !== false;
  if (options.needVideo === false) {
    return openAudioOnly(file, needAudio);
  }
  const fullRange = await sourceFullRange(file);
  if (options.decodeHere) {
    const here = await openHere(file, from, to, fullRange, needAudio).catch(() => null);
    if (here) return here;
  }
  const hosted = await openHostVideo(file);
  if (hosted) {
    let input: Input | null = null;
    let audio: SourceRig['audio'] = null;
    if (needAudio && hosted.hasAudio) {
      input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
      audio = await input.getPrimaryAudioTrack().catch(() => null);
      if (!audio) { void input.dispose(); input = null; }
    }
    const sideways = hosted.rotation % 180 !== 0;
    return {
      input, video: null, audio, host: { video: hosted, cur: null, at: Number.NaN }, hasSound: hosted.hasAudio,
      it: null, cur: null, pending: null, sw: sideways ? hosted.height : hosted.width, sh: sideways ? hosted.width : hosted.height, fullRange,
    };
  }
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const video = await input.getPrimaryVideoTrack();
  if (!video) {
    void input.dispose();
    throw new Error(t('common.sourceNoVideoTrack'));
  }
  const audio = needAudio ? await input.getPrimaryAudioTrack() : null;
  const sink = new VideoSampleSink(video);
  const start = Math.max(0, from - SEEK_BACK_PAD_SEC);
  return {
    input,
    video,
    audio,
    hasSound: !!audio,
    sink,
    from: start,
    to,
    it: sink.samples(start, to + 0.5)[Symbol.asyncIterator](),
    cur: null,
    pending: null,
    sw: video.displayWidth,
    sh: video.displayHeight,
    fullRange,
  };
}

async function openAudioOnly(file: File, needAudio: boolean): Promise<SourceRig> {
  if (!needAudio) {
    return { input: null, video: null, audio: null, hasSound: false, it: null, cur: null, pending: null, sw: 0, sh: 0 };
  }
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const audio = await input.getPrimaryAudioTrack().catch(() => null);
  if (audio) {
    return { input, video: null, audio, hasSound: true, it: null, cur: null, pending: null, sw: 0, sh: 0 };
  }
  const video = await input.getPrimaryVideoTrack().catch(() => null);
  void input.dispose();
  if (video) {
    return { input: null, video: null, audio: null, hasSound: false, it: null, cur: null, pending: null, sw: 0, sh: 0 };
  }
  const hosted = await openHostVideo(file);
  if (hosted) {
    const hasSound = hosted.hasAudio;
    hosted.close();
    return { input: null, video: null, audio: null, hasSound, it: null, cur: null, pending: null, sw: 0, sh: 0 };
  }
  return { input: null, video: null, audio: null, hasSound: false, it: null, cur: null, pending: null, sw: 0, sh: 0 };
}

async function openHere(
  file: File,
  from: number,
  to: number,
  fullRange: boolean | undefined,
  needAudio: boolean,
): Promise<SourceRig | null> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const video = await input.getPrimaryVideoTrack();
  if (!video || !(await video.canDecode())) {
    void input.dispose();
    return null;
  }
  const audio = needAudio ? await input.getPrimaryAudioTrack() : null;
  const sink = new VideoSampleSink(video);
  const start = Math.max(0, from - SEEK_BACK_PAD_SEC);
  return {
    input,
    video,
    audio,
    hasSound: !!audio,
    sink,
    from: start,
    to,
    it: sink.samples(start, to + 0.5)[Symbol.asyncIterator](),
    cur: null,
    pending: null,
    sw: video.displayWidth,
    sh: video.displayHeight,
    fullRange,
  };
}

export const quarterTurn = (degrees: number) => ((Math.round(degrees / 90) * 90) % 360 + 360) % 360 as 0 | 90 | 180 | 270;

async function openHostVideo(file: File): Promise<HostVideo | null> {
  const host = studioProviders().hostVideo;
  if (!host) return null;
  const { durableFileSig } = await import('./media');
  const sig = await durableFileSig(file).catch(() => null);
  if (!sig) return null;
  return host.open(sig).catch((error: unknown) => {
    console.warn('[export] the app could not open the video, reading it here', error);
    return null;
  });
}

function restartIterator(rig: SourceRig, srcT: number): void {
  if (!rig.sink) return;
  rig.cur?.close();
  rig.cur = null;
  rig.pending?.close();
  rig.pending = null;
  void rig.it?.return?.(undefined);
  const start = Math.max(0, srcT - SEEK_BACK_PAD_SEC);
  const end = Math.max(srcT, rig.to ?? srcT) + 0.5;
  rig.from = start;
  rig.it = rig.sink.samples(start, end)[Symbol.asyncIterator]();
}

export async function sampleAt(rig: SourceRig, srcT: number): Promise<VideoSample | null> {
  if (rig.host) {
    const host = rig.host;
    const cur = host.cur;
    if (cur && (host.at === srcT || (cur.duration > 0 && srcT >= cur.timestamp - 1e-6 && srcT < cur.timestamp + cur.duration - 1e-6))) {
      return cur;
    }
    const { frame, time, duration } = await host.video.frameAt(srcT);
    host.cur?.close();
    host.cur = new VideoSample(frame, { timestamp: time, duration, rotation: quarterTurn(host.video.rotation) });
    host.at = srcT;
    return host.cur;
  }
  const prevSrcT = rig.lastSrcT;
  rig.lastSrcT = srcT;
  let restarted = false;
  if (rig.sink) {
    const backward = prevSrcT !== undefined && srcT < prevSrcT - 1e-4 && (!rig.cur || srcT < rig.cur.timestamp - 1e-4);
    const farForward = (!!rig.cur
      && srcT - rig.cur.timestamp > ITERATOR_SEEK_GAP_SEC
      && (!rig.pending || srcT - rig.pending.timestamp > ITERATOR_SEEK_GAP_SEC))
      || (!rig.cur && !rig.pending && rig.from !== undefined && srcT - rig.from > ITERATOR_SEEK_GAP_SEC);
    if (backward || farForward || (!rig.it && !rig.cur)) {
      restartIterator(rig, srcT);
      restarted = true;
    }
  }
  for (;;) {
    if (rig.pending) {
      if (rig.pending.timestamp <= srcT) {
        rig.cur?.close();
        rig.cur = rig.pending;
        rig.pending = null;
        continue;
      }
      break;
    }
    if (!rig.it) break;
    const { value, done } = await rig.it.next();
    if (done || !value) {
      rig.it = null;
      break;
    }
    if (value.timestamp <= srcT || (restarted && !rig.cur)) {
      rig.cur?.close();
      rig.cur = value;
      if (value.timestamp > srcT) break;
    } else {
      rig.pending = value;
      break;
    }
  }
  return rig.cur;
}

export function disposeSourceRig(rig: SourceRig): void {
  rig.cur?.close();
  rig.cur = null;
  rig.pending?.close();
  rig.pending = null;
  void rig.it?.return?.(undefined);
  rig.it = null;
  rig.sink = null;
  void rig.input?.dispose();
  rig.input = null;
  if (rig.host) {
    rig.host.cur?.close();
    rig.host.cur = null;
    rig.host.video.close();
  }
}
