import type { Block, ShotFilter, TimedPlacementKey } from './composition-core';
import { pictureDraw, placementAtKeys, type ClipPlacement, type PictureDrawResult, type PictureRect, type PictureSize } from './placement';

export interface SupplementalVisualMediaClip {
  clipId: string;
  trackId: string;
  stackOrder: number;
  kind: 'image' | 'video';
  source: string;
  sourceWidth?: number;
  sourceHeight?: number;
  startSec: number;
  endSec: number;
  sourceInSec: number;
  sourceOutSec: number;
  muted: boolean;
  volumeDb?: number;
  audioMuted?: boolean;
  personMatte?: boolean;
  objectMatte?: import('./object-matte').ObjectMatte;
  audioFadeInSec?: number;
  audioFadeOutSec?: number;
  filter?: ShotFilter;
  box?: PictureRect;
  crop?: PictureRect;
  radius?: number;
  opacity?: number;
  keyframes?: {
    placement?: TimedPlacementKey[];
    opacity?: Array<{ atSec: number; value: number }>;
  };
}

export interface SupplementalVisualState {
  placement: ClipPlacement & { box: PictureRect };
  opacity: number;
}

function interpolateRows<T extends { atSec: number }>(
  rows: readonly T[],
  localSec: number,
  base: T,
  mix: (left: T, right: T, progress: number) => T,
): T {
  const ordered = (rows.some(row => row.atSec <= base.atSec) ? [...rows] : [base, ...rows]).sort((left, right) => left.atSec - right.atSec);
  if (localSec <= ordered[0]!.atSec) return ordered[0]!;
  for (let index = 1; index < ordered.length; index++) {
    const right = ordered[index]!;
    if (localSec > right.atSec) continue;
    const left = ordered[index - 1]!;
    const span = Math.max(1e-9, right.atSec - left.atSec);
    return mix(left, right, Math.max(0, Math.min(1, (localSec - left.atSec) / span)));
  }
  return ordered.at(-1)!;
}

export function supplementalVisualStateAt(visual: SupplementalVisualMediaClip, timelineSec: number): SupplementalVisualState {
  const localSec = Math.max(0, timelineSec - visual.startSec);
  const base: ClipPlacement = {
    box: visual.box ?? { x: 0, y: 0, w: 1, h: 1 },
    ...(visual.crop ? { crop: visual.crop } : {}),
    ...(visual.radius ? { radius: visual.radius } : {}),
  };
  const keys = visual.keyframes?.placement?.map(({ atSec, ...key }) => ({ frame: atSec, ...key }));
  const placement = placementAtKeys(base, keys, localSec);
  const opacityBase = { atSec: 0, value: visual.opacity ?? 1 };
  const opacity = interpolateRows(visual.keyframes?.opacity ?? [], localSec, opacityBase, (left, right, progress) => ({
    atSec: localSec,
    value: left.value + (right.value - left.value) * progress,
  })).value;
  return { placement: { ...placement, box: placement.box ?? { x: 0, y: 0, w: 1, h: 1 } }, opacity };
}

export function supplementalVisualDraw(visual: SupplementalVisualMediaClip, timelineSec: number, source: PictureSize, canvas: PictureSize): PictureDrawResult & { opacity: number } {
  const state = supplementalVisualStateAt(visual, timelineSec);
  return { ...pictureDraw(source, canvas, state.placement), opacity: state.opacity };
}

export type CompositionVisualLayer =
  | { kind: 'media'; stackOrder: number; visuals: SupplementalVisualMediaClip[] }
  | { kind: 'html'; stackOrder: number; blocks: Block[] }
  | { kind: 'spine'; stackOrder: number };

type AtomicLayer = CompositionVisualLayer & { tieKey: string };

export function compositionVisualLayerPlan(
  blocks: readonly Block[],
  visuals: readonly SupplementalVisualMediaClip[],
  spineStackOrder?: number,
): CompositionVisualLayer[] {
  const atoms: AtomicLayer[] = [];
  if (spineStackOrder !== undefined) atoms.push({ kind: 'spine', stackOrder: spineStackOrder, tieKey: '' });
  const mediaByTrack = new Map<string, SupplementalVisualMediaClip[]>();
  for (const visual of visuals) {
    mediaByTrack.set(visual.trackId, [...(mediaByTrack.get(visual.trackId) ?? []), visual]);
  }
  for (const [trackId, trackVisuals] of mediaByTrack) {
    atoms.push({
      kind: 'media',
      stackOrder: trackVisuals[0]!.stackOrder,
      tieKey: `0:${trackId}`,
      visuals: trackVisuals,
    });
  }

  const blocksByTrack = new Map<number, Block[]>();
  for (const block of blocks) {
    blocksByTrack.set(block.trackIndex, [...(blocksByTrack.get(block.trackIndex) ?? []), block]);
  }
  for (const [stackOrder, trackBlocks] of blocksByTrack) {
    atoms.push({ kind: 'html', stackOrder, tieKey: `1:${stackOrder}`, blocks: trackBlocks });
  }

  atoms.sort((left, right) => left.stackOrder - right.stackOrder || left.tieKey.localeCompare(right.tieKey));
  const result: CompositionVisualLayer[] = [];
  for (const atom of atoms) {
    const previous = result.at(-1);
    if (atom.kind === 'media' && previous?.kind === 'media') {
      previous.visuals.push(...atom.visuals);
      continue;
    }
    if (atom.kind === 'html' && previous?.kind === 'html') {
      previous.blocks.push(...atom.blocks);
      continue;
    }
    result.push(atom.kind === 'media'
      ? { kind: 'media', stackOrder: atom.stackOrder, visuals: [...atom.visuals] }
      : atom.kind === 'html'
        ? { kind: 'html', stackOrder: atom.stackOrder, blocks: [...atom.blocks] }
        : { kind: 'spine', stackOrder: atom.stackOrder });
  }
  return result;
}
