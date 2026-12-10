import { describe, expect, it } from 'vitest';
import { runAgentTimelineTool } from '@pireel/studio-engine/agent-timeline';
import { emptyEditorDocumentV2 } from '@pireel/studio-engine/editor-document';
import type { EditorDocumentV2, TimelineClip } from '@pireel/studio-engine/editor-document/types';
import { V3_TOOLS, v3ToolCanMutate } from '@pireel/studio-engine/agent-surface-v3/registry';
import { V3_TOOL_SCHEMAS } from '@pireel/studio-engine/agent-surface-v3/schemas';
import { validateV3Input } from '@pireel/studio-engine/agent-surface-v3/validate';
import { documentDelta, renderV3State, type V3ClipView } from '@pireel/studio-engine/agent-surface-v3/state';
import { MAX_PICTURE_EFFECT_REGIONS, PICTURE_EFFECT_IDS } from '@pireel/studio-engine/picture-effects';

function project(): EditorDocumentV2 {
  let document = emptyEditorDocumentV2({ width: 1080, height: 1920, fps: 30 });
  document = runAgentTimelineTool(document, 'register_media', { assets: [
    { id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 10, width: 1080, height: 1920, hasAudio: true },
    { id: 'still', kind: 'image', url: 'https://cdn.example/still.jpg', width: 1080, height: 1920 },
    { id: 'music', kind: 'audio', url: 'https://cdn.example/music.mp3', durationSec: 30 },
  ] }).document!;
  const placed = runAgentTimelineTool(document, 'add_clips', { clips: [
    { id: 'spine', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 150 },
    { id: 'broll', assetId: 'cam', role: 'broll', startFrame: 30, durationFrames: 60 },
    { id: 'still-clip', assetId: 'still', role: 'broll', startFrame: 100, durationFrames: 30 },
    { id: 'bed', assetId: 'music', role: 'music', startFrame: 0, durationFrames: 150 },
  ] });
  expect(placed.ok, JSON.stringify(placed)).toBe(true);
  return placed.document!;
}

const clipOf = (document: EditorDocumentV2, id: string) => document.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === id) as TimelineClip;
const viewOf = (document: EditorDocumentV2, id: string) => renderV3State(document).tracks.flatMap((track) => track.clips ?? []).find((clip) => clip.id === id) as V3ClipView;

