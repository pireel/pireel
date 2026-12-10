import { describe, expect, it } from 'vitest';
import { runAgentTimelineTool } from '@pireel/studio-engine/agent-timeline';
import { emptyEditorDocumentV2, type EditorDocumentV2, type MediaTimelineClip } from '@pireel/studio-engine/editor-document';

const ok = (result: ReturnType<typeof runAgentTimelineTool>) => {
  expect(result.ok, JSON.stringify(result)).toBe(true);
  return result.document!;
};
const placed = (document: EditorDocumentV2, assetId: string) => document.timeline.tracks.flatMap((track) => track.clips).filter((clip) => 'assetId' in clip && clip.assetId === assetId) as MediaTimelineClip[];
const offsetSec = (clip: MediaTimelineClip, reference: MediaTimelineClip, fps: number) => (clip.startFrame / fps - clip.sourceInSec) - (reference.startFrame / fps - reference.sourceInSec);

describe('two cameras of one shoot on their own lanes', () => {
  it('places a camera by its sound offset and keeps it in sync through a cut of the talk', () => {
    let document = emptyEditorDocumentV2({ width: 1920, height: 1080, fps: 30 });
    document = ok(runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'wide', kind: 'video', url: 'https://cdn.example/wide.mp4', durationSec: 60, width: 1920, height: 1080, hasAudio: true },
      { id: 'close', kind: 'video', url: 'https://cdn.example/close.mp4', durationSec: 40, width: 1920, height: 1080, hasAudio: true },
    ] }));
    document = ok(runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'a', assetId: 'wide', role: 'primary', startFrame: 0, durationFrames: 1800 }] }));
    document = ok(runAgentTimelineTool(document, 'manage_tracks', { action: 'create', trackId: 'cam-b', type: 'visual', name: 'Close', syncLocked: true, order: 5 }));
    document = ok(runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'b', assetId: 'close', trackId: 'cam-b', startFrame: 0, durationFrames: 1200, mute: true }] }));
    const startsAtSec = 7.3;
    document = ok(runAgentTimelineTool(document, 'manage_clip_links', { action: 'sync', referenceClipId: 'a', referenceMarkerSec: Math.max(0, startsAtSec), targets: [{ clipId: 'b', markerSec: Math.max(0, -startsAtSec) }] }));
    const fps = document.canvas.fps;
    const [wide] = placed(document, 'wide');
    const [close] = placed(document, 'close');
    expect(Math.abs(offsetSec(close!, wide!, fps) - startsAtSec)).toBeLessThanOrEqual(1 / fps);
    const cut = ok(runAgentTimelineTool(document, 'ripple_delete_ranges', { ranges: [[300, 450]] }));
    const after = placed(cut, 'close');
    const spine = placed(cut, 'wide');
    expect(after.length).toBeGreaterThan(1);
    for (const piece of after) {
      const under = spine.find((clip) => clip.startFrame <= piece.startFrame && piece.startFrame < clip.startFrame + clip.durationFrames)!;
      expect(Math.abs(offsetSec(piece, under, fps) - startsAtSec)).toBeLessThanOrEqual(1 / fps);
    }
    const last = after[after.length - 1]!;
    const split = ok(runAgentTimelineTool(cut, 'split_clips', { items: [{ clipId: last.id, atFrame: last.startFrame + 60 }] }));
    const tail = placed(split, 'close').find((clip) => clip.startFrame === last.startFrame + 60)!;
    const spineFrames = placed(split, 'wide').reduce((sum, clip) => sum + clip.durationFrames, 0);
    const shown = ok(runAgentTimelineTool(split, 'remove_clips', { clipIds: [tail.id], includeLinked: false }));
    expect(placed(shown, 'wide').reduce((sum, clip) => sum + clip.durationFrames, 0)).toBe(spineFrames);
    expect(placed(shown, 'close').some((clip) => clip.id === tail.id)).toBe(false);
  });
});
