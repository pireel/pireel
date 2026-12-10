import { describe, expect, it } from 'vitest';
import type { Composition, VideoShot } from '@pireel/studio-engine/composition';
import { TIMELINE_METRICS } from '../timeline-utils';
import type { TimelineTrackState } from '../studio-timeline';
import { timelineItemHasEffects, timelineItemHasMotion, timelineLayout } from './layout';
import { EFFECTS_MARK, emptyLiveEdit, paintTimeline, type TimelinePaintState } from './paint';
import type { TimelineColors } from './theme';

const metrics = TIMELINE_METRICS.comfortable;
const shot = (id: string, start: number, end: number, effects?: boolean): VideoShot => ({
  id, srcStart: start, srcEnd: end, ...(effects ? { filter: { effects: [{ id: 'vhs' }] } } : {}),
}) as VideoShot;
const comp = {
  width: 1920, height: 1080, theme: 'general', video: null,
  blocks: [{ id: 'card', templateId: 'kit:bar-chart', slots: {}, startSec: 1, durationSec: 4, trackIndex: 3 }],
  shots: [shot('plain', 0, 4), shot('treated', 4, 8, true)],
} as unknown as Composition;
const trackStates: TimelineTrackState[] = [
  { trackId: 'spine', timelineIndex: 0, type: 'visual', role: 'primaryNarrative', stackOrder: 0, hidden: false, muted: false },
  {
    trackId: 'broll', timelineIndex: 1, type: 'visual', stackOrder: 2, hidden: false, muted: false,
    clips: [
      { clipId: 'cut', startSec: 1, endSec: 3, kind: 'video', sourceInSec: 0, sourceOutSec: 2, enabled: true, effects: true },
      { clipId: 'still', startSec: 5, endSec: 7, kind: 'image', sourceInSec: 0, sourceOutSec: 2, enabled: true },
    ],
  },
];
const layout = timelineLayout({ comp, metrics, durationSec: 8, trackStates, transitionsEditable: false, audioDropLane: false });

function painted(motionIds?: ReadonlySet<string>) {
  const glyphs = new Map<string, object>();
  const drawn: Array<{ image: unknown; w: number; h: number }> = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get(target, key) {
      if (key in target) return target[key as string];
      if (key === 'measureText') return (text: string) => ({ width: text.length * 5 });
      if (key === 'drawImage') return (image: unknown, ...rest: number[]) => drawn.push({ image, w: rest.at(-2)!, h: rest.at(-1)! });
      return () => {};
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  const colors = new Proxy({}, { get: (_, key) => (key === 'kinds' ? new Proxy({}, { get: () => new Proxy({}, { get: () => '#000' }) }) : '#000') }) as TimelineColors;
  const state: TimelinePaintState = {
    edit: emptyLiveEdit(), topInset: 0, slip: { can: () => false, open: null }, videoDragging: false, insertingAtSec: null,
    width: 1200, height: 400, dpr: 1, scrollLeft: 0, scrollTop: 0, pps: 120, durationSec: 8, surfaceWidth: 960, layout, metrics, colors,
    playheadSec: 0, hoverSec: null, framePick: false, guideSec: null, hoverId: null, captionsTrim: false,
    selectedShots: new Set(), selectedBlocks: new Set(), selectedVisualId: null, selectedAudioId: null, selectedTransitionId: null,
    filmstrip: [], clipStrips: {}, mainLive: true, image: () => null, kindIcon: () => null,
    icon: (name) => {
      if (!glyphs.has(name)) glyphs.set(name, { name });
      return glyphs.get(name) as CanvasImageSource;
    },
    audioMute: false,
    ...(motionIds ? { motionIds, motionMarks: new Map() } : {}),
    labels: { video: '', image: '', captions: '', music: '', missing: '', loading: '', dropAudio: '', emptySpine: '', dropOnSpine: '', inserting: '', blockTitle: () => '' },
  };
  paintTimeline(ctx, state);
  return { glyphs, drawn, state };
}

describe('the effects mark on a timeline clip', () => {
  it('marks the spine and B-roll clips that carry effects, and nothing else', () => {
    expect(layout.items.filter(timelineItemHasEffects).map((item) => item.id).sort()).toEqual(['cut', 'treated']);
  });

  it('paints a small badge with the effects glyph on each marked clip', () => {
    const { glyphs, drawn } = painted();
    const marks = drawn.filter((entry) => entry.image === glyphs.get('effects'));
    expect(marks).toHaveLength(2);
    expect(marks.every((mark) => mark.w === EFFECTS_MARK - 4 && mark.h === EFFECTS_MARK - 4)).toBe(true);
  });
});

describe('the motion mark on a timeline clip', () => {
  const moving = new Set(['treated', 'still', 'card']);

  it('marks spine shots, B-roll clips and graphics whose clip moves', () => {
    expect(layout.items.filter((item) => timelineItemHasMotion(item, moving)).map((item) => item.id).sort()).toEqual(['card', 'still', 'treated']);
    expect(layout.items.some((item) => timelineItemHasMotion(item, undefined))).toBe(false);
  });

  it('paints the motion glyph beside the effects glyph and records where each mark is, so a click on it can be told apart', () => {
    const { glyphs, drawn, state } = painted(moving);
    const marks = drawn.filter((entry) => entry.image === glyphs.get('motion'));
    expect(marks).toHaveLength(3);
    const at = state.motionMarks!;
    expect([...at.keys()].sort()).toEqual(['card', 'still', 'treated']);
    expect(at.get('still')).toEqual({ dx: 4, dy: 4, size: EFFECTS_MARK });
    expect(at.get('treated')!.dx).toBeGreaterThan(EFFECTS_MARK + 7);
    expect(drawn.filter((entry) => entry.image === glyphs.get('effects'))).toHaveLength(2);
  });

  it('draws no motion mark when nothing moves', () => {
    const { glyphs, drawn, state } = painted(new Set());
    expect(drawn.filter((entry) => entry.image === glyphs.get('motion'))).toHaveLength(0);
    expect(state.motionMarks!.size).toBe(0);
  });
});
