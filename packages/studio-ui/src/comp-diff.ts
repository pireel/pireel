
import type {
  Block,
  Composition,
  SupplementalVisualMediaClip,
  VideoShotTimelinePlacement,
} from '@pireel/studio-engine/composition';

export function previewDataEqual(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;
  const aArray = Array.isArray(a);
  if (aArray !== Array.isArray(b)) return false;
  if (aArray) {
    const aa = a as unknown[];
    const bb = b as unknown[];
    return aa.length === bb.length && aa.every((value, index) => previewDataEqual(value, bb[index]));
  }
  const aProto = Object.getPrototypeOf(a);
  const bProto = Object.getPrototypeOf(b);
  if ((aProto !== Object.prototype && aProto !== null) || (bProto !== Object.prototype && bProto !== null)) return false;
  const aa = a as Record<string, unknown>;
  const bb = b as Record<string, unknown>;
  const aKeys = Object.keys(aa);
  if (aKeys.length !== Object.keys(bb).length) return false;
  return aKeys.every((key) => Object.prototype.hasOwnProperty.call(bb, key) && previewDataEqual(aa[key], bb[key]));
}

interface PlacementRowsChange {
  valid: boolean;
  changed: boolean;
  changedIndexes: number[];
}

const PLACEMENT_KEYS = ['box', 'crop', 'radius'] as const;

function withoutPlacement(row: object): Record<string, unknown> {
  const rest: Record<string, unknown> = { ...(row as Record<string, unknown>) };
  for (const key of PLACEMENT_KEYS) delete rest[key];
  return rest;
}

function placementRowsChange(a: readonly object[], b: readonly object[]): PlacementRowsChange {
  if (a.length !== b.length) return { valid: false, changed: false, changedIndexes: [] };
  const changedIndexes: number[] = [];
  for (let index = 0; index < a.length; index++) {
    const before = a[index] as Record<string, unknown>;
    const after = b[index] as Record<string, unknown>;
    if (!previewDataEqual(withoutPlacement(before), withoutPlacement(after))) return { valid: false, changed: false, changedIndexes: [] };
    if (PLACEMENT_KEYS.some((key) => !previewDataEqual(before[key], after[key]))) changedIndexes.push(index);
  }
  return { valid: true, changed: changedIndexes.length > 0, changedIndexes };
}

function compositionShotPlacementOnlyChange(a: Composition, b: Composition): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Composition>;
  for (const key of keys) {
    if (key === 'shots') continue;
    if (!previewDataEqual(a[key], b[key])) return false;
  }
  return placementRowsChange(a.shots ?? [], b.shots ?? []).changed;
}

export interface NativeMediaPreviewInputs {
  videoPlacements: readonly VideoShotTimelinePlacement[];
  supplementalVisuals: readonly SupplementalVisualMediaClip[];
}

export function nativePlacementOnlyChange(
  previousComposition: Composition | null,
  nextComposition: Composition,
  previous: NativeMediaPreviewInputs | null,
  next: NativeMediaPreviewInputs,
): boolean {
  if (!previousComposition || !previous) return false;
  const video = placementRowsChange(previous.videoPlacements, next.videoPlacements);
  const supplemental = placementRowsChange(previous.supplementalVisuals, next.supplementalVisuals);
  if (!video.valid || !supplemental.valid) return false;
  const shots = !previewDataEqual(previousComposition, nextComposition);
  if (shots && !compositionShotPlacementOnlyChange(previousComposition, nextComposition)) return false;
  if (!video.changed && !supplemental.changed && !shots) return false;
  for (const index of supplemental.changedIndexes) {
    const before = previous.supplementalVisuals[index]?.keyframes?.placement;
    const after = next.supplementalVisuals[index]?.keyframes?.placement;
    if (before?.length || after?.length) return false;
  }
  return true;
}

