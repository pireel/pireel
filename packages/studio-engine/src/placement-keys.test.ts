import { describe, expect, it } from 'vitest';
import { runAgentTimelineTool } from './agent-timeline';
import { emptyEditorDocumentV2 } from './editor-document/create';
import { parseEditorDocumentV2 } from './editor-document/validation';
import { withPlacementKeys } from './editor-document/placement-keys';
import { applyEditorCommand } from './editor-document';
import type { EditorDocumentV2, MediaTimelineClip, NarrativeTimelineClip } from './editor-document/types';
import { cameraMoveKeys, describeCameraMove } from './camera-move';
import {
  PLACEMENT_AT_FUNCTION,
  pictureDraw,
  placementAt,
  placementAtKeys,
  placementKeysInSpan,
  type ClipPlacement,
  type PictureRect,
  type PictureSize,
  type PlacementKey,
} from './placement';

const LANDSCAPE = { width: 1920, height: 1080 };
const PORTRAIT = { width: 1080, height: 1920 };
const A: PictureRect = { x: 0, y: 0, w: 1, h: 1 };
const B: PictureRect = { x: 0.2, y: 0.1, w: 0.5, h: 0.5 };

const twin = new Function(`return (${PLACEMENT_AT_FUNCTION});`)() as (base: ClipPlacement, keys: PlacementKey[], frame: number) => ClipPlacement;

describe('placementAt', () => {
  it('is the static placement without keys, and holds the first and last key outside them', () => {
    expect(placementAt({ box: B, radius: 0.02 }, 10)).toEqual({ box: B, radius: 0.02 });
    const keys: PlacementKey[] = [{ frame: 10, box: A }, { frame: 20, box: B }];
    expect(placementAt({ box: { x: 0.5, y: 0.5, w: 0.1, h: 0.1 }, keyframes: { placement: keys } }, 0).box).toEqual(A);
    expect(placementAt({ keyframes: { placement: keys } }, 40).box).toEqual(B);
  });

  it('eases each interval with the ease of the key that starts it', () => {
    const at = (ease: PlacementKey['ease'], p: number) => placementAtKeys({}, [{ frame: 0, box: A, ...(ease ? { ease } : {}) }, { frame: 10, box: B }], p * 10).box!.x;
    expect(at(undefined, 0.5)).toBeCloseTo(0.1, 9);
    expect(at('in', 0.5)).toBeCloseTo(0.2 * 0.125, 9);
    expect(at('out', 0.5)).toBeCloseTo(0.2 * 0.875, 9);
    expect(at('in-out', 0.25)).toBeCloseTo(0.2 * 0.125, 9);
    expect(at('in-out', 0.75)).toBeCloseTo(0.2 * 0.875, 9);
    expect(at('hold', 0.99)).toBe(0);
    expect(at('hold', 1)).toBe(0.2);
  });

  it('moves box and crop each among the keys that carry them, and keeps what no key carries', () => {
    const keys: PlacementKey[] = [{ frame: 0, box: A }, { frame: 10, crop: A }, { frame: 20, box: B, crop: B }];
    const middle = placementAt({ crop: B, radius: 0.03, keyframes: { placement: keys } }, 10);
    expect(middle.box!.x).toBeCloseTo(0.1, 9);
    expect(middle.crop).toEqual(A);
    expect(middle.radius).toBe(0.03);
    const boxOnly = placementAt({ crop: B, keyframes: { placement: [{ frame: 0, box: A }, { frame: 10, box: B }] } }, 5);
    expect(boxOnly.crop).toEqual(B);
  });

  it('moves a crop like a camera zoom: the scale changes evenly and the point that stays put stays put', () => {
    const wide = { x: 0, y: 0, w: 1, h: 1 };
    const tight = { x: 0.3, y: 0.15, w: 0.5, h: 0.5 };
    const middle = placementAtKeys({}, [{ frame: 0, crop: wide }, { frame: 10, crop: tight }], 5).crop!;
    expect(1 / middle.w).toBeCloseTo(1.5, 9);
    expect(middle.x / (1 - middle.w)).toBeCloseTo(0.6, 9);
    expect(middle.y / (1 - middle.h)).toBeCloseTo(0.3, 9);
  });

  it('has a string twin for the preview that returns the same placement', () => {
    const keys: PlacementKey[] = [
      { frame: 0, box: A, crop: A, ease: 'out' },
      { frame: 7.5, crop: B, ease: 'hold' },
      { frame: 12, box: B, ease: 'in-out' },
      { frame: 30, box: { x: -0.1, y: 0, w: 1.2, h: 1.2 }, crop: { x: 0.1, y: 0.1, w: 0.3, h: 0.4 } },
    ];
    for (const frame of [-3, 0, 2.5, 7.5, 9, 12, 20, 30, 45]) {
      expect(twin({ radius: 0.02 }, keys, frame)).toEqual(placementAtKeys({ radius: 0.02 }, keys, frame));
    }
    expect(twin({ box: B }, [], 3)).toEqual({ box: B });
  });
});

