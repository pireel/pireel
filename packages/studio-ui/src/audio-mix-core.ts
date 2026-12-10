import { type AudioClip, audioClipDefaults, audioClipGainAt, audioClipSrcTimeAt, audioClipWindow } from '@pireel/studio-engine/composition';
import { type MaskedAudioRange, maskedAudioAt } from '@pireel/studio-engine/word-masks';
import {
  segmentSourceRate,
  segmentSourceTimeAt,
  segmentTimelineEnd,
  segmentTimelineStart,
} from './video-segment-time';
import { type TimeStretch, needsStretch, stretchedFrames } from './time-stretch-core';

export const MIX_RATE = 48000;
export const MIX_CH = 2;
const CHUNK_SEC = 1;
const ENV_RATE = 100;
const READ_BLOCK_FRAMES = 4096;
const READER_JUMP_GAP_SEC = 10;
const STRETCH_WINDOW_SEC = 15;
const STRETCH_OVERLAP_SEC = 0.5;
const STRETCH_PREFETCH = 4;
const UNIT_GAIN = () => 1;

const SOFT_KNEE = 0.8;
export function softClip(v: number): number {
  const a = v < 0 ? -v : v;
  if (a <= SOFT_KNEE) return v;
  const shaped = SOFT_KNEE + (1 - SOFT_KNEE) * (1 - Math.exp(-(a - SOFT_KNEE) / (1 - SOFT_KNEE)));
  return v < 0 ? -shaped : shaped;
}

export class MasterLimiter {
  private readonly lookahead: number;
  private readonly releaseCoef: number;
  private readonly delayed: Float32Array;
  private readonly boxcar: Float32Array;
  private boxSum: number;
  private readonly minIndex: number[] = [];
  private readonly minValue: number[] = [];
  private minHead = 0;
  private held = 1;
  private index = 0;
  constructor(private gain: number, private readonly ceiling = 10 ** (-1.5 / 20), lookaheadSec = .005, releaseSec = .12, rate = MIX_RATE) {
    this.lookahead = Math.max(1, Math.round(lookaheadSec * rate));
    this.releaseCoef = 1 - Math.exp(-1 / (releaseSec * rate));
    this.delayed = new Float32Array(this.lookahead * MIX_CH);
    this.boxcar = new Float32Array(this.lookahead).fill(1); this.boxSum = this.lookahead;
  }

  setGain(gain: number): void {
    this.gain = gain;
  }

  process(input: Float32Array): Float32Array {
    const frames = input.length / MIX_CH; const L = this.lookahead;
    const out = new Float32Array(Math.max(0, Math.min(frames, this.index + frames - (L - 1))) * MIX_CH); let written = 0;
    for (let k = 0; k < frames; k++) {
      const i = this.index++; const l = input[k * MIX_CH]! * this.gain; const r = input[k * MIX_CH + 1]! * this.gain;
      const peak = Math.max(Math.abs(l), Math.abs(r)); const required = peak > this.ceiling ? this.ceiling / peak : 1;
      while (this.minValue.length > this.minHead && this.minValue[this.minValue.length - 1]! >= required) { this.minValue.pop(); this.minIndex.pop(); }
      this.minValue.push(required); this.minIndex.push(i);
      this.delayed[(i % L) * MIX_CH] = l; this.delayed[(i % L) * MIX_CH + 1] = r;
      const j = i - (L - 1); if (j < 0) continue;
      while (this.minIndex[this.minHead]! < j) this.minHead++;
      if (this.minHead > 4096) { this.minIndex.splice(0, this.minHead); this.minValue.splice(0, this.minHead); this.minHead = 0; }
      const windowMin = this.minValue[this.minHead]!; const b = j % L;
      this.boxSum += windowMin - this.boxcar[b]!; this.boxcar[b] = windowMin;
      const target = this.boxSum / L;
      this.held = target <= this.held ? target : this.held + (target - this.held) * this.releaseCoef;
      const slot = (j % L) * MIX_CH;
      out[written++] = Math.max(-this.ceiling, Math.min(this.ceiling, this.delayed[slot]! * this.held));
      out[written++] = Math.max(-this.ceiling, Math.min(this.ceiling, this.delayed[slot + 1]! * this.held));
    }
    return out.subarray(0, written);
  }

  flush(): Float32Array {
    if (this.index === 0) return new Float32Array(0);
    return this.process(new Float32Array((this.lookahead - 1) * MIX_CH));
  }
}

export interface MixSeg {
  srcStart: number;
  srcEnd: number;
  key: string;
  timelineStart?: number;
  timelineEnd?: number;
  gain: number;
  fadeAt?: (tLocal: number) => number;
}

