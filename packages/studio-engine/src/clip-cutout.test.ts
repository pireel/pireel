import { describe, expect, it } from 'vitest';
import { runAgentTimelineTool } from '@pireel/studio-engine/agent-timeline';
import { renderV3State } from '@pireel/studio-engine/agent-surface-v3/state';
import { clipCutout, setClipCutout } from '@pireel/studio-engine/clip-cutout';
import { emptyEditorDocumentV2, type EditorDocumentV2, type MediaTimelineClip, type NarrativeTimelineClip } from '@pireel/studio-engine/editor-document';
import type { EditorTrack, TimelineClip } from '@pireel/studio-engine/editor-document/types';
import { normalizeCommittedDocument } from '@pireel/studio-engine/document-transaction';
import { isObjectMatte, objectMatteKey, type ObjectMatte } from '@pireel/studio-engine/object-matte';

function talk(): EditorDocumentV2 {
  let document = emptyEditorDocumentV2({ width: 1280, height: 720, fps: 30 });
  document = runAgentTimelineTool(document, 'register_media', { assets: [
    { id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 20, width: 1280, height: 720, hasAudio: true },
    { id: 'room', kind: 'image', url: 'https://cdn.example/room.jpg', width: 1280, height: 720 },
    { id: 'shop', kind: 'video', url: 'https://cdn.example/shop.mp4', durationSec: 20, width: 1280, height: 720, hasAudio: true },
  ] }).document!;
  return runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'spine', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 300 }] }).document!;
}

const all = (document: EditorDocumentV2) => document.timeline.tracks.flatMap((track) => track.clips.map((clip) => ({ track, clip })));
const clip = <T>(document: EditorDocumentV2, id: string) => all(document).find((entry) => entry.clip.id === id)?.clip as T;

async function cup(): Promise<ObjectMatte> {
  const job = { from: 0, to: 11, objects: [{ prompts: [{ t: 2, box: { x: 0.1, y: 0.4, w: 0.15, h: 0.25 } }] }] };
  return { key: await objectMatteKey('pireel2:00000000000000000000000000000000:1', job), sig: 'pireel2:00000000000000000000000000000000:1', ...job };
}

describe('chosen objects on a clip', () => {
  it('names a selection the same way for the same prompts', async () => {
    const a = await cup();
    const b = await cup();
    expect(a.key).toMatch(/^[0-9a-f]{32}$/);
    expect(a.key).toBe(b.key);
    expect(isObjectMatte(a)).toBe(true);
    const moved = { ...a, objects: [{ prompts: [{ t: 2, box: { x: 0.11, y: 0.4, w: 0.15, h: 0.25 } }] }] };
    expect(await objectMatteKey(a.sig, moved)).not.toBe(a.key);
    expect(isObjectMatte({ ...a, objects: [{ prompts: [{ t: 2 }] }] })).toBe(false);
  });

  it('keeps people and objects on a B-roll clip, and clears both when the cutout goes', async () => {
    const added = runAgentTimelineTool(talk(), 'add_clips', { clips: [{ id: 'guest', assetId: 'shop', role: 'broll', startFrame: 0, durationFrames: 90 }] });
    expect(added.ok, JSON.stringify(added)).toBe(true);
    const withGuest = added.document!;
    const matte = await cup();
    const chosen = setClipCutout(withGuest, 'guest', { people: false, objects: matte });
    expect(chosen.ok).toBe(true);
    const guest = clip<MediaTimelineClip>(chosen.ok ? chosen.document : withGuest, 'guest');
    expect(guest.video).toMatchObject({ objectMatte: { key: matte.key } });
    expect(guest.video).not.toHaveProperty('personMatte');
    const people = runAgentTimelineTool(chosen.ok ? chosen.document : withGuest, 'set_clip_properties', { items: [{ clipId: 'guest', cutout: true }] });
    expect(clipCutout(clip(people.document!, 'guest'))).toMatchObject({ people: true, objects: { key: matte.key } });
    const view = renderV3State(people.document!).tracks.flatMap((track) => track.clips ?? []).find((entry) => entry.id === 'guest');
    expect(view?.cutout).toEqual({ people: true, objects: [{ prompts: 1 }], tracked: [0, 11] });
    const off = runAgentTimelineTool(people.document!, 'set_clip_properties', { items: [{ clipId: 'guest', cutout: false }] });
    expect(clipCutout(clip(off.document!, 'guest'))).toBeNull();
    expect(setClipCutout(withGuest, 'nope', null).ok).toBe(false);
  });

  it('puts the cut-out copy of a backdrop where the spine is framed', () => {
    const framed = runAgentTimelineTool(talk(), 'set_clip_framing', { items: [{ clipId: 'spine', box: { x: 0.3, y: 0.2, w: 0.6, h: 0.6 }, radius: 0.02 }] });
    expect(framed.ok, JSON.stringify(framed)).toBe(true);
    const withRoom = runAgentTimelineTool(framed.document!, 'add_clips', { clips: [{ id: 'bg', assetId: 'room', role: 'broll', startFrame: 30, durationFrames: 60, pip: { layout: 'none' } }] }).document!;
    const laid = runAgentTimelineTool(withRoom, 'set_clip_framing', { items: [{ clipId: 'bg', pip: { layout: 'backdrop' } }] }).document!;
    const spine = clip<NarrativeTimelineClip>(laid, 'spine');
    const copy = clip<MediaTimelineClip>(laid, 'spine-cutout');
    expect(spine).toMatchObject({ startFrame: 0, durationFrames: 300, box: { x: 0.3, y: 0.2, w: 0.6, h: 0.6 }, radius: 0.02 });
    expect(copy.box).toEqual(spine.box);
    expect(copy.crop).toEqual(spine.crop);
    expect(copy.radius).toEqual(spine.radius);
    expect(copy).toMatchObject({ assetId: 'cam', startFrame: 30, durationFrames: 60, sourceInSec: 1, sourceOutSec: 3, video: { personMatte: true, audioMuted: true } });
  });
});