export function themeMountOnlyChange(a: Composition | null, b: Composition): boolean {
  if (!a) return false;
  if (previewDataEqual(a.palette, b.palette)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Composition>;
  for (const k of keys) {
    if (k === 'palette') continue;
    if (!previewDataEqual(a[k], b[k])) return false;
  }
  return true;
}

export function sameExceptCapStyle(a: Composition | null, b: Composition): boolean {
  if (!a) return false;
  if (previewDataEqual(a.captionStyle, b.captionStyle)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Composition>;
  for (const k of keys) {
    if (k === 'captionStyle') continue;
    if (!previewDataEqual(a[k], b[k])) return false;
  }
  return true;
}

export function shotFramingOnlyChange(a: Composition | null, b: Composition): boolean {
  if (!a || a === b) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Composition>;
  for (const k of keys) {
    if (k === 'shots') continue;
    if (!previewDataEqual(a[k], b[k])) return false;
  }
  const sa = a.shots ?? [];
  const sb = b.shots ?? [];
  if (sa === sb) return false;
  if (sa.length !== sb.length) return false;
  let framingChanged = false;
  for (let i = 0; i < sa.length; i++) {
    const x = sa[i]!;
    const y = sb[i]!;
    if (x === y) continue;
    const { box: _xb, crop: _xc, radius: _xr, filter: _xf, placementKeys: _xk, ...rx } = x;
    const { box: _yb, crop: _yc, radius: _yr, filter: _yf, placementKeys: _yk, ...ry } = y;
    const kx = Object.keys(rx) as (keyof typeof rx)[];
    if (kx.length !== Object.keys(ry).length) return false;
    for (const k of kx) if (!previewDataEqual(rx[k], (ry as typeof rx)[k])) return false;
    if (
      !previewDataEqual(x.box, y.box)
      || !previewDataEqual(x.crop, y.crop)
      || !previewDataEqual(x.radius, y.radius)
      || !previewDataEqual(x.filter, y.filter)
      || !previewDataEqual(x.placementKeys, y.placementKeys)
    ) framingChanged = true;
  }
  return framingChanged;
}

export function canvasSizeOnlyChange(a: Composition | null, b: Composition): boolean {
  if (!a || a === b) return false;
  if (a.width === b.width && a.height === b.height) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Composition>;
  for (const k of keys) {
    if (k === 'width' || k === 'height') continue;
    if (!previewDataEqual(a[k], b[k])) return false;
  }
  return true;
}

export function shotCountChange(a: Composition | null, b: Composition): boolean {
  if (!a || a === b) return false;
  if ((a.shots?.length ?? 0) === (b.shots?.length ?? 0)) return false;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Composition>;
  for (const k of keys) {
    if (k === 'shots' || k === 'blocks' || k === 'width' || k === 'height') continue;
    if (!previewDataEqual(a[k], b[k])) return false;
  }
  return true;
}

export function capPosOnlyChange(a: Composition | null, b: Composition): boolean {
  if (!a || !sameExceptCapStyle(a, b)) return false;
  const ca = a.captionStyle;
  const cb = b.captionStyle;
  if (!ca || !cb) return previewDataEqual(ca, cb);
  const sa = ca.sub ?? {};
  const sb = cb.sub ?? {};
  return (
    ca.preset === cb.preset &&
    previewDataEqual(ca.scale, cb.scale) &&
    previewDataEqual(ca.wPct, cb.wPct) &&
    previewDataEqual(ca.color, cb.color) &&
    previewDataEqual(ca.bg, cb.bg) &&
    previewDataEqual(ca.bold, cb.bold) &&
    previewDataEqual(ca.font, cb.font) &&
    previewDataEqual(sa.scale, sb.scale) &&
    previewDataEqual(sa.wPct, sb.wPct) &&
    previewDataEqual(sa.preset, sb.preset) &&
    previewDataEqual(sa.color, sb.color) &&
    previewDataEqual(sa.bg, sb.bg) &&
    previewDataEqual(sa.bold, sb.bold) &&
    previewDataEqual(sa.font, sb.font) &&
    !!ca.sub === !!cb.sub
  );
}

export interface BlockPatchPair {
  a: Block;
  b: Block;
  geom: boolean;
  timing: boolean;
  style: boolean;
  mediaTimeline: boolean;
  slots: boolean;
  kitProps: boolean;
  props: boolean;
  replace: boolean;
}
export interface BlockPatchChange {
  pairs: BlockPatchPair[];
  removed: Block[];
  added: Block[];
}
const PATCH_GEOM = new Set(['box', 'contentBox', 'scale', 'rotation']);
const PATCH_TIMING = new Set(['startSec', 'durationSec']);
const PATCH_STYLE = new Set(['bg', 'border', 'radius', 'opacity']);
const PATCH_IGNORE = new Set(['fitScale', 'label']);

function customPropsOnlyChange(a: Block, b: Block): boolean {
  if (a.templateId !== 'custom' || b.templateId !== 'custom') return false;
  const { props: aProps, ...aSlots } = a.slots;
  const { props: bProps, ...bSlots } = b.slots;
  return !previewDataEqual(aProps, bProps) && previewDataEqual(aSlots, bSlots);
}

function mediaAnimationOnlyChange(a: Block, b: Block): boolean {
  if (a.templateId !== 'media' || b.templateId !== 'media') return false;
  const { anim: aAnim, ...aSlots } = a.slots;
  const { anim: bAnim, ...bSlots } = b.slots;
  return !previewDataEqual(aAnim, bAnim) && previewDataEqual(aSlots, bSlots);
}

export function blockPatchableChange(a: Composition | null, b: Composition): BlockPatchChange | null {
  if (!a || a === b) return null;
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Composition>;
  for (const k of keys) {
    if (k === 'blocks') continue;
    if (!previewDataEqual(a[k], b[k])) return null;
  }
  const ba = a.blocks;
  const bb = b.blocks;
  if (ba === bb) return null;
  const posA = new Map(ba.map((x, i) => [x.id, i] as const));
  const idsB = new Set(bb.map((x) => x.id));
  const pairs: BlockPatchPair[] = [];
  const removed: Block[] = ba.filter((x) => !idsB.has(x.id));
  const added: Block[] = [];
  let last = -1;
  for (const y of bb) {
    const i = posA.get(y.id);
    if (i === undefined) {
      added.push(y);
      continue;
    }
    if (i < last) return null;
    last = i;
    const x = ba[i]!;
    if (x === y) continue;
    const p: BlockPatchPair = { a: x, b: y, geom: false, timing: false, style: false, mediaTimeline: false, slots: false, kitProps: false, props: false, replace: false };
    const ks = new Set([...Object.keys(x), ...Object.keys(y)]);
    for (const k of ks) {
      const xv = (x as unknown as Record<string, unknown>)[k];
      const yv = (y as unknown as Record<string, unknown>)[k];
      if (previewDataEqual(xv, yv) || PATCH_IGNORE.has(k)) continue;
      if (PATCH_GEOM.has(k)) {
        if (!x.box || !y.box) return null;
        p.geom = true;
      } else if (PATCH_TIMING.has(k)) {
        p.timing = true;
        if (y.motion?.off) p.slots = true;
      }
      else if (PATCH_STYLE.has(k)) p.style = true;
      else if (k === 'templateId') p.replace = true;
      else if (k === 'motion') p.slots = true;
      else if (k === 'slots') {
        if (y.templateId.startsWith('kit:')) p.kitProps = true;
        else if (mediaAnimationOnlyChange(x, y)) p.mediaTimeline = true;
        else if (customPropsOnlyChange(x, y)) p.props = true;
        else p.slots = true;
      }
      else return null;
    }
    if (p.geom || p.timing || p.style || p.mediaTimeline || p.slots || p.kitProps || p.props || p.replace) pairs.push(p);
  }
  return { pairs, removed, added };
}

export function canApplyBlockPatchInPlace(
  change: BlockPatchChange,
  options: { hasSupplementalVisuals: boolean },
): boolean {
  if (change.added.length === 0) return true;
  return change.added.length <= 8 && !options.hasSupplementalVisuals;
}

export function shiftBox(b: Block, dx: number, dy: number): Block {
  if (!b.box) return b;
  return {
    ...b,
    box: { ...b.box, x: b.box.x + dx, y: b.box.y + dy },
    contentBox: b.contentBox ? { ...b.contentBox, x: b.contentBox.x + dx, y: b.contentBox.y + dy } : undefined,
  };
}
