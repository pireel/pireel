
import {
  type Block,
  type Composition,
  type NormBox,
  type VideoShot,
} from './composition-core';
import { vacancyBox, type HalfSide } from './placement';
import type { EditorDocumentV2, NarrativeTimelineClip, MediaTimelineClip } from './editor-document';

export const CANVAS_PRESETS = ['portrait', 'landscape', 'square'] as const;
export type CanvasPreset = (typeof CANVAS_PRESETS)[number];

export const LAYOUT_KINDS = ['picture-in-picture', 'split-left-right', 'split-top-bottom', 'grid'] as const;
export type LayoutKind = (typeof LAYOUT_KINDS)[number];

const PRESET_SIZE: Record<CanvasPreset, { width: number; height: number }> = {
  portrait: { width: 1080, height: 1920 },
  landscape: { width: 1920, height: 1080 },
  square: { width: 1080, height: 1080 },
};

const even = (v: number) => Math.max(2, Math.round(v / 2) * 2);
const finite = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r4 = (v: number) => Math.round(v * 10000) / 10000;

export function normalizeSourceCanvasSize(width: number, height: number): { width: number; height: number } {
  if (!finite(width) || !finite(height) || width <= 0 || height <= 0) return PRESET_SIZE.landscape;
  return width >= height
    ? { width: even((1080 * width) / height), height: 1080 }
    : { width: 1080, height: even((1080 * height) / width) };
}

export function canvasSizeFollowingFirstVideo(document: EditorDocumentV2): { width: number; height: number } | null {
  const primaryId = document.semantics.primaryNarrativeTrackId;
  const videoPlacements = document.timeline.tracks.flatMap((track, trackIndex) => track.clips.flatMap((clip) => {
    if (clip.kind !== 'narrative' && clip.kind !== 'media') return [];
    const visual = clip as NarrativeTimelineClip | MediaTimelineClip;
    const asset = document.assets[visual.assetId];
    if (asset?.kind !== 'video') return [];
    return [{ track, trackIndex, clip: visual, asset }];
  }));
  const first = videoPlacements.sort((left, right) => (
    Number(right.track.id === primaryId) - Number(left.track.id === primaryId)
    || left.clip.startFrame - right.clip.startFrame
    || left.trackIndex - right.trackIndex
    || left.clip.id.localeCompare(right.clip.id)
  ))[0];
  if (!first) return null;
  const width = first.asset.metadata.width;
  const height = first.asset.metadata.height;
  return width && height ? normalizeSourceCanvasSize(width, height) : null;
}

export function canvasSizeFromInput(input: Record<string, unknown>): { width: number; height: number } | null {
  const raw = typeof input.preset === 'string' ? input.preset.toLowerCase() : '';
  const preset: CanvasPreset | null =
    raw === 'portrait' || raw === 'vertical' || raw === '9:16'
      ? 'portrait'
      : raw === 'landscape' || raw === 'horizontal' || raw === '16:9'
        ? 'landscape'
        : raw === 'square' || raw === '1:1'
          ? 'square'
          : null;
  if (preset) return PRESET_SIZE[preset];
  if (!finite(input.width) || !finite(input.height)) return null;
  if (input.width < 240 || input.height < 240 || input.width > 7680 || input.height > 7680) return null;
  return { width: even(input.width), height: even(input.height) };
}

export interface LayoutInput {
  layout: LayoutKind;
  blockIds: string[];
  shotId?: string;
  videoPosition?: 'left' | 'right' | 'top' | 'bottom';
}

export interface LayoutResult {
  comp: Composition;
  blockIds: string[];
  shotId?: string;
  videoSide?: HalfSide | 'full';
}

const CONTENT: NormBox = { x: 0.04, y: 0.04, w: 0.92, h: 0.78 };
const HALF_BOXES: Record<HalfSide | 'full', NormBox | undefined> = {
  left: { x: 0, y: 0, w: 0.5, h: 1 },
  right: { x: 0.5, y: 0, w: 0.5, h: 1 },
  top: { x: 0, y: 0, w: 1, h: 0.5 },
  bottom: { x: 0, y: 0.5, w: 1, h: 0.5 },
  full: undefined,
};

function insetBox(box: NormBox, inset = 0.02): NormBox {
  return {
    x: r4(box.x + inset),
    y: r4(box.y + inset),
    w: r4(Math.max(0.04, box.w - inset * 2)),
    h: r4(Math.max(0.04, box.h - inset * 2)),
  };
}

function splitRects(box: NormBox, count: number, axis: 'x' | 'y'): NormBox[] {
  const gap = 0.025;
  const n = Math.max(1, count);
  if (axis === 'x') {
    const w = (box.w - gap * (n - 1)) / n;
    return Array.from({ length: n }, (_, i) => ({ x: r4(box.x + i * (w + gap)), y: box.y, w: r4(w), h: box.h }));
  }
  const h = (box.h - gap * (n - 1)) / n;
  return Array.from({ length: n }, (_, i) => ({ x: box.x, y: r4(box.y + i * (h + gap)), w: box.w, h: r4(h) }));
}

function gridRects(box: NormBox, count: number): NormBox[] {
  const cols = count <= 1 ? 1 : 2;
  const rows = Math.ceil(count / cols);
  const rowBoxes = splitRects(box, rows, 'y');
  return rowBoxes.flatMap((row, ri) => splitRects(row, Math.min(cols, count - ri * cols), 'x')).slice(0, count);
}