export interface PcmPiece {
  data: Float32Array;
  timestamp: number;
  sampleRate: number;
  numberOfChannels: number;
  numberOfFrames: number;
}

export type PcmSource = (from: number, to: number) => AsyncIterator<PcmPiece>;

export function stretchedPcm(
  sound: { sampleRate: number; channels: number; read(time: number, seconds: number): Promise<{ data: Float32Array; time: number; frames: number } | null> },
  stretchSec = 1,
): PcmSource {
  return (from, to) => (async function* (): AsyncGenerator<PcmPiece> {
    let at = from;
    while (at < to) {
      const piece = await sound.read(at, Math.min(stretchSec, Math.max(0.05, to - at)));
      if (!piece || !piece.frames) return;
      yield { data: piece.data, timestamp: piece.time, sampleRate: sound.sampleRate, numberOfChannels: sound.channels, numberOfFrames: piece.frames };
      at = piece.time + piece.frames / sound.sampleRate;
    }
  })();
}

interface HeldPiece {
  data: Float32Array;
  start: number;
  frames: number;
  ch: number;
}

export class PcmStream {
  private it: AsyncIterator<PcmPiece>;
  private held: HeldPiece[] = [];
  private rate = 0;
  private done = false;
  private readonly blockGains = new Float32Array(READ_BLOCK_FRAMES);

  constructor(source: PcmSource, from: number, to: number) {
    this.it = source(from, to);
  }

  close(): void {
    if (this.done) return;
    this.done = true;
    this.held = [];
    void this.it.return?.();
  }

  private async next(): Promise<boolean> {
    if (this.done) return false;
    const { value, done } = await this.it.next();
    if (done || !value) {
      this.done = true;
      return false;
    }
    if (!this.rate) this.rate = value.sampleRate;
    this.held.push({ data: value.data, start: Math.round(value.timestamp * value.sampleRate), frames: value.numberOfFrames, ch: value.numberOfChannels });
    return true;
  }

  private dropBefore(keep: number): void {
    let drop = 0;
    const limit = this.held.length - 1;
    while (drop < limit && this.held[drop]!.start + this.held[drop]!.frames <= keep) drop++;
    if (drop > 0) this.held.splice(0, drop);
  }

  private async holdTo(index: number, keep: number): Promise<void> {
    for (;;) {
      const last = this.held[this.held.length - 1];
      if (last && last.start + last.frames > index) break;
      if (!(await this.next())) break;
    }
    this.dropBefore(keep);
  }

  private findPieceIndex(index: number, hint: number): number {
    const held = this.held;
    const len = held.length;
    for (let i = hint; i < len; i++) {
      const p = held[i]!;
      const off = index - p.start;
      if (off >= 0 && off < p.frames) return i;
    }
    for (let i = 0; i < Math.min(hint, len); i++) {
      const p = held[i]!;
      const off = index - p.start;
      if (off >= 0 && off < p.frames) return i;
    }
    return -1;
  }

