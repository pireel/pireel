import { describe, expect, it } from 'vitest';
import { runAgentTimelineTool, setClipPatches } from '@pireel/studio-engine/agent-timeline';
import { emptyEditorDocumentV2, type EditorDocumentV2, type MediaTimelineClip, type NarrativeTimelineClip } from '@pireel/studio-engine/editor-document';
import { renderV3State } from '@pireel/studio-engine/agent-surface-v3/state';
import { cornerPlacement, fittedPlacement, halfPlacement, zoomedPlacement } from '@pireel/studio-engine/placement';

const PORTRAIT = { width: 1080, height: 1920 };
const LANDSCAPE = { width: 1920, height: 1080 };

function project(): EditorDocumentV2 {
  let document = emptyEditorDocumentV2({ width: 1080, height: 1920, fps: 30 });
  document = runAgentTimelineTool(document, 'register_media', { assets: [
    { id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 10, width: 1920, height: 1080, hasAudio: true },
    { id: 'photo', kind: 'image', url: 'https://cdn.example/photo.png', width: 1920, height: 1080 },
  ] }).document!;
  const placed = runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'spine', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 150 }] });
  expect(placed.ok, JSON.stringify(placed)).toBe(true);
  const set = runAgentTimelineTool(placed.document!, 'set_canvas', { width: 1080, height: 1920 });
  return set.document ?? placed.document!;
}

const clipOf = <T extends NarrativeTimelineClip | MediaTimelineClip>(document: EditorDocumentV2, id: string) =>
  document.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === id) as T;
const placementOf = (clip: NarrativeTimelineClip | MediaTimelineClip) => ({ ...(clip.box ? { box: clip.box } : {}), ...(clip.crop ? { crop: clip.crop } : {}), ...(clip.radius ? { radius: clip.radius } : {}) });
const frame = (document: EditorDocumentV2, item: Record<string, unknown>) => {
  const result = runAgentTimelineTool(document, 'set_clip_framing', { items: [{ clipId: 'spine', ...item }] });
  expect(result.ok, JSON.stringify(result)).toBe(true);
  return result;
};