function titled(document: EditorDocumentV2, startFrame = 60, durationFrames = 120): EditorDocumentV2 {
  const title = {
    id: 'title', kind: 'graphic', startFrame, durationFrames, enabled: true, anchor: { type: 'timeline' },
    block: { templateId: 'custom', label: 'Big word', slots: { innerHtml: '<div style="font-size:300px">BIG</div>', timelineBody: '' }, box: { x: 0, y: 0.2, w: 1, h: 0.5 } },
  } as unknown as TimelineClip;
  const lane = { id: 'gfx', type: 'graphics', role: 'graphics', name: 'Graphics', stackOrder: 10, muted: false, hidden: false, locked: false, syncLocked: false, clips: [title] } as unknown as EditorTrack;
  return { ...document, timeline: { ...document.timeline, tracks: [...document.timeline.tracks, lane] } };
}

describe('a cut-out copy of a talk clip', () => {
  const trackOf = (document: EditorDocumentV2, id: string) => document.timeline.tracks.find((track) => track.clips.some((item) => item.id === id))!;
  const run = (document: EditorDocumentV2, tool: string, input: Record<string, unknown>) => {
    const result = runAgentTimelineTool(document, tool, input);
    expect(result.ok, JSON.stringify(result)).toBe(true);
    return result.document!;
  };

  it('is an ordinary picture clip on a lane just over the talk, framed like it, and the talk is left as it is', () => {
    const framed = runAgentTimelineTool(talk(), 'set_clip_framing', { items: [{ clipId: 'spine', preset: { kind: 'zoom', scale: 1.2, anchorX: 0.6 } }] }).document!;
    const placed = runAgentTimelineTool(framed, 'add_clips', { clips: [{ id: 'away', assetId: 'shop', role: 'broll', startFrame: 100, durationFrames: 30, pip: { layout: 'none' } }] }).document!;
    const cut = runAgentTimelineTool(placed, 'set_clip_properties', { items: [{ clipId: 'spine', cutout: true }] });
    expect(cut.ok, JSON.stringify(cut)).toBe(true);
    expect(cut.data).toMatchObject({ cutoutCopies: [{ of: 'spine', clipId: 'spine-cutout' }] });
    const laid = cut.document!;
    const lane = trackOf(laid, 'spine-cutout');
    expect(lane).toMatchObject({ type: 'visual', role: 'broll' });
    expect(lane.stackOrder).toBeGreaterThan(trackOf(laid, 'spine').stackOrder);
    expect(lane.stackOrder).toBeLessThan(trackOf(laid, 'away').stackOrder);
    const spine = clip<NarrativeTimelineClip>(laid, 'spine');
    expect(spine).toEqual(clip<NarrativeTimelineClip>(placed, 'spine'));
    const copy = clip<MediaTimelineClip>(laid, 'spine-cutout');
    expect(copy).toMatchObject({ kind: 'media', assetId: 'cam', startFrame: 0, durationFrames: 300, sourceInSec: spine.sourceInSec, sourceOutSec: spine.sourceOutSec, video: { personMatte: true, audioMuted: true } });
    expect(copy.crop).toEqual(spine.crop);
    expect(copy.crop).toBeDefined();
    expect(clipCutout(copy)).toEqual({ people: true });
    expect(renderV3State(laid).tracks.flatMap((track) => track.clips ?? []).find((entry) => entry.id === 'spine-cutout')).toMatchObject({ kind: 'media', cutout: true });
    const twice = run(laid, 'set_clip_properties', { items: [{ clipId: 'spine', cutout: true }] });
    expect(all(twice).map((entry) => entry.clip.id)).toContain('spine-cutout-2');
    expect(runAgentTimelineTool(laid, 'set_clip_properties', { items: [{ clipId: 'spine', cutout: false }] }).ok).toBe(false);
  });

  it('is moved, trimmed, shown whole and removed like any clip, and the talk never changes with it', () => {
    const laid = run(talk(), 'set_clip_properties', { items: [{ clipId: 'spine', cutout: true }] });
    const spine = clip<NarrativeTimelineClip>(laid, 'spine');
    const moved = run(laid, 'move_clips', { items: [{ clipId: 'spine-cutout', startFrame: 30 }] });
    expect(clip<MediaTimelineClip>(moved, 'spine-cutout').startFrame).toBe(30);
    const trimmed = run(laid, 'set_clip_properties', { items: [{ clipId: 'spine-cutout', source: [1, 4] }] });
    expect(clip<MediaTimelineClip>(trimmed, 'spine-cutout')).toMatchObject({ sourceInSec: 1, sourceOutSec: 4 });
    const whole = run(laid, 'set_clip_properties', { items: [{ clipId: 'spine-cutout', cutout: false }] });
    expect(clipCutout(clip<MediaTimelineClip>(whole, 'spine-cutout'))).toBeNull();
    const gone = run(laid, 'remove_clips', { clipIds: ['spine-cutout'] });
    expect(all(gone).some((entry) => entry.clip.id === 'spine-cutout')).toBe(false);
    for (const document of [moved, trimmed, whole, gone]) expect(clip<NarrativeTimelineClip>(document, 'spine')).toEqual(spine);
    const cut = normalizeCommittedDocument(run(laid, 'ripple_delete_ranges', { ranges: [[60, 90]] }));
    expect(cut.timeline.tracks.every((track) => track.role === 'primaryNarrative' || track.role === 'broll' || track.type !== 'visual')).toBe(true);
  });

  it('shows what lies on the lanes between the talk and it behind the people, by the order of the lanes alone', () => {
    const placed = titled(runAgentTimelineTool(talk(), 'add_clips', { clips: [
      { id: 'far', assetId: 'shop', role: 'broll', startFrame: 30, durationFrames: 90, pip: { layout: 'none' } },
      { id: 'near', assetId: 'room', role: 'broll', startFrame: 30, durationFrames: 90, pip: { layout: 'none' } },
      { id: 'ground', assetId: 'room', role: 'broll', startFrame: 0, durationFrames: 300, pip: { layout: 'none' } },
    ] }).document!);
    const cut = run(placed, 'set_clip_properties', { items: [{ clipId: 'spine', cutout: true }] });
    const copyLane = trackOf(cut, 'spine-cutout').id;
    const spineId = cut.semantics.primaryNarrativeTrackId;
    const laid = run(run(run(cut, 'move_clips', { items: [{ clipId: 'far', below: copyLane }] }), 'move_clips', { items: [{ clipId: 'title', below: copyLane }] }), 'move_clips', { items: [{ clipId: 'ground', above: spineId }] });
    const order = (id: string) => trackOf(laid, id).stackOrder;
    expect(order('spine')).toBeLessThan(order('ground'));
    expect(order('ground')).toBeLessThan(order('far'));
    expect(order('far')).toBeLessThan(order('title'));
    expect(order('title')).toBeLessThan(order('spine-cutout'));
    expect(order('near')).toBeGreaterThan(order('spine-cutout'));
    expect(trackOf(laid, 'title').type).toBe('graphics');
    const added = run(laid, 'add_clips', { clips: [{ id: 'cutaway', assetId: 'shop', role: 'broll', startFrame: 200, durationFrames: 30, pip: { layout: 'none' } }] });
    expect(trackOf(added, 'cutaway').stackOrder).toBeGreaterThan(trackOf(added, 'spine-cutout').stackOrder);
    const back = run(laid, 'move_clips', { items: [{ clipId: 'far', above: copyLane }] });
    expect(trackOf(back, 'far').stackOrder).toBeGreaterThan(trackOf(back, 'spine-cutout').stackOrder);
  });
});