  async read(
    srcT0: number,
    frames: number,
    out: Float32Array,
    outOffset: number,
    gainAt: (k: number) => number,
    sourceRate = 1,
  ): Promise<void> {
    if (frames <= 0) return;
    if (!this.rate && !(await this.next())) return;
    const rate = this.rate;
    const gains = this.blockGains;
    const exactUnitRate = rate === MIX_RATE && sourceRate === 1;
    const rawBasePos = srcT0 * rate;
    const alignedBase = exactUnitRate && Math.abs(rawBasePos - Math.round(rawBasePos)) < 1e-6 ? Math.round(rawBasePos) : -1;

    for (let kStart = 0; kStart < frames; kStart += READ_BLOCK_FRAMES) {
      const blockLen = Math.min(READ_BLOCK_FRAMES, frames - kStart);
      let firstActive = -1;
      let lastActive = -1;
      let allOne = true;
      for (let j = 0; j < blockLen; j++) {
        const g = gainAt(kStart + j);
        gains[j] = g;
        if (g > 0) {
          if (firstActive < 0) firstActive = j;
          lastActive = j;
          if (g !== 1) allOne = false;
        } else {
          allOne = false;
        }
      }
      if (firstActive < 0) continue;

      const posA = (srcT0 + (kStart + firstActive) / MIX_RATE * sourceRate) * rate;
      const posB = (srcT0 + (kStart + lastActive) / MIX_RATE * sourceRate) * rate;
      const keepIdx = Math.floor(Math.min(posA, posB));
      const needIdx = alignedBase >= 0 ? alignedBase + kStart + lastActive : Math.floor(Math.max(posA, posB)) + 1;

      const lastHeld = this.held[this.held.length - 1];
      if (!this.done && (!lastHeld || lastHeld.start + lastHeld.frames <= needIdx)) {
        await this.holdTo(needIdx, keepIdx);
      } else {
        this.dropBefore(keepIdx);
      }

      const held = this.held;
      if (!held.length) continue;

      if (alignedBase >= 0) {
        let pIdx = 0;
        let j = firstActive;
        while (j <= lastActive) {
          const idx = alignedBase + kStart + j;
          let piece = held[pIdx];
          if (!piece || idx < piece.start || idx >= piece.start + piece.frames) {
            pIdx = this.findPieceIndex(idx, 0);
            if (pIdx < 0) { j++; continue; }
            piece = held[pIdx]!;
          }
          const off = idx - piece.start;
          const run = Math.min(lastActive - j + 1, piece.frames - off);
          const data = piece.data;
          const ch = piece.ch;
          let o = (outOffset + kStart + j) * MIX_CH;
          if (ch === 2) {
            let s = off * 2;
            if (allOne) {
              for (let r = 0; r < run; r++) {
                out[o]! += data[s]!;
                out[o + 1]! += data[s + 1]!;
                o += 2;
                s += 2;
              }
            } else {
              for (let r = 0; r < run; r++) {
                const g = gains[j + r]!;
                if (g > 0) {
                  out[o]! += data[s]! * g;
                  out[o + 1]! += data[s + 1]! * g;
                }
                o += 2;
                s += 2;
              }
            }
          } else if (ch === 1) {
            let s = off;
            if (allOne) {
              for (let r = 0; r < run; r++) {
                const v = data[s++]!;
                out[o]! += v;
                out[o + 1]! += v;
                o += 2;
              }
            } else {
              for (let r = 0; r < run; r++) {
                const g = gains[j + r]!;
                if (g > 0) {
                  const v = data[s]! * g;
                  out[o]! += v;
                  out[o + 1]! += v;
                }
                o += 2;
                s++;
              }
            }
          } else {
            let s = off * ch;
            for (let r = 0; r < run; r++) {
              const g = gains[j + r]!;
              if (g > 0) {
                out[o]! += data[s]! * g;
                out[o + 1]! += data[s + 1]! * g;
              }
              o += 2;
              s += ch;
            }
          }
          j += run;
        }
        continue;
      }

      let pIdx = 0;
      for (let j = firstActive; j <= lastActive; j++) {
        const g = gains[j]!;
        if (g <= 0) continue;
        const k = kStart + j;
        const position = (srcT0 + k / MIX_RATE * sourceRate) * rate;
        const i0 = Math.floor(position);
        let pa = held[pIdx];
        if (!pa || i0 < pa.start || i0 >= pa.start + pa.frames) {
          pIdx = this.findPieceIndex(i0, 0);
          if (pIdx < 0) continue;
          pa = held[pIdx]!;
        }
        const offA = i0 - pa.start;
        const chA = pa.ch;
        const dA = pa.data;
        const baseA = offA * chA;
        const v0L = dA[baseA]!;
        const v0R = chA === 1 ? v0L : dA[baseA + 1]!;
        const frac = position - i0;
        const o = (outOffset + k) * MIX_CH;
        if (offA + 1 < pa.frames) {
          const baseB = baseA + chA;
          const v1L = dA[baseB]!;
          const v1R = chA === 1 ? v1L : dA[baseB + 1]!;
          out[o]! += (v0L + (v1L - v0L) * frac) * g;
          out[o + 1]! += (v0R + (v1R - v0R) * frac) * g;
        } else {
          const bIdx = this.findPieceIndex(i0 + 1, pIdx);
          if (bIdx < 0) {
            out[o]! += v0L * g;
            out[o + 1]! += v0R * g;
          } else {
            const pb = held[bIdx]!;
            const chB = pb.ch;
            const dB = pb.data;
            const baseB = (i0 + 1 - pb.start) * chB;
            const v1L = dB[baseB]!;
            const v1R = chB === 1 ? v1L : dB[baseB + 1]!;
            out[o]! += (v0L + (v1L - v0L) * frac) * g;
            out[o + 1]! += (v0R + (v1R - v0R) * frac) * g;
          }
        }
      }
    }
  }
}

export interface ScopedEnvelope {
  startIdx: number;
  endIdx: number;
  values: Float32Array;
}

