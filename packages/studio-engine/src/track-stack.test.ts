import { describe, expect, it } from 'vitest';
import { emptyEditorDocumentV2, parseEditorDocumentV2, validateEditorDocumentV2, type EditorDocumentV2, type EditorTrack, type MediaTimelineClip, type NarrativeTimelineClip, type TimelineClip } from './editor-document';
import { reorderOverlayDocumentTracks } from './overlay-track-edit';
import { documentIndexAtTimelineSlot, isUnderTalk, timelineTrackOrder, withStackedTalk} from './track-stack';
import { cutawayLayout } from './pip-layout';

const track = (id: string, type: EditorTrack['type'], stackOrder: number, clips: TimelineClip[] = [], role?: EditorTrack['role']): EditorTrack =>
  ({ id, type, ...(role ? { role } : {}), stackOrder, muted: false, hidden: false, locked: false, syncLocked: true, clips });
const piece = (id: string, startFrame: number, durationFrames: number, extra: Record<string, unknown> = {}): NarrativeTimelineClip =>
  ({ id, kind: 'narrative', assetId: 'talk', startFrame, durationFrames, sourceInSec: startFrame / 30, sourceOutSec: (startFrame + durationFrames) / 30, enabled: true, properties: {}, ...extra }) as NarrativeTimelineClip;
const picture = (id: string, startFrame: number, durationFrames: number, extra: Partial<MediaTimelineClip> = {}): MediaTimelineClip =>
  ({ id, kind: 'media', assetId: 'wide', startFrame, durationFrames, sourceInSec: 0, sourceOutSec: durationFrames / 30, enabled: true, ...extra });

function project(tracks: (spineId: string) => EditorTrack[]): EditorDocumentV2 {
  const base = emptyEditorDocumentV2({ width: 1080, height: 1920, fps: 30 });
  const spineId = base.semantics.primaryNarrativeTrackId;
  return {
    ...base,
    assets: {
      talk: { id: 'talk', kind: 'video', locator: {}, metadata: { width: 1080, height: 1920, durationSec: 60 } },
      wide: { id: 'wide', kind: 'image', locator: {}, metadata: { width: 1920, height: 1080 } },
    },
    timeline: { tracks: tracks(spineId) },
  };
}

const laneOf = (document: EditorDocumentV2, clipId: string) => document.timeline.tracks.find((row) => row.clips.some((clip) => clip.id === clipId))!;
const spineOf = (document: EditorDocumentV2) => document.timeline.tracks.find((row) => row.id === document.semantics.primaryNarrativeTrackId)!;

describe('timeline lane order', () => {
  it('lists lanes top to bottom in the order they are drawn, the talk among them, sound lanes after', () => {
    const document = project((spineId) => [
      track(spineId, 'visual', 0, [], 'primaryNarrative'),
      track('music', 'audio', 0, [], 'music'),
      track('captions', 'caption', 6, [], 'managedCaptions'),
      track('under', 'visual', -1, [], 'broll'),
      track('broll', 'visual', 2, [], 'broll'),
      track('same', 'graphics', 0),
      track('voice', 'audio', 0, [], 'narration'),
      track('seat', 'visual', 2.5, [], 'broll'),
    ]);
    const spineId = document.semantics.primaryNarrativeTrackId;
    expect(timelineTrackOrder(document).map((row) => row.id)).toEqual(['captions', 'seat', 'broll', 'same', spineId, 'under', 'music', 'voice']);
    expect(document.timeline.tracks.filter((row) => isUnderTalk(document, row)).map((row) => row.id)).toEqual(['under']);
    expect(documentIndexAtTimelineSlot(document, 5)).toBe(3);
    expect(documentIndexAtTimelineSlot(document, 7)).toBe(6);
    expect(documentIndexAtTimelineSlot(document, 8)).toBe(document.timeline.tracks.length);
  });

  it('writes stack orders when a lane is dragged, the talk included', () => {
    const document = project((spineId) => [
      track(spineId, 'visual', 0, [], 'primaryNarrative'),
      track('broll', 'visual', 2, [], 'broll'),
      track('titles', 'graphics', 3),
    ]);
    const spineId = document.semantics.primaryNarrativeTrackId;
    const under = reorderOverlayDocumentTracks(document, ['titles', spineId, 'broll']);
    if (!under.ok) throw new Error(under.error.message);
    expect(isUnderTalk(under.document, under.document.timeline.tracks.find((row) => row.id === 'broll')!)).toBe(true);
    expect(Object.fromEntries(under.document.timeline.tracks.map((row) => [row.id, row.stackOrder]))).toEqual({ [spineId]: 2, broll: 0, titles: 3 });
    const raised = reorderOverlayDocumentTracks(document, [spineId, 'titles', 'broll']);
    if (!raised.ok) throw new Error(raised.error.message);
    expect(spineOf(raised.document).stackOrder).toBe(3);
    expect(reorderOverlayDocumentTracks(document, ['titles', 'broll']).ok).toBe(false);
    const tied = project((id) => [track(id, 'visual', 0, [], 'primaryNarrative'), track('broll', 'visual', 0, [], 'broll')]);
    const below = reorderOverlayDocumentTracks(tied, [tied.semantics.primaryNarrativeTrackId, 'broll']);
    if (!below.ok) throw new Error(below.error.message);
    expect(isUnderTalk(below.document, below.document.timeline.tracks.find((row) => row.id === 'broll')!)).toBe(true);
  });
});