interface LegacyZoom { preset: 'punch' | 'instant' | 'slow-push' | 'in-out'; atSec: number; durationSec?: number; scale: number; fromScale?: number; anchorX?: number; anchorY?: number }

function referenceMoves(zoom: LegacyZoom, clipLenSec: number) {
  const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
  const scale = clamp(zoom.scale, 1.02, 4);
  const at = clamp(zoom.atSec, 0, clipLenSec);
  const end = zoom.durationSec != null && zoom.durationSec > 0 ? at + zoom.durationSec : clipLenSec;
  const span = Math.max(0, end - at);
  const holdsToEnd = end >= clipLenSec - 1e-6;
  const moves: Array<{ at: number; duration: number; ease: string; scale: number }> = [];
  if (zoom.preset === 'instant') {
    moves.push({ at, duration: 0, ease: 'none', scale });
    if (!holdsToEnd) moves.push({ at: end, duration: 0, ease: 'none', scale: 1 });
  } else if (zoom.preset === 'punch') {
    const ease = Math.min(0.25, span / 2);
    moves.push({ at, duration: ease, ease: 'power3.out', scale });
    if (!holdsToEnd) moves.push({ at: end - ease, duration: ease, ease: 'power2.inOut', scale: 1 });
  } else if (zoom.preset === 'slow-push') {
    moves.push({ at, duration: span, ease: 'none', scale });
  } else {
    moves.push({ at, duration: span / 2, ease: 'power2.inOut', scale });
    moves.push({ at: at + span / 2, duration: span / 2, ease: 'power2.inOut', scale: 1 });
  }
  return moves;
}

function referenceScaleAt(zoom: LegacyZoom, localSec: number, clipLenSec: number): number {
  const ease = (name: string, p: number) => {
    const t = Math.min(1, Math.max(0, p));
    if (name === 'power3.out') return 1 - (1 - t) ** 3;
    if (name === 'power2.inOut') return t < 0.5 ? 2 * t * t : 1 - ((-2 * t + 2) ** 2) / 2;
    return t;
  };
  let value = zoom.fromScale ?? 1;
  for (const move of referenceMoves(zoom, clipLenSec)) {
    if (localSec < move.at) break;
    const from = value;
    const progress = move.duration <= 0 ? 1 : (localSec - move.at) / move.duration;
    value = from + (move.scale - from) * ease(move.ease, progress);
    if (progress < 1) break;
  }
  return value;
}

function referenceRegion(source: PictureSize, canvas: PictureSize, placement: ClipPlacement, scale: number, anchorX = 0.5, anchorY = 0.5): PictureRect {
  const { region } = pictureDraw(source, canvas, placement);
  const k = Math.min(1 / scale, source.width / region.w, source.height / region.h);
  const w = region.w * k;
  const h = region.h * k;
  return {
    x: Math.min(source.width - w, Math.max(0, region.x + anchorX * (region.w - w))),
    y: Math.min(source.height - h, Math.max(0, region.y + anchorY * (region.h - h))),
    w,
    h,
  };
}