export function buildScopedEnvelope(
  clip: AudioClip,
  masks: readonly MaskedAudioRange[] | undefined,
  totalSec: number,
): ScopedEnvelope {
  const maxIdx = Math.ceil(totalSec * ENV_RATE) + 1;
  if (clip.muted || totalSec <= 0) return { startIdx: 0, endIdx: -1, values: new Float32Array(0) };
  const w = audioClipWindow(clip, totalSec);
  const tStart = Math.max(0, w.start);
  const tEnd = Math.min(totalSec, w.end);
  if (tEnd <= tStart) return { startIdx: 0, endIdx: -1, values: new Float32Array(0) };
  const startIdx = Math.max(0, Math.floor(tStart * ENV_RATE) - 1);
  const endIdx = Math.min(maxIdx, Math.ceil(tEnd * ENV_RATE) + 1);
  const values = new Float32Array(endIdx - startIdx + 1);
  for (let i = 0; i < values.length; i++) {
    const t = (startIdx + i) / ENV_RATE;
    let g = audioClipGainAt(clip, t, totalSec);
    if (g > 0 && masks?.length) {
      const srcT = audioClipSrcTimeAt(clip, t);
      if (srcT != null && maskedAudioAt(masks, srcT)) g = 0;
    }
    values[i] = g;
  }
  return { startIdx, endIdx, values };
}

export function sampleScopedEnvelope(env: ScopedEnvelope, t: number): number {
  const len = env.values.length;
  if (len < 2) return 0;
  const ei = t * ENV_RATE;
  if (ei < env.startIdx || ei > env.endIdx) return 0;
  const rel = ei - env.startIdx;
  const i0 = Math.min(len - 2, Math.floor(rel));
  return env.values[i0]! + (env.values[i0 + 1]! - env.values[i0]!) * (rel - i0);
}

export interface MixAudioClip {
  clip: AudioClip;
  buffer: MixPcmBuffer;
  masks?: readonly MaskedAudioRange[];
}

export interface MixPcmBuffer {
  sampleRate: number;
  length: number;
  numberOfChannels: number;
  getChannelData(ch: number): Float32Array;
}

function planarBuffer(channels: Float32Array[], sampleRate: number): MixPcmBuffer {
  return {
    sampleRate,
    length: channels[0]?.length ?? 0,
    numberOfChannels: channels.length,
    getChannelData: (ch) => channels[Math.min(ch, channels.length - 1)] ?? new Float32Array(0),
  };
}

async function prestretchClip(entry: MixAudioClip, stretch: TimeStretch): Promise<MixAudioClip> {
  const d = audioClipDefaults(entry.clip);
  if (!needsStretch(d.speed)) return entry;
  const { buffer } = entry;
  const rate = buffer.sampleRate;
  const i0 = Math.max(0, Math.min(buffer.length, Math.round(d.inSec * rate)));
  const i1 = Math.max(i0, Math.min(buffer.length, Math.round(d.outSec * rate)));
  const channels = Array.from({ length: Math.max(1, Math.min(2, buffer.numberOfChannels)) }, (_, c) =>
    buffer.getChannelData(c).subarray(i0, i1),
  );
  const out = await stretch({ channels, sampleRate: rate, rate: d.speed });
  const outFrames = out[0]?.length ?? 0;
  return {
    clip: { ...entry.clip, speed: 1, inSec: 0, outSec: outFrames / rate },
    buffer: planarBuffer(out, rate),
  };
}

interface QueuedStretchTile {
  outStart: number;
  nextOutStart: number;
  isLast: boolean;
  promise: Promise<Float32Array[]>;
}

class StretchedSegReader {
  private readonly totalSrcFrames: number;
  private readonly totalOutFrames: number;
  private readonly tileFrames: number;
  private readonly overlapFrames: number;
  private stream: PcmStream | null = null;
  private scratch: Float32Array | null = null;
  private prevInTail: [Float32Array, Float32Array] | null = null;
  private prevOutTail: Float32Array[] | null = null;
  private current: Float32Array[] | null = null;
  private currentStart = 0;
  private usableEnd = 0;
  private nextSrcStart = 0;
  private readSrcEnd = 0;
  private inputDone = false;
  private finished = false;
  private readonly queue: QueuedStretchTile[] = [];

  constructor(
    private readonly source: PcmSource,
    private readonly srcStart: number,
    private readonly srcEnd: number,
    private readonly rate: number,
    private readonly stretch: TimeStretch,
    private readonly openPcm: (source: PcmSource, from: number, to: number) => PcmStream,
    private readonly closePcm: (reader: PcmStream) => void,
  ) {
    this.totalSrcFrames = Math.max(0, Math.round((srcEnd - srcStart) * MIX_RATE));
    this.totalOutFrames = stretchedFrames(this.totalSrcFrames, rate);
    const overlap = Math.round(STRETCH_OVERLAP_SEC * MIX_RATE);
    const tile = Math.max(overlap * 4, Math.round(STRETCH_WINDOW_SEC * Math.min(1, rate) * MIX_RATE));
    this.overlapFrames = Math.min(overlap, Math.floor(tile / 4));
    this.tileFrames = tile;
    if (this.totalSrcFrames <= 0 || this.totalOutFrames <= 0) {
      this.inputDone = true;
      this.finished = true;
    }
  }