describe('set_clip_effects', () => {
  it('is a clip tool next to set_clip_color whose schema lists the effects', () => {
    const ids = V3_TOOLS.map((tool) => tool.id);
    expect(ids.indexOf('set_clip_effects')).toBe(ids.indexOf('set_clip_color') + 1);
    expect(V3_TOOLS.find((tool) => tool.id === 'set_clip_effects')?.group).toBe('clips');
    expect(v3ToolCanMutate('set_clip_effects')).toBe(true);
    expect(JSON.stringify(V3_TOOL_SCHEMAS.set_clip_effects!.inputSchema)).toContain(JSON.stringify([...PICTURE_EFFECT_IDS]));
    expect(validateV3Input('set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'vhs', strength: 0.4 }] }] })).toBeNull();
    expect(validateV3Input('set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'sepia' }] }] })).not.toBeNull();
    expect(validateV3Input('set_clip_effects', { items: [{ clipId: 'spine' }] })).not.toBeNull();
  });

  it('replaces a clip\'s list in order, on video and image clips, and reads back next to the colour', () => {
    const graded = runAgentTimelineTool(project(), 'set_clip_color', { items: [{ clipId: 'spine', exposure: 0.5 }] }).document!;
    const set = runAgentTimelineTool(graded, 'set_clip_effects', { items: [
      { clipId: 'spine', effects: [{ id: 'grain', strength: 0.3 }, { id: 'vignette' }] },
      { clipId: 'broll', effects: [{ id: 'vhs' }] },
      { clipId: 'still-clip', effects: [{ id: 'letterbox', strength: 0.8 }] },
    ] });
    expect(set.ok, JSON.stringify(set)).toBe(true);
    const after = set.document!;
    expect(clipOf(after, 'spine')).toMatchObject({ properties: { filter: { exposure: 0.5, effects: [{ id: 'grain', strength: 0.3 }, { id: 'vignette' }] } } });
    expect(clipOf(after, 'broll')).toMatchObject({ video: { filter: { effects: [{ id: 'vhs' }] } } });
    expect(clipOf(after, 'still-clip')).toMatchObject({ filter: { effects: [{ id: 'letterbox', strength: 0.8 }] } });
    expect(viewOf(after, 'spine')).toMatchObject({ color: { exposure: 0.5 }, effects: [{ id: 'grain', strength: 0.3 }, { id: 'vignette' }] });
    expect(viewOf(after, 'still-clip').effects).toEqual([{ id: 'letterbox', strength: 0.8 }]);
    expect(viewOf(after, 'still-clip').color).toBeUndefined();
    const delta = documentDelta(graded, after);
    expect(delta?.clips?.find((clip) => clip.id === 'broll')).toMatchObject({ effects: [{ id: 'vhs' }] });

    const replaced = runAgentTimelineTool(after, 'set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'bw' }] }] }).document!;
    expect(viewOf(replaced, 'spine').effects).toEqual([{ id: 'bw' }]);
    const cleared = runAgentTimelineTool(replaced, 'set_clip_effects', { items: [{ clipId: 'spine', effects: [] }] }).document!;
    expect(viewOf(cleared, 'spine').effects).toBeUndefined();
    expect(clipOf(cleared, 'spine')).toMatchObject({ properties: { filter: { exposure: 0.5 } } });
  });

  it('keeps the effects through a grade reset, a copied grade and a portrait change', () => {
    const document = runAgentTimelineTool(project(), 'set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'glow' }] }, { clipId: 'broll', effects: [{ id: 'blur' }] }] }).document!;
    const reset = runAgentTimelineTool(document, 'set_clip_color', { items: [{ clipId: 'spine', reset: true }, { clipId: 'broll', copyFrom: 'spine', exposure: 0.2 }] }).document!;
    expect(viewOf(reset, 'spine').effects).toEqual([{ id: 'glow' }]);
    expect(viewOf(reset, 'broll')).toMatchObject({ color: { exposure: 0.2 }, effects: [{ id: 'blur' }] });
    const portrait = runAgentTimelineTool(reset, 'set_clip_properties', { items: [{ clipId: 'spine', portrait: { blur: 0.5 } }] }).document!;
    expect(viewOf(portrait, 'spine')).toMatchObject({ portrait: { blur: 0.5 }, effects: [{ id: 'glow' }] });
  });

  it('changes nothing when one item is refused, so a call is one undo step', () => {
    const document = project();
    const unknownClip = runAgentTimelineTool(document, 'set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'bw' }] }, { clipId: 'ghost', effects: [] }] });
    expect(unknownClip.ok).toBe(false);
    expect(unknownClip.document).toBeUndefined();
    expect(runAgentTimelineTool(document, 'set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'sepia' }] }] })).toMatchObject({ ok: false, error: 'invalid_value' });
    expect(runAgentTimelineTool(document, 'set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'bw', strength: 2 }] }] })).toMatchObject({ ok: false, error: 'invalid_value' });
    expect(runAgentTimelineTool(document, 'set_clip_effects', { items: [{ clipId: 'bed', effects: [{ id: 'bw' }] }] })).toMatchObject({ ok: false, error: 'not_picture' });
    expect(runAgentTimelineTool(document, 'set_clip_effects', { items: [{ clipId: 'spine', effects: [], strength: 1 }] })).toMatchObject({ ok: false, error: 'unknown_field' });
    expect(runAgentTimelineTool(document, 'set_clip_effects', { items: [] }).ok).toBe(false);
  });

  it('takes areas per effect, reads them back, and refuses them on an effect that moves the whole picture or past the limit', () => {
    const area = { x: 0.5, y: 0, w: 0.5, h: 1 };
    const face = { x: 0.1, y: 0.1, w: 0.2, h: 0.2 };
    expect(validateV3Input('set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'pixelate', regions: [area, face] }] }] })).toBeNull();
    expect(validateV3Input('set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'pixelate', regions: [{ x: 0.5, y: 0, w: 0.5 }] }] }] })).not.toBeNull();
    expect(validateV3Input('set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'pixelate', region: area }] }] })).not.toBeNull();
    expect(JSON.stringify(V3_TOOL_SCHEMAS.set_clip_effects!.description)).toContain('regions');
    expect(JSON.stringify(V3_TOOL_SCHEMAS.set_clip_effects!.inputSchema)).toContain(`"maxItems":${MAX_PICTURE_EFFECT_REGIONS}`);
    const set = runAgentTimelineTool(project(), 'set_clip_effects', { items: [
      { clipId: 'spine', effects: [{ id: 'pixelate', strength: 0.8, regions: [area, face] }, { id: 'vignette' }] },
      { clipId: 'still-clip', effects: [{ id: 'blur', regions: [{ x: 0.25, y: 0.25, w: 0.5, h: 0.5 }] }] },
    ] });
    expect(set.ok, JSON.stringify(set)).toBe(true);
    expect(clipOf(set.document!, 'spine')).toMatchObject({ properties: { filter: { effects: [{ id: 'pixelate', strength: 0.8, regions: [area, face] }, { id: 'vignette' }] } } });
    expect(viewOf(set.document!, 'spine').effects).toEqual([{ id: 'pixelate', strength: 0.8, regions: [area, face] }, { id: 'vignette' }]);
    expect(viewOf(set.document!, 'still-clip').effects).toEqual([{ id: 'blur', regions: [{ x: 0.25, y: 0.25, w: 0.5, h: 0.5 }] }]);
    const shake = runAgentTimelineTool(project(), 'set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'shake', regions: [area] }] }] });
    expect(shake).toMatchObject({ ok: false, error: 'invalid_value' });
    expect(JSON.stringify(shake)).toContain('takes no regions');
    expect(runAgentTimelineTool(project(), 'set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'blur', regions: [{ x: 0.7, y: 0, w: 0.5, h: 1 }] }] }] })).toMatchObject({ ok: false, error: 'invalid_value' });
    const many = runAgentTimelineTool(project(), 'set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'pixelate', regions: Array.from({ length: MAX_PICTURE_EFFECT_REGIONS + 1 }, () => face) }] }] });
    expect(many).toMatchObject({ ok: false, error: 'invalid_value' });
    expect(JSON.stringify(many)).toContain(`at most ${MAX_PICTURE_EFFECT_REGIONS} areas`);
  });
});