describe('opening a project saved with lifted talk pieces', () => {
  const box = { x: 0.58, y: 0.06, w: 0.38, h: 0.3 };
  const saved = () => project((spineId) => [
    track(spineId, 'visual', 0, [
      piece('a', 0, 30),
      piece('b', 30, 90, { box, layer: 'above', backdrop: '#171717', layout: { layout: 'presenter' } }),
      piece('c', 120, 60, { box: { x: 0.5, y: 0, w: 0.5, h: 1 }, backdrop: '#171717', layout: { layout: 'split' } }),
      piece('d', 180, 420),
    ], 'primaryNarrative'),
    track('broll', 'visual', 1, [picture('shot', 30, 90), picture('beside', 120, 60, { box: { x: 0, y: 0, w: 0.5, h: 1 } }), picture('later', 300, 60)], 'broll'),
    track('stickers', 'visual', 2, [picture('sticker', 40, 30, { box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } })], 'broll'),
    track('hidden', 'visual', 3, [picture('off', 30, 90)], 'broll'),
    track('titles', 'graphics', 4),
  ].map((row) => (row.id === 'hidden' ? { ...row, hidden: true } : row)));

  it('moves the pictures under a lifted piece to lanes under the talk, keeps the window, and drops layer and backdrop', () => {
    const opened = parseEditorDocumentV2(JSON.parse(JSON.stringify(saved())))!;
    const spine = spineOf(opened).clips as NarrativeTimelineClip[];
    expect(spine.find((clip) => clip.id === 'b')).toMatchObject({ box });
    for (const clip of spine) for (const key of ['layer', 'backdrop', 'layout']) expect(clip).not.toHaveProperty(key);
    expect(cutawayLayout(opened, 'shot')).toMatchObject({ layout: 'presenter' });
    expect(cutawayLayout(opened, 'beside')).toEqual({ layout: 'split' });
    expect(isUnderTalk(opened, laneOf(opened, 'shot'))).toBe(true);
    expect(isUnderTalk(opened, laneOf(opened, 'sticker'))).toBe(true);
    expect(laneOf(opened, 'sticker').stackOrder).toBeGreaterThan(laneOf(opened, 'shot').stackOrder);
    for (const id of ['beside', 'later', 'off']) expect(isUnderTalk(opened, laneOf(opened, id))).toBe(false);
    expect(laneOf(opened, 'sticker').clips.find((clip) => clip.id === 'sticker')).toMatchObject({ box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 } });
    expect(opened.timeline.tracks.some((row) => row.id === 'stickers')).toBe(false);
    expect(validateEditorDocumentV2(opened).filter((issue) => issue.severity === 'error')).toEqual([]);
  });

  it('is idempotent and leaves a project without lifted pieces as it is', () => {
    const opened = parseEditorDocumentV2(JSON.parse(JSON.stringify(saved())))!;
    expect(withStackedTalk(opened)).toBe(opened);
    expect(parseEditorDocumentV2(JSON.parse(JSON.stringify(opened)))).toEqual(opened);
    const plain = project((spineId) => [track(spineId, 'visual', 0, [piece('a', 0, 30)], 'primaryNarrative'), track('broll', 'visual', 1, [picture('shot', 0, 30)], 'broll')]);
    expect(withStackedTalk(plain)).toBe(plain);
  });

  it('no longer accepts layer or backdrop on a talk piece', () => {
    const raw = saved();
    expect(validateEditorDocumentV2(raw).map((issue) => issue.code)).toContain('retired-spine-layer');
  });
});