  close(): void {
    this.inputDone = true;
    this.finished = true;
    for (const item of this.queue) item.promise.catch(() => undefined);
    this.queue.length = 0;
    if (this.stream) {
      this.closePcm(this.stream);
      this.stream = null;
    }
    this.scratch = null;
    this.prevInTail = null;
    this.prevOutTail = null;
    this.current = null;
  }

  private async fillQueue(): Promise<void> {
    while (!this.inputDone && this.queue.length < STRETCH_PREFETCH) {
      if (this.nextSrcStart >= this.totalSrcFrames) {
        this.inputDone = true;
        break;
      }
      if (!this.stream) {
        this.stream = this.openPcm(this.source, Math.max(0, this.srcStart - 0.1), this.srcEnd + 0.1);
      }
      const singleTile = this.nextSrcStart === 0 && this.totalSrcFrames <= this.tileFrames + this.overlapFrames;
      const tileEnd = singleTile ? this.totalSrcFrames : Math.min(this.totalSrcFrames, this.nextSrcStart + this.tileFrames);
      const len = tileEnd - this.nextSrcStart;
      const isLast = tileEnd >= this.totalSrcFrames;

      const inL = new Float32Array(len);
      const inR = new Float32Array(len);
      let filled = 0;
      if (this.prevInTail) {
        inL.set(this.prevInTail[0], 0);
        inR.set(this.prevInTail[1], 0);
        filled = this.prevInTail[0].length;
        this.prevInTail = null;
      }

      const toRead = tileEnd - this.readSrcEnd;
      if (toRead > 0) {
        const blockCap = Math.min(MIX_RATE, toRead);
        if (!this.scratch || this.scratch.length < blockCap * MIX_CH) {
          this.scratch = new Float32Array(blockCap * MIX_CH);
        }
        const scratch = this.scratch;
        let done = 0;
        while (done < toRead) {
          const take = Math.min(blockCap, toRead - done);
          scratch.fill(0, 0, take * MIX_CH);
          await this.stream.read(this.srcStart + (this.readSrcEnd + done) / MIX_RATE, take, scratch, 0, UNIT_GAIN, 1);
          const dst = filled + done;
          for (let k = 0; k < take; k++) {
            inL[dst + k] = scratch[k * MIX_CH]!;
            inR[dst + k] = scratch[k * MIX_CH + 1]!;
          }
          done += take;
        }
        this.readSrcEnd = tileEnd;
      }

      if (!isLast && this.overlapFrames > 0) {
        const keep = Math.min(this.overlapFrames, len);
        this.prevInTail = [inL.slice(len - keep), inR.slice(len - keep)];
      }

      const outStart = Math.round(this.nextSrcStart / this.rate);
      const nextSrc = isLast ? this.totalSrcFrames : tileEnd - this.overlapFrames;
      const nextOutStart = isLast ? this.totalOutFrames : Math.round(nextSrc / this.rate);
      this.nextSrcStart = nextSrc;

      if (isLast) {
        this.inputDone = true;
        if (this.stream) {
          this.closePcm(this.stream);
          this.stream = null;
        }
        this.scratch = null;
      }

      const promise = this.stretch({ channels: [inL, inR], sampleRate: MIX_RATE, rate: this.rate });
      promise.catch(() => undefined);
      this.queue.push({ outStart, nextOutStart, isLast, promise });
    }
  }

  private async loadNextTile(): Promise<void> {
    if (this.finished) return;
    await this.fillQueue();
    const item = this.queue.shift();
    if (!item) {
      this.finished = true;
      this.current = null;
      return;
    }
    this.current = null;
    const piece = await item.promise;
    const pieceLen = piece[0]?.length ?? 0;

    if (this.prevOutTail && pieceLen > 0) {
      const fadeLen = Math.min(this.prevOutTail[0]?.length ?? 0, pieceLen);
      for (let c = 0; c < piece.length; c++) {
        const dst = piece[c]!;
        const prev = this.prevOutTail[Math.min(c, this.prevOutTail.length - 1)]!;
        for (let k = 0; k < fadeLen; k++) {
          const w = (k + 1) / (fadeLen + 1);
          dst[k] = prev[k]! * (1 - w) + dst[k]! * w;
        }
      }
      this.prevOutTail = null;
    }

    this.current = piece;
    this.currentStart = item.outStart;
    if (item.isLast) {
      this.usableEnd = Math.min(this.totalOutFrames, item.outStart + pieceLen);
      this.finished = true;
    } else {
      const tailOffset = Math.max(0, item.nextOutStart - item.outStart);
      if (tailOffset < pieceLen) {
        this.prevOutTail = piece.map((ch) => ch.slice(tailOffset));
        this.usableEnd = Math.min(this.totalOutFrames, item.nextOutStart);
      } else {
        this.prevOutTail = null;
        this.usableEnd = Math.min(this.totalOutFrames, item.outStart + pieceLen);
      }
      await this.fillQueue();
    }
  }

