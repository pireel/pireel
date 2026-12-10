import { CUT_TRANSITION_EFFECTS, MAX_TRANSITION_SEC, type CutTransitionEffect, type TransitionDirection } from '../composition-core';
import { primaryNarrativeTrack } from './create';
import type { EditorDocumentV2, NarrativeTimelineClip, TimelineTransition } from './types';


export const DEFAULT_TRANSITION_SEC = 0.6;

export const isTransitionEffect = (value: unknown): value is CutTransitionEffect =>
  typeof value === 'string' && CUT_TRANSITION_EFFECTS.some((effect) => effect.id === value);

export const transitionEnd = (transition: TimelineTransition) => transition.startFrame + transition.durationFrames;

export const sortTransitions = (list: readonly TimelineTransition[]) =>
  [...list].sort((left, right) => left.startFrame - right.startFrame || left.id.localeCompare(right.id));

export const maxTransitionFrames = (fps: number) => Math.round(MAX_TRANSITION_SEC * fps);

export function transitionSlotAt(list: readonly TimelineTransition[], atFrame: number): number {
  let start = Math.max(0, atFrame);
  for (const transition of sortTransitions(list)) {
    if (transition.startFrame <= start && transitionEnd(transition) > start) start = transitionEnd(transition);
  }
  return start;
}

export interface SpineCut {
  frame: number;
  from: number;
  to: number;
}

export function spineCuts(document: EditorDocumentV2): SpineCut[] {
  const clips = (primaryNarrativeTrack(document)?.clips ?? [])
    .filter((clip) => clip.kind === 'narrative' && clip.enabled)
    .sort((left, right) => left.startFrame - right.startFrame);
  const cuts: SpineCut[] = [];
  for (let index = 1; index < clips.length; index++) {
    const previous = clips[index - 1]!;
    const clip = clips[index]!;
    if (previous.startFrame + previous.durationFrames === clip.startFrame) {
      cuts.push({ frame: clip.startFrame, from: previous.startFrame, to: clip.startFrame + clip.durationFrames });
    }
  }
  return cuts;
}

export function transitionCut(cuts: readonly SpineCut[], transition: TimelineTransition): SpineCut | null {
  const middle = transition.startFrame + transition.durationFrames / 2;
  return cuts
    .filter((cut) => cut.frame > transition.startFrame && cut.frame < transitionEnd(transition))
    .reduce<SpineCut | null>((best, cut) => (!best || Math.abs(cut.frame - middle) < Math.abs(best.frame - middle) ? cut : best), null);
}

export type TransitionAtCut =
  | { kind: 'insert'; startFrame: number; durationFrames: number }
  | { kind: 'replace'; id: string; timing?: { startFrame: number; durationFrames: number } }
  | { kind: 'none'; reason: 'no-cut' | 'no-room' };

export function transitionAtNearestCut(document: EditorDocumentV2, atFrame: number, wantedFrames = Math.round(DEFAULT_TRANSITION_SEC * document.canvas.fps)): TransitionAtCut {
  const cut = spineCuts(document).reduce<SpineCut | null>(
    (best, candidate) => (!best || Math.abs(candidate.frame - atFrame) < Math.abs(best.frame - atFrame) ? candidate : best),
    null,
  );
  if (!cut) return { kind: 'none', reason: 'no-cut' };
  const list = document.timeline.transitions ?? [];
  const onCut = list.filter((transition) => transition.startFrame <= cut.frame && transitionEnd(transition) >= cut.frame);
  const existing = onCut.find((transition) => transition.startFrame < cut.frame && transitionEnd(transition) > cut.frame) ?? onCut[0];
  const others = list.filter((transition) => transition !== existing);
  const left = Math.max(cut.from, ...others.filter((transition) => transitionEnd(transition) <= cut.frame).map(transitionEnd));
  const right = Math.min(cut.to, ...others.filter((transition) => transition.startFrame >= cut.frame).map((transition) => transition.startFrame));
  const centred = (frames: number) => {
    const before = Math.min(Math.floor(frames / 2), cut.frame - left);
    const after = Math.min(frames - Math.floor(frames / 2), right - cut.frame);
    return before >= 1 && after >= 1 ? { startFrame: cut.frame - before, durationFrames: before + after } : null;
  };
  if (existing) {
    if (existing.startFrame < cut.frame && transitionEnd(existing) > cut.frame) return { kind: 'replace', id: existing.id };
    const timing = centred(Math.max(2, existing.durationFrames));
    return timing ? { kind: 'replace', id: existing.id, timing } : { kind: 'none', reason: 'no-room' };
  }
  const timing = centred(Math.max(2, wantedFrames));
  return timing ? { kind: 'insert', ...timing } : { kind: 'none', reason: 'no-room' };
}

