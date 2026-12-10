import { describe, expect, it } from 'vitest';
import { runAgentTimelineTool } from '@pireel/studio-engine/agent-timeline';
import { emptyEditorDocumentV2 } from '@pireel/studio-engine/editor-document';
import type { EditorDocumentV2, EditorTrack, TimelineClip } from '@pireel/studio-engine/editor-document/types';
import { CLIP_PROPERTIES, CLIP_PROPERTY_KEYS, clipPropertiesFor, clipPropertyDefaults, type ClipPropertyKey, type DocumentClipKind } from '@pireel/studio-engine/agent-surface-v3/clip-properties';
import { V3_TOOL_SCHEMAS } from '@pireel/studio-engine/agent-surface-v3/schemas';
import { validateV3Input } from '@pireel/studio-engine/agent-surface-v3/validate';
import { renderV3State } from '@pireel/studio-engine/agent-surface-v3/state';
import { projectOverlayBlockById } from '@pireel/studio-engine/editor-document/legacy-projection';

function project(): { document: EditorDocumentV2; clipIds: Record<DocumentClipKind | 'image', string> } {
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
  document = placed.document!;
  const graphic: TimelineClip = {
    id: 'title', kind: 'graphic', startFrame: 0, durationFrames: 60, enabled: true, anchor: { type: 'timeline' },
    block: { templateId: 'custom', slots: { innerHtml: '<div><b data-edit="headline">hi</b></div>', timelineBody: '' }, box: { x: 0.1, y: 0.1, w: 0.5, h: 0.2 } },
  } as unknown as TimelineClip;
  const cue: TimelineClip = {
    id: 'cue', kind: 'caption', startFrame: 0, durationFrames: 30, enabled: true, managed: true, anchor: { type: 'timeline' },
    block: { templateId: 'caption', slots: { text: 'hello' } },
  } as unknown as TimelineClip;
  document.timeline.tracks.push(
    { id: 'gfx', type: 'graphics', role: 'graphics', name: 'Graphics', stackOrder: 20, muted: false, hidden: false, locked: false, syncLocked: false, clips: [graphic] } as unknown as EditorTrack,
    { id: 'cap', type: 'caption', role: 'managedCaptions', name: 'Captions', stackOrder: 40, muted: false, hidden: false, locked: false, syncLocked: false, clips: [cue] } as unknown as EditorTrack,
  );
  document.semantics.managedCaptionTrackId = 'cap';
  return { document, clipIds: { narrative: 'spine', media: 'broll', image: 'still-clip', graphic: 'title', audio: 'bed', caption: 'cue' } };
}

const SAMPLE: Record<ClipPropertyKey, unknown> = {
  source: [0, 1.5], durationFrames: 45, speed: 2, ripple: true, volumeDb: -6, mute: true, fades: { in: 6, out: 6 },
  filter: { brightness: 1.1 }, opacity: 0.5, cutout: true, portrait: { blur: 0.6 }, enabled: false, box: { x: 0.1, y: 0.1, w: 0.5, h: 0.5 }, props: [{ key: 'x', value: 1 }], texts: [{ key: 'headline', value: 'y' }], motion: { speed: 1.5 },
};
const KIND_ONLY = new Set<ClipPropertyKey>(['ripple', 'props', 'texts']);

