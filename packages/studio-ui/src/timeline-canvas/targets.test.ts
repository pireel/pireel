import { describe, expect, it } from 'vitest';
import type { Composition } from '@pireel/studio-engine/composition';
import type { TimelineTrackState } from '../studio-timeline';
import { TIMELINE_METRICS } from '../timeline-utils';
import { type TimelineItem, timelineLayout, visualLaneKey } from './layout';
import { blockMoveTarget, dropRows, edgeAt, insertionLineTop, laneDropIndex, newVisualTarget, visualMoveTarget } from './targets';

const metrics = TIMELINE_METRICS.comfortable;
const track = (trackId: string, timelineIndex: number, type: TimelineTrackState['type'], stackOrder: number, extra: Partial<TimelineTrackState> = {}): TimelineTrackState =>
  ({ trackId, timelineIndex, type, stackOrder, hidden: false, muted: false, ...extra });
const trackStates = [
  track('graphics', 0, 'graphics', 3),
  track('media', 1, 'visual', 2, { clips: [{ clipId: 'clip', startSec: 1, endSec: 3, kind: 'image', sourceInSec: 0, sourceOutSec: 2, enabled: true }] }),
  track('spine', 2, 'visual', 0, { role: 'primaryNarrative' }),
];
const comp = { width: 1920, height: 1080, theme: 'general', video: null, shots: [], blocks: [] } as unknown as Composition;
const layout = timelineLayout({ comp, metrics, durationSec: 10, trackStates, transitionsEditable: false, audioDropLane: false });
const rows = dropRows(layout);
const middle = (trackId: string) => { const row = rows.find((candidate) => candidate.trackId === trackId)!; return row.top + row.height / 2; };

describe('edgeAt', () => {
  const item = (kind: 'block' | 'caption' | 'shot', startSec: number, endSec: number) => ({ kind, id: 'a', lane: 0, startSec, endSec, top: 0, height: 10, minWidth: 8, gapRight: 0 }) as unknown as TimelineItem;
  it('finds an edge within the handle and nothing in the body', () => {
    expect(edgeAt(item('block', 1, 3), 103, 100)).toBe('left');
    expect(edgeAt(item('block', 1, 3), 200, 100)).toBeNull();
    expect(edgeAt(item('block', 1, 3), 296, 100)).toBe('right');
    expect(edgeAt(item('shot', 1, 3), 107, 100)).toBe('left');
    expect(edgeAt(item('block', 1, 3), 107, 100)).toBeNull();
  });
  it('gives a card narrower than two handles to its right edge, and a narrow caption no edge', () => {
    expect(edgeAt(item('block', 1, 1.1), 105, 100)).toBe('right');
    expect(edgeAt(item('caption', 1, 1.1), 105, 100)).toBeNull();
  });
});

describe('drop targets', () => {
  it('lists the lanes that have a track, top to bottom', () => {
    expect(rows.map((row) => row.trackId)).toEqual(['graphics', 'media', 'spine']);
  });
  it('lands media on a media lane, on the spine only when allowed, and makes a lane elsewhere', () => {
    expect(visualMoveTarget(layout, rows, middle('media'), true, metrics.visualSceneH)).toEqual({ kind: 'visual', trackId: 'media' });
    expect(visualMoveTarget(layout, rows, middle('spine'), true, metrics.visualSceneH)).toEqual({ kind: 'primary' });
    expect(visualMoveTarget(layout, rows, middle('spine'), false, metrics.visualSceneH).kind).toBe('visual-new');
    expect(visualMoveTarget(layout, rows, middle('graphics'), true, metrics.visualSceneH).kind).toBe('visual-new');
  });
  it('stacks a new lane between its neighbours', () => {
    expect(newVisualTarget(layout, rows, 1)).toEqual({ kind: 'visual-new', stackOrder: 2.5, slot: 1 });
    expect(newVisualTarget(layout, rows, 0)).toEqual({ kind: 'visual-new', stackOrder: 4, slot: 0 });
    expect(insertionLineTop(rows, 1)).toBe((rows[0]!.top + rows[0]!.height + rows[1]!.top) / 2);
  });
  it('lands a graphic on a graphics lane, in a gap as a new lane, and nowhere over the spine without one', () => {
    expect(blockMoveTarget(layout, rows, middle('graphics'), metrics.rowH, true)).toEqual({ to: visualLaneKey('graphics'), gap: null });
    expect(blockMoveTarget(layout, rows, middle('media'), metrics.rowH, true)?.gap?.kind).toBe('new-track');
    expect(blockMoveTarget(layout, rows, middle('media'), metrics.rowH, false)).toBeNull();
  });
  it('offers a new lane above or under the talk, by the half of the talk lane the pointer is in', () => {
    const spine = rows.find((row) => row.trackId === 'spine')!;
    expect(visualMoveTarget(layout, rows, spine.top + 2, false, metrics.visualSceneH)).toEqual({ kind: 'visual-new', stackOrder: 1, slot: 2 });
    expect(visualMoveTarget(layout, rows, spine.top + spine.height - 2, false, metrics.visualSceneH)).toEqual({ kind: 'visual-new', stackOrder: -1, slot: 3 });
    const withUnder = [...trackStates, track('under', 3, 'visual', -1, { clips: [{ clipId: 'low', startSec: 0, endSec: 2, kind: 'image', sourceInSec: 0, sourceOutSec: 2, enabled: true }] })];
    const under = timelineLayout({ comp, metrics, durationSec: 10, trackStates: withUnder, transitionsEditable: false, audioDropLane: false });
    const underRows = dropRows(under);
    expect(underRows.map((row) => row.trackId)).toEqual(['graphics', 'media', 'spine', 'under']);
    expect(newVisualTarget(under, underRows, 3)).toEqual({ kind: 'visual-new', stackOrder: -0.5, slot: 3 });
    expect(visualMoveTarget(under, underRows, middle('media'), false, metrics.visualSceneH)).toEqual({ kind: 'visual', trackId: 'media' });
    const underRow = underRows.at(-1)!;
    expect(visualMoveTarget(under, underRows, underRow.top + underRow.height / 2, false, metrics.visualSceneH)).toEqual({ kind: 'visual', trackId: 'under' });
  });
});

describe('lane drag', () => {
  const lane = (key: string, extra: { audio?: boolean; role?: TimelineTrackState['role'] } = {}) =>
    ({ key: visualLaneKey(key), track: track(key, 0, extra.audio ? 'audio' : 'visual', 0, extra.role ? { role: extra.role } : {}), audio: !!extra.audio });
  const others = [lane('captions', { role: 'managedCaptions' }), lane('titles'), lane('talk', { role: 'primaryNarrative' }), lane('music', { audio: true }), lane('voice', { audio: true })];
  it('keeps a picture lane, the talk too, under the captions and above the sound lanes', () => {
    expect(laneDropIndex(others, 0, false)).toBe(1);
    expect(laneDropIndex(others, 3, false)).toBe(3);
    expect(laneDropIndex(others, 5, false)).toBe(3);
  });
  it('keeps a sound lane among the sound lanes', () => {
    expect(laneDropIndex(others, 1, true)).toBe(3);
    expect(laneDropIndex(others, 5, true)).toBe(5);
  });
});