export function transitionsAfterRangeRemoval(list: readonly TimelineTransition[], startFrame: number, endFrame: number): TimelineTransition[] {
  if (!Number.isFinite(startFrame) || !Number.isFinite(endFrame) || endFrame <= startFrame) return [...list];
  const lo = Math.max(0, startFrame);
  const hi = Math.max(lo, endFrame);
  if (hi <= lo) return [...list];
  const gap = hi - lo;
  return list.flatMap((transition) => {
    const end = transitionEnd(transition);
    if (end <= lo) return [transition];
    if (transition.startFrame >= hi) return [{ ...transition, startFrame: Math.max(0, transition.startFrame - gap) }];
    const kept = Math.max(0, lo - transition.startFrame) + Math.max(0, end - hi);
    if (kept <= 0) return [];
    return [{ ...transition, startFrame: Math.max(0, Math.min(transition.startFrame, lo)), durationFrames: kept }];
  });
}

export function transitionsAfterInsertion(list: readonly TimelineTransition[], atFrame: number, spanFrames: number): TimelineTransition[] {
  if (!Number.isFinite(atFrame) || !Number.isFinite(spanFrames) || !spanFrames) return [...list];
  return list.map((transition) => (transition.startFrame >= atFrame ? { ...transition, startFrame: Math.max(0, transition.startFrame + spanFrames) } : transition));
}

export function transitionsAfterRetime(list: readonly TimelineTransition[], fromFrame: number, deltaFrames: number): TimelineTransition[] {
  if (deltaFrames < 0) return transitionsAfterRangeRemoval(list, fromFrame + deltaFrames, fromFrame);
  return transitionsAfterInsertion(list, fromFrame, deltaFrames);
}

export function withMigratedTransitions(document: EditorDocumentV2): EditorDocumentV2 {
  const fps = document.canvas.fps;
  const migrated: TimelineTransition[] = [];
  let changed = false;
  const tracks = document.timeline.tracks.map((track) => {
    if (!track.clips.some((clip) => clip.kind === 'narrative' && clip.properties.transIn)) return track;
    const ordered = [...track.clips].sort((left, right) => left.startFrame - right.startFrame);
    const clips = track.clips.map((clip) => {
      if (clip.kind !== 'narrative' || !clip.properties.transIn) return clip;
      changed = true;
      const { transIn, ...properties } = clip.properties;
      const index = ordered.findIndex((candidate) => candidate.id === clip.id);
      const previous = index > 0 ? ordered[index - 1] : undefined;
      const adjacent = previous && previous.id === transIn.prevId && previous.startFrame + previous.durationFrames === clip.startFrame;
      if (adjacent && isTransitionEffect(transIn.effect)) {
        const durSec = Number.isFinite(transIn.durationSec) && transIn.durationSec > 0
          ? Math.min(MAX_TRANSITION_SEC, transIn.durationSec)
          : DEFAULT_TRANSITION_SEC;
        const nextClip = ordered[index + 1];
        const nextHasTrans = nextClip?.kind === 'narrative' && !!nextClip.properties.transIn && nextClip.properties.transIn.prevId === clip.id;
        const maxRight = nextHasTrans && clip.durationFrames >= 2 ? Math.floor(clip.durationFrames / 2) : clip.durationFrames;
        const half = Math.max(1, Math.min(
          Math.round((durSec / 2) * fps),
          previous.durationFrames,
          maxRight,
        ));
        migrated.push({
          id: `transition_${clip.id}`,
          startFrame: Math.max(0, clip.startFrame - half),
          durationFrames: half * 2,
          effect: transIn.effect,
          ...(transIn.direction ? { direction: transIn.direction as TransitionDirection } : {}),
        });
      }
      return { ...clip, properties } as NarrativeTimelineClip;
    });
    return { ...track, clips };
  });
  if (!changed) return document;
  const existing = document.timeline.transitions ?? [];
  const known = new Set(existing.map((transition) => transition.id));
  const accepted: TimelineTransition[] = sortTransitions(existing);
  for (const candidate of sortTransitions(migrated.filter((transition) => !known.has(transition.id)))) {
    const overlaps = accepted.some((other) => other.startFrame < transitionEnd(candidate) && candidate.startFrame < transitionEnd(other));
    if (!overlaps) accepted.push(candidate);
  }
  return {
    ...document,
    timeline: { ...document.timeline, tracks, transitions: sortTransitions(accepted) },
  };
}
