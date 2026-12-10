import { describe, expect, it } from 'vitest';
import { runAgentTimelineTool } from '@pireel/studio-engine/agent-timeline';
import { emptyEditorDocumentV2, type EditorDocumentV2, type MediaTimelineClip, type NarrativeTimelineClip } from '@pireel/studio-engine/editor-document';
import { renderV3State } from '@pireel/studio-engine/agent-surface-v3/state';

function talk(): EditorDocumentV2 {
  let document = emptyEditorDocumentV2({ width: 1080, height: 1920, fps: 30 });
  document = runAgentTimelineTool(document, 'register_media', { assets: [
    { id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 20, width: 1080, height: 1920, hasAudio: true },
    { id: 'room', kind: 'image', url: 'https://cdn.example/room.jpg', width: 1080, height: 1920 },
    { id: 'guest', kind: 'video', url: 'https://cdn.example/guest.mp4', durationSec: 20, width: 1080, height: 1920, hasAudio: true },
  ] }).document!;
  const placed = runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'spine', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 300 }] });
  expect(placed.ok, JSON.stringify(placed)).toBe(true);
  return placed.document!;
}

const clips = (document: EditorDocumentV2) => document.timeline.tracks.flatMap((track) => track.clips.map((clip) => ({ track, clip })));
const copies = (document: EditorDocumentV2) => clips(document).filter(({ clip }) => clip.kind === 'media' && !!(clip as MediaTimelineClip).video?.personMatte && clip.assetId === 'cam').map(({ clip }) => clip as MediaTimelineClip);