describe('set_clip_framing on a picture clip', () => {
  it('applies each preset and reports which one the clip is in', () => {
    const document = project();
    const zoom = frame(document, { preset: { kind: 'zoom', scale: 2, anchorX: 0.3, anchorY: 0.6 } });
    expect(placementOf(clipOf(zoom.document!, 'spine'))).toEqual(zoomedPlacement(LANDSCAPE, PORTRAIT, { scale: 2, anchorX: 0.3, anchorY: 0.6 }));
    expect(JSON.stringify(zoom.data)).toContain('"kind":"zoom"');

    const corner = frame(document, { preset: { kind: 'corner', position: 'top-left', width: 0.4 } });
    expect(placementOf(clipOf(corner.document!, 'spine'))).toEqual(cornerPlacement(LANDSCAPE, PORTRAIT, { position: 'top-left', width: 0.4, radius: 0.03 }));
    expect(JSON.stringify(corner.data)).toContain('"position":"top-left"');

    const half = frame(document, { preset: { kind: 'half', side: 'bottom', size: 0.6, focus: 0.2 } });
    expect(placementOf(clipOf(half.document!, 'spine'))).toEqual(halfPlacement(LANDSCAPE, PORTRAIT, { side: 'bottom', size: 0.6, focus: 0.2 }));

    const full = frame(half.document!, { preset: { kind: 'full' } });
    expect(placementOf(clipOf(full.document!, 'spine'))).toEqual({});
  });

  it('fits the source into a box, cover around an anchor or contain', () => {
    const document = project();
    const area = { x: 0, y: 0.5, w: 1, h: 0.5 };
    const cover = frame(document, { fit: 'cover', box: area, anchorX: 0.8 });
    expect(placementOf(clipOf(cover.document!, 'spine'))).toEqual(fittedPlacement(LANDSCAPE, PORTRAIT, { fit: 'cover', area, anchorX: 0.8 }));
    const contain = frame(document, { fit: 'contain' });
    expect(placementOf(clipOf(contain.document!, 'spine'))).toEqual(fittedPlacement(LANDSCAPE, PORTRAIT, { fit: 'contain' }));
    expect(clipOf(contain.document!, 'spine').box!.w).toBe(1);
  });

  it('takes box, crop and radius exactly: box keeps the crop, crop null resets it', () => {
    const document = project();
    const cropped = frame(document, { crop: { x: 0.1, y: 0.2, w: 0.3, h: 0.6 }, radius: 0.02 });
    expect(placementOf(clipOf(cropped.document!, 'spine'))).toEqual({ crop: { x: 0.1, y: 0.2, w: 0.3, h: 0.6 }, radius: 0.02 });
    const moved = frame(cropped.document!, { box: { x: 0.5, y: 0.5, w: 0.4, h: 0.3 } });
    expect(placementOf(clipOf(moved.document!, 'spine'))).toEqual({ box: { x: 0.5, y: 0.5, w: 0.4, h: 0.3 }, crop: { x: 0.1, y: 0.2, w: 0.3, h: 0.6 }, radius: 0.02 });
    const reset = frame(moved.document!, { crop: null, radius: null });
    expect(placementOf(clipOf(reset.document!, 'spine'))).toEqual({ box: { x: 0.5, y: 0.5, w: 0.4, h: 0.3 } });
    const spine = renderV3State(moved.document!).tracks.flatMap((track) => track.clips ?? []).find((clip) => clip.id === 'spine')!;
    expect(spine).toMatchObject({ box: { x: 0.5, y: 0.5, w: 0.4, h: 0.3 }, crop: { x: 0.1, y: 0.2, w: 0.3, h: 0.6 }, radius: 0.02 });
    expect(spine).not.toHaveProperty('treatment');
  });

  it('frames a B-roll image the same way', () => {
    const placed = runAgentTimelineTool(project(), 'add_clips', { clips: [{ id: 'pic', assetId: 'photo', role: 'broll', startFrame: 0, durationFrames: 60, pip: { layout: 'none' } }] });
    expect(placed.ok, JSON.stringify(placed)).toBe(true);
    const framed = runAgentTimelineTool(placed.document!, 'set_clip_framing', { items: [{ clipId: 'pic', preset: { kind: 'corner', position: 'bottom-right', width: 0.5 } }] });
    expect(framed.ok, JSON.stringify(framed)).toBe(true);
    expect(placementOf(clipOf(framed.document!, 'pic'))).toEqual(cornerPlacement(LANDSCAPE, PORTRAIT, { position: 'bottom-right', width: 0.5, radius: 0.03 }));
  });

  it('keeps a B-roll still\'s push through a presenter layout, and says what an inset removed', () => {
    const placed = runAgentTimelineTool(project(), 'add_clips', { clips: [{ id: 'pic', assetId: 'photo', role: 'broll', startFrame: 0, durationFrames: 60, pip: { layout: 'none' } }] });
    expect(placed.ok, JSON.stringify(placed)).toBe(true);
    const pushed = runAgentTimelineTool(placed.document!, 'set_clip_framing', { items: [{ clipId: 'pic', zoom: { preset: 'slow-push', scale: 1.3 } }] });
    expect(pushed.ok, JSON.stringify(pushed)).toBe(true);
    const crops = clipOf<MediaTimelineClip>(pushed.document!, 'pic').keyframes!.placement!;
    expect(crops.map((key) => key.frame)).toEqual([0, 60]);
    const keyed = runAgentTimelineTool(pushed.document!, 'set_keyframes', { clipId: 'pic', property: 'placement', keyframes: [
      ...crops,
      { frame: 0, box: { x: 0, y: 0, w: 1, h: 1 } },
      { atSec: 1.5, box: { x: 0.05, y: 0, w: 1, h: 1 } },
    ] });
    expect(keyed.ok, JSON.stringify(keyed)).toBe(true);
    const moving = keyed.document!;
    expect(clipOf<MediaTimelineClip>(moving, 'pic').keyframes?.placement?.filter((key) => key.box)).toHaveLength(2);
    const presenter = runAgentTimelineTool(moving, 'set_clip_framing', { items: [{ clipId: 'pic', pip: { layout: 'presenter' } }] });
    expect(presenter.ok, JSON.stringify(presenter)).toBe(true);
    expect(clipOf<MediaTimelineClip>(presenter.document!, 'pic').keyframes).toEqual(clipOf<MediaTimelineClip>(moving, 'pic').keyframes);
    expect(JSON.stringify(presenter.data)).not.toContain('droppedKeyframes');
    const inset = runAgentTimelineTool(moving, 'set_clip_framing', { items: [{ clipId: 'pic', pip: { layout: 'inset' } }] });
    expect(inset.ok, JSON.stringify(inset)).toBe(true);
    const kept = clipOf<MediaTimelineClip>(inset.document!, 'pic').keyframes!.placement!;
    expect(kept.every((key) => key.crop && !key.box)).toBe(true);
    expect(inset.data).toMatchObject({ updates: [{ clipId: 'pic', droppedKeyframes: ['box'], note: expect.stringContaining('box keyframes were removed') }] });
  });

  it('writes a zoom as placement keys, reads it back as the zoom, and removes it with none', () => {
    const document = project();
    const punched = frame(document, { zoom: { preset: 'punch', atFrame: 30, durationFrames: 60, scale: 1.25, anchorY: 0.4 } });
    const spine = clipOf<NarrativeTimelineClip>(punched.document!, 'spine');
    const keys = spine.keyframes!.placement!;
    expect(keys.map((key) => [key.frame, key.ease ?? 'linear'])).toEqual([[30, 'out'], [37.5, 'linear'], [82.5, 'in-out'], [90, 'linear']]);
    expect(keys[1]!.crop!.w).toBeCloseTo(keys[0]!.crop!.w / 1.25, 3);
    const view = renderV3State(punched.document!).tracks.flatMap((track) => track.clips ?? []).find((clip) => clip.id === 'spine')!;
    expect(view.zoom).toEqual({ preset: 'punch', atFrame: 30, durationFrames: 60, scale: 1.25, anchorY: 0.4 });
    expect((view.keyframes as { placement: unknown[] }).placement).toHaveLength(4);
    const cleared = frame(punched.document!, { zoom: { preset: 'none' } });
    expect(clipOf<NarrativeTimelineClip>(cleared.document!, 'spine').keyframes).toBeUndefined();
  });

  it('sets the key at atFrame when the clip moves, and the whole clip without it', () => {
    const punched = frame(project(), { zoom: { preset: 'instant', atFrame: 30, scale: 1.5 } });
    const keyed = frame(punched.document!, { atFrame: 60, box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } });
    const keys = clipOf<NarrativeTimelineClip>(keyed.document!, 'spine').keyframes!.placement!;
    expect(keys.find((key) => key.frame === 60)).toMatchObject({ box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } });
    expect(clipOf<NarrativeTimelineClip>(keyed.document!, 'spine').box).toBeUndefined();
    const whole = frame(keyed.document!, { crop: null });
    const left = clipOf<NarrativeTimelineClip>(whole.document!, 'spine').keyframes!.placement!;
    expect(left.every((key) => key.box && !key.crop)).toBe(true);
  });

  it('set_keyframes placement takes frame or atSec, box, crop and ease, and refuses keys without either', () => {
    const document = project();
    const set = runAgentTimelineTool(document, 'set_keyframes', { clipId: 'spine', property: 'placement', keyframes: [
      { frame: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, ease: 'in-out' },
      { atSec: 2, crop: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 } },
    ] });
    expect(set.ok, JSON.stringify(set)).toBe(true);
    expect(clipOf<NarrativeTimelineClip>(set.document!, 'spine').keyframes!.placement).toEqual([
      { frame: 0, crop: { x: 0, y: 0, w: 1, h: 1 }, ease: 'in-out' },
      { frame: 60, crop: { x: 0.25, y: 0.25, w: 0.5, h: 0.5 } },
    ]);
    expect(runAgentTimelineTool(document, 'set_keyframes', { clipId: 'spine', property: 'placement', keyframes: [{ frame: 3 }] }).ok).toBe(false);
    expect(runAgentTimelineTool(document, 'set_keyframes', { clipId: 'spine', property: 'placement', keyframes: [{ frame: 400, crop: { x: 0, y: 0, w: 1, h: 1 } }] }).ok).toBe(false);
    expect(runAgentTimelineTool(document, 'set_keyframes', { clipId: 'spine', property: 'placement', keyframes: [{ frame: 1, crop: { x: 0.5, y: 0, w: 0.8, h: 1 } }] }).ok).toBe(false);
    const cleared = runAgentTimelineTool(set.document!, 'set_keyframes', { clipId: 'spine', property: 'placement', keyframes: [] });
    expect(clipOf<NarrativeTimelineClip>(cleared.document!, 'spine').keyframes).toBeUndefined();
  });

  it('refuses mixed or out-of-range inputs', () => {
    const document = project();
    const refused = (item: Record<string, unknown>) => runAgentTimelineTool(document, 'set_clip_framing', { items: [{ clipId: 'spine', ...item }] }).ok;
    expect(refused({ preset: { kind: 'full' }, crop: null })).toBe(false);
    expect(refused({ preset: { kind: 'zoom', scale: 2 }, box: { x: 0, y: 0, w: 0.5, h: 0.5 } })).toBe(false);
    expect(refused({ anchorX: 0.2 })).toBe(false);
    expect(refused({ box: { x: 0.5, y: 0, w: 0.8, h: 1 } })).toBe(false);
    expect(refused({ crop: { x: 0, y: 0, w: 0, h: 1 } })).toBe(false);
    expect(refused({ preset: { kind: 'zoom', scale: 9 } })).toBe(false);
    expect(refused({ preset: { kind: 'split-l' } })).toBe(false);
    expect(refused({ treatment: 'split-l' })).toBe(false);
  });
});