describe('clip capability table', () => {
  it('is the source of the set_clip_properties schema and description', () => {
    const items = ((V3_TOOL_SCHEMAS.set_clip_properties!.inputSchema as { properties: { items: { items: { properties: Record<string, unknown> } } } }).properties.items.items).properties;
    expect(Object.keys(items).sort()).toEqual(['clipId', ...CLIP_PROPERTY_KEYS].sort());
    const description = V3_TOOL_SCHEMAS.set_clip_properties!.description;
    for (const kind of ['narrative', 'media', 'graphic', 'audio', 'caption'] as const) {
      for (const key of clipPropertiesFor(kind)) expect(description).toContain(key);
    }
    expect(description).toContain('caption cue clips take enabled');
  });

  it('every field × every kind: taken fields apply, the rest are refused with the tool that does the job', () => {
    for (const spec of CLIP_PROPERTIES) {
      for (const [label, clipId] of Object.entries(project().clipIds)) {
        const kind = (label === 'image' ? 'media' : label) as DocumentClipKind;
        const { document } = project();
        const result = runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId, [spec.key]: SAMPLE[spec.key] }] });
        const supported = spec.kinds.includes(kind) && !(spec.needsVideo && label === 'image');
        if (!supported) {
          expect(result, `${spec.key} on ${label}`).toMatchObject({ ok: false, error: 'unknown_field', data: { path: `items[0].${spec.key}`, fix: expect.any(String) } });
          continue;
        }
        expect(result.error, `${spec.key} on ${label}: ${JSON.stringify(result)}`).not.toBe('unknown_field');
        if (!KIND_ONLY.has(spec.key)) expect(result.ok, `${spec.key} on ${label}: ${JSON.stringify(result)}`).toBe(true);
      }
    }
  });

  it('names the owning tool when a field of another tool is sent', () => {
    expect(validateV3Input('set_clip_properties', { items: [{ clipId: 'c1', assetId: 'a2' }] })).toMatchObject({ error: 'unknown_field', path: 'items[0].assetId', fix: expect.stringContaining('swap_clip_media') });
    expect(validateV3Input('set_clip_properties', { items: [{ clipId: 'c1', keyframes: [] }] })).toMatchObject({ error: 'unknown_field', fix: expect.stringContaining('set_keyframes') });
    expect(validateV3Input('set_clip_properties', { items: [{ clipId: 'c1', crop: null }] })).toMatchObject({ error: 'unknown_field', fix: expect.stringContaining('set_clip_framing') });
    expect(validateV3Input('set_clip_properties', { items: [{ clipId: 'c1', bogus: 1 }] })).toMatchObject({ error: 'unknown_field', fix: expect.stringContaining('use only') });
  });

  it('read-back strips exactly the table defaults, so a written value comes back and a default does not', () => {
    const { document, clipIds } = project();
    const written = runAgentTimelineTool(document, 'set_clip_properties', { items: [
      { clipId: clipIds.media, opacity: 0.5, volumeDb: -6 },
      { clipId: clipIds.audio, fades: { in: 15, out: 30 } },
    ] });
    expect(written.ok, JSON.stringify(written)).toBe(true);
    const clips = renderV3State(written.document!).tracks.flatMap((track) => track.clips ?? []);
    const media = clips.find((clip) => clip.id === clipIds.media)!;
    expect(media).toMatchObject({ opacity: 0.5, volumeDb: -6 });
    expect(media).not.toHaveProperty('fit');
    expect(clipPropertyDefaults('media')).toMatchObject({ opacity: 1 });
    expect(clipPropertyDefaults('media')).not.toHaveProperty('treatment');
    const bed = clips.find((clip) => clip.id === clipIds.audio)!;
    expect(bed).toMatchObject({ fades: { in: 15, out: 30 } });
    expect(clipPropertyDefaults('audio', 'music')).toMatchObject({ fadeInSec: expect.any(Number), fadeOutSec: expect.any(Number) });
  });

  it('reads a component\'s wording in get_state and rewrites it by key without regenerating', () => {
    const { document, clipIds } = project();
    const before = renderV3State(document).tracks.flatMap((track) => track.clips ?? []).find((clip) => clip.id === clipIds.graphic)!;
    expect(before.component?.texts).toEqual([{ key: 'headline', text: 'hi' }]);
    const written = runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: clipIds.graphic, texts: [{ key: 'headline', value: 'Hello <world>' }] }] });
    expect(written.ok, JSON.stringify(written)).toBe(true);
    const after = renderV3State(written.document!).tracks.flatMap((track) => track.clips ?? []).find((clip) => clip.id === clipIds.graphic)!;
    expect(after.component?.texts).toEqual([{ key: 'headline', text: 'Hello <world>' }]);
    const refused = runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: clipIds.graphic, texts: [{ key: 'nope', value: 'x' }] }] });
    expect(refused.ok).toBe(false);
    expect(JSON.stringify(refused)).toContain('declared: headline');
  });

  it('retimes a component\'s own animation and reads it back; 1 and 0 restore it', () => {
    const { document, clipIds } = project();
    const slowed = runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: clipIds.graphic, motion: { speed: 0.5, delaySec: 0.4 } }] });
    expect(slowed.ok, JSON.stringify(slowed)).toBe(true);
    const graphic = () => (doc: EditorDocumentV2) => renderV3State(doc).tracks.flatMap((track) => track.clips ?? []).find((clip) => clip.id === clipIds.graphic)!;
    expect(graphic()(slowed.document!).component?.motion).toEqual({ speed: 0.5, delaySec: 0.4 });
    const restored = runAgentTimelineTool(slowed.document!, 'set_clip_properties', { items: [{ clipId: clipIds.graphic, motion: { speed: 1, delaySec: 0 } }] });
    expect(graphic()(restored.document!).component?.motion).toBeUndefined();
  });

  it('turns a component\'s motion off and on again, keeping its speed and delay', () => {
    const { document, clipIds } = project();
    const motion = (doc: EditorDocumentV2) => projectOverlayBlockById(doc, clipIds.graphic)?.motion;
    const off = runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: clipIds.graphic, motion: { speed: 0.5, off: true } }] });
    expect(off.ok, JSON.stringify(off)).toBe(true);
    expect(motion(off.document!)).toEqual({ speed: 0.5, off: true });
    const slower = runAgentTimelineTool(off.document!, 'set_clip_properties', { items: [{ clipId: clipIds.graphic, motion: { delaySec: 0.4 } }] });
    expect(motion(slower.document!)).toEqual({ speed: 0.5, delaySec: 0.4, off: true });
    const on = runAgentTimelineTool(slower.document!, 'set_clip_properties', { items: [{ clipId: clipIds.graphic, motion: { off: false } }] });
    expect(motion(on.document!)).toEqual({ speed: 0.5, delaySec: 0.4 });
    const bare = runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: clipIds.graphic, motion: { off: true } }] });
    const back = runAgentTimelineTool(bare.document!, 'set_clip_properties', { items: [{ clipId: clipIds.graphic, motion: { off: false } }] });
    expect(motion(back.document!)).toBeUndefined();
  });
});