function project(canvas: PictureSize, source: PictureSize): EditorDocumentV2 {
  let document = emptyEditorDocumentV2({ ...canvas, fps: 30 });
  document = runAgentTimelineTool(document, 'register_media', { assets: [
    { id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 20, ...source, hasAudio: true },
    { id: 'photo', kind: 'image', url: 'https://cdn.example/photo.png', ...source },
  ] }).document!;
  const placed = runAgentTimelineTool(document, 'add_clips', { clips: [
    { id: 'spine', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 300 },
    { id: 'pic', assetId: 'photo', role: 'broll', startFrame: 30, durationFrames: 150, pip: { layout: 'none' } },
  ] });
  expect(placed.ok, JSON.stringify(placed)).toBe(true);
  const set = runAgentTimelineTool(placed.document!, 'set_canvas', { ...canvas });
  return set.document ?? placed.document!;
}

function legacy(document: EditorDocumentV2, id: string, edit: (clip: Record<string, unknown>) => void): unknown {
  const copy = JSON.parse(JSON.stringify(document)) as EditorDocumentV2;
  for (const track of copy.timeline.tracks) for (const clip of track.clips) if (clip.id === id) edit(clip as unknown as Record<string, unknown>);
  return copy;
}

const clipOf = <T extends NarrativeTimelineClip | MediaTimelineClip>(document: EditorDocumentV2, id: string) =>
  document.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === id) as T;