describe('a new background behind the speaker', () => {
  it('lays the picture over the frame just above the talk, with an ordinary cut-out copy of the talk over it', () => {
    const laid = runAgentTimelineTool(talk(), 'add_clips', { clips: [{ id: 'bg', assetId: 'room', role: 'broll', startFrame: 30, durationFrames: 150, pip: { layout: 'backdrop' } }] });
    expect(laid.ok, JSON.stringify(laid)).toBe(true);
    const document = laid.document!;
    const background = clips(document).find(({ clip }) => clip.id === 'bg')!;
    expect(background.clip).not.toHaveProperty('box');
    expect(background.clip).not.toHaveProperty('crop');
    expect(background.clip).not.toHaveProperty('pipLayout');
    const spine = clips(document).filter(({ clip }) => clip.kind === 'narrative').map(({ clip }) => clip as NarrativeTimelineClip);
    expect(spine.map((clip) => [clip.startFrame, clip.durationFrames])).toEqual([[0, 300]]);
    expect(spine[0]!.properties).not.toHaveProperty('cutout');
    const [copy, ...more] = copies(document);
    expect(more).toEqual([]);
    expect(copy).toMatchObject({ id: 'spine-cutout', assetId: 'cam', startFrame: 30, durationFrames: 150, sourceInSec: 1, sourceOutSec: 6, video: { personMatte: true, audioMuted: true } });
    expect(copy).not.toHaveProperty('box');
    const order = (target: EditorDocumentV2, id: string) => clips(target).find(({ clip }) => clip.id === id)!.track.stackOrder;
    expect(order(document, 'bg')).toBeGreaterThan(order(document, 'spine'));
    expect(order(document, copy!.id)).toBeGreaterThan(order(document, 'bg'));
    expect(clips(document).find(({ clip }) => clip.id === copy!.id)!.track).toMatchObject({ type: 'visual', role: 'broll' });
    const state = renderV3State(document);
    expect(state.tracks.flatMap((track) => track.clips ?? []).find((clip) => clip.id === 'bg')).toMatchObject({ layout: 'backdrop' });
    expect(state.tracks.flatMap((track) => track.clips ?? []).find((clip) => clip.id === copy!.id)).toMatchObject({ kind: 'media', cutout: true });
    const later = runAgentTimelineTool(runAgentTimelineTool(talk(), 'add_clips', { clips: [{ id: 'bg', assetId: 'room', role: 'broll', startFrame: 30, durationFrames: 150, pip: { layout: 'none' } }] }).document!, 'set_clip_framing', { items: [{ clipId: 'bg', pip: { layout: 'backdrop' } }] });
    expect(later.ok, JSON.stringify(later)).toBe(true);
    expect(copies(later.document!).map((clip) => [clip.startFrame, clip.durationFrames])).toEqual([[30, 150]]);
    const cleared = runAgentTimelineTool(document, 'set_clip_framing', { items: [{ clipId: 'bg', pip: { layout: 'none' } }] }).document!;
    expect(copies(cleared)).toEqual([]);
  });

  it('keeps the background under what circles the speaker, whichever was placed first', () => {
    const order = (target: EditorDocumentV2, id: string) => clips(target).find(({ clip }) => clip.id === id)!.track.stackOrder;
    const laneOf = (target: EditorDocumentV2, id: string) => clips(target).find(({ clip }) => clip.id === id)!.track.id;
    const orbit = [
      { id: 'far', assetId: 'guest', role: 'broll', startFrame: 30, durationFrames: 150, box: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 } },
      { id: 'near', assetId: 'room', role: 'broll', startFrame: 30, durationFrames: 150, box: { x: 0.6, y: 0.6, w: 0.3, h: 0.3 } },
    ];
    const background = { id: 'bg', assetId: 'room', role: 'broll', startFrame: 30, durationFrames: 150, pip: { layout: 'backdrop' } };
    const check = (target: EditorDocumentV2) => {
      const [copy, ...more] = copies(target);
      expect(more).toEqual([]);
      expect(order(target, 'spine')).toBeLessThan(order(target, 'bg'));
      expect(order(target, 'bg')).toBeLessThan(order(target, 'far'));
      expect(order(target, 'far')).toBeLessThan(order(target, copy!.id));
      expect(order(target, 'near')).toBeGreaterThan(order(target, copy!.id));
      expect(renderV3State(target).tracks.flatMap((track) => track.clips ?? []).find((clip) => clip.id === 'bg')).toMatchObject({ layout: 'backdrop' });
    };
    const first = runAgentTimelineTool(runAgentTimelineTool(talk(), 'add_clips', { clips: [background] }).document!, 'add_clips', { clips: orbit }).document!;
    check(runAgentTimelineTool(first, 'move_clips', { items: [{ clipId: 'far', below: laneOf(first, 'spine-cutout') }] }).document!);
    const cut = runAgentTimelineTool(runAgentTimelineTool(talk(), 'add_clips', { clips: orbit }).document!, 'set_clip_properties', { items: [{ clipId: 'spine', cutout: true }] }).document!;
    const moved = runAgentTimelineTool(cut, 'move_clips', { items: [{ clipId: 'far', below: laneOf(cut, 'spine-cutout') }] }).document!;
    check(runAgentTimelineTool(moved, 'add_clips', { clips: [background] }).document!);
  });

  it('keeps the cut-out copy in step with the talk when a span is taken out of every lane', () => {
    const laid = runAgentTimelineTool(talk(), 'add_clips', { clips: [{ id: 'bg', assetId: 'room', role: 'broll', startFrame: 0, durationFrames: 300, pip: { layout: 'backdrop' } }] }).document!;
    const cut = runAgentTimelineTool(laid, 'ripple_delete_ranges', { ranges: [[60, 90]] });
    expect(cut.ok, JSON.stringify(cut)).toBe(true);
    const spine = clips(cut.document!).filter(({ clip }) => clip.kind === 'narrative').map(({ clip }) => clip as NarrativeTimelineClip);
    expect(copies(cut.document!).map((copy) => [copy.startFrame, copy.sourceInSec])).toEqual(spine.map((clip) => [clip.startFrame, clip.sourceInSec]));
  });

  it('cuts out the people of a video clip on its own, the spine included', () => {
    const withGuest = runAgentTimelineTool(talk(), 'add_clips', { clips: [
      { id: 'guest-clip', assetId: 'guest', role: 'broll', startFrame: 0, durationFrames: 90, pip: { layout: 'none' } },
      { id: 'still', assetId: 'room', role: 'broll', startFrame: 120, durationFrames: 30, pip: { layout: 'none' } },
    ] }).document!;
    const cut = runAgentTimelineTool(withGuest, 'set_clip_properties', { items: [{ clipId: 'guest-clip', cutout: true }] });
    expect(cut.ok, JSON.stringify(cut)).toBe(true);
    expect((clips(cut.document!).find(({ clip }) => clip.id === 'guest-clip')!.clip as MediaTimelineClip).video).toMatchObject({ personMatte: true });
    const back = runAgentTimelineTool(cut.document!, 'set_clip_properties', { items: [{ clipId: 'guest-clip', cutout: false }] });
    expect(renderV3State(cut.document!).tracks.flatMap((track) => track.clips ?? []).find((clip) => clip.id === 'guest-clip')).toMatchObject({ cutout: true });
    expect((clips(back.document!).find(({ clip }) => clip.id === 'guest-clip')!.clip as MediaTimelineClip).video).not.toHaveProperty('personMatte');
    const spine = runAgentTimelineTool(withGuest, 'set_clip_properties', { items: [{ clipId: 'spine', cutout: true }] });
    expect(spine.ok, JSON.stringify(spine)).toBe(true);
    const committed = spine.document!;
    const order = (id: string) => clips(committed).find(({ clip }) => clip.id === id)!.track.stackOrder;
    expect(order('spine-cutout')).toBeGreaterThan(order('spine'));
    expect(order('guest-clip')).toBeGreaterThan(order('spine-cutout'));
    expect(clips(committed).find(({ clip }) => clip.id === 'spine-cutout')!.clip).toMatchObject({ kind: 'media', assetId: 'cam', startFrame: 0, durationFrames: 300, video: { personMatte: true, audioMuted: true } });
    expect(clips(committed).find(({ clip }) => clip.id === 'spine')!.clip.kind).toBe('narrative');
    const whole = runAgentTimelineTool(committed, 'remove_clips', { clipIds: ['spine-cutout'] }).document!;
    expect(clips(whole).some(({ clip }) => clip.id.startsWith('spine-cutout'))).toBe(false);
    expect(runAgentTimelineTool(withGuest, 'set_clip_properties', { items: [{ clipId: 'still', cutout: true }] }).ok).toBe(false);
  });
});