describe('add_clips fit and anchor', () => {
  it('turn into box and crop when the clip is written', () => {
    const document = project();
    const area = { x: 0.1, y: 0.1, w: 0.5, h: 0.5 };
    const placed = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'cover', assetId: 'photo', role: 'broll', startFrame: 0, durationFrames: 30, box: area, anchorX: 0.9 },
      { id: 'contain', assetId: 'photo', role: 'broll', startFrame: 30, durationFrames: 30, box: area, fit: 'contain', anchorY: 0 },
      { id: 'plain', assetId: 'photo', role: 'broll', startFrame: 60, durationFrames: 30, pip: { layout: 'none' } },
    ] });
    expect(placed.ok, JSON.stringify(placed)).toBe(true);
    expect(placementOf(clipOf(placed.document!, 'cover'))).toEqual(fittedPlacement(LANDSCAPE, PORTRAIT, { fit: 'cover', area, anchorX: 0.9 }));
    expect(placementOf(clipOf(placed.document!, 'contain'))).toEqual(fittedPlacement(LANDSCAPE, PORTRAIT, { fit: 'contain', area, anchorY: 0 }));
    expect(clipOf<MediaTimelineClip>(placed.document!, 'contain').box).toEqual({ x: 0.1, y: 0.1, w: 0.5, h: 0.1582 });
    expect(placementOf(clipOf(placed.document!, 'plain'))).toEqual({});
    for (const id of ['cover', 'contain', 'plain']) {
      const clip = clipOf<MediaTimelineClip>(placed.document!, id) as unknown as Record<string, unknown>;
      expect(clip.fit).toBeUndefined();
      expect(clip.anchorX).toBeUndefined();
    }
  });

  it('places the spine cover around the anchor', () => {
    let document = emptyEditorDocumentV2({ width: 1080, height: 1920, fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [{ id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 10, width: 1920, height: 1080, hasAudio: true }] }).document!;
    const placed = runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'spine', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 150, anchorX: 0.2 }] });
    expect(placed.ok, JSON.stringify(placed)).toBe(true);
    const spine = clipOf<NarrativeTimelineClip>(placed.document!, 'spine');
    expect(placementOf(spine)).toEqual(fittedPlacement(LANDSCAPE, PORTRAIT, { fit: 'cover', anchorX: 0.2 }));
    expect(spine.properties).not.toHaveProperty('preciseFraming');
  });

  it('clip property patches refit the clip in its box from fit and anchor', () => {
    const document = project();
    const area = { x: 0, y: 0, w: 1, h: 0.5 };
    const placed = runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'pic', assetId: 'photo', role: 'broll', startFrame: 0, durationFrames: 30, box: area }] }).document!;
    const refit = setClipPatches(placed, { items: [{ clipId: 'pic', anchorX: 0 }] });
    expect(refit.ok, JSON.stringify(refit)).toBe(true);
    expect(placementOf(clipOf(refit.document!, 'pic'))).toEqual(fittedPlacement(LANDSCAPE, PORTRAIT, { fit: 'cover', area, anchorX: 0 }));
    const contained = setClipPatches(placed, { items: [{ clipId: 'pic', fit: 'contain', box: { x: 0, y: 0.5, w: 1, h: 0.5 } }] });
    expect(contained.ok, JSON.stringify(contained)).toBe(true);
    expect(placementOf(clipOf(contained.document!, 'pic'))).toEqual(fittedPlacement(LANDSCAPE, PORTRAIT, { fit: 'contain', area: { x: 0, y: 0.5, w: 1, h: 0.5 } }));
    const spine = setClipPatches(placed, { items: [{ clipId: 'spine', fit: 'contain' }] });
    expect(spine.ok, JSON.stringify(spine)).toBe(true);
    expect(placementOf(clipOf(spine.document!, 'spine'))).toEqual(fittedPlacement(LANDSCAPE, PORTRAIT, { fit: 'contain' }));
  });
});