  async mixInto(
    base: number,
    frames: number,
    out: Float32Array,
    outOffset: number,
    baseGain: number,
    fadeAt: ((tLocal: number) => number) | undefined,
    localAt: number,
  ): Promise<void> {
    let done = 0;
    while (done < frames) {
      const f = base + done;
      if (f >= this.totalOutFrames) break;
      while (!this.current || f >= this.usableEnd) {
        if (this.finished) return;
        const prevUsable = this.usableEnd;
        const prevQueue = this.queue.length;
        const prevInputDone = this.inputDone;
        await this.loadNextTile();
        if (this.usableEnd <= prevUsable && this.queue.length === prevQueue && this.inputDone === prevInputDone && !this.finished) return;
      }
      const piece = this.current;
      if (!piece) return;
      const take = Math.min(frames - done, this.usableEnd - f);
      if (take <= 0) break;
      const ch0 = piece[0];
      const ch1 = piece[1] ?? ch0;
      if (!ch0 || !ch1) return;
      const pOff = f - this.currentStart;
      if (pOff < 0) {
        done += Math.min(take, -pOff);
        continue;
      }
      const avail = Math.min(take, ch0.length - pOff);
      if (avail <= 0) break;
      let o = (outOffset + done) * MIX_CH;
      if (!fadeAt) {
        for (let r = 0; r < avail; r++) {
          out[o]! += ch0[pOff + r]! * baseGain;
          out[o + 1]! += ch1[pOff + r]! * baseGain;
          o += 2;
        }
      } else {
        for (let r = 0; r < avail; r++) {
          const g = baseGain * fadeAt(localAt + (done + r) / MIX_RATE);
          if (g > 0) {
            out[o]! += ch0[pOff + r]! * g;
            out[o + 1]! += ch1[pOff + r]! * g;
          }
          o += 2;
        }
      }
      done += avail;
    }
  }
}

export interface MixTone {
  timelineStart: number;
  timelineEnd: number;
}

export const TONE_HZ = 1000;
export const TONE_LEVEL = 0.22;
export const TONE_RAMP_SEC = 0.008;

export function toneGainAt(tone: MixTone, t: number): number {
  const local = t - tone.timelineStart;
  const len = tone.timelineEnd - tone.timelineStart;
  if (local < 0 || local >= len) return 0;
  const ramp = Math.min(TONE_RAMP_SEC, len / 2);
  if (local < ramp) return local / ramp;
  if (len - local < ramp) return (len - local) / ramp;
  return 1;
}

export async function mixPcm(args: MixPcmArgs): Promise<void> {
  const opened = new Set<PcmStream>();
  const openPcm = (source: PcmSource, from: number, to: number) => {
    const reader = new PcmStream(source, from, to);
    opened.add(reader);
    return reader;
  };
  const closePcm = (reader: PcmStream) => {
    reader.close();
    opened.delete(reader);
  };
  try {
    await mixPcmWith(args, openPcm, closePcm);
  } finally {
    for (const reader of opened) reader.close();
    opened.clear();
  }
}

export type MixPcmArgs = {
  segs: MixSeg[];
  sources: Map<string, PcmSource>;
  clips: MixAudioClip[];
  totalSec: number;
  push: (data: Float32Array, timestamp: number) => Promise<void>;
  stretch: TimeStretch;
  tones?: MixTone[];
  master?: { gainDb: number };
  raw?: boolean;
};

interface ReaderCluster {
  key: string;
  srcFrom: number;
  srcTo: number;
  timelineEnd: number;
  stream: PcmStream | null;
}

