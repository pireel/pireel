import { type AudioClip, segmentFadeFn } from '@pireel/studio-engine/composition';
import { type MaskedAudioRange, maskedAudioAt } from '@pireel/studio-engine/word-masks';
import type { MixSeg, MixTone } from './audio-mix-core';

export interface SegEnvelope {
  fade: { audioFadeInSec?: number; audioFadeOutSec?: number; lenSec: number; headSpliced: boolean; tailSpliced: boolean };
  masks?: { ranges: readonly MaskedAudioRange[]; srcStart: number; srcEnd: number; timelineLen: number };
}

export function maskedSegmentEnvelope(
  masks: readonly MaskedAudioRange[],
  srcStart: number,
  srcEnd: number,
  timelineLen: number,
  base?: (tLocal: number) => number,
): (tLocal: number) => number {
  const rate = (srcEnd - srcStart) / Math.max(1e-6, timelineLen);
  return (tLocal) => (maskedAudioAt(masks, srcStart + tLocal * rate) ? 0 : (base ? base(tLocal) : 1));
}

export function envelopeAt(envelope: SegEnvelope | undefined): ((tLocal: number) => number) | undefined {
  if (!envelope) return undefined;
  const { fade, masks } = envelope;
  const fadeFn = segmentFadeFn(fade, fade.lenSec, fade.headSpliced, fade.tailSpliced);
  if (masks?.ranges.length) return maskedSegmentEnvelope(masks.ranges, masks.srcStart, masks.srcEnd, masks.timelineLen, fadeFn ?? undefined);
  return fadeFn ?? undefined;
}

export interface PlanSeg {
  srcStart: number;
  srcEnd: number;
  key: string;
  timelineStart: number;
  timelineEnd: number;
  gain: number;
  envelope?: SegEnvelope;
}

export interface PlanClip {
  clip: AudioClip;
  source: string;
  masks?: readonly MaskedAudioRange[];
}

export interface ExportMixPlan {
  totalSec: number;
  segs: PlanSeg[];
  sources: Record<string, string>;
  clips: PlanClip[];
  tones: MixTone[];
  loudness?: { targetLufs: number; gainDb: number };
}

export function mixSegsOf(segs: readonly PlanSeg[]): MixSeg[] {
  return segs.map(({ envelope, ...seg }) => {
    const fadeAt = envelopeAt(envelope);
    return { ...seg, ...(fadeAt ? { fadeAt } : {}) };
  });
}
