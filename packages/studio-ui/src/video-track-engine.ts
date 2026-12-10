import { studioProviders } from '@pireel/studio-engine/providers';
import { loadMasterWorklet, masterNode } from './audio-master-worklet';

import { isSourceSplit, transitionHandleTime, type ShotFilter } from '@pireel/studio-engine/composition';
import { colorForRange } from '@pireel/studio-engine/color-luts';
import { gradedBitmap } from './color-lut-store';
import { portraitFrame, portraitKey, portraitOf } from './portrait-frame';
import { pictureEffectsBitmap } from './picture-effects-frame';
import { sourceFullRange } from './source-range';
import { type MaskedAudioRange, type WordAudioMask, maskedAudioAt } from '@pireel/studio-engine/word-masks';
import { ALL_FORMATS, BlobSource, Input, type InputAudioTrack, UrlSource } from 'mediabunny';
import { type FrameCursor, SourceFrameDecoder, decodableMediaUrl } from './video-frame-decoder';
import { MIX_RATE, PcmStream, stretchedPcm, trackPcm, type PcmSource } from './export-audio-mix';
import { NarrationPlayer, NarrationRenderer, type NarrationSeg } from './narration-audio';
import {
  segmentSourceRate,
  segmentSourceTimeAt,
  segmentTimelineEnd,
  segmentTimelineStart,
  segmentTimelineTimeAt,
} from './video-segment-time';

export const MASK_PREVIEW_LEAD_SEC = 0.09;

export interface EngineSeg {
  key: string;
  elKey: string;
  srcStart: number;
  srcEnd: number;
  timelineStart?: number;
  timelineEnd?: number;
  gain?: number;
  fadeAt?: (tLocal: number) => number;
  color?: ShotFilter;
}

export interface EngineAudioClip {
  id: string;
  url: string;
  speed: number;
  gainAt: (t: number) => number;
  srcTimeAt: (t: number) => number | null;
  maskAt?: (srcT: number) => WordAudioMask | null;
}

export interface EngineLayer {
  personMatte?: boolean;
  objectMatte?: import('@pireel/studio-engine/object-matte').ObjectMatte;
  color?: ShotFilter;
  id: string;
  elKey: string;
  key: string;
  srcStart: number;
  srcEnd: number;
  timelineStart: number;
  timelineEnd: number;
}

export interface LayerFrameInfo {
  t: number;
  srcT: number;
  sourceWidth: number;
  sourceHeight: number;
}