function buildReaderClusters(
  segs: readonly MixSeg[],
  segStarts: readonly number[],
  segEnds: readonly number[],
  segRates: readonly number[],
  sources: ReadonlyMap<string, PcmSource>,
): Map<number, ReaderCluster> {
  const bySeg = new Map<number, ReaderCluster>();
  const orderByKey = new Map<string, number[]>();
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]!;
    if (s.gain <= 0 || !sources.has(s.key) || needsStretch(segRates[i]!)) continue;
    const list = orderByKey.get(s.key);
    if (list) list.push(i);
    else orderByKey.set(s.key, [i]);
  }
  for (const [key, indices] of orderByKey) {
    indices.sort((a, b) => segStarts[a]! - segStarts[b]!);
    let current: ReaderCluster | null = null;
    for (const i of indices) {
      const s = segs[i]!;
      const tStart = segStarts[i]!;
      const tEnd = segEnds[i]!;
      const canReuse = current !== null
        && tStart >= current.timelineEnd - 1e-6
        && s.srcStart >= current.srcTo
        && s.srcStart <= current.srcTo + READER_JUMP_GAP_SEC;
      if (canReuse && current) {
        current.srcTo = Math.max(current.srcTo, s.srcEnd);
        current.timelineEnd = Math.max(current.timelineEnd, tEnd);
        bySeg.set(i, current);
      } else {
        current = { key, srcFrom: s.srcStart, srcTo: s.srcEnd, timelineEnd: tEnd, stream: null };
        bySeg.set(i, current);
      }
    }
  }
  return bySeg;
}

