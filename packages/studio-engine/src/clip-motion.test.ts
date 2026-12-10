import { describe, expect, it } from 'vitest';
import { runAgentTimelineTool } from '@pireel/studio-engine/agent-timeline';
import { renderV3State } from '@pireel/studio-engine/agent-surface-v3/state';
import { clearClipMotion, clipMotion, clipsWithMotion, type ClipMotionKind } from '@pireel/studio-engine/clip-motion';
import { applyDocumentTransaction } from '@pireel/studio-engine/document-transaction';
import { applyEditorCommand, emptyEditorDocumentV2, type EditorDocumentV2 } from '@pireel/studio-engine/editor-document';
import type { GraphicBlockPayload, GraphicTimelineClip, TimelineClip } from '@pireel/studio-engine/editor-document/types';

const graphic = (id: string, block: Partial<GraphicBlockPayload> & Pick<GraphicBlockPayload, 'templateId'>, startFrame = 0): GraphicTimelineClip => ({
  id, kind: 'graphic', startFrame, durationFrames: 60, enabled: true, anchor: { type: 'timeline' },
  block: { slots: {}, ...block },
});

function project(): EditorDocumentV2 {
  let document = emptyEditorDocumentV2({ width: 1280, height: 720, fps: 30 });
  document = runAgentTimelineTool(document, 'register_media', { assets: [
    { id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 20, width: 1280, height: 720, hasAudio: true },
    { id: 'shop', kind: 'video', url: 'https://cdn.example/shop.mp4', durationSec: 20, width: 1280, height: 720, hasAudio: true },
  ] }).document!;
  document = runAgentTimelineTool(document, 'add_clips', { clips: [
    { id: 'spine', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 300 },
    { id: 'broll', assetId: 'shop', role: 'broll', startFrame: 30, durationFrames: 90, box: { x: 0.5, y: 0.5, w: 0.4, h: 0.4 } },
  ] }).document!;
  const media = { type: 'image', url: 'https://cdn.example/still.jpg' };
  const inserted = applyEditorCommand(document, { type: 'track.insert', track: { id: 'cards', type: 'graphics', stackOrder: 9, clips: [
    graphic('still', { templateId: 'media', slots: { media } }, 0),
    graphic('popping', { templateId: 'media', slots: { media, anim: { enter: 'fade', exit: 'rise', dur: 0.4 } } }, 60),
    graphic('quiet-title', { templateId: 'title', slots: { text: 'Hi', preset: 'clean', animation: 'none' } }, 120),
    graphic('title', { templateId: 'title', slots: { text: 'Hi', preset: 'headline' } }, 180),
    graphic('old-title', { templateId: 'title', slots: { text: 'Hi' } }, 240),
    graphic('chart', { templateId: 'kit:bar-chart', slots: { props: {} } }, 300),
    graphic('settled', { templateId: 'kit:bar-chart', slots: { props: {} }, motion: { off: true } }, 360),
    graphic('made', { templateId: 'custom', slots: { innerHtml: '<div></div>', timelineBody: "tl.from('#x', { opacity: 0 }, 0);" } }, 420),
    graphic('static', { templateId: 'custom', slots: { innerHtml: '<div></div>', timelineBody: '' } }, 480),
  ] } });
  if (!inserted.ok) throw new Error(inserted.error.message);
  return inserted.document;
}

const clipOf = (document: EditorDocumentV2, id: string): TimelineClip => document.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === id)!;

function keyed(document: EditorDocumentV2): EditorDocumentV2 {
  let next = runAgentTimelineTool(document, 'set_keyframes', { clipId: 'spine', property: 'placement', keyframes: [
    { frame: 0, box: { x: 0, y: 0, w: 1, h: 1 } },
    { frame: 60, box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } },
  ] }).document!;
  next = runAgentTimelineTool(next, 'set_keyframes', { clipId: 'broll', property: 'opacity', keyframes: [{ frame: 0, value: 0 }, { frame: 15, value: 1 }] }).document!;
  const follow = runAgentTimelineTool(next, 'set_keyframes', { clipId: 'broll', property: 'follow', follow: { assetId: 'shop', point: 'face', track: [0, 0.5, 0.5, 2, 0.6, 0.5] } });
  if (!follow.ok) throw new Error(JSON.stringify(follow));
  return follow.document!;
}