export function previewAudioSource(url: string): string {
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

export interface FrameInfo {
  t: number;
  elKey: string;
  srcT: number;
  baked?: boolean;
  sourceWidth?: number;
  sourceHeight?: number;
  sourceWidth2?: number;
  sourceHeight2?: number;
}

function gradeFrame(bitmap: ImageBitmap, color: ShotFilter | undefined, timeSec: number): ImageBitmap {
  const graded = color ? gradedBitmap(bitmap, bitmap.width, bitmap.height, color) : null;
  if (graded) bitmap.close();
  return pictureEffectsBitmap(graded ?? bitmap, color, timeSec);
}

const EPS = 0.04;
const FRAME_EDGE_SEC = 0.001;
const SCRUB_GAP_MS = 150;
const SETTLE_MS = 150;
const LAYER_PREWARM_SEC = 0.8;

function audioContextCtor(): typeof AudioContext | undefined {
  return typeof window === 'undefined' ? undefined : window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
}

function releaseMediaElement(el: HTMLMediaElement): void {
  if (!el.paused) el.pause();
  el.removeAttribute('src');
  el.remove();
}

type NarrationTrack = { state: 'opening' | 'ready' | 'unsupported'; input: Input | null; track: InputAudioTrack | null; pcm?: PcmSource; close?: () => void };

async function openHostSound(source: File | string): Promise<Pick<NarrationTrack, 'state' | 'pcm' | 'close'> | null> {
  const host = studioProviders().hostSound;
  if (!host || typeof source === 'string') return null;
  const { durableFileSig } = await import('./media');
  const sig = await durableFileSig(source).catch(() => null);
  const opened = sig ? await host.open(sig).catch(() => null) : null;
  if (!opened) return null;
  if (!opened.sound) return { state: 'ready' };
  const sound = opened.sound;
  return { state: 'ready', pcm: stretchedPcm(sound), close: () => sound.close() };
}

async function openAudioTrack(source: File | string): Promise<{ state: 'ready' | 'unsupported'; input: Input | null; track: InputAudioTrack | null }> {
  let input: Input | null = null;
  try {
    input = new Input({
      source: typeof source === 'string' ? new UrlSource(decodableMediaUrl(source)) : new BlobSource(source),
      formats: ALL_FORMATS,
    });
    const track = await input.getPrimaryAudioTrack();
    if (!track) return { state: 'ready', input, track: null };
    if (!(await track.canDecode())) {
      void input.dispose();
      return { state: 'unsupported', input: null, track: null };
    }
    return { state: 'ready', input, track };
  } catch {
    void input?.dispose();
    return { state: 'unsupported', input: null, track: null };
  }
}

export class VideoTrackEngine {
  private host: HTMLDivElement | null = null;
  private els = new Map<string, HTMLVideoElement>();
  private urls = new Map<string, string>();
  private srcIds = new Map<string, File | string>();
  private segs: EngineSeg[] = [];
  private starts: number[] = [];
  private ends: number[] = [];
  private segmentTotal = 0;
  private timelineTotal = 0;
  private total = 0;
  private playing = false;
  private tEdited = 0;
  private raf = 0;
  private curIdx = -1;
  private bitmapInflight = false;
  private bitmapPending = false;
  private bitmapModes = new WeakMap<HTMLVideoElement, { width: number; height: number; normalize: boolean }>();
  private bitmapStages = new WeakMap<HTMLVideoElement, HTMLCanvasElement>();
  private lastPush: { key: string; srcT: number } | null = null;
  private seekGen = 0;
  private narrationTracks = new Map<string, NarrationTrack>();
  private dubTracks = new Map<string, { url: string; state: 'opening' | 'ready' | 'unsupported'; input: Input | null; track: InputAudioTrack | null }>();
  private narration: { renderer: NarrationRenderer; player: NarrationPlayer; out: GainNode } | null = null;
  private audioClock = false;
  private audioClockRefused = false;
  private clockGen = 0;
  private prewarmed = '';
  private pictureFloor = -1;
  private trs: { start: number; cut: number; end: number }[] = [];
  private decoders = new Map<string, { decoder: SourceFrameDecoder | null; ready: boolean; gen: number }>();
  private cursors = new Map<string, FrameCursor>();
  private decoderGen = 0;
  private layers: EngineLayer[] = [];
  private layerGen = 0;
  private layerInflight = new Set<string>();
  private layerPending = new Map<string, number>();
  private layerLastPush = new Map<string, number>();
  private layerVisible = new Set<string>();
  private layerWarned = new Set<string>();
  private layerFailed = new Set<string>();
  private layerWarm = new Map<string, string>();
  private audioClips = new Map<string, { el: HTMLAudioElement; spec: EngineAudioClip; gain?: GainNode; maskDebug?: WordAudioMask | null }>();
  private actx: AudioContext | null = null;
  private dubs = new Map<string, { el: HTMLAudioElement; url: string }>();
  private audioMasks = new Map<string, readonly MaskedAudioRange[]>();
  private maskActive: WordAudioMask | null = null;
  private clipBeep = false;
  private beep: { ctx: AudioContext; gain: GainNode; osc: OscillatorNode; shared: boolean } | null = null;
  private masterGain: number | null = null;
  private bus: { input: GainNode; fallback: DynamicsCompressorNode | null; master: AudioWorkletNode | null } | null = null;
  private routed = new Set<GainNode>();
  private elGains = new WeakMap<HTMLMediaElement, { el: HTMLMediaElement; gain?: GainNode }>();
  private tSmooth = -1;

  onFrame?: (frame: ImageBitmap, info: FrameInfo, frame2?: ImageBitmap | null) => void;
  onBlank?: (t: number) => void;
  onTick?: (t: number) => void;
  onEnded?: () => void;
  onSourceError?: (key: string, error: MediaError | null) => void;
  onLayerError?: (layer: EngineLayer, error: unknown) => void;
  onLayerFrame?: (layer: EngineLayer, frame: ImageBitmap, info: LayerFrameInfo) => void;
  onLayerBlank?: (layer: EngineLayer) => void;
  bakeProvider?: (cut: number) => { fps: number; start: number; frames: ImageBitmap[] } | null;

  private ensureHost(): HTMLDivElement {
    if (!this.host) {
      const d = document.createElement('div');
      d.style.cssText = 'position:fixed;left:-200vw;top:0;width:8px;height:8px;overflow:hidden;pointer-events:none;';
      document.body.appendChild(d);
      this.host = d;
    }
    return this.host;
  }

  setSource(key: string, source: File | string | null, role: 'segment' | 'layer' = 'segment'): void {
    const prev = this.els.get(key);
    if (source == null) {
      if (prev) {
        this.trace(key, 'remove');
        this.bitmapModes.delete(prev);
        this.bitmapStages.delete(prev);
        releaseMediaElement(prev);
        this.els.delete(key);
      }
      this.dropDecoder(key);
      this.dropNarrationTrack(key);
      this.srcIds.delete(key);
      const u = this.urls.get(key);
      if (u) {
        URL.revokeObjectURL(u);
        this.urls.delete(key);
      }
      return;
    }
    if (this.srcIds.get(key) === source) {
      if (role === 'segment' && !prev) this.createElement(key);
      if (role === 'segment' && !this.narrationTracks.has(key)) this.openNarrationTrack(key, source);
      return;
    }
    this.srcIds.set(key, source);
    this.learnRange(key, source);
    this.dropDecoder(key);
    this.openDecoder(key, source);
    this.dropNarrationTrack(key);
    if (role === 'segment') this.openNarrationTrack(key, source);
    if (prev) {
      const url = this.elementUrl(key);
      if (prev.dataset.hfSrcTag === url) return;
      this.trace(key, `swap src (${typeof source === 'string' ? 'url' : `file ${source.size}`}) rs=${prev.readyState} ct=${prev.currentTime.toFixed(2)}`);
      this.bitmapModes.delete(prev);
      this.bitmapStages.delete(prev);
      prev.src = url;
      prev.dataset.hfSrcTag = url;
      prev.load();
      return;
    }
    if (role === 'segment') this.createElement(key);
  }

  private elementUrl(key: string): string {
    const source = this.srcIds.get(key)!;
    const old = this.urls.get(key);
    if (old) {
      URL.revokeObjectURL(old);
      this.urls.delete(key);
    }
    if (typeof source === 'string') return source;
    const url = URL.createObjectURL(source);
    this.urls.set(key, url);
    return url;
  }

  private createElement(key: string): void {
    const source = this.srcIds.get(key);
    if (source == null) return;
    this.trace(key, `create (${typeof source === 'string' ? 'url' : `file ${source.size}`})`);
    const url = this.elementUrl(key);
    const v = document.createElement('video');
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.addEventListener('error', () => {
      if (this.els.get(key) === v) this.elementFailed(key, v.error);
    });
    v.src = url;
    v.dataset.hfSrcTag = url;
    this.ensureHost().appendChild(v);
    this.els.set(key, v);
  }

  private mainSlot(i: number): 'main0' | 'main1' {
    return i % 2 ? 'main1' : 'main0';
  }

  private prewarmNext(idx: number, t: number): void {
    const end = this.ends[idx];
    if (end == null) return;
    const nx = this.playableAt(end + 1e-6);
    if (nx < 0 || nx === idx || Math.abs(this.starts[nx]! - end) > 1e-3) return;
    const seg = this.segs[idx]!;
    const next = this.segs[nx]!;
    const window = this.trs.find((tr) => Math.abs(tr.cut - end) < 0.05 && end - tr.start > 1e-3);
    const lead = window ? end - window.start : 0;
    if (end - lead - t > 0.6) return;
    const mark = `${nx}@${next.key}@${next.srcStart}`;
    if (this.prewarmed === mark) return;
    this.prewarmed = mark;
    const warm = (cursor: FrameCursor | null, srcT: number) => void cursor?.frameAt(Math.max(0, srcT)).catch(() => null);
    warm(this.cursorFor(next.key, this.mainSlot(nx)), next.srcStart);
    if (!window) return;
    const rateIn = segmentSourceRate(next, this.starts[nx]!, this.ends[nx]!);
    const split = isSourceSplit(seg, next, seg.key === next.key);
    warm(this.cursorFor(next.key, 'pre'), transitionHandleTime('pre', next, lead, rateIn, split));
    warm(this.cursorFor(seg.key, 'post'), transitionHandleTime('post', seg, 0, 1, split));
  }

  private openNarrationTrack(key: string, source: File | string): void {
    const entry: NarrationTrack = { state: 'opening', input: null, track: null };
    this.narrationTracks.set(key, entry);
    void openHostSound(source).then(async (hosted): Promise<Partial<NarrationTrack>> => hosted ?? openAudioTrack(source)).then((opened) => {
      if (this.narrationTracks.get(key) !== entry) {
        void opened.input?.dispose();
        opened.close?.();
        return;
      }
      Object.assign(entry, opened);
      this.trace(key, `narration sound ${entry.state}${entry.pcm ? ' (host)' : entry.track ? ` ${entry.track.sampleRate}Hz` : ''}`);
      this.narration?.renderer.resetSource(key);
    });
  }

  private dropNarrationTrack(key: string): void {
    const entry = this.narrationTracks.get(key);
    if (!entry) return;
    this.narrationTracks.delete(key);
    void entry.input?.dispose();
    entry.close?.();
    this.narration?.renderer.resetSource(key);
  }

  private narrationPcm = (key: string, from: number, to: number) => {
    const dub = this.dubTracks.get(key);
    if (dub?.state === 'ready') return dub.track ? new PcmStream(trackPcm(dub.track), Math.max(0, from), to) : null;
    const own = this.narrationTracks.get(key);
    if (own?.pcm) return new PcmStream(own.pcm, from, to);
    return own?.track ? new PcmStream(trackPcm(own.track), Math.max(0, from), to) : null;
  };

  private narrationSegs(): NarrationSeg[] {
    return this.segs.map((seg, i) => ({
      key: seg.key,
      srcStart: seg.srcStart,
      srcEnd: seg.srcEnd,
      timelineStart: this.starts[i]!,
      timelineEnd: this.ends[i]!,
      ...(seg.gain != null ? { gain: Math.max(0, seg.gain) } : {}),
      ...(seg.fadeAt ? { fadeAt: seg.fadeAt } : {}),
    }));
  }

  private canUseAudioClock(): boolean {
    if (this.audioClockRefused || !audioContextCtor() || !this.segs.length) return false;
    for (const seg of this.segs) {
      if (!this.decoderFor(seg.key)) return false;
      if (this.narrationTracks.get(seg.key)?.state !== 'ready') return false;
      if (this.dubTracks.get(seg.key)?.state === 'unsupported') return false;
    }
    return true;
  }

  private ensureNarration(): { renderer: NarrationRenderer; player: NarrationPlayer; out: GainNode } | null {
    if (this.narration) return this.narration;
    const ctx = this.context();
    if (!ctx) return null;
    const out = ctx.createGain();
    const target = this.output();
    if (target) out.connect(target);
    this.routed.add(out);
    const renderer = new NarrationRenderer(this.narrationPcm);
    renderer.setSegments(this.narrationSegs());
    for (const [key, ranges] of this.audioMasks) renderer.setMasks(key, ranges);
    const player = new NarrationPlayer(ctx, () => out, renderer, () => this.total);
    player.onError = (error) => this.narrationFailed(this.clockGen, error);
    this.narration = { renderer, player, out };
    return this.narration;
  }

  private syncNarration(splice: boolean): void {
    if (!this.narration) return;
    this.narration.renderer.setSegments(this.narrationSegs());
    if (splice && this.audioClock && this.playing) void this.narration.player.splice();
  }

  private elementErrors = new Map<string, MediaError | null>();

  private elementFailed(key: string, error: MediaError | null): void {
    const decoder = this.decoders.get(key);
    if (decoder && !decoder.ready) { this.elementErrors.set(key, error); return; }
    if (this.hostCarries(key)) { this.trace(key, `element cannot play it (${error?.code ?? '-'}); the host decodes it`); return; }
    this.onSourceError?.(key, error);
  }

  private hostCarries(key: string): boolean {
    return !!this.decoders.get(key)?.decoder?.hosted && this.narrationTracks.get(key)?.state !== 'unsupported';
  }

  private settleElementError(key: string): void {
    if (!this.elementErrors.has(key)) return;
    const error = this.elementErrors.get(key) ?? null;
    this.elementErrors.delete(key);
    this.elementFailed(key, error);
  }

  private openDecoder(key: string, source: File | string): void {
    const gen = ++this.decoderGen;
    this.decoders.set(key, { decoder: null, ready: false, gen });
    void SourceFrameDecoder.open(source).then(
      (decoder) => {
        const entry = this.decoders.get(key);
        if (!entry || entry.gen !== gen) {
          decoder?.close();
          return;
        }
        entry.decoder = decoder;
        entry.ready = true;
        this.trace(key, decoder ? `decoder ready ${decoder.width}x${decoder.height}${decoder.hosted ? ' (host)' : ''}` : 'decoder unavailable (element picture)');
        if (decoder) this.repushKey(key);
        this.settleElementError(key);
      },
      (error: unknown) => {
        const entry = this.decoders.get(key);
        if (entry && entry.gen === gen) entry.ready = true;
        this.trace(key, `decoder failed: ${error instanceof Error ? error.message : String(error)}`);
        this.settleElementError(key);
      },
    );
  }

  private dropDecoder(key: string): void {
    for (const [cursorKey, cursor] of this.cursors) {
      if (cursorKey.startsWith(`${key}::`)) {
        cursor.close();
        this.cursors.delete(cursorKey);
      }
    }
    for (const layer of this.layers) {
      if (layer.key !== key) continue;
      const cursor = this.cursors.get(`layer:${layer.id}`);
      if (cursor) {
        cursor.close();
        this.cursors.delete(`layer:${layer.id}`);
      }
      this.layerLastPush.delete(layer.id);
    }
    const entry = this.decoders.get(key);
    if (entry) {
      entry.decoder?.close();
      this.decoders.delete(key);
    }
  }

  private decoderFor(key: string): SourceFrameDecoder | null {
    return this.decoders.get(key)?.decoder ?? null;
  }

  private cursorFor(key: string, side: 'main0' | 'main1' | 'pre' | 'post'): FrameCursor | null {
    const decoder = this.decoderFor(key);
    if (!decoder) return null;
    const cursorKey = `${key}::${side}`;
    let cursor = this.cursors.get(cursorKey);
    if (!cursor) {
      cursor = decoder.cursor();
      this.cursors.set(cursorKey, cursor);
    }
    return cursor;
  }

  private repushKey(key: string): void {
    if (this.playing) return;
    const active = this.segs[this.curIdx];
    if (active && active.key === key) {
      this.lastPush = null;
      this.pushFrame(undefined, segmentSourceTimeAt(active, this.tEdited, this.starts[this.curIdx]!, this.ends[this.curIdx]!));
    }
    for (const layer of this.layers) if (layer.key === key) this.layerLastPush.delete(layer.id);
    this.pushLayers(this.tEdited);
  }

  reloadSource(key: string): boolean {
    const el = this.els.get(key);
    const source = this.srcIds.get(key);
    if (!el || source == null) return false;
    this.trace(key, `reload after error rs=${el.readyState} ct=${el.currentTime.toFixed(2)} err=${el.error?.code ?? '-'}`);
    this.bitmapModes.delete(el);
    this.bitmapStages.delete(el);
    if (typeof source === 'string') {
      el.load();
      return true;
    }
    const url = this.elementUrl(key);
    el.src = url;
    el.dataset.hfSrcTag = url;
    el.load();
    return true;
  }

  sourceState(key: string): {
    present: boolean; error: number | null; readyState: number | null; networkState: number | null; currentTime: number | null;
    buffered: string; src: string; decoder: 'ready' | 'opening' | 'unavailable' | 'none'; trace: string[];
  } {
    const el = this.els.get(key);
    const buffered = el ? Array.from({ length: el.buffered.length }, (_, i) => `${el.buffered.start(i).toFixed(2)}-${el.buffered.end(i).toFixed(2)}`).join(',') : '';
    const entry = this.decoders.get(key);
    return {
      present: !!el,
      error: el?.error?.code ?? null,
      readyState: el?.readyState ?? null,
      networkState: el?.networkState ?? null,
      currentTime: el ? Math.round(el.currentTime * 1000) / 1000 : null,
      buffered,
      src: (el?.currentSrc || el?.src || '').slice(0, 48),
      decoder: !entry ? 'none' : entry.decoder ? 'ready' : entry.ready ? 'unavailable' : 'opening',
      trace: [...(this.traces.get(key) ?? [])],
    };
  }

  private traces = new Map<string, string[]>();
  private trace(key: string, op: string): void {
    const list = this.traces.get(key) ?? [];
    list.push(`${(performance.now() / 1000).toFixed(2)}s ${op}`);
    if (list.length > 16) list.shift();
    this.traces.set(key, list);
  }

  setSegments(segs: EngineSeg[]): boolean {
    const sameShape =
      this.segs.length === segs.length &&
      this.segs.every((s, i) => {
        const n = segs[i]!;
        const oldStart = this.starts[i] ?? 0;
        const nextStart = segmentTimelineStart(n, oldStart);
        return n.key === s.key && n.elKey === s.elKey
          && Math.abs(n.srcStart - s.srcStart) < 1e-6
          && Math.abs(n.srcEnd - s.srcEnd) < 1e-6
          && Math.abs(nextStart - oldStart) < 1e-6
          && Math.abs(segmentTimelineEnd(n, nextStart) - (this.ends[i] ?? oldStart)) < 1e-6;
      });
    if (sameShape) {
      const colorChanged = this.segs.some((s, i) => JSON.stringify(s.color ?? null) !== JSON.stringify(segs[i]!.color ?? null));
      this.segs = segs;
      this.syncNarration(true);
      const cur = this.segs[this.curIdx];
      const el = cur && this.els.get(cur.key);
      if (el && !el.muted) this.setElGain(el, this.segGain(this.curIdx));
      if (colorChanged) this.lastPush = null;
      return colorChanged;
    }
    this.segs = segs;
    this.starts = [];
    this.ends = [];
    let cursor = 0;
    let maxEnd = 0;
    for (const s of segs) {
      const start = segmentTimelineStart(s, cursor);
      const end = segmentTimelineEnd(s, start);
      this.starts.push(start);
      this.ends.push(end);
      cursor = end;
      maxEnd = Math.max(maxEnd, end);
    }
    this.segmentTotal = maxEnd;
    this.total = Math.max(this.segmentTotal, this.timelineTotal);
    this.syncNarration(false);
    this.curIdx = -1;
    if (this.playing) this.play(Math.min(this.tEdited, this.total));
    return true;
  }

  get durationSec(): number {
    return this.total;
  }

  get isPlaying(): boolean {
    return this.playing;
  }

  setTimelineDuration(durationSec: number): void {
    this.timelineTotal = Number.isFinite(durationSec) ? Math.max(0, durationSec) : 0;
    this.total = Math.max(this.segmentTotal, this.timelineTotal);
    if (this.tEdited > this.total) this.seek(this.total);
  }

  private segGain(i: number, tEdited?: number): number {
    const seg = this.segs[i];
    if (!seg) return 1;
    const base = seg.gain == null ? 1 : Math.max(0, seg.gain);
    if (!seg.fadeAt || base <= 0) return base;
    const local = (tEdited ?? this.tEdited) - (this.starts[i] ?? 0);
    return Math.max(0, base * seg.fadeAt(local));
  }

  setTransitions(trs: { start: number; cut: number; end: number }[]): void {
    this.trs = trs;
  }

  setAudioClips(specs: EngineAudioClip[]): void {
    const keep = new Set(specs.map((sp) => sp.id));
    for (const [id, c] of this.audioClips) {
      if (!keep.has(id)) {
        c.gain?.disconnect();
        releaseMediaElement(c.el);
        this.audioClips.delete(id);
      }
    }
    for (const spec of specs) {
      const cur = this.audioClips.get(spec.id);
      const source = previewAudioSource(spec.url);
      if (!cur) {
        const a = document.createElement('audio');
        a.preload = 'auto';
        a.crossOrigin = 'anonymous';
        a.src = source;
        a.dataset.hfSrcTag = source;
        this.ensureHost().appendChild(a);
        this.audioClips.set(spec.id, { el: a, spec });
      } else {
        if (cur.el.dataset.hfSrcTag !== source) {
          cur.el.src = source;
          cur.el.dataset.hfSrcTag = source;
          cur.el.load();
        }
        cur.spec = spec;
      }
    }
    this.syncAudioClips(this.tEdited, this.playing, true);
  }

  setAudioMasks(key: string, ranges: readonly MaskedAudioRange[]): void {
    if ((window as unknown as { __hfMaskDebug?: boolean }).__hfMaskDebug) {
      console.info('[mask:narration]', { key: key.slice(0, 60), ranges: ranges.map((r) => `${r.audio} ${r.start.toFixed(2)}-${r.end.toFixed(2)}`), sources: [...this.els.keys()].map((k) => k.slice(0, 60)), segments: this.segs.length });
    }
    if (ranges.length) this.audioMasks.set(key, ranges);
    else this.audioMasks.delete(key);
    if (!this.audioMasks.size) this.setBeep(false);
    if (this.narration) {
      this.narration.renderer.setMasks(key, ranges);
      if (this.audioClock && this.playing) void this.narration.player.splice();
    }
  }

  private maskAt(key: string, srcT: number): WordAudioMask | null {
    const ranges = this.audioMasks.get(key);
    return ranges ? maskedAudioAt(ranges, srcT) : null;
  }

  private updateBeep(): void {
    this.setBeep(this.maskActive === 'beep' || this.clipBeep);
  }

  private setBeep(on: boolean): void {
    if (!on) {
      if (!this.beep) return;
      const now = this.beep.ctx.currentTime;
      this.beep.gain.gain.cancelScheduledValues(now);
      this.beep.gain.gain.setTargetAtTime(0, now, 0.004);
      return;
    }
    if (!this.beep) {
      try {
        const own = this.context();
        const shared = !!own;
        const Ctor = audioContextCtor(); const ctx = own ?? (Ctor ? new Ctor() : null);
        if (!ctx) return;
        const osc = ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = 1000;
        const gain = ctx.createGain();
        gain.gain.value = 0;
        osc.connect(gain).connect(shared ? this.output()! : ctx.destination);
        osc.start();
        this.beep = { ctx, gain, osc, shared };
      } catch {
        return;
      }
    }
    if (this.beep.ctx.state === 'suspended') void this.beep.ctx.resume();
    const now = this.beep.ctx.currentTime;
    this.beep.gain.gain.cancelScheduledValues(now);
    this.beep.gain.gain.setTargetAtTime(0.22, now, 0.004);
  }

  private applyMask(key: string, el: HTMLMediaElement, srcT: number, dubbed: boolean): void {
    const rate = el.playbackRate > 1e-9 ? el.playbackRate : 1;
    const mask = this.maskAt(key, srcT + MASK_PREVIEW_LEAD_SEC * rate);
    if ((window as unknown as { __hfMaskDebug?: boolean }).__hfMaskDebug && (mask !== this.maskActive)) {
      console.info('[mask]', { key, srcT: srcT.toFixed(3), mask, muted: el.muted, volume: el.volume, routed: this.elGains.has(el), dubbed, clips: this.audioClips.size });
    }
    if (mask) {
      if (!el.muted) el.muted = true;
      this.setElGain(el, 0);
      const dub = this.dubs.get(key);
      if (dub) this.setElGain(dub.el, 0);
      if (mask !== this.maskActive) {
        this.maskActive = mask;
        this.updateBeep();
      }
      return;
    }
    if (!this.maskActive) return;
    this.maskActive = null;
    this.updateBeep();
    this.setElGain(el, this.segGain(this.curIdx));
    el.muted = dubbed;
  }

  setNarrationDub(key: string, url: string | null): void {
    this.syncDubTrack(key, url);
    const cur = this.dubs.get(key);
    if (!url) {
      if (cur) {
        releaseMediaElement(cur.el);
        this.dubs.delete(key);
      }
      if (!this.playing) {
        this.seek(this.tEdited);
        return;
      }
      if (this.audioClock) return;
      const active = this.segs[this.curIdx];
      const el = active && active.key === key ? this.els.get(key) : undefined;
      if (el) {
        el.muted = false;
        this.setElGain(el, this.segGain(this.curIdx));
        if (el.paused) el.play().catch(() => {});
      }
      return;
    }
    if (cur?.url === url) return;
    const source = previewAudioSource(url);
    if (cur) {
      cur.el.src = source;
      cur.el.load();
      cur.url = url;
    } else {
      const a = document.createElement('audio');
      a.preload = 'auto';
      a.crossOrigin = 'anonymous';
      a.src = source;
      this.ensureHost().appendChild(a);
      this.dubs.set(key, { el: a, url });
    }
    if (!this.playing) this.seek(this.tEdited);
  }

  private syncDubTrack(key: string, url: string | null): void {
    const cur = this.dubTracks.get(key);
    if (cur && cur.url === url) return;
    if (cur) {
      this.dubTracks.delete(key);
      void cur.input?.dispose();
    }
    const changed = () => {
      if (!this.narration) return;
      this.narration.renderer.resetSource(key);
      if (this.audioClock && this.playing) void this.narration.player.splice();
    };
    if (!url) {
      if (cur) changed();
      return;
    }
    const entry: { url: string; state: 'opening' | 'ready' | 'unsupported'; input: Input | null; track: InputAudioTrack | null } = { url, state: 'opening', input: null, track: null };
    this.dubTracks.set(key, entry);
    void openAudioTrack(url).then((opened) => {
      if (this.dubTracks.get(key) !== entry) {
        void opened.input?.dispose();
        return;
      }
      Object.assign(entry, opened);
      changed();
    });
  }

  private syncDub(key: string, videoEl: HTMLVideoElement, gain: number, wantPlay: boolean): boolean {
    for (const [k, d] of this.dubs) {
      if (k !== key && !d.el.paused) d.el.pause();
    }
    const dub = this.dubs.get(key);
    if (!dub) return false;
    this.setElGain(dub.el, gain);
    dub.el.playbackRate = videoEl.playbackRate;
    (dub.el as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
    if (!dub.el.seeking && Math.abs(dub.el.currentTime - videoEl.currentTime) > 0.08) {
      try {
        dub.el.currentTime = videoEl.currentTime;
      } catch {
      }
    }
    if (wantPlay && dub.el.paused) dub.el.play().catch(() => {});
    else if (!wantPlay && !dub.el.paused) dub.el.pause();
    return true;
  }

  private context(): AudioContext | null {
    if (this.actx) return this.actx;
    const Ctor = audioContextCtor();
    if (!Ctor) return null;
    try { this.actx = new Ctor({ sampleRate: MIX_RATE }); } catch {
      try { this.actx = new Ctor(); } catch { return null; }
    }
    return this.actx;
  }

  private output(): AudioNode | null {
    const ctx = this.actx; if (!ctx) return null;
    if (!this.bus) {
      this.bus = { input: ctx.createGain(), fallback: null, master: null };
      this.wireBus();
      void loadMasterWorklet(ctx).then((ready) => {
        const bus = this.bus;
        if (!ready || this.actx !== ctx || !bus || bus.master) return;
        try { bus.master = masterNode(ctx); } catch { return; }
        bus.master.connect(ctx.destination);
        this.wireBus();
      });
    }
    return this.bus.input;
  }

  private wireBus(): void {
    const ctx = this.actx; const bus = this.bus; if (!ctx || !bus) return;
    bus.input.disconnect();
    if (bus.fallback) { bus.fallback.disconnect(); bus.fallback = null; }
    if (bus.master) {
      bus.input.gain.value = 1;
      bus.master.port.postMessage({ gain: this.masterGain });
      bus.input.connect(bus.master);
      return;
    }
    if (this.masterGain === null) {
      bus.input.gain.value = 1;
      bus.input.connect(ctx.destination);
      return;
    }
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -1.5; limiter.knee.value = 0; limiter.ratio.value = 20; limiter.attack.value = .003; limiter.release.value = .1;
    bus.fallback = limiter;
    bus.input.gain.value = this.masterGain;
    bus.input.connect(limiter).connect(ctx.destination);
  }

  setMasterGain(gain: number | null): void {
    const next = gain != null && Number.isFinite(gain) && gain > 0 ? gain : null;
    if (next === this.masterGain) return;
    this.masterGain = next;
    if (this.bus) this.wireBus();
  }

  private releaseBeep(): void {
    const beep = this.beep; if (!beep) return;
    this.beep = null;
    try { beep.osc.stop(); } catch {}
    beep.gain.disconnect();
    if (!beep.shared) void beep.ctx.close().catch(() => {});
  }

  private gainFor(entry: { el: HTMLMediaElement; gain?: GainNode }): GainNode | null {
    if (entry.gain) return entry.gain;
    try {
      const ctx = this.context();
      if (!ctx) return null;
      const gain = ctx.createGain();
      ctx.createMediaElementSource(entry.el).connect(gain).connect(this.output()!);
      entry.gain = gain; this.routed.add(gain);
      return gain;
    } catch {
      return null;
    }
  }

  private setElGain(el: HTMLMediaElement, g: number): void {
    let entry = this.elGains.get(el);
    if (!entry) {
      entry = { el };
      if (this.gainFor(entry)) this.elGains.set(el, entry);
      else entry = undefined;
    }
    if (entry?.gain) {
      const v = Math.max(0, g);
      if (entry.gain.gain.value !== v) entry.gain.gain.value = v;
      if (el.volume !== 1) el.volume = 1;
      return;
    }
    const v = Math.max(0, Math.min(1, g));
    if (el.volume !== v) el.volume = v;
  }

  private syncAudioClips(t: number, wantPlay: boolean, force = false): void {
    if (wantPlay && this.actx?.state === 'suspended') void this.actx.resume();
    let clipBeep = false;
    for (const entry of this.audioClips.values()) {
      const { el, spec } = entry;
      const srcT = spec.srcTimeAt(t);
      const gainNode = this.gainFor(entry);
      const setGain = (g: number) => {
        if (gainNode) {
          gainNode.gain.value = Math.max(0, g);
          el.volume = 1;
        } else {
          el.volume = Math.max(0, Math.min(1, g));
        }
      };
      if (srcT == null) {
        setGain(0);
        if (!el.paused) el.pause();
        continue;
      }
      const maskSrcT = wantPlay && spec.maskAt ? spec.srcTimeAt(t + MASK_PREVIEW_LEAD_SEC) : null;
      const mask = maskSrcT != null && spec.maskAt ? spec.maskAt(maskSrcT) : null;
      if (mask === 'beep') clipBeep = true;
      if ((window as unknown as { __hfMaskDebug?: boolean }).__hfMaskDebug && mask !== entry.maskDebug) {
        entry.maskDebug = mask;
        console.info('[mask:clip]', { id: spec.id, srcT: srcT.toFixed(3), mask, graph: !!gainNode, ctx: this.actx?.state, volume: el.volume, muted: el.muted, paused: el.paused, src: el.currentSrc.slice(0, 60) });
      }
      setGain(mask ? 0 : spec.gainAt(t));
      el.playbackRate = spec.speed;
      (el as HTMLAudioElement & { preservesPitch?: boolean }).preservesPitch = true;
      if ((force || Math.abs(el.currentTime - srcT) > 0.35) && !el.seeking) {
        try {
          el.currentTime = srcT;
        } catch {
        }
      }
      if (wantPlay && el.paused) el.play().catch(() => {});
      else if (!wantPlay && !el.paused) el.pause();
    }
    if (clipBeep !== this.clipBeep) {
      this.clipBeep = clipBeep;
      this.updateBeep();
    }
  }

  private transitionWinAt(t: number): { start: number; cut: number; end: number; iA: number; iB: number } | null {
    for (const tr of this.trs) {
      if (t < tr.start - 0.3 || t > tr.end + 0.05) continue;
      for (let i = 1; i < this.segs.length; i++) {
        if (Math.abs(this.starts[i]! - tr.cut) < 0.05) return { start: tr.start, cut: tr.cut, end: tr.end, iA: i - 1, iB: i };
      }
      return null;
    }
    return null;
  }

  setLayers(layers: EngineLayer[]): void {
    const keep = new Set(layers.map((layer) => layer.id));
    for (const layer of this.layers) {
      if (keep.has(layer.id)) continue;
      const cursor = this.cursors.get(`layer:${layer.id}`);
      if (cursor) {
        cursor.close();
        this.cursors.delete(`layer:${layer.id}`);
      }
      this.layerLastPush.delete(layer.id);
      this.layerPending.delete(layer.id);
      if (this.layerVisible.delete(layer.id)) this.onLayerBlank?.(layer);
    }
    const previous = new Map(this.layers.map((layer) => [layer.id, layer]));
    for (const layer of layers) {
      const old = previous.get(layer.id);
      if (old && old.key !== layer.key) {
        const cursor = this.cursors.get(`layer:${layer.id}`);
        if (cursor) {
          cursor.close();
          this.cursors.delete(`layer:${layer.id}`);
        }
      }
      if (!old || old.key !== layer.key || old.srcStart !== layer.srcStart || old.srcEnd !== layer.srcEnd
        || JSON.stringify(old.color ?? null) !== JSON.stringify(layer.color ?? null)
        || old.personMatte !== layer.personMatte || old.objectMatte?.key !== layer.objectMatte?.key || old.timelineStart !== layer.timelineStart || old.timelineEnd !== layer.timelineEnd || old.elKey !== layer.elKey) {
        this.layerLastPush.delete(layer.id);
      }
    }
    this.layerFailed.clear();
    this.layerWarned.clear();
    this.layers = layers;
    this.layerGen += 1;
    if (!this.playing) this.pushLayers(this.tEdited);
  }

  private layerCursor(layer: EngineLayer): FrameCursor | null {
    const decoder = this.decoderFor(layer.key);
    if (!decoder) return null;
    const cursorKey = `layer:${layer.id}`;
    let cursor = this.cursors.get(cursorKey);
    if (!cursor) {
      cursor = decoder.cursor();
      this.cursors.set(cursorKey, cursor);
    }
    return cursor;
  }

  private pushLayers(t: number): void {
    for (const layer of this.layers) {
      const active = t >= layer.timelineStart - 1e-6 && t < layer.timelineEnd - 1e-6;
      if (!active) {
        if (this.layerVisible.delete(layer.id)) this.onLayerBlank?.(layer);
        this.layerPending.delete(layer.id);
        if (this.playing) this.prewarmLayer(layer, t);
        continue;
      }
      this.pushLayer(layer, t);
    }
  }

  private prewarmLayer(layer: EngineLayer, t: number): void {
    const ahead = layer.timelineStart - t;
    if (ahead <= 0 || ahead > LAYER_PREWARM_SEC || this.layerFailed.has(layer.id)) return;
    const mark = `${this.layerGen}@${layer.srcStart}`;
    if (this.layerWarm.get(layer.id) === mark) return;
    const cursor = this.layerCursor(layer);
    if (!cursor) return;
    this.layerWarm.set(layer.id, mark);
    void cursor.frameAt(layer.srcStart).catch(() => null);
  }

  private pushLayer(layer: EngineLayer, t: number): void {
    if (this.layerFailed.has(layer.id)) return;
    const duration = Math.max(1e-9, layer.timelineEnd - layer.timelineStart);
    const rate = Math.max(0, layer.srcEnd - layer.srcStart) / duration;
    const srcT = Math.min(layer.srcEnd, Math.max(layer.srcStart, layer.srcStart + (t - layer.timelineStart) * rate));
    const last = this.layerLastPush.get(layer.id);
    if (last != null && Math.abs(last - srcT) < 1 / 60) return;
    if (this.layerInflight.has(layer.id)) {
      this.layerPending.set(layer.id, t);
      return;
    }
    const cursor = this.layerCursor(layer);
    if (!cursor) {
      const entry = this.decoders.get(layer.key);
      if (entry?.ready && !entry.decoder && !this.layerWarned.has(layer.id)) {
        this.layerWarned.add(layer.id);
        console.warn('[studio] overlay video cannot be decoded here; its layer stays blank', { clipId: layer.id, key: layer.key.slice(0, 48) });
      }
      return;
    }
    const gen = this.layerGen;
    this.layerInflight.add(layer.id);
    cursor.frameAt(srcT)
      .then(async (frame) => {
        if (!frame) return;
        const color = this.colorOf(layer.elKey, layer.color, layer.key);
        let bitmap = await portraitFrame(await createImageBitmap(frame.canvas), color, portraitKey(layer.key, srcT));
        if (layer.personMatte || layer.objectMatte) {
          const cut = await import('./person-cutout-frame');
          const stream = { id: `layer:${layer.id}`, t: srcT };
          bitmap = layer.objectMatte ? await cut.cutoutFrame(bitmap, { people: !!layer.personMatte, objects: layer.objectMatte }, srcT, stream) : await cut.personCutoutFrame(bitmap, stream);
        }
        bitmap = gradeFrame(bitmap, color, t - layer.timelineStart);
        if (gen !== this.layerGen || !this.layers.includes(layer) || !this.onLayerFrame || this.tEdited < layer.timelineStart - 1e-6 || this.tEdited >= layer.timelineEnd - 1e-6) {
          bitmap.close();
          return;
        }
        this.layerLastPush.set(layer.id, srcT);
        this.layerVisible.add(layer.id);
        this.onLayerFrame(layer, bitmap, { t, srcT, sourceWidth: frame.width, sourceHeight: frame.height });
      })
      .catch(error => {
        if (gen === this.layerGen && this.layers.includes(layer)) {
          this.layerFailed.add(layer.id);
          this.onLayerBlank?.(layer);
          if (!this.layerWarned.has(layer.id)) { this.layerWarned.add(layer.id); this.onLayerError?.(layer, error); }
        }
      })
      .then(() => {
        this.layerInflight.delete(layer.id);
        const pending = this.layerPending.get(layer.id);
        this.layerPending.delete(layer.id);
        const current = this.layers.find(item => item.id === layer.id);
        if (pending == null || !current || pending < current.timelineStart || pending >= current.timelineEnd) return;
        this.pushLayer(current, pending);
      });
  }

  private pictureTime(t: number, mediaT: number): number {
    if (!this.playing) {
      this.pictureFloor = -1;
      return t;
    }
    const at = Math.min(t, mediaT);
    const w = this.transitionWinAt(at);
    if (!w || at < w.start) {
      this.pictureFloor = -1;
      const ahead = this.transitionWinAt(t);
      return ahead && t >= ahead.start ? at : t;
    }
    this.pictureFloor = Math.max(this.pictureFloor, at);
    return this.pictureFloor;
  }

  private transitionOtherAt(t: number, w: { start: number; cut: number; end: number; iA: number; iB: number }): { seg: EngineSeg; srcT: number; side: 'pre' | 'post' } {
    const pre = t < w.cut;
    const otherIndex = pre ? w.iB : w.iA;
    const seg = this.segs[otherIndex]!;
    const rate = segmentSourceRate(seg, this.starts[otherIndex]!, this.ends[otherIndex]!);
    const split = isSourceSplit(this.segs[w.iA]!, this.segs[w.iB]!, this.segs[w.iA]!.key === this.segs[w.iB]!.key);
    const srcT = transitionHandleTime(pre ? 'pre' : 'post', seg, pre ? w.cut - t : t - w.cut, rate, split);
    return { seg, srcT, side: pre ? 'pre' : 'post' };
  }

  private alive(i: number): boolean {
    const s = this.segs[i];
    if (!s) return false;
    if (this.decoderFor(s.key)) return true;
    const el = this.els.get(s.key);
    return !!el && !el.error && (!!el.currentSrc || !!el.src);
  }

  private segIndexAt(t: number): number {
    for (let i = 0; i < this.segs.length; i++) {
      if (t >= this.starts[i]! - 1e-6 && t < this.ends[i]! - 1e-6) return i;
    }
    return -1;
  }

  private playableAt(t: number): number {
    const i = this.segIndexAt(t);
    return i >= 0 && this.alive(i) ? i : -1;
  }

  private enterBlank(t: number): void {
    this.curIdx = -1;
    this.lastPush = null;
    for (const el of this.els.values()) {
      el.muted = true;
      if (!el.paused) el.pause();
    }
    for (const dub of this.dubs.values()) if (!dub.el.paused) dub.el.pause();
    this.onBlank?.(t);
  }

  private activateIdx(i: number, srcT: number, wantPlay: boolean): void {
    this.curIdx = i;
    const key = this.segs[i]!.key;
    for (const [k, el] of this.els) {
      if (k === key) continue;
      el.muted = true;
      if (!el.paused) el.pause();
    }
    const el = this.els.get(key);
    if (!el) return;
    const rate = segmentSourceRate(this.segs[i]!, this.starts[i]!, this.ends[i]!);
    el.playbackRate = rate > 1e-9 ? rate : 1;
    (el as HTMLVideoElement & { preservesPitch?: boolean }).preservesPitch = true;
    const elementSeeks = wantPlay || !this.decoderFor(key);
    if (elementSeeks && Math.abs(el.currentTime - Math.max(0, srcT)) > 0.01) {
      try {
        el.currentTime = Math.max(0, srcT);
      } catch {
      }
    }
    this.setElGain(el, this.segGain(i));
    const dubbed = this.syncDub(key, el, this.segGain(i), wantPlay);
    el.muted = dubbed || !wantPlay;
    if (this.maskActive) {
      this.maskActive = null;
      this.updateBeep();
    }
    if (wantPlay && this.audioMasks.size) this.applyMask(key, el, Math.max(0, srcT), dubbed);
    if (wantPlay) {
      const p = el.play();
      if (p?.catch) p.catch(() => {});
    } else if (!el.paused) {
      el.pause();
    }
  }

  private finishBitmapPush(): void {
    this.bitmapInflight = false;
    if (!this.bitmapPending) return;
    this.bitmapPending = false;
    this.pushFrame(undefined, this.pendingSrcT ?? undefined);
    this.pendingSrcT = null;
  }

  private pendingSrcT: number | null = null;
  private lastPausedPushAt = 0;
  private settleTimer: ReturnType<typeof setTimeout> | null = null;

  private sourceDims(key: string, el: HTMLVideoElement | undefined): { w: number; h: number } | null {
    const decoder = this.decoderFor(key);
    if (decoder) return { w: decoder.width, h: decoder.height };
    if (el && el.videoWidth) return { w: el.videoWidth, h: el.videoHeight };
    return null;
  }

  private pushFrame(tOverride?: number, srcTOverride?: number, exact = false): void {
    if (this.settleTimer) { clearTimeout(this.settleTimer); this.settleTimer = null; }
    if (this.bitmapInflight) {
      this.bitmapPending = true;
      if (srcTOverride != null) this.pendingSrcT = srcTOverride;
      return;
    }
    const askedAt = performance.now();
    const scrubbing = !exact && !this.playing && askedAt - this.lastPausedPushAt < SCRUB_GAP_MS;
    if (!this.playing) this.lastPausedPushAt = askedAt;
    if (this.curIdx < 0) return;
    const requestGen = this.seekGen;
    const requestIdx = this.curIdx;
    const seg = this.segs[this.curIdx];
    if (!seg) return;
    const el = this.els.get(seg.key);
    const cursor = this.cursorFor(seg.key, this.mainSlot(this.curIdx));
    if (!cursor && (!el || el.readyState < 2 || !el.videoWidth)) return;
    const dims = this.sourceDims(seg.key, el);
    if (!dims) return;
    const srcT = srcTOverride ?? (el && !el.error ? el.currentTime : segmentSourceTimeAt(seg, this.tEdited, this.starts[this.curIdx]!, this.ends[this.curIdx]!));
    const mediaT = segmentTimelineTimeAt(seg, srcT, this.starts[this.curIdx]!, this.ends[this.curIdx]!);
    const t = this.pictureTime(tOverride ?? mediaT, mediaT);
    const w = this.transitionWinAt(t);
    const inWin = !!w && t >= w.start;
    const bake = inWin ? this.bakeProvider?.(w!.cut) : null;
    if (bake && inWin && bake.frames.length) {
      const idx = Math.max(0, Math.min(bake.frames.length - 1, Math.round((t - bake.start) * bake.fps)));
      const bkey = `bake@${w!.cut}`;
      if (this.lastPush && this.lastPush.key === bkey && this.lastPush.srcT === idx) return;
      this.bitmapInflight = true;
      createImageBitmap(bake.frames[idx]!).then(
        (bmp) => {
          if (requestGen !== this.seekGen || requestIdx !== this.curIdx) {
            bmp.close();
            this.finishBitmapPush();
            return;
          }
          this.lastPush = { key: bkey, srcT: idx };
          this.onFrame?.(
            bmp,
            {
              t,
              elKey: seg.elKey,
              srcT,
              baked: true,
              sourceWidth: dims.w,
              sourceHeight: dims.h,
            },
            null,
          );
          this.finishBitmapPush();
        },
        () => {
          this.finishBitmapPush();
        },
      );
      return;
    }
    const other = inWin && w ? this.transitionOtherAt(t, w) : null;
    const otherCursor = other ? this.cursorFor(other.seg.key, other.side) : null;
    if (!otherCursor && this.lastPush && this.lastPush.key === seg.key && Math.abs(this.lastPush.srcT - srcT) < 1 / 60) return;
    this.bitmapInflight = true;
    const grabMain: Promise<{ bmp: ImageBitmap; at: number; approximate?: boolean } | null> = cursor
      ? cursor.frameAt(srcT, scrubbing ? { near: true } : undefined).then(async (frame) => (frame ? { bmp: await createImageBitmap(frame.canvas), at: frame.timestamp, approximate: frame.approximate } : null))
      : this.displayBitmap(el!).then((bmp) => ({ bmp, at: srcT }));
    const grabOther: Promise<{ bmp: ImageBitmap; w: number; h: number } | null> = otherCursor && other
      ? otherCursor.frameAt(other.srcT).then(async (frame) => (frame ? { bmp: await createImageBitmap(frame.canvas), w: frame.width, h: frame.height } : null)).catch(() => null)
      : Promise.resolve(null);
    Promise.all([grabMain, grabOther]).then(
      ([main, second]) => {
        if (!main || requestGen !== this.seekGen || requestIdx !== this.curIdx) {
          main?.bmp.close();
          second?.bmp.close();
          this.finishBitmapPush();
          return;
        }
        this.lastPush = main.approximate ? null : { key: seg.key, srcT };
        if (main.approximate) {
          this.settleTimer = setTimeout(() => {
            this.settleTimer = null;
            if (!this.playing && requestGen === this.seekGen && requestIdx === this.curIdx) this.pushFrame(undefined, srcT, true);
          }, SETTLE_MS);
        }
        const shown = this.shotOfFrame(requestIdx, main.at);
        const color = this.colorOf(shown.elKey, shown.color, shown.key);
        const otherColor = other ? this.colorOf(other.seg.elKey, other.seg.color, other.seg.key) : undefined;
        if (portraitOf(color) || (second && portraitOf(otherColor))) {
          Promise.all([
            portraitFrame(main.bmp, color, portraitKey(shown.key, main.at)),
            second && other ? portraitFrame(second.bmp, otherColor, portraitKey(other.seg.key, other.srcT)) : Promise.resolve(null),
          ]).then(([bmp, otherBmp]) => {
            if (requestGen !== this.seekGen || requestIdx !== this.curIdx) {
              bmp.close();
              otherBmp?.close();
              this.finishBitmapPush();
              return;
            }
            this.showFrame(bmp, otherBmp, color, otherColor, { t, seg, srcT, dims, shown, other, second });
          }, () => this.finishBitmapPush());
          return;
        }
        this.showFrame(main.bmp, second?.bmp ?? null, color, otherColor, { t, seg, srcT, dims, shown, other, second });
      },
      () => {
        this.finishBitmapPush();
      },
    );
  }

  private showFrame(
    bmp: ImageBitmap, otherBmp: ImageBitmap | null, color: ShotFilter | undefined, otherColor: ShotFilter | undefined,
    at: { t: number; seg: EngineSeg; srcT: number; dims: { w: number; h: number }; shown: EngineSeg; other: { seg: EngineSeg } | null; second: { w: number; h: number } | null },
  ): void {
    const { t, seg, srcT, dims, shown, other, second } = at;
    const graded = gradeFrame(bmp, color, t - this.clipStart(shown));
    const gradedOther = otherBmp ? gradeFrame(otherBmp, otherColor, t - (other ? this.clipStart(other.seg) : 0)) : null;
    this.onFrame?.(
      graded,
      {
        t,
        elKey: seg.elKey,
        srcT,
        sourceWidth: dims.w,
        sourceHeight: dims.h,
        ...(second ? { sourceWidth2: second.w, sourceHeight2: second.h } : {}),
      },
      gradedOther,
    );
    this.finishBitmapPush();
  }

  private clipStart(seg: EngineSeg): number {
    return this.starts[this.segs.indexOf(seg)] ?? 0;
  }

  private shotOfFrame(i: number, at: number): EngineSeg {
    const seg = this.segs[i]!;
    const before = this.segs[i - 1];
    const after = this.segs[i + 1];
    if (before && at < seg.srcStart - FRAME_EDGE_SEC && isSourceSplit(before, seg, before.key === seg.key)) return before;
    if (after && at >= seg.srcEnd - FRAME_EDGE_SEC && isSourceSplit(seg, after, seg.key === after.key)) return after;
    return seg;
  }

  private async displayBitmap(el: HTMLVideoElement): Promise<ImageBitmap> {
    const width = el.videoWidth;
    const height = el.videoHeight;
    const mode = this.bitmapModes.get(el);
    if (mode?.width === width && mode.height === height && mode.normalize) {
      return this.normalizedBitmap(el, width, height);
    }
    const bitmap = await createImageBitmap(el);
    const normalize = bitmap.width !== width || bitmap.height !== height;
    this.bitmapModes.set(el, { width, height, normalize });
    if (!normalize) return bitmap;
    try {
      const normalized = await this.normalizedBitmap(el, width, height);
      bitmap.close();
      return normalized;
    } catch {
      return bitmap;
    }
  }

  private normalizedBitmap(el: HTMLVideoElement, width: number, height: number): Promise<ImageBitmap> {
    let canvas = this.bitmapStages.get(el);
    if (!canvas) {
      canvas = document.createElement('canvas');
      this.bitmapStages.set(el, canvas);
    }
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return Promise.reject(new Error('2D canvas is unavailable.'));
    context.clearRect(0, 0, width, height);
    context.drawImage(el, 0, 0, width, height);
    return createImageBitmap(canvas);
  }

  seek(t: number): void {
    if (this.playing && this.audioClock) {
      this.play(t);
      return;
    }
    const gen = ++this.seekGen;
    this.pictureFloor = -1;
    this.tEdited = Math.max(0, Math.min(this.total, t));
    this.tSmooth = this.tEdited;
    this.layerLastPush.clear();
    const i = this.playableAt(this.tEdited);
    if (i < 0) {
      this.enterBlank(this.tEdited);
      this.syncAudioClips(this.tEdited, this.playing, true);
      this.pushLayers(this.tEdited);
      return;
    }
    const seg = this.segs[i]!;
    const srcT = segmentSourceTimeAt(seg, this.tEdited, this.starts[i]!, this.ends[i]!);
    this.activateIdx(i, srcT, this.playing);
    this.syncAudioClips(this.tEdited, this.playing, true);
    this.pushLayers(this.tEdited);
    const el = this.els.get(seg.key);
    this.trace(seg.key, `seek t=${this.tEdited.toFixed(2)} src=${srcT.toFixed(3)} rs=${el?.readyState ?? '-'} seeking=${el?.seeking ?? '-'}`);
    const push = (srcTKnown?: number) => {
      if (gen !== this.seekGen) return;
      this.lastPush = null;
      this.pushFrame(undefined, srcTKnown);
    };
    if (this.decoderFor(seg.key)) {
      push(srcT);
      return;
    }
    if (!el) return;
    if (el.readyState >= 2 && Math.abs(el.currentTime - srcT) < 0.01) push();
    else {
      el.addEventListener('seeked', () => push(), { once: true });
      el.addEventListener('loadeddata', () => push(), { once: true });
    }
  }

  play(t: number): void {
    this.tEdited = Math.max(0, Math.min(this.total, t));
    this.playing = true;
    if (this.playOnAudioClock()) return;
    this.stopAudioClock();
    const i = this.playableAt(this.tEdited);
    if (i >= 0) this.trace(this.segs[i]!.key, `play t=${this.tEdited.toFixed(2)}`);
    if (i < 0) {
      this.enterBlank(this.tEdited);
    } else {
      const seg = this.segs[i]!;
      const srcT = segmentSourceTimeAt(seg, this.tEdited, this.starts[i]!, this.ends[i]!);
      this.activateIdx(i, srcT, true);
    }
    this.syncAudioClips(this.tEdited, true, true);
    if (this.raf) cancelAnimationFrame(this.raf);
    let lastCt = -1;
    let lastCtAt = performance.now();
    let lastLoopAt = performance.now();
    this.tSmooth = this.tEdited;
    const handoff = (idx: number, sg: EngineSeg, el: HTMLVideoElement | null): boolean => {
      const boundary = this.ends[idx]!;
      this.tEdited = Math.min(this.total, boundary);
      const nx = this.playableAt(this.tEdited + 1e-6);
      if (nx >= 0) {
        const nxSeg = this.segs[nx]!;
        if (el && nxSeg.key === sg.key && Math.abs(nxSeg.srcStart - sg.srcEnd) < 0.05 && !el.ended && !el.paused) {
          this.curIdx = nx;
          const nextRate = segmentSourceRate(nxSeg, this.starts[nx]!, this.ends[nx]!);
          el.playbackRate = nextRate > 1e-9 ? nextRate : 1;
          this.setElGain(el, this.segGain(nx));
        } else {
          this.activateIdx(nx, nxSeg.srcStart, true);
        }
        return true;
      }
      if (this.tEdited < this.total - EPS) {
        this.enterBlank(this.tEdited);
        this.tSmooth = Math.max(this.tSmooth, this.tEdited);
        return true;
      }
      this.pause();
      this.tEdited = this.total;
      this.onTick?.(this.total);
      this.onEnded?.();
      return false;
    };
    const loop = () => {
      if (!this.playing) return;
      const idx = this.curIdx;
      const sg = idx >= 0 ? this.segs[idx] : null;
      const el = sg ? this.els.get(sg.key) : null;
      const nowLoop = performance.now();
      const dtWall = Math.min(0.1, (nowLoop - lastLoopAt) / 1000);
      lastLoopAt = nowLoop;
      if (sg && el && !el.error) {
        const ct = el.currentTime;
        this.tEdited = segmentTimelineTimeAt(sg, Math.min(ct, sg.srcEnd), this.starts[idx]!, this.ends[idx]!);
        let ts;
        if (this.tSmooth < 0) ts = this.tEdited;
        else {
          const wB = this.transitionWinAt(this.tSmooth);
          const freewheel = !!wB && this.tSmooth >= wB.start && !!this.bakeProvider?.(wB.cut);
          const lead = this.tSmooth - this.tEdited;
          let rate = 1;
          if (!freewheel && lead > 0.04) rate = Math.max(0.3, 1 - lead * 2.5);
          if (freewheel && lead > 0.6) rate = 0.5;
          ts = this.tSmooth + dtWall * rate;
          if (ts - this.tEdited < -0.25) ts = this.tEdited;
          if (ts < this.tSmooth) ts = this.tSmooth;
        }
        this.tSmooth = ts;
        this.onTick?.(ts);
        this.syncAudioClips(ts, true);
        if (this.segs[idx]?.fadeAt && !el.muted) this.setElGain(el, this.segGain(idx, ts));
        const dubbedNow = this.dubs.size > 0 && this.syncDub(sg.key, el, this.segGain(this.curIdx), true);
        if (dubbedNow) el.muted = true;
        if (this.audioMasks.size || this.maskActive) this.applyMask(sg.key, el, ct, dubbedNow);
        this.pushFrame(ts);
        this.pushLayers(ts);
        this.prewarmNext(idx, ts);
        const durCap = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : Infinity;
        const segEnd = Math.min(sg.srcEnd, durCap);
        const now = performance.now();
        if (Math.abs(ct - lastCt) > 0.005) {
          lastCt = ct;
          lastCtAt = now;
        }
        const stalledAtTail = now - lastCtAt > 700 && ct >= segEnd - 0.6 && !el.seeking;
        if ((ct >= segEnd - EPS || el.ended || stalledAtTail) && !handoff(idx, sg, el)) return;
      } else if (sg && this.decoderFor(sg.key)) {
        this.tEdited = Math.min(this.total, this.tEdited + dtWall);
        this.tSmooth = this.tEdited;
        this.onTick?.(this.tEdited);
        this.syncAudioClips(this.tEdited, true);
        if (this.tEdited >= this.ends[idx]! - 1e-6) {
          if (!handoff(idx, sg, null)) return;
        } else {
          this.pushFrame(this.tEdited, segmentSourceTimeAt(sg, this.tEdited, this.starts[idx]!, this.ends[idx]!));
        }
        this.pushLayers(this.tEdited);
      } else {
        this.tEdited = Math.min(this.total, this.tEdited + dtWall);
        this.tSmooth = this.tEdited;
        const nextVideo = this.playableAt(this.tEdited);
        if (nextVideo >= 0) {
          const nextSeg = this.segs[nextVideo]!;
          this.activateIdx(
            nextVideo,
            segmentSourceTimeAt(nextSeg, this.tEdited, this.starts[nextVideo]!, this.ends[nextVideo]!),
            true,
          );
        }
        this.onTick?.(this.tEdited);
        this.syncAudioClips(this.tEdited, true);
        this.pushLayers(this.tEdited);
        if (this.tEdited >= this.total - 1e-6) {
          this.pause();
          this.tEdited = this.total;
          this.onTick?.(this.total);
          this.onEnded?.();
          return;
        }
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
  }

  private playOnAudioClock(): boolean {
    if (!this.canUseAudioClock()) return false;
    const nar = this.ensureNarration();
    const ctx = this.actx;
    if (!nar || !ctx) return false;
    if (ctx.state === 'suspended') void ctx.resume();
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    const gen = ++this.clockGen;
    this.audioClock = true;
    this.maskActive = null;
    for (const el of this.els.values()) {
      el.muted = true;
      if (!el.paused) el.pause();
    }
    for (const dub of this.dubs.values()) if (!dub.el.paused) dub.el.pause();
    const t0 = this.tEdited;
    this.tSmooth = t0;
    this.pictureFloor = -1;
    this.prewarmed = '';
    this.trace(this.segs[Math.max(0, this.segIndexAt(t0))]?.key ?? 'main', `play (audio clock) t=${t0.toFixed(2)}`);
    this.showAt(t0, true);
    this.syncAudioClips(t0, true, true);
    void nar.player.start(t0).catch((error: unknown) => {
      this.narrationFailed(gen, error);
      return false;
    }).then(async (started) => {
      if (!started || gen !== this.clockGen) return;
      const deadline = performance.now() + 600;
      while (ctx.state !== 'running' && performance.now() < deadline) await new Promise((r) => setTimeout(r, 30));
      if (ctx.state === 'running' || gen !== this.clockGen || !this.playing) return;
      console.warn('[studio] the audio context did not start; preview sound falls back to the media elements');
      this.audioClockRefused = true;
      this.stopAudioClock();
      this.play(this.tEdited);
    });
    const loop = () => {
      if (!this.playing || gen !== this.clockGen) return;
      const heard = nar.player.now();
      const t = heard ?? this.tEdited;
      this.tEdited = t;
      this.tSmooth = t;
      this.onTick?.(t);
      this.syncAudioClips(t, true);
      this.updateBeep();
      this.showAt(t, false);
      this.pushLayers(t);
      if (t >= this.total - 1e-6) {
        this.pause();
        this.tEdited = this.total;
        this.onTick?.(this.total);
        this.onEnded?.();
        return;
      }
      this.raf = requestAnimationFrame(loop);
    };
    this.raf = requestAnimationFrame(loop);
    return true;
  }

  private showAt(t: number, force: boolean): void {
    const i = this.playableAt(t);
    if (i < 0) {
      if (this.curIdx >= 0 || force) this.enterBlank(t);
      return;
    }
    if (i !== this.curIdx || force) {
      this.curIdx = i;
      this.lastPush = null;
    }
    const seg = this.segs[i]!;
    this.pushFrame(t, segmentSourceTimeAt(seg, t, this.starts[i]!, this.ends[i]!));
    this.prewarmNext(i, t);
  }

  private narrationFailed(gen: number, error: unknown): void {
    if (gen !== this.clockGen || !this.audioClock || !this.playing) return;
    if (error instanceof Error && error.name === 'InputDisposedError') return;
    console.warn('[studio] preview sound could not be read; it falls back to the media elements', error);
    this.audioClockRefused = true;
    this.stopAudioClock();
    this.play(this.tEdited);
  }

  private stopAudioClock(): void {
    if (!this.audioClock) return;
    this.audioClock = false;
    this.clockGen += 1;
    this.narration?.player.stop();
  }

  pause(): void {
    this.playing = false;
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
    this.stopAudioClock();
    this.maskActive = null;
    this.clipBeep = false;
    this.setBeep(false);
    for (const el of this.els.values()) {
      el.muted = true;
      if (!el.paused) el.pause();
    }
    for (const c of this.audioClips.values()) if (!c.el.paused) c.el.pause();
    for (const d of this.dubs.values()) if (!d.el.paused) d.el.pause();
  }

  refresh(): void {
    if (this.playing) return;
    this.seek(this.tEdited);
  }

  private colorOverrides = new Map<string, ShotFilter | null>();

  private fullRangeKeys = new Set<string>();

  private colorOf(elKey: string, color: ShotFilter | undefined, key: string): ShotFilter | undefined {
    const chosen = this.colorOverrides.has(elKey) ? this.colorOverrides.get(elKey) ?? undefined : color;
    return colorForRange(chosen, this.fullRangeKeys.has(key));
  }

  private learnRange(key: string, source: File | string): void {
    this.fullRangeKeys.delete(key);
    if (typeof source === 'string') return;
    void sourceFullRange(source).then((full) => {
      if (!full || this.srcIds.get(key) !== source) return;
      this.fullRangeKeys.add(key);
      this.regrade();
    });
  }

  previewColor(elKey: string, color: ShotFilter | null | undefined): void {
    if (color === undefined) this.colorOverrides.delete(elKey);
    else this.colorOverrides.set(elKey, color);
    this.regrade();
  }

  regrade(): void {
    this.lastPush = null;
    this.layerLastPush.clear();
    this.refresh();
  }

  dispose(): void {
    if (this.settleTimer) { clearTimeout(this.settleTimer); this.settleTimer = null; }
    this.pause();
    this.releaseBeep();
    for (const c of this.audioClips.values()) {
      c.gain?.disconnect();
      releaseMediaElement(c.el);
    }
    this.audioClips.clear();
    this.narration?.player.stop();
    this.narration?.renderer.dispose();
    this.narration = null;
    for (const entry of this.narrationTracks.values()) { void entry.input?.dispose(); entry.close?.(); }
    this.narrationTracks.clear();
    for (const entry of this.dubTracks.values()) void entry.input?.dispose();
    this.dubTracks.clear();
    this.routed.clear(); this.bus = null;
    void this.actx?.close().catch(() => {});
    this.actx = null;
    for (const d of this.dubs.values()) releaseMediaElement(d.el);
    this.dubs.clear();
    for (const el of this.els.values()) releaseMediaElement(el);
    for (const cursor of this.cursors.values()) cursor.close();
    this.cursors.clear();
    for (const entry of this.decoders.values()) entry.decoder?.close();
    this.decoders.clear();
    for (const u of this.urls.values()) URL.revokeObjectURL(u);
    this.els.clear();
    this.urls.clear();
    this.srcIds.clear();
    this.layers = [];
    this.layerVisible.clear();
    this.layerLastPush.clear();
    this.layerPending.clear();
    this.layerInflight.clear();
    this.host?.remove();
    this.host = null;
  }
}