async function mixPcmWith(
  args: MixPcmArgs,
  openPcm: (source: PcmSource, from: number, to: number) => PcmStream,
  closePcm: (reader: PcmStream) => void,
): Promise<void> {
  const { segs, sources: audioTracks, totalSec, push, stretch } = args;
  const tones = [...(args.tones ?? [])];
  const segStarts: number[] = [];
  const segEnds: number[] = [];
  const segRates: number[] = [];
  let cursor = 0;
  for (const s of segs) {
    const start = segmentTimelineStart(s, cursor);
    const end = segmentTimelineEnd(s, start);
    segStarts.push(start);
    segEnds.push(end);
    segRates.push(segmentSourceRate(s, start, end));
    cursor = end;
  }

  const stretchedReaders = new Map<number, StretchedSegReader>();
  const clustersBySeg = buildReaderClusters(segs, segStarts, segEnds, segRates, audioTracks);
  const activeClusters = new Set<ReaderCluster>();
  const envs = args.clips.map(({ clip, masks }) => buildScopedEnvelope(clip, masks, totalSec));

  for (const { clip, masks } of args.clips) {
    if (!masks?.length || clip.muted) continue;
    const d = audioClipDefaults(clip);
    for (const range of masks) {
      if (range.audio !== 'beep') continue;
      const a = Math.max(range.start, d.inSec);
      const b = Math.min(range.end, d.outSec);
      if (b <= a) continue;
      tones.push({ timelineStart: d.startSec + (a - d.inSec) / d.speed, timelineEnd: d.startSec + (b - d.inSec) / d.speed });
    }
  }
  const clips: Array<{ defaults: ReturnType<typeof audioClipDefaults>; buffer: MixPcmBuffer }> = [];
  for (const entry of args.clips) {
    const ready = await prestretchClip(entry, stretch);
    clips.push({ defaults: audioClipDefaults(ready.clip), buffer: ready.buffer });
  }

  const limiter = args.master ? new MasterLimiter(10 ** (args.master.gainDb / 20)) : null;
  let emitted = 0;
  const totalFrames = Math.ceil(totalSec * MIX_RATE);
  const chunkFrames = CHUNK_SEC * MIX_RATE;
  const buf = new Float32Array(chunkFrames * MIX_CH);
  try {
    for (let f0 = 0; f0 < totalFrames; f0 += chunkFrames) {
      const frames = Math.min(chunkFrames, totalFrames - f0);
      const t0 = f0 / MIX_RATE;
      const t1 = t0 + frames / MIX_RATE;
      buf.fill(0, 0, frames * MIX_CH);

      for (let i = 0; i < segs.length; i++) {
        const s = segs[i]!;
        if (s.gain <= 0) continue;
        const sStart = segStarts[i]!;
        const sEnd = segEnds[i]!;
        const a = Math.max(t0, sStart);
        const b = Math.min(t1, sEnd);
        if (b <= a) {
          if (t0 >= sEnd) {
            const staleStretch = stretchedReaders.get(i);
            if (staleStretch) {
              staleStretch.close();
              stretchedReaders.delete(i);
            }
          }
          continue;
        }
        const outOffset = Math.round((a - t0) * MIX_RATE);
        const n = Math.min(frames - outOffset, Math.round((b - a) * MIX_RATE));
        if (n <= 0) continue;
        const localAt = a - sStart;
        const sourceRate = segRates[i]!;
        const track = audioTracks.get(s.key);
        if (!track) continue;

        if (needsStretch(sourceRate)) {
          let reader = stretchedReaders.get(i);
          if (!reader) {
            reader = new StretchedSegReader(track, s.srcStart, s.srcEnd, sourceRate, stretch, openPcm, closePcm);
            stretchedReaders.set(i, reader);
          }
          await reader.mixInto(Math.round(localAt * MIX_RATE), n, buf, outOffset, s.gain, s.fadeAt, localAt);
          if (t1 >= sEnd) {
            reader.close();
            stretchedReaders.delete(i);
          }
          continue;
        }

        const cluster = clustersBySeg.get(i);
        if (!cluster) continue;
        if (!cluster.stream) {
          cluster.stream = openPcm(track, Math.max(0, cluster.srcFrom - 0.1), cluster.srcTo + 0.1);
          activeClusters.add(cluster);
        }
        const gainFn = s.fadeAt
          ? (k: number) => s.gain * s.fadeAt!(localAt + k / MIX_RATE)
          : s.gain === 1
            ? UNIT_GAIN
            : () => s.gain;
        await cluster.stream.read(
          segmentSourceTimeAt(s, a, sStart, sEnd),
          n,
          buf,
          outOffset,
          gainFn,
          sourceRate,
        );
      }

      for (const cluster of activeClusters) {
        if (cluster.stream && t1 >= cluster.timelineEnd) {
          closePcm(cluster.stream);
          cluster.stream = null;
          activeClusters.delete(cluster);
        }
      }

      for (const tone of tones) {
        const a = Math.max(t0, tone.timelineStart);
        const b = Math.min(t1, tone.timelineEnd);
        if (b <= a) continue;
        const k0 = Math.max(0, Math.round((a - t0) * MIX_RATE));
        const k1 = Math.min(frames, Math.round((b - t0) * MIX_RATE));
        for (let k = k0; k < k1; k++) {
          const t = t0 + k / MIX_RATE;
          const g = TONE_LEVEL * toneGainAt(tone, t);
          if (g <= 0) continue;
          const v = Math.sin(2 * Math.PI * TONE_HZ * t) * g;
          const o = k * MIX_CH;
          buf[o]! += v;
          buf[o + 1]! += v;
        }
      }

      for (let ci = 0; ci < clips.length; ci++) {
        const env = envs[ci]!;
        const envLen = env.values.length;
        if (envLen < 2) continue;
        const envStartT = env.startIdx / ENV_RATE;
        const envEndT = env.endIdx / ENV_RATE;
        if (t1 <= envStartT || t0 >= envEndT) continue;
        const { defaults: d, buffer } = clips[ci]!;
        const bFrames = buffer.length;
        if (bFrames <= 0) continue;
        const ch0 = buffer.getChannelData(0);
        const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
        const bRate = buffer.sampleRate;
        const cStart = d.startSec;
        const cIn = d.inSec;
        const cOut = d.outSec;
        const cSpeed = d.speed;
        const envVals = env.values;
        const envStartIdx = env.startIdx;
        const maxEnvOff = envLen - 2;
        const lastFrame = bFrames - 1;
        const k0 = Math.max(0, Math.floor((envStartT - t0) * MIX_RATE));
        const k1 = Math.min(frames, Math.ceil((envEndT - t0) * MIX_RATE));
        for (let k = k0; k < k1; k++) {
          const t = t0 + k / MIX_RATE;
          const rel = t * ENV_RATE - envStartIdx;
          if (rel < 0 || rel > maxEnvOff + 1) continue;
          const e0 = Math.min(maxEnvOff, Math.floor(rel));
          const g = envVals[e0]! + (envVals[e0 + 1]! - envVals[e0]!) * (rel - e0);
          if (g <= 0) continue;
          const lt = t - cStart;
          if (lt < 0) continue;
          const srcT = cIn + lt * cSpeed;
          if (srcT >= cOut) continue;
          const p = srcT * bRate;
          const pf = Math.floor(p);
          const i0 = pf < lastFrame ? pf : lastFrame;
          const i1 = i0 < lastFrame ? i0 + 1 : lastFrame;
          const frac = p - pf;
          const o = k * MIX_CH;
          buf[o]! += (ch0[i0]! + (ch0[i1]! - ch0[i0]!) * frac) * g;
          buf[o + 1]! += (ch1[i0]! + (ch1[i1]! - ch1[i0]!) * frac) * g;
        }
      }

      if (limiter) {
        const out = limiter.process(buf.subarray(0, frames * MIX_CH));
        if (out.length) await push(out, emitted / MIX_RATE);
        emitted += out.length / MIX_CH;
        continue;
      }
      if (args.raw) {
        await push(buf.subarray(0, frames * MIX_CH), t0);
        continue;
      }
      const out = buf.subarray(0, frames * MIX_CH).slice();
      for (let i = 0; i < out.length; i++) out[i] = softClip(out[i]!);
      await push(out, t0);
    }
    const tail = limiter?.flush();
    if (tail?.length) await push(tail, emitted / MIX_RATE);
  } finally {
    for (const reader of stretchedReaders.values()) reader.close();
    stretchedReaders.clear();
  }
}