describe('saved zooms become placement keys that draw the same frames', () => {
  const zooms: LegacyZoom[] = [
    { preset: 'punch', atSec: 1, scale: 1.33, anchorX: 0.5, anchorY: 0.3 },
    { preset: 'punch', atSec: 0.5, durationSec: 3, scale: 1.25 },
    { preset: 'instant', atSec: 2, scale: 1.25, anchorX: 0.2, anchorY: 0.8 },
    { preset: 'instant', atSec: 0, durationSec: 1.4, scale: 1.6 },
    { preset: 'slow-push', atSec: 0, scale: 1.15 },
    { preset: 'slow-push', atSec: 1.2, durationSec: 4, scale: 1.4, anchorX: 0.9 },
    { preset: 'in-out', atSec: 0.4, durationSec: 3.3, scale: 1.2, anchorY: 0.1 },
    { preset: 'in-out', atSec: 0, scale: 2 },
    { preset: 'slow-push', atSec: 0, scale: 1.3, fromScale: 1.1 },
  ];
  const statics: Array<[string, ClipPlacement]> = [
    ['full', {}],
    ['window', { box: { x: 0.04, y: 0.55, w: 0.42, h: 0.3 }, crop: { x: 0.2, y: 0.1, w: 0.5, h: 0.7 }, radius: 0.02 }],
  ];

  for (const [canvas, source, label] of [[PORTRAIT, LANDSCAPE, 'landscape on portrait'], [LANDSCAPE, LANDSCAPE, 'landscape'], [LANDSCAPE, PORTRAIT, 'portrait on landscape']] as const) {
    it(`within half a pixel, ${label}`, () => {
      const base = project(canvas, source);
      const failures: string[] = [];
      for (const [name, placement] of statics) {
        for (const zoom of zooms) {
          for (const [id, write] of [
            ['spine', (clip: Record<string, unknown>) => { Object.assign(clip, placement); (clip.properties as Record<string, unknown>).zoom = zoom; }],
            ['pic', (clip: Record<string, unknown>) => { Object.assign(clip, placement); clip.zoom = zoom; }],
          ] as const) {
            const migrated = parseEditorDocumentV2(legacy(base, id, write))!;
            const clip = clipOf(migrated, id);
            expect(clip).not.toHaveProperty('zoom');
            expect(JSON.stringify(clip)).not.toContain('"zoom"');
            const length = clip.durationFrames / 30;
            const times = [...Array.from({ length: 61 }, (_, index) => (index / 60) * length), zoom.atSec + 0.01, zoom.atSec + 0.1, zoom.atSec + 0.125, zoom.atSec + 0.2, zoom.atSec + 0.24];
            for (const t of times.filter((value) => value < length)) {
              const now = pictureDraw(source, canvas, placementAt(clip, t * 30));
              const expected = referenceRegion(source, canvas, placement, referenceScaleAt(zoom, t, length), zoom.anchorX, zoom.anchorY);
              const before = pictureDraw(source, canvas, placement);
              const worst = Math.max(...(['x', 'y', 'w', 'h'] as const).map((key) => Math.abs(now.region[key] - expected[key])));
              const windowMoved = Math.max(...(['x', 'y', 'w', 'h'] as const).map((key) => Math.abs(now.window[key] - before.window[key])));
              if (worst > 0.5 || windowMoved > 1e-6) failures.push(`${name} ${id} ${zoom.preset}@${zoom.atSec} t=${t.toFixed(3)}: region ${worst.toFixed(3)} px, window ${windowMoved}`);
            }
          }
        }
      }
      expect(failures.slice(0, 8)).toEqual([]);
    });
  }

  it('a B-roll zoom kept under video settings and its box keys convert too, matching the box motion of before', () => {
    const base = project(PORTRAIT, LANDSCAPE);
    const rows = [{ frame: 30, x: 0, y: 0.5, w: 1, h: 0.5 }, { frame: 90, x: 0.1, y: 0.1, w: 0.8, h: 0.4 }];
    const migrated = parseEditorDocumentV2(legacy(base, 'pic', (clip) => {
      clip.box = { x: 0, y: 0, w: 1, h: 0.5 };
      clip.video = { zoom: { preset: 'instant', atSec: 1, scale: 1.5 } };
      clip.keyframes = { box: rows, opacity: [{ frame: 0, value: 0 }, { frame: 10, value: 1 }] };
    }))!;
    const clip = clipOf<MediaTimelineClip>(migrated, 'pic');
    expect(clip).not.toHaveProperty('video');
    expect(clip.keyframes!.opacity).toHaveLength(2);
    expect(clip.keyframes).not.toHaveProperty('box');
    const referenceBox = (frame: number) => {
      const ordered = [{ frame: 0, x: 0, y: 0, w: 1, h: 0.5 }, ...rows];
      if (frame >= ordered.at(-1)!.frame) return ordered.at(-1)!;
      const right = ordered.findIndex((row) => row.frame > frame);
      const l = ordered[right - 1]!;
      const r = ordered[right]!;
      const p = (frame - l.frame) / (r.frame - l.frame);
      return { x: l.x + (r.x - l.x) * p, y: l.y + (r.y - l.y) * p, w: l.w + (r.w - l.w) * p, h: l.h + (r.h - l.h) * p };
    };
    for (let frame = 0; frame < 150; frame += 7) {
      const box = placementAt(clip, frame).box!;
      const expected = referenceBox(frame);
      for (const key of ['x', 'y', 'w', 'h'] as const) expect(box[key], `frame ${frame} ${key}`).toBeCloseTo(expected[key], 3);
    }
    expect(placementAt(clip, 29).crop).toEqual(placementAt(clip, 0).crop);
    expect(placementAt(clip, 30).crop!.w).toBeCloseTo(placementAt(clip, 0).crop!.w / 1.5, 3);
  });

  it('runs once: a converted project parses to itself and a project without old fields is returned as it is', () => {
    const base = project(PORTRAIT, LANDSCAPE);
    expect(withPlacementKeys(base)).toBe(base);
    const once = parseEditorDocumentV2(legacy(base, 'spine', (clip) => { (clip.properties as Record<string, unknown>).zoom = { preset: 'punch', atSec: 1, scale: 1.3 }; }))!;
    expect(withPlacementKeys(once)).toBe(once);
    expect(parseEditorDocumentV2(JSON.parse(JSON.stringify(once)))).toEqual(once);
  });
});