describe('portrait effects on a clip', () => {
  it('merges each effect into the clip, keeps its grade, and set_clip_color keeps the look', () => {
    const { document } = project();
    const graded = runAgentTimelineTool(document, 'set_clip_color', { items: [{ clipId: 'spine', exposure: 0.5 }] });
    expect(graded.ok, JSON.stringify(graded)).toBe(true);
    const blurred = runAgentTimelineTool(graded.document!, 'set_clip_properties', { items: [{ clipId: 'spine', portrait: { blur: 0.6, smooth: 0.4 } }] });
    expect(blurred.ok, JSON.stringify(blurred)).toBe(true);
    const smoother = runAgentTimelineTool(blurred.document!, 'set_clip_properties', { items: [{ clipId: 'spine', portrait: { smooth: 0, blemish: 0.5 } }] });
    const spine = (doc: EditorDocumentV2) => doc.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === 'spine') as Extract<TimelineClip, { kind: 'narrative' }>;
    expect(spine(smoother.document!).properties.filter).toEqual({ exposure: 0.5, portrait: { blur: 0.6, blemish: 0.5 } });
    const reset = runAgentTimelineTool(smoother.document!, 'set_clip_color', { items: [{ clipId: 'spine', reset: true }] });
    expect(spine(reset.document!).properties.filter).toEqual({ portrait: { blur: 0.6, blemish: 0.5 } });
    const state = renderV3State(reset.document!) as unknown as { tracks: Array<{ clips: Array<Record<string, unknown>> }> };
    const view = state.tracks.flatMap((track) => track.clips).find((clip) => clip.clipId === 'spine' || clip.id === 'spine')!;
    expect(view.portrait).toEqual({ blur: 0.6, blemish: 0.5 });
    expect(view.color).toBeUndefined();
    const off = runAgentTimelineTool(reset.document!, 'set_clip_properties', { items: [{ clipId: 'spine', portrait: { blur: 0, blemish: 0 } }] });
    expect(spine(off.document!).properties.filter).toBeUndefined();
  });

  it('refuses an unknown effect and a value outside 0–1', () => {
    const { document } = project();
    expect(runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: 'spine', portrait: { eyes: 1 } }] }).ok).toBe(false);
    expect(runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: 'spine', portrait: { blur: 2 } }] }).ok).toBe(false);
    expect(runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: 'still-clip', portrait: { blur: 0.5 } }] })).toMatchObject({ ok: false, error: 'unknown_field' });
  });
});