describe('what moves on a clip', () => {
  it('lists keyframe tracks, entrances and exits, text animation and component animation, and nothing for still clips', () => {
    const document = keyed(project());
    expect(clipMotion(document, 'spine')).toEqual([{ kind: 'placement', keys: 2 }]);
    expect(clipMotion(document, 'broll')).toEqual([{ kind: 'opacity', keys: 2 }, { kind: 'follow', point: 'face' }]);
    expect(clipMotion(document, 'still')).toEqual([]);
    expect(clipMotion(document, 'popping')).toEqual([{ kind: 'enter', preset: 'fade' }, { kind: 'exit', preset: 'rise' }]);
    expect(clipMotion(document, 'quiet-title')).toEqual([]);
    expect(clipMotion(document, 'title')).toEqual([{ kind: 'text', preset: 'popIn' }]);
    expect(clipMotion(document, 'old-title')).toEqual([{ kind: 'text', preset: null }]);
    expect(clipMotion(document, 'chart')).toEqual([{ kind: 'component', templateId: 'kit:bar-chart' }]);
    expect(clipMotion(document, 'settled')).toEqual([]);
    expect(clipMotion(document, 'made')).toEqual([{ kind: 'component', templateId: 'custom' }]);
    expect(clipMotion(document, 'static')).toEqual([]);
    expect(clipMotion(document, 'missing')).toEqual([]);
    expect([...clipsWithMotion(document)].sort()).toEqual(['broll', 'chart', 'made', 'old-title', 'popping', 'spine', 'title']);
  });

  it('removes each one through a document edit, leaving the others', () => {
    const document = keyed(project());
    const cleared = (id: string, kind: ClipMotionKind) => {
      const result = clearClipMotion(document, id, kind);
      if (!result.ok) throw new Error(result.error.message);
      return result.document;
    };
    const flat = cleared('spine', 'placement');
    expect(clipMotion(flat, 'spine')).toEqual([]);
    expect(clipOf(flat, 'spine')).not.toHaveProperty('keyframes');
    expect(clipMotion(cleared('broll', 'opacity'), 'broll')).toEqual([{ kind: 'follow', point: 'face' }]);
    expect(clipMotion(cleared('broll', 'follow'), 'broll')).toEqual([{ kind: 'opacity', keys: 2 }]);
    const noEntrance = cleared('popping', 'enter');
    expect(clipMotion(noEntrance, 'popping')).toEqual([{ kind: 'exit', preset: 'rise' }]);
    expect((clipOf(noEntrance, 'popping') as GraphicTimelineClip).block.slots.anim).toEqual({ enter: 'none', exit: 'rise', dur: 0.4 });
    expect(clipMotion(cleared('popping', 'exit'), 'popping')).toEqual([{ kind: 'enter', preset: 'fade' }]);
    expect((clipOf(cleared('title', 'text'), 'title') as GraphicTimelineClip).block.slots).toMatchObject({ preset: 'headline', animation: 'none' });
    expect(clipMotion(cleared('old-title', 'text'), 'old-title')).toEqual([]);
    expect((clipOf(cleared('chart', 'component'), 'chart') as GraphicTimelineClip).block.motion).toEqual({ off: true });
    expect(clipMotion(cleared('made', 'component'), 'made')).toEqual([]);
    expect(clearClipMotion(document, 'still', 'enter')).toEqual({ ok: true, document });
    expect(clearClipMotion(document, 'missing', 'enter')).toMatchObject({ ok: false, error: { code: 'clip-not-found' } });
  });

  it('is a step of the document transaction, so it can be undone like any edit', () => {
    const document = keyed(project());
    const result = applyDocumentTransaction(document, { ops: [{ op: 'clip.clearMotion', input: { clipId: 'chart', kind: 'component' } }] }, { projectId: 'motion-test' });
    if (!result.ok) throw new Error(result.error.message);
    expect(clipMotion(result.document, 'chart')).toEqual([]);
    expect(clipMotion(document, 'chart')).toHaveLength(1);
  });

  it('tells the agent which graphics move', () => {
    const views = renderV3State(keyed(project())).tracks.flatMap((track) => track.clips ?? []);
    const view = (id: string) => views.find((entry) => entry.id === id);
    expect(view('popping')?.motion).toEqual(['enter', 'exit']);
    expect(view('chart')?.motion).toEqual(['component']);
    expect(view('settled')).not.toHaveProperty('motion');
    expect(view('still')).not.toHaveProperty('motion');
  });
});