describe('camera moves are shortcuts that write keys', () => {
  it('reads a written move back, and nothing else', () => {
    const placement = {};
    const move = { preset: 'punch' as const, atFrame: 30, durationFrames: 60, scale: 1.33, anchorY: 0.4 };
    const keys = cameraMoveKeys(placement, LANDSCAPE, PORTRAIT, 30, 300, move);
    expect(describeCameraMove(keys, placement, LANDSCAPE, PORTRAIT, 30, 300)).toEqual({ ...move, anchorX: 0.5 });
    const toEnd = cameraMoveKeys(placement, LANDSCAPE, PORTRAIT, 30, 300, { preset: 'slow-push', atFrame: 0, scale: 1.15 });
    expect(describeCameraMove(toEnd, placement, LANDSCAPE, PORTRAIT, 30, 300)).toEqual({ preset: 'slow-push', atFrame: 0, scale: 1.15, anchorX: 0.5, anchorY: 0.5 });
    expect(describeCameraMove([...keys, { frame: 200, box: A }], placement, LANDSCAPE, PORTRAIT, 30, 300)).toBeNull();
    expect(describeCameraMove([{ frame: 0, crop: { x: 0.1, y: 0, w: 0.2, h: 0.9 } }, { frame: 9, crop: B }], placement, LANDSCAPE, PORTRAIT, 30, 300)).toBeNull();
  });
});

describe('splitting a clip splits its keys', () => {
  const keys: PlacementKey[] = [
    { frame: 30, crop: { x: 0.2, y: 0.2, w: 0.6, h: 0.6 }, ease: 'out' },
    { frame: 60, crop: { x: 0.3, y: 0.25, w: 0.4, h: 0.4 } },
    { frame: 90, box: { x: 0, y: 0, w: 1, h: 1 } },
    { frame: 150, box: { x: 0.5, y: 0.5, w: 0.5, h: 0.5 } },
  ];
  const clip = { keyframes: { placement: keys } };
  const close = (a: ClipPlacement, b: ClipPlacement) => {
    for (const rect of ['box', 'crop'] as const) {
      if (!a[rect] && !b[rect]) continue;
      for (const key of ['x', 'y', 'w', 'h'] as const) expect(a[rect]![key]).toBeCloseTo(b[rect]![key], 3);
    }
  };

  it('each part shows what the whole showed at its edges, and exactly through linear spans', () => {
    for (const at of [45, 75, 120, 170]) {
      const left = { keyframes: { placement: placementKeysInSpan(clip, 0, at)! } };
      const right = { keyframes: { placement: placementKeysInSpan(clip, at, 200)! } };
      close(placementAt(left, at), placementAt(clip, at));
      close(placementAt(right, 0), placementAt(clip, at));
      close(placementAt(left, 0), placementAt(clip, 0));
      for (const frame of [100, 130, 160, 190]) if (frame >= at && at >= 60) close(placementAt(right, frame - at), placementAt(clip, frame));
      for (const frame of [65, 100, 110]) if (frame < at && at >= 60) close(placementAt(left, frame), placementAt(clip, frame));
    }
  });

  it('a split through the editor keeps the picture of both halves', () => {
    const base = project(PORTRAIT, LANDSCAPE);
    const keyed = applyEditorCommand(base, { type: 'clip.patch', trackId: base.semantics.primaryNarrativeTrackId, clipId: 'spine', patch: { placementKeys: keys } });
    expect(keyed.ok).toBe(true);
    if (!keyed.ok) return;
    const split = runAgentTimelineTool(keyed.document, 'split_clips', { items: [{ clipId: 'spine', atFrame: 75 }] });
    expect(split.ok, JSON.stringify(split)).toBe(true);
    const spine = split.document!.timeline.tracks.find((track) => track.id === split.document!.semantics.primaryNarrativeTrackId)!.clips as NarrativeTimelineClip[];
    expect(spine).toHaveLength(2);
    const original = clipOf<NarrativeTimelineClip>(keyed.document, 'spine');
    close(placementAt(spine[0]!, 74), placementAt(original, 74));
    close(placementAt(spine[1]!, 0), placementAt(original, 75));
    close(placementAt(spine[1]!, 60), placementAt(original, 135));
  });
});
