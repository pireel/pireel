import { describe, expect, it } from 'vitest';
import { runAgentTimelineTool } from '@pireel/studio-engine/agent-timeline';
import { clipCutout, cutOutCopy } from '@pireel/studio-engine/clip-cutout';
import { emptyEditorDocumentV2, type EditorDocumentV2 } from '@pireel/studio-engine/editor-document';
import { applySelection, locateSelection, maskReading, outlinedVisualIds, outlineReading, parsePicks, plannedMatte, selectionReport } from '@pireel/studio-ui/object-select';

const SIG = 'pireel2:0123456789abcdef0123456789abcdef:42';

function cutOut(document: EditorDocumentV2): { document: EditorDocumentV2; clipId: string } {
  const copy = cutOutCopy(document, 'spine');
  if (!copy.ok) throw new Error(copy.error);
  return { document: copy.document, clipId: copy.clipId };
}

function clipOf(document: EditorDocumentV2, clipId: string) {
  return document.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === clipId)!;
}

function talk(): EditorDocumentV2 {
  let document = emptyEditorDocumentV2({ width: 1280, height: 720, fps: 30 });
  document = runAgentTimelineTool(document, 'register_media', { assets: [
    { id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 20, width: 1280, height: 720, hasAudio: true },
    { id: 'room', kind: 'image', url: 'https://cdn.example/room.jpg', width: 1280, height: 720 },
  ] }).document!;
  document = { ...document, assets: { ...document.assets, cam: { ...document.assets.cam!, locator: { ...document.assets.cam!.locator, localSig: SIG } } } };
  return runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'spine', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 300, source: [2, 12] }] }).document!;
}

describe('choosing objects to keep', () => {
  it('reads the source moment of a timeline frame and refuses what cannot be cut out', () => {
    const { document, clipId } = cutOut(talk());
    const located = locateSelection(document, clipId, 150);
    expect(located.ok && located.target).toMatchObject({ sig: SIG, frame: 150, durationSec: 20, clip: { id: clipId } });
    expect(located.ok && located.target.srcT).toBeCloseTo(2 + 150.5 / 30);
    expect(locateSelection(document, clipId, 300)).toMatchObject({ ok: false });
    expect(locateSelection(document, 'nope')).toMatchObject({ ok: false });
    expect(locateSelection(document, 'spine', 150)).toMatchObject({ ok: false, error: expect.stringContaining('story-spine clip'), fix: expect.stringContaining('select_objects') });
    const withRoom = runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'bg', assetId: 'room', role: 'broll', startFrame: 0, durationFrames: 30 }] }).document!;
    expect(locateSelection(withRoom, 'bg')).toMatchObject({ ok: false, fix: expect.stringContaining('subject-cutout') });
  });

  it('takes boxes and points in 0–1 and nothing else', () => {
    expect(parsePicks([{ box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } }, { points: [{ x: 0.5, y: 0.5 }, { x: 0.6, y: 0.5, keep: false }] }])).toEqual({ picks: [
      { box: { x: 0.1, y: 0.2, w: 0.3, h: 0.4 } },
      { points: [{ x: 0.5, y: 0.5, keep: true }, { x: 0.6, y: 0.5, keep: false }] },
    ] });
    expect(parsePicks([{ box: { x: 1.2, y: 0, w: 0.1, h: 0.1 } }])).toHaveProperty('error');
    expect(parsePicks([{}])).toHaveProperty('error');
    const nine = parsePicks(Array.from({ length: 9 }, () => ({ points: [{ x: 0.5, y: 0.5 }] })));
    expect('picks' in nine && nine.picks).toHaveLength(9);
  });

  it('tracks a little past the clip, adds to an earlier choice, and keeps people when asked', async () => {
    const { document, clipId } = cutOut(talk());
    const located = locateSelection(document, clipId, 30);
    if (!located.ok) throw new Error(located.error);
    const first = await plannedMatte(located.target, [{ box: { x: 0.1, y: 0.4, w: 0.2, h: 0.3 } }], 'replace');
    expect(first).toMatchObject({ sig: SIG, from: 1, to: 13, objects: [{ prompts: [{ box: { x: 0.1 } }] }] });
    const chosen = applySelection(document, clipId, first, true);
    expect(chosen.ok).toBe(true);
    const cut = chosen.ok ? chosen.document : document;
    expect(clipCutout(clipOf(cut, clipId))).toMatchObject({ people: true, objects: { key: first!.key } });
    const again = locateSelection(cut, clipId, 200);
    if (!again.ok) throw new Error(again.error);
    const added = await plannedMatte(again.target, [{ points: [{ x: 0.8, y: 0.8, keep: true }] }], 'add');
    expect(added?.objects).toHaveLength(2);
    expect(added?.key).not.toBe(first!.key);
    expect(outlinedVisualIds(cut, [clipId, 'spine'])).toEqual([clipId]);
    expect(outlineReading(cut, [clipId, 'spine', 'nope'], { [clipId]: 0.42 })).toEqual({ [clipId]: { keptShareOfPicture: 0.42 }, spine: 'not drawn cut out at this frame', nope: 'not drawn cut out at this frame' });
    const report = selectionReport(again.target, added!, { key: added!.key, from: 1, step: 1 / 30, count: 360, objects: [
      { present: 360, lost: [], prompts: [{ t: located.target.srcT, coverage: 0.05, box: { x: 0.1, y: 0.4, w: 0.2, h: 0.3 } }] },
      { present: 300, lost: [[8, 10]], prompts: [{ t: again.target.srcT, coverage: 0.01, box: { x: 0.78, y: 0.78, w: 0.05, h: 0.05 } }] },
    ] }, 'done');
    expect(report.objects[1]).toMatchObject({ coverage: 0.01, lostFrames: [[180, 240]] });
    const off = applySelection(cut, clipId, null, false);
    expect(off.ok && clipCutout(clipOf(off.document, clipId))).toBeNull();
    expect(applySelection(cut, 'spine', null, true)).toMatchObject({ ok: false });
  });

  it('reads the share and box of a mask', () => {
    const alpha = new Uint8Array(16 * 16);
    for (let y = 4; y < 8; y++) alpha.fill(255, y * 16 + 2, y * 16 + 6);
    expect(maskReading(alpha, 16)).toEqual({ coverage: 0.063, box: { x: 0.125, y: 0.25, w: 0.25, h: 0.25 } });
    expect(maskReading(null, 16)).toEqual({ coverage: 0, box: null });
  });
});
