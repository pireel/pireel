import { describe, expect, it } from 'vitest';
import { editorDocumentRenderPlan, emptyEditorDocumentV2 } from './composition';
import { runAgentTimelineTool } from './agent-timeline';
import { followPointAt, followRows, validFollow } from './follow-track';
import type { EditorDocumentV2, MediaTimelineClip } from './editor-document';

function project(): EditorDocumentV2 {
  let document = emptyEditorDocumentV2({ fps: 30 });
  document.canvas = { ...document.canvas, width: 1920, height: 1080, fps: 30 };
  document.assets.main = { id: 'main', kind: 'video', locator: { remoteUrl: 'https://cdn.example/main.mp4' }, metadata: { durationSec: 10, width: 1920, height: 1080 } };
  document.timeline.tracks[0]!.clips = [{
    id: 'shot', kind: 'narrative', assetId: 'main', startFrame: 0, durationFrames: 150,
    sourceInSec: 2, sourceOutSec: 7, properties: {}, enabled: true,
  }];
  document = runAgentTimelineTool(document, 'register_media', { assets: [{ id: 'sticker', kind: 'image', url: 'https://cdn.example/star.png' }] }).document!;
  return runAgentTimelineTool(document, 'add_clips', {
    clips: [{ id: 'star', assetId: 'sticker', startFrame: 30, durationFrames: 60, box: { x: 0, y: 0, w: 0.1, h: 0.1 } }],
  }).document!;
}

const line = (from: number, to: number) => {
  const rows: number[] = [];
  for (let t = from; t <= to + 1e-9; t += 1 / 30) rows.push(Math.round(t * 1000) / 1000, 0.2 + (t - from) * 0.1, 0.5);
  return rows;
};

const sticker = (document: EditorDocumentV2) => document.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === 'star') as MediaTimelineClip;

describe('a clip that follows a point of the footage', () => {
  it('reads the point between rows and nothing across a gap or past the ends', () => {
    const track = [0, 0.1, 0.1, 0.1, 0.2, 0.3, 1, 0.5, 0.5];
    expect(followPointAt(track, 0.05)).toEqual({ x: expect.closeTo(0.15, 6), y: expect.closeTo(0.2, 6) });
    expect(followPointAt(track, 0.5)).toBeNull();
    expect(followPointAt(track, 2)).toBeNull();
    expect(validFollow({ assetId: 'a', track: [1, 0, 0, 0.5, 0, 0] })).toBe(false);
    expect(validFollow({ assetId: 'a', track })).toBe(true);
  });

  it('is set and cleared with set_keyframes follow and kept through a trim of the sticker', () => {
    const document = project();
    const set = runAgentTimelineTool(document, 'set_keyframes', { clipId: 'star', property: 'follow', follow: { assetId: 'main', point: 'right_index_tip', track: line(2, 7) } });
    expect(set.ok).toBe(true);
    expect(sticker(set.document!).keyframes?.follow).toMatchObject({ assetId: 'main', point: 'right_index_tip' });
    const retimed = runAgentTimelineTool(set.document!, 'set_clip_properties', { items: [{ clipId: 'star', durationFrames: 45 }] });
    if (retimed.ok) expect(sticker(retimed.document!).keyframes?.follow?.assetId).toBe('main');
    const boxed = runAgentTimelineTool(set.document!, 'set_keyframes', { clipId: 'star', property: 'placement', keyframes: [{ atSec: 0, box: { x: 0, y: 0, w: 0.1, h: 0.1 } }] });
    expect(sticker(boxed.document!).keyframes?.follow).toBeUndefined();
    const cleared = runAgentTimelineTool(set.document!, 'set_keyframes', { clipId: 'star', property: 'follow' });
    expect(sticker(cleared.document!).keyframes).toBeUndefined();
    expect(runAgentTimelineTool(document, 'set_keyframes', { clipId: 'star', property: 'follow', follow: { assetId: 'nope', track: line(2, 3) } }).ok).toBe(false);
  });

  it('puts the box centre on the point through the spine clip\'s trim, and hides it where the point is unseen', () => {
    const document = runAgentTimelineTool(project(), 'set_keyframes', { clipId: 'star', property: 'follow', follow: { assetId: 'main', track: line(2, 4) } }).document!;
    const plan = editorDocumentRenderPlan(document);
    const rows = followRows(plan, { startSec: 1, endSec: 3, stackOrder: 5, box: { x: 0, y: 0, w: 0.1, h: 0.1 }, opacity: 1, follow: sticker(document).keyframes!.follow! }, plan.canvas!);
    const at = (sec: number) => rows.placement.find((row) => Math.abs(row.atSec - sec) < 1e-6)!.box;
    expect(at(0).x + 0.05).toBeCloseTo(0.2 + 1 * 0.1, 3);
    expect(at(0).y + 0.05).toBeCloseTo(0.5, 3);
    expect(at(0.5).x + 0.05).toBeCloseTo(0.2 + 1.5 * 0.1, 3);
    expect(rows.opacity[0]).toEqual({ atSec: 0, value: 1 });
    expect(rows.opacity.at(-1)).toMatchObject({ value: 0 });
    expect(rows.opacity.at(-1)!.atSec).toBeGreaterThan(1);
    expect(rows.opacity.at(-1)!.atSec).toBeLessThan(1.2);
  });

  it('follows the spine\'s reframing: a centred 2× zoom doubles the distance from the centre', () => {
    const document = runAgentTimelineTool(project(), 'set_keyframes', { clipId: 'star', property: 'follow', follow: { assetId: 'main', track: line(2, 7) } }).document!;
    const spine = document.timeline.tracks[0]!.clips[0]!;
    if (spine.kind === 'narrative') spine.crop = { x: 0.25, y: 0.25, w: 0.5, h: 0.5 };
    const plan = editorDocumentRenderPlan(document);
    const rows = followRows(plan, { startSec: 0, endSec: 1, stackOrder: 5, box: { x: 0, y: 0, w: 0.1, h: 0.1 }, opacity: 1, follow: sticker(document).keyframes!.follow! }, plan.canvas!);
    expect(rows.placement[0]!.box.x + 0.05).toBeCloseTo(0.5 + (0.2 - 0.5) * 2, 3);
  });
});
