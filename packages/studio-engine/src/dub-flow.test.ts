import { describe, expect, it } from 'vitest';
import { emptyEditorDocumentV2 } from '@pireel/studio-engine/editor-document';
import { runAgentTimelineTool } from '@pireel/studio-engine/agent-timeline';

const ok = <T extends { ok: boolean }>(out: T) => { expect(out.ok, JSON.stringify(out)).toBe(true); return out; };

describe('a dub laid line by line under the source sentences', () => {
  it('plays each spoken line under its sentence, the source muted, and the captions follow the dub', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = ok(runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'talk', kind: 'video', url: 'https://cdn.example/talk.mp4', durationSec: 10, width: 1280, height: 720 },
      { id: 'dub_0', kind: 'audio', url: 'https://cdn.example/0.mp3', durationSec: 2.8, transcriptText: 'Hello everyone.', transcript: [{ start: 0, end: 2.8, text: 'Hello everyone.' }] },
      { id: 'dub_1', kind: 'audio', url: 'https://cdn.example/1.mp3', durationSec: 4.2, transcriptText: 'Here is the first tip.', transcript: [{ start: 0, end: 4.2, text: 'Here is the first tip.' }] },
    ] })).document!;
    document = { ...document, semantics: { ...document.semantics, transcripts: { ...document.semantics.transcripts, talk: [
      { start: 0.5, end: 3, text: '大家好。', words: [{ text: '大家好。', start: 0.5, end: 3 }] },
      { start: 4, end: 7.5, text: '先看第一个技巧。', words: [{ text: '先看第一个技巧。', start: 4, end: 7.5 }] },
    ] } } };
    document = ok(runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'spine', role: 'primary', assetId: 'talk', startFrame: 0, source: [0, 10] }] })).document!;
    const speed = Math.round((4.2 / 3.5) * 100) / 100;
    document = ok(runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'line_0', assetId: 'dub_0', role: 'narration', startFrame: 15 },
      { id: 'line_1', assetId: 'dub_1', role: 'narration', startFrame: 120, speed },
    ] })).document!;
    document = ok(runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: 'spine', mute: true }] })).document!;
    document = ok(runAgentTimelineTool(document, 'set_captions', { on: true })).document!;
    const tracks = document.timeline.tracks;
    const narration = tracks.find((track) => track.role === 'narration')!;
    expect(narration.clips.map((clip) => [clip.id, clip.startFrame, clip.durationFrames, 'sourceOutSec' in clip ? clip.sourceOutSec : null])).toEqual([['line_0', 15, 84, 2.8], ['line_1', 120, 105, 4.2]]);
    const cues = tracks.find((track) => track.id === document.semantics.managedCaptionTrackId)!.clips as unknown as { startFrame: number; text?: string }[];
    expect(cues.length).toBeGreaterThanOrEqual(2);
    expect(cues[0]!.startFrame).toBe(15);
    expect(JSON.stringify(cues)).toContain('first tip');
    expect(JSON.stringify(cues)).not.toContain('大家好');
  });
});