function rectsFor(layout: LayoutKind, box: NormBox, count: number): NormBox[] {
  if (layout === 'split-left-right') return splitRects(box, count, 'x');
  if (layout === 'split-top-bottom') return splitRects(box, count, 'y');
  if (layout === 'grid') return gridRects(box, count);
  if (count === 1) return [{ x: r4(box.x + box.w * 0.62), y: r4(box.y + 0.03), w: r4(box.w * 0.35), h: r4(box.h * 0.34) }];
  return [box, { x: r4(box.x + box.w * 0.64), y: r4(box.y + 0.035), w: r4(box.w * 0.32), h: r4(box.h * 0.31) }];
}

function placeBlock(block: Block, box: NormBox): Block {
  const { contentBox: _contentBox, fitScale: _fitScale, ...rest } = block;
  return { ...rest, box };
}

export function applyCompositionLayout(comp: Composition, input: LayoutInput): LayoutResult | { error: string } {
  if (!LAYOUT_KINDS.includes(input.layout)) return { error: `invalid layout: ${input.layout}` };
  if (input.videoPosition && !input.shotId) return { error: 'videoPosition requires shotId' };
  if (input.videoPosition && input.layout === 'split-left-right' && input.videoPosition !== 'left' && input.videoPosition !== 'right') {
    return { error: 'split-left-right videoPosition must be left or right' };
  }
  if (input.videoPosition && input.layout === 'split-top-bottom' && input.videoPosition !== 'top' && input.videoPosition !== 'bottom') {
    return { error: 'split-top-bottom videoPosition must be top or bottom' };
  }
  if (input.videoPosition && input.layout !== 'split-left-right' && input.layout !== 'split-top-bottom') {
    return { error: 'videoPosition applies only to split layouts' };
  }
  const ids = [...new Set(input.blockIds)];
  if (!ids.length || ids.length > 4) return { error: 'blockIds must contain 1–4 ids' };
  const byId = new Map(comp.blocks.map((b) => [b.id, b]));
  const missing = ids.filter((id) => !byId.has(id));
  if (missing.length) return { error: `block not found: ${missing.join(', ')}` };

  let region = CONTENT;
  let nextShots = comp.shots;
  let videoSide: HalfSide | 'full' | undefined;
  if (input.shotId) {
    const shot = comp.shots?.find((s) => s.id === input.shotId);
    if (!shot) return { error: 'shot not found' };
    videoSide = input.layout === 'split-left-right'
      ? (input.videoPosition === 'right' ? 'right' : 'left')
      : input.layout === 'split-top-bottom'
        ? (input.videoPosition === 'top' ? 'top' : 'bottom')
        : 'full';
    const box = HALF_BOXES[videoSide];
    const { box: _box, crop: _crop, ...rest } = shot;
    const patched: VideoShot = { ...rest, ...(box ? { box } : {}), partnerBlockId: ids[0] };
    nextShots = comp.shots!.map((s) => (s.id === shot.id ? patched : s));
    const vacancy = vacancyBox(box);
    region = vacancy ? insetBox(vacancy, 0.015) : CONTENT;
  }

  const rects = rectsFor(input.layout, region, ids.length);
  const rectById = new Map(ids.map((id, i) => [id, rects[i]!]));
  const blocks = comp.blocks.map((b) => (rectById.has(b.id) ? placeBlock(b, rectById.get(b.id)!) : b));
  return {
    comp: { ...comp, blocks, ...(nextShots ? { shots: nextShots } : {}) },
    blockIds: ids,
    ...(input.shotId ? { shotId: input.shotId } : {}),
    ...(videoSide ? { videoSide } : {}),
  };
}

export interface CompositionIssue {
  path: string;
  message: string;
}

export function validateComposition(comp: Composition): CompositionIssue[] {
  const issues: CompositionIssue[] = [];
  if (!finite(comp.width) || !finite(comp.height) || comp.width < 2 || comp.height < 2) {
    issues.push({ path: 'canvas', message: 'width and height must be finite positive numbers' });
  }
  const unique = (items: { id: string }[], path: string) => {
    const seen = new Set<string>();
    for (const [i, item] of items.entries()) {
      if (!item.id) issues.push({ path: `${path}[${i}].id`, message: 'id is required' });
      else if (seen.has(item.id)) issues.push({ path: `${path}[${i}].id`, message: `duplicate id ${item.id}` });
      seen.add(item.id);
    }
  };
  unique(comp.blocks, 'blocks');
  unique(comp.shots ?? [], 'shots');
  for (const [i, b] of comp.blocks.entries()) {
    if (!finite(b.startSec) || !finite(b.durationSec) || b.startSec < 0 || b.durationSec <= 0) {
      issues.push({ path: `blocks[${i}]`, message: 'startSec/durationSec must describe a positive timeline window' });
    }
    if (b.box && (![b.box.x, b.box.y, b.box.w, b.box.h].every(finite) || b.box.w <= 0 || b.box.h <= 0)) {
      issues.push({ path: `blocks[${i}].box`, message: 'box must contain finite positive geometry' });
    }
  }
  for (const [i, s] of (comp.shots ?? []).entries()) {
    if (!finite(s.srcStart) || !finite(s.srcEnd) || s.srcStart < 0 || s.srcEnd <= s.srcStart) {
      issues.push({ path: `shots[${i}]`, message: 'srcStart/srcEnd must describe a positive source window' });
    }
    for (const key of ['box', 'crop'] as const) {
      const rect = s[key];
      if (rect && (![rect.x, rect.y, rect.w, rect.h].every(finite) || rect.w <= 0 || rect.h <= 0)) {
        issues.push({ path: `shots[${i}].${key}`, message: `${key} must contain finite positive geometry` });
      }
    }
    if (s.radius != null && (!finite(s.radius) || s.radius < 0)) issues.push({ path: `shots[${i}].radius`, message: 'radius must be a non-negative number' });
  }
  return issues;
}
