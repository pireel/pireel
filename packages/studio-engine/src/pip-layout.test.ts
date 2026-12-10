import { expect, it } from 'vitest';
import { captionBandFor, CLIP_PIP_LAYOUTS, cutawayLayout, DIM_BRIGHTNESS, PIP_PICKER_TEMPLATES, PIP_TEMPLATES, pipGeometry, resolvePipGeometry, setCutawayLayout, validPipOptions, withoutLayoutLabels, type PipBox, type PipCorner, type PipSize } from './pip-layout';
import { fittedPlacement } from './placement';
import { applyEditorCommand, emptyEditorDocumentV2, parseEditorDocumentV2, type ClipPipLayout, type EditorDocumentV2, type EditorTrack, type MediaTimelineClip, type NarrativeTimelineClip, type TimelineClip } from './editor-document';
const portrait = { width: 1080, height: 1920 };
const landscape = { width: 1920, height: 1080 };
const square = { width: 1080, height: 1080 };
const inBounds = (box: PipBox) => { expect(box.x).toBeGreaterThanOrEqual(0); expect(box.y).toBeGreaterThanOrEqual(0); expect(box.x + box.w).toBeLessThanOrEqual(1.000001); expect(box.y + box.h).toBeLessThanOrEqual(1.000001); };
it('preserves both inset aspect ratios for wide, square and tall footage without covering the default caption band', () => {
  for (const canvas of [portrait, landscape, square]) for (const media of [portrait, landscape, square]) for (const size of ['small', 'medium', 'large'] as PipSize[]) {
    const box = pipGeometry('inset', canvas, media, { size }).media;
    inBounds(box);
    expect(box.w * canvas.width / (box.h * canvas.height)).toBeCloseTo(media.width / media.height, 6);
    expect(box.y + box.h).toBeCloseTo(.79, 6);
    const inset = pipGeometry('presenter', canvas, media, { size }, portrait);
    expect(inset.media).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    inBounds(inset.speaker!);
    expect(inset.speaker!.w * canvas.width / (inset.speaker!.h * canvas.height)).toBeCloseTo(9 / 16, 6);
  }
});
it('ends bottom-corner windows above the captions, wherever the captions sit', () => {
  const band = captionBandFor({ on: true, yPct: 74, scale: 1 })!;
  expect(band.top).toBeCloseTo(.66, 6);
  for (const template of ['presenter', 'inset', 'cutout-small'] as const) {
    const geometry = pipGeometry(template, portrait, landscape, { position: 'bottom-right' }, portrait, band);
    const window = template === 'inset' ? geometry.media : geometry.speaker!;
    inBounds(window);
    expect(window.y + window.h).toBeLessThanOrEqual(band.top);
  }
  expect(pipGeometry('presenter', portrait, landscape, { position: 'top-right' }, portrait, band).speaker!.y).toBeCloseTo(.06, 6);
  expect(captionBandFor({ on: false, yPct: 74 })).toBeUndefined();
  const high = captionBandFor({ on: true, yPct: 30 });
  const plain = pipGeometry('presenter', portrait, landscape, {}, portrait).speaker!;
  expect(pipGeometry('presenter', portrait, landscape, {}, portrait, high).speaker).toEqual(plain);
  expect(captionBandFor({ on: true, yPct: 74, sub: {} })!.top).toBeCloseTo(.60, 6);
});
it('lets users move the inset into any corner while keeping size and aspect stable', () => {
  const corners: PipCorner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
  const boxes = corners.map(position => pipGeometry('inset', portrait, landscape, { position }).media);
  boxes.forEach(inBounds);
  expect(boxes[0].y).toBe(.06); expect(boxes[0].x).toBe(.04);
  expect(boxes[1].x + boxes[1].w).toBeCloseTo(.96);
  expect(boxes[2].y + boxes[2].h).toBeCloseTo(.79);
  expect(new Set(boxes.map(box => box.w))).toHaveLength(1);
});
it('splits into two equal halves with the footage on top or below', () => {
  const top = pipGeometry('split', portrait, landscape, {}, portrait);
  const below = pipGeometry('split-bottom', portrait, landscape, {}, portrait);
  expect(top.media).toEqual({ x: 0, y: 0, w: 1, h: .5 }); expect(top.speaker).toEqual({ x: 0, y: .5, w: 1, h: .5 });
  expect(below.media).toEqual({ x: 0, y: .5, w: 1, h: .5 }); expect(below.speaker).toEqual({ x: 0, y: 0, w: 1, h: .5 });
  expect(pipGeometry('split-bottom', landscape, landscape).media).toEqual({ x: .5, y: 0, w: .5, h: 1 });
});
it('fills the split canvas with adjacent panels and uses an upper source crop for portrait speakers', () => {
  for (const canvas of [portrait, landscape]) {
    const split = pipGeometry('split', canvas, landscape, {}, portrait);
    inBounds(split.media); inBounds(split.speaker!);
    expect(split.media.w * split.media.h + split.speaker!.w * split.speaker!.h).toBeCloseTo(1);
    expect(split.mediaFit).toBe('cover'); expect(split.speakerFit).toBe('cover');
    expect(split.speakerAnchorY).toBe(.4);
    if (canvas === portrait) expect(split.media.y + split.media.h).toBe(split.speaker!.y);
    else expect(split.media.x + split.media.w).toBe(split.speaker!.x);
  }
  expect(pipGeometry('split', portrait, landscape, { speakerFit: 'contain' }).speakerFit).toBe('contain');
});
it('uses content proportions for smart layouts and applies the same geometry to all options', () => {
  expect(pipGeometry('smart', portrait, landscape)).toEqual(pipGeometry('split', portrait, landscape));
  expect(pipGeometry('smart', portrait, portrait)).toEqual(pipGeometry('presenter', portrait, portrait));
  expect(resolvePipGeometry({ template: 'presenter' }, portrait, landscape).media).toEqual({ x: 0, y: 0, w: 1, h: 1 });
});
it('validates framing controls before persistence', () => {
  expect(validPipOptions({ template: 'smart' })).toBe(true);
  expect(validPipOptions({ template: 'inset', position: 'bottom-left', size: 'large', mediaFit: 'cover' })).toBe(true);
  expect(validPipOptions({ template: 'split', speakerFocus: { x: .5, y: .2 } })).toBe(true);
  for (const patch of [{ position: 'middle' }, { size: 10 }, { mediaFit: 'stretch' }, { speakerFit: 'stretch' }, { speakerFocus: { x: .5, y: 1.2 } }, { speakerFocus: { y: .5 } }]) expect(validPipOptions({ template: 'inset', ...patch })).toBe(false);
});

it('keeps cutout presenters inside the canvas overlapping footage while fitting small insets without distortion', () => {
  for (const canvas of [portrait, landscape, square]) for (const source of [portrait, landscape]) {
    for (const template of ['cutout', 'cutout-small'] as const) {
      const geometry = pipGeometry(template, canvas, landscape, {}, source);
      expect(geometry.speakerCutout).toBe(true);
      expect(geometry.speakerFit).toBe(template === 'cutout' ? 'cover' : 'contain');
      inBounds(geometry.speaker!); inBounds(geometry.media);
      const speaker = geometry.speaker!;
      if (template === 'cutout-small') expect(speaker.w * canvas.width / (speaker.h * canvas.height)).toBeCloseTo(source.width / source.height);
      expect(speaker.x).toBeLessThan(geometry.media.x + geometry.media.w);
      expect(speaker.y).toBeLessThan(geometry.media.y + geometry.media.h);
    }
  }
});
it('offers full-screen footage per shot, not as a template', () => {
  expect(PIP_TEMPLATES.map(template => template.id)).toContain('full');
  expect(PIP_PICKER_TEMPLATES.map(template => template.id)).not.toContain('full');
  const full = pipGeometry('full', portrait, landscape, {}, portrait);
  expect(full.media).toEqual({ x: 0, y: 0, w: 1, h: 1 }); expect(full.speaker).toBeUndefined(); expect(full.mediaFit).toBe('cover');
});

const track = (id: string, type: EditorTrack['type'], stackOrder: number, clips: TimelineClip[], role?: EditorTrack['role']): EditorTrack => ({ id, type, ...(role ? { role } : {}), stackOrder, muted: false, hidden: false, locked: false, syncLocked: true, clips });
const spineClip = (id: string, startFrame: number, durationFrames: number, sourceInSec = startFrame / 30): NarrativeTimelineClip => ({ id, kind: 'narrative', assetId: 'talk', startFrame, durationFrames, sourceInSec, sourceOutSec: sourceInSec + durationFrames / 30, enabled: true, properties: {} });
const picture = (id: string, startFrame: number, durationFrames = 90): MediaTimelineClip => ({ id, kind: 'media', assetId: 'wide', startFrame, durationFrames, sourceInSec: 0, sourceOutSec: durationFrames / 30, enabled: true });
function talk(canvas: { width: number; height: number }, spine: NarrativeTimelineClip[], pictures: MediaTimelineClip[]): EditorDocumentV2 {
  const base = emptyEditorDocumentV2({ width: canvas.width, height: canvas.height, fps: 30 });
  return {
    ...base,
    assets: {
      talk: { id: 'talk', kind: 'video', locator: {}, metadata: { ...portrait, durationSec: 60 } },
      wide: { id: 'wide', kind: 'image', locator: {}, metadata: landscape },
    },
    timeline: { tracks: [track(base.semantics.primaryNarrativeTrackId, 'visual', 0, spine, 'primaryNarrative'), track('broll', 'visual', 2, pictures, 'broll')] },
  };
}
const spineOf = (document: EditorDocumentV2) => document.timeline.tracks.find(row => row.id === document.semantics.primaryNarrativeTrackId)!.clips as NarrativeTimelineClip[];
const brollOf = (document: EditorDocumentV2) => document.timeline.tracks.find(row => row.id === 'broll')!.clips as MediaTimelineClip[];
const laneOf = (document: EditorDocumentV2, clipId: string) => document.timeline.tracks.find(row => row.clips.some(clip => clip.id === clipId))!;
const pictureOf = (document: EditorDocumentV2, clipId: string) => laneOf(document, clipId).clips.find(clip => clip.id === clipId) as MediaTimelineClip;
const underTalk = (document: EditorDocumentV2, clipId: string) => laneOf(document, clipId).stackOrder < document.timeline.tracks.find(row => row.id === document.semantics.primaryNarrativeTrackId)!.stackOrder;
const laid = (document: EditorDocumentV2, clipId: string, layout: Parameters<typeof setCutawayLayout>[1]['layout']) => {
  const result = setCutawayLayout(document, { clipId, layout });
  if (!result.ok) throw new Error(result.error);
  return result;
};

it('splits the spine at the picture edges, frames that piece as the speaker window and puts the picture on a lane under the talk', () => {
  const document = talk(portrait, [spineClip('m', 0, 600)], [picture('a', 30)]);
  const result = laid(document, 'a', { layout: 'presenter', position: 'top-left' });
  const geometry = pipGeometry('presenter', portrait, landscape, { position: 'top-left' }, portrait);
  const spine = spineOf(result.document);
  expect(spine.map(clip => [clip.startFrame, clip.durationFrames])).toEqual([[0, 30], [30, 90], [120, 480]]);
  expect(spine[1]).toMatchObject({ box: geometry.speaker });
  expect(spine[1]).not.toHaveProperty('layout');
  for (const key of ['layer', 'backdrop']) expect(spine[1]).not.toHaveProperty(key);
  expect(spine[1]!.sourceInSec).toBeCloseTo(1, 6);
  for (const piece of [spine[0]!, spine[2]!]) expect(piece).not.toHaveProperty('box');
  expect(result.spineClipIds).toEqual([spine[1]!.id]);
  expect(laneOf(result.document, 'a')).toMatchObject({ id: 'track_broll_under', type: 'visual', role: 'broll', stackOrder: -1 });
  expect(result.document.timeline.tracks.some(row => row.id === 'broll')).toBe(false);
  for (const key of ['box', 'crop', 'fit', 'keyframes']) expect(pictureOf(result.document, 'a')).not.toHaveProperty(key);
  expect(result.document.timeline.tracks.some(row => (row.role as string | undefined) === 'pipLayer')).toBe(false);
  expect(cutawayLayout(result.document, 'a')).toEqual({ layout: 'presenter', position: 'top-left', size: 'medium' });
});

it('cuts only where the spine has no cut yet, and keeps the transcript section across the new cuts', () => {
  const document = talk(portrait, [spineClip('m', 0, 30), spineClip('n', 30, 570)], [picture('a', 30)]);
  const spine = spineOf(laid(document, 'a', { layout: 'split' }).document);
  expect(spine.map(clip => [clip.id, clip.startFrame])).toEqual([['m', 0], ['n', 30], ['n~split-120', 120]]);
  expect(spine.map(clip => clip.transcriptSectionId ?? clip.id)).toEqual(['m', 'n', 'n']);
});

it('sets a split beside the picture with a cropped speaker, the picture staying above the talk', () => {
  const document = talk(portrait, [spineClip('m', 0, 600)], [picture('a', 30)]);
  const result = laid(document, 'a', { layout: 'split' });
  const geometry = pipGeometry('split', portrait, landscape, {}, portrait);
  const piece = spineOf(result.document)[1]!;
  const speaker = fittedPlacement(portrait, portrait, { fit: 'cover', area: geometry.speaker!, anchorX: .5, anchorY: .4 });
  expect(piece).toMatchObject(speaker);
  expect(piece).not.toHaveProperty('backdrop');
  expect(underTalk(result.document, 'a')).toBe(false);
  expect(piece.box).toEqual(geometry.speaker);
  expect(piece.crop!.w).toBe(1);
  expect(piece.crop!.y + piece.crop!.h * .5).toBeCloseTo(.4, 3);
  expect(piece.properties).not.toHaveProperty('preciseFraming');
  expect(piece).not.toHaveProperty('layer');
  const [shot] = brollOf(result.document);
  expect(shot!.box).toEqual(geometry.media);
  expect(shot).not.toHaveProperty('crop');
  expect(shot).not.toHaveProperty('fit');
  expect(shot).not.toHaveProperty('keyframes');
});

const zoomKeys = [{ frame: 0, crop: { x: 0, y: 0, w: 1, h: 1 } }, { frame: 30, crop: { x: 0.05, y: 0.08, w: 0.8333, h: 0.8333 } }];
const push = {
  placement: [{ frame: 0, box: { x: 0, y: 0, w: 1, h: 1 } }, { frame: 90, box: { x: -0.1, y: -0.1, w: 1.2, h: 1.2 } }, ...zoomKeys],
  opacity: [{ frame: 0, value: 0 }, { frame: 10, value: 1 }],
};

it('keeps the placement and opacity keys of a picture a layout leaves full frame', () => {
  const moving: MediaTimelineClip = { ...picture('a', 30), keyframes: push };
  for (const layout of ['presenter', 'backdrop'] as const) {
    const result = laid(talk(portrait, [spineClip('m', 0, 600)], [moving]), 'a', { layout });
    expect(pictureOf(result.document, 'a'), layout).toMatchObject({ keyframes: push });
    expect(result.droppedKeyframes, layout).toEqual([]);
  }
  const presenter = laid(talk(portrait, [spineClip('m', 0, 600)], [moving]), 'a', { layout: 'presenter' }).document;
  const cleared = laid(presenter, 'a', null);
  expect(pictureOf(cleared.document, 'a')).toMatchObject({ keyframes: push });
  expect(cleared.droppedKeyframes).toEqual([]);
});

it('drops the box keys of a picture a layout puts in its own window, keeping its zoom keys and fades, and says so', () => {
  const moving: MediaTimelineClip = { ...picture('a', 30), keyframes: push };
  for (const layout of ['inset', 'split', 'split-bottom', 'dim'] as const) {
    const result = laid(talk(portrait, [spineClip('m', 0, 600)], [moving]), 'a', { layout });
    const shot = pictureOf(result.document, 'a');
    expect(shot.keyframes, layout).toEqual({ opacity: push.opacity, placement: zoomKeys });
    expect(result.droppedKeyframes, layout).toEqual(['box']);
  }
});

it('darkens the speaker under a dim picture and gives the grade back when cleared', () => {
  const document = talk(portrait, [{ ...spineClip('m', 0, 600), properties: { filter: { contrast: 1.1 } } }], [picture('a', 30)]);
  const dim = laid(document, 'a', { layout: 'dim' }).document;
  expect(spineOf(dim)[1]!.properties.filter).toEqual({ contrast: 1.1, brightness: DIM_BRIGHTNESS });
  const cleared = laid(dim, 'a', null).document;
  expect(spineOf(cleared)[1]!.properties.filter).toEqual({ contrast: 1.1 });
  expect(spineOf(cleared)[1]).not.toHaveProperty('layout');
});

it('returns the spine pieces to full frame on full without merging them, and re-lays a changed layout in place', () => {
  const document = talk(portrait, [spineClip('m', 0, 600)], [picture('a', 30)]);
  const presenter = laid(document, 'a', { layout: 'presenter' }).document;
  expect(underTalk(presenter, 'a')).toBe(true);
  const cleared = laid(presenter, 'a', null).document;
  const pieces = spineOf(cleared);
  expect(pieces).toHaveLength(3);
  for (const piece of pieces) for (const key of ['box', 'crop', 'layer', 'backdrop', 'layout']) expect(piece).not.toHaveProperty(key);
  for (const key of ['box', 'crop', 'fit']) expect(pictureOf(cleared, 'a')).not.toHaveProperty(key);
  expect(underTalk(cleared, 'a')).toBe(false);
  expect(laneOf(cleared, 'a')).toMatchObject({ type: 'visual', role: 'broll' });
  expect(cleared.timeline.tracks.some(row => row.id === 'track_broll_under')).toBe(false);
  const split = laid(presenter, 'a', { layout: 'split' }).document;
  expect(spineOf(split)).toHaveLength(3);
  expect(cutawayLayout(split, 'a')).toEqual({ layout: 'split' });
  expect(underTalk(split, 'a')).toBe(false);
  expect(underTalk(laid(presenter, 'a', { layout: 'inset' }).document, 'a')).toBe(false);
});

it('puts a cleared picture back on the B-roll lane it would get when added, reusing a free one', () => {
  const document = talk(portrait, [spineClip('m', 0, 600)], [picture('a', 30), picture('b', 300)]);
  const presenter = laid(document, 'a', { layout: 'presenter' }).document;
  expect(laneOf(presenter, 'b').id).toBe('broll');
  expect(laneOf(laid(presenter, 'a', null).document, 'a').id).toBe('broll');
});

it('reuses the nearest free lane under the talk and opens a new one below the lowest when it is taken', () => {
  const document = talk(portrait, [spineClip('m', 0, 600)], [picture('a', 30), picture('b', 300)]);
  const one = laid(document, 'a', { layout: 'presenter' }).document;
  const both = laid(one, 'b', { layout: 'presenter' }).document;
  expect(laneOf(both, 'b').id).toBe(laneOf(both, 'a').id);
  const overlapping = talk(portrait, [spineClip('m', 0, 600)], [picture('a', 30), picture('c', 60)]);
  const second = laid(laid(overlapping, 'a', { layout: 'presenter' }).document, 'c', { layout: 'presenter' }).document;
  expect(laneOf(second, 'c').id).not.toBe(laneOf(second, 'a').id);
  expect(laneOf(second, 'c').stackOrder).toBe(laneOf(second, 'a').stackOrder - 1);
});

it('keeps the speaker window on its spine piece when the picture moves later, and the moved picture reads as no layout', () => {
  const document = laid(talk(portrait, [spineClip('m', 0, 600)], [picture('a', 30)]), 'a', { layout: 'presenter' }).document;
  const moved = { ...document, timeline: { ...document.timeline, tracks: document.timeline.tracks.map(row => row.clips.some(clip => clip.id === 'a') ? { ...row, clips: row.clips.map(clip => ({ ...clip, startFrame: 300 })) } : row) } };
  expect(spineOf(moved)[1]!.box).toEqual(spineOf(document)[1]!.box);
  expect(cutawayLayout(moved, 'a')).toBeNull();
});

const copiesOf = (document: EditorDocumentV2) => document.timeline.tracks.flatMap(row => row.clips.filter((clip): clip is MediaTimelineClip => clip.kind === 'media' && !!clip.video?.personMatte));

it('puts a new background behind the speaker: the picture just over the talk, an ordinary cut-out copy of the talk over it', () => {
  const document = talk(portrait, [spineClip('m', 0, 600)], [picture('a', 30)]);
  const result = laid(document, 'a', { layout: 'backdrop' });
  const backdrop = result.document;
  expect(result.spineClipIds).toEqual([]);
  expect(spineOf(backdrop)).toEqual(spineOf(document));
  expect(pictureOf(backdrop, 'a')).not.toHaveProperty('box');
  expect(pictureOf(backdrop, 'a')).not.toHaveProperty('crop');
  expect(copiesOf(backdrop)).toMatchObject([{ id: 'm-cutout', assetId: 'talk', startFrame: 30, durationFrames: 90, sourceInSec: 1, sourceOutSec: 4, video: { personMatte: true, audioMuted: true } }]);
  expect(underTalk(backdrop, 'a')).toBe(false);
  expect(laneOf(backdrop, 'a').stackOrder).toBeLessThan(laneOf(backdrop, 'm-cutout').stackOrder);
  expect(laneOf(backdrop, 'm-cutout')).toMatchObject({ type: 'visual', role: 'broll' });
  expect(copiesOf(laid(backdrop, 'a', { layout: 'backdrop' }).document)).toHaveLength(1);
  const front = laid(backdrop, 'a', null).document;
  expect(copiesOf(front)).toEqual([]);
  expect(cutawayLayout(front, 'a')).toBeNull();
  const wide: MediaTimelineClip = { id: 'whole', kind: 'media', assetId: 'talk', startFrame: 0, durationFrames: 600, sourceInSec: 0, sourceOutSec: 20, enabled: true, video: { personMatte: true } };
  const own = { ...document, timeline: { tracks: [...document.timeline.tracks, track('copy', 'visual', 5, [wide], 'broll')] } };
  const under = laid(own, 'a', { layout: 'backdrop' }).document;
  expect(copiesOf(under).map(clip => clip.id)).toEqual(['whole']);
  const over = laid(under, 'a', null).document;
  expect(copiesOf(over).map(clip => clip.id)).toEqual(['whole']);
  expect(laneOf(over, 'a').stackOrder).toBeGreaterThan(laneOf(over, 'whole').stackOrder);
});

it('moves the speaker window as one across every spine piece under a run of pictures', () => {
  const document = talk(portrait, [spineClip('m', 0, 60), spineClip('n', 60, 60, 3), spineClip('o', 120, 480, 6)], [picture('a', 30, 60), picture('b', 90, 60)]);
  const both = laid(laid(document, 'a', { layout: 'presenter' }).document, 'b', { layout: 'presenter' }).document;
  const spineId = both.semantics.primaryNarrativeTrackId;
  const windowed = spineOf(both).filter(clip => clip.box);
  expect(windowed.length).toBeGreaterThan(2);
  const box = { x: .5, y: .5, w: .3, h: .3 };
  const moved = applyEditorCommand(both, { type: 'clip.patch', trackId: spineId, clipId: windowed[1]!.id, patch: { box } });
  if (!moved.ok) throw new Error(moved.error.message);
  const ids = new Set(windowed.map(clip => clip.id));
  for (const clip of spineOf(moved.document)) {
    if (ids.has(clip.id)) expect(clip.box).toEqual(box);
    else expect(clip).not.toHaveProperty('box');
  }
});

it('refuses the spine, and a locked spine', () => {
  const document = talk(portrait, [spineClip('m', 0, 600)], [picture('a', 30)]);
  expect(setCutawayLayout(document, { clipId: 'm', layout: { layout: 'inset' } })).toMatchObject({ ok: false, code: 'invalid-command' });
  const locked = { ...document, timeline: { tracks: document.timeline.tracks.map(row => row.role === 'primaryNarrative' ? { ...row, locked: true } : row) } };
  expect(setCutawayLayout(locked, { clipId: 'a', layout: { layout: 'presenter' } })).toMatchObject({ ok: false, code: 'track-locked' });
});

it('opens a project saved with derived layout lanes as spine pieces with the same speaker windows', () => {
  const band = captionBandFor({ on: true, yPct: 86, scale: 1 })!;
  const geometry = pipGeometry('presenter', landscape, landscape, { position: 'bottom-left', size: 'small' }, landscape, band);
  const old = talk(landscape, [{ ...spineClip('jon', 0, 900), properties: { preciseFraming: { scale: 1, anchorX: .5, anchorY: .5, coordinateSpace: 'source-normalized' } } } as never], []);
  old.assets.talk!.metadata = { ...landscape, durationSec: 60 };
  old.appearance.captionStyle = { on: true, yPct: 86, scale: 1 };
  const pip = { layout: 'presenter', position: 'bottom-left', size: 'small' };
  const shot = (id: string, startFrame: number, durationFrames: number, enabled = true) => ({ ...picture(id, startFrame, durationFrames), enabled, box: { x: 0, y: 0, w: 1, h: 1 }, fit: 'cover', keyframes: { opacity: [{ frame: 0, value: 0 }, { frame: 11, value: 1 }] }, pipLayout: pip });
  const seat = (owner: string, startFrame: number, durationFrames: number) => ({ id: `${owner}-presenter-jon`, kind: 'media', assetId: 'talk', enabled: true, startFrame, durationFrames, sourceInSec: startFrame / 30, sourceOutSec: (startFrame + durationFrames) / 30, fit: 'contain', anchorX: .5, anchorY: .5, box: geometry.speaker, video: { audioMuted: true } });
  const ground = (owner: string, startFrame: number, durationFrames: number) => ({ id: `${owner}-ground`, kind: 'graphic', enabled: true, startFrame, durationFrames, anchor: { type: 'timeline' }, block: { templateId: 'custom', label: 'backdrop', box: { x: 0, y: 0, w: 1, h: 1 }, slots: { innerHtml: `<div style="position:absolute;inset:0;background:#171717"></div>`, timelineBody: '', authoredDurationSec: durationFrames / 30 } } });
  const saved = {
    ...old,
    timeline: { tracks: [
      old.timeline.tracks[0],
      track('track_captions', 'caption', 6, [{ id: 'cap', kind: 'caption', managed: true, enabled: true, startFrame: 0, durationFrames: 60, anchor: { type: 'timeline' }, block: { templateId: 'caption', slots: {} } } as never], 'managedCaptions'),
      { ...track('broll-layout-backdrop', 'graphics', 1, [ground('a', 120, 83), ground('b', 300, 83)] as never), role: 'cutoutLayer', muted: true, syncLocked: false },
      track('broll', 'visual', 2, [shot('a', 120, 83), shot('b', 300, 83), shot('off', 600, 60, false)] as never, 'broll'),
      { ...track('broll-layout-speaker', 'visual', 2.5, [seat('a', 120, 83), seat('b', 300, 83)] as never), role: 'cutoutLayer', muted: true, syncLocked: false },
    ] },
  };
  const opened = parseEditorDocumentV2(JSON.parse(JSON.stringify(saved)))!;
  expect(opened.timeline.tracks.map(row => row.id)).toEqual([old.semantics.primaryNarrativeTrackId, 'track_broll_under', 'track_captions', 'broll']);
  const spine = spineOf(opened);
  expect(spine.map(clip => [clip.startFrame, clip.durationFrames])).toEqual([[0, 120], [120, 83], [203, 97], [300, 83], [383, 517]]);
  for (const index of [1, 3]) {
    const oldSeat = saved.timeline.tracks[4]!.clips[index === 1 ? 0 : 1] as unknown as MediaTimelineClip;
    for (const key of ['x', 'y', 'w', 'h'] as const) expect(spine[index]!.box![key]).toBeCloseTo(oldSeat.box![key], 4);
    expect(spine[index]!.startFrame).toBe(oldSeat.startFrame);
    expect(spine[index]!.sourceInSec).toBeCloseTo(oldSeat.sourceInSec, 6);
    expect(spine[index]).not.toHaveProperty('layout');
    for (const key of ['layer', 'backdrop']) expect(spine[index]).not.toHaveProperty(key);
  }
  for (const index of [0, 2, 4]) expect(spine[index]).not.toHaveProperty('box');
  expect(underTalk(opened, 'a') && underTalk(opened, 'b')).toBe(true);
  for (const id of ['a', 'b']) expect(cutawayLayout(opened, id)).toEqual(pip);
  expect(underTalk(opened, 'off')).toBe(false);
  const broll = ['a', 'b', 'off'].map(id => pictureOf(opened, id));
  for (const clip of broll) expect(clip).not.toHaveProperty('pipLayout');
  expect(broll[0]).not.toHaveProperty('box');
  expect(broll[0]).not.toHaveProperty('fit');
  for (const clip of spine) expect(clip.properties).not.toHaveProperty('preciseFraming');
  for (const clip of broll) expect(clip).not.toHaveProperty('keyframes');
  expect(parseEditorDocumentV2(JSON.parse(JSON.stringify(opened)))).toEqual(opened);
});

const corners: PipCorner[] = ['top-left', 'top-right', 'bottom-left', 'bottom-right'];
const sizes: PipSize[] = ['small', 'medium', 'large'];
const layoutTable: ClipPipLayout[] = CLIP_PIP_LAYOUTS.flatMap((layout): ClipPipLayout[] => layout === 'inset' || layout === 'presenter'
  ? corners.flatMap(position => sizes.map(size => ({ layout, position, size })))
  : [{ layout }]);

it('reads every layout it lays back as itself, with the window corner and size', () => {
  for (const canvas of [portrait, landscape]) for (const layout of layoutTable) {
    const document = talk(canvas, [spineClip('m', 0, 600)], [picture('a', 30)]);
    expect(cutawayLayout(laid(document, 'a', layout).document, 'a'), `${canvas.width}x${canvas.height} ${JSON.stringify(layout)}`).toEqual(layout);
  }
  const defaults = laid(talk(portrait, [spineClip('m', 0, 600)], [picture('a', 30)]), 'a', { layout: 'inset' }).document;
  expect(cutawayLayout(defaults, 'a')).toEqual({ layout: 'inset', position: 'bottom-right', size: 'medium' });
});

it('reads every layout over its own previous layout the same way', () => {
  const document = talk(portrait, [spineClip('m', 0, 600)], [picture('a', 30)]);
  for (const from of layoutTable.filter(row => !row.size || row.size === 'medium')) for (const to of layoutTable.filter(row => !row.position || row.position === 'top-left')) {
    const switched = laid(laid(document, 'a', from).document, 'a', to).document;
    expect(cutawayLayout(switched, 'a'), `${from.layout} -> ${to.layout}`).toEqual(to);
    const pieces = spineOf(switched).filter(piece => piece.startFrame >= 30 && piece.startFrame < 120);
    for (const piece of pieces) {
      expect(piece.properties.filter?.brightness ?? 1).toBeCloseTo(to.layout === 'dim' ? DIM_BRIGHTNESS : 1, 6);
      expect(piece.properties).not.toHaveProperty('cutout');
    }
    expect(copiesOf(switched).length > 0, `${from.layout} -> ${to.layout}`).toBe(to.layout === 'backdrop');
  }
});

const handTalk = (canvas: { width: number; height: number }, piece: Partial<NarrativeTimelineClip>, shot: Partial<MediaTimelineClip>, under: boolean | 'copy' = false) => {
  const document = talk(canvas, [spineClip('m', 0, 30), { ...spineClip('n', 30, 90), ...piece }, spineClip('o', 120, 480)], [{ ...picture('a', 30), ...shot }]);
  if (!under) return document;
  if (under === true) return { ...document, timeline: { tracks: document.timeline.tracks.map(row => row.id === 'broll' ? { ...row, stackOrder: -1 } : row) } };
  const copy: MediaTimelineClip = { id: 'n-copy', kind: 'media', assetId: 'talk', startFrame: 30, durationFrames: 90, sourceInSec: 1, sourceOutSec: 4, enabled: true, video: { personMatte: true } };
  return { ...document, timeline: { tracks: [...document.timeline.tracks, track('copy', 'visual', 5, [copy], 'broll')] } };
};

it('reads a picture placed by hand that matches a layout as that layout', () => {
  const presenter = pipGeometry('presenter', portrait, landscape, { position: 'top-right', size: 'large' }, portrait);
  expect(cutawayLayout(handTalk(portrait, { box: presenter.speaker! }, {}, true), 'a')).toEqual({ layout: 'presenter', position: 'top-right', size: 'large' });
  const inset = pipGeometry('inset', landscape, landscape, { position: 'bottom-left', size: 'small' }, portrait);
  expect(cutawayLayout(handTalk(landscape, {}, { box: inset.media }), 'a')).toEqual({ layout: 'inset', position: 'bottom-left', size: 'small' });
  expect(cutawayLayout(handTalk(portrait, { box: { x: 0, y: .5, w: 1, h: .5 } }, { box: { x: 0, y: 0, w: 1, h: .5 } }), 'a')).toEqual({ layout: 'split' });
  expect(cutawayLayout(handTalk(landscape, { box: { x: 0, y: 0, w: .5, h: 1 } }, { box: { x: .5, y: 0, w: .5, h: 1 } }), 'a')).toEqual({ layout: 'split-bottom' });
  expect(cutawayLayout(handTalk(portrait, { properties: { filter: { brightness: .39 } } }, { box: { x: .1, y: .1, w: .8, h: .5 } }), 'a')).toEqual({ layout: 'dim' });
  expect(cutawayLayout(handTalk(portrait, {}, {}, 'copy'), 'a')).toEqual({ layout: 'backdrop' });
  expect(cutawayLayout(handTalk(portrait, {}, { box: { x: .1, y: .1, w: .3, h: .3 } }, 'copy'), 'a')).not.toEqual({ layout: 'backdrop' });
  expect(cutawayLayout(handTalk(portrait, {}, {}), 'a')).toBeNull();
  expect(cutawayLayout(handTalk(portrait, {}, {}, true), 'a')).toBeNull();
  expect(cutawayLayout(handTalk(portrait, { box: { x: .1, y: .1, w: .3, h: .3 } }, { box: { x: .5, y: .5, w: .3, h: .3 } }), 'a')).toBeNull();
  expect(cutawayLayout(handTalk(portrait, { properties: { filter: { brightness: .5 } } }, {}), 'a')).toBeNull();
  expect(cutawayLayout(talk(portrait, [spineClip('m', 0, 600)], [picture('a', 30)]), 'm')).toBeNull();
});

it('clears what it finds on the talk pieces, not what a label says', () => {
  const dim = laid(handTalk(portrait, { properties: { filter: { contrast: 1.1, brightness: .38 } } }, { box: { x: .1, y: .1, w: .8, h: .5 } }), 'a', null).document;
  expect(spineOf(dim)[1]!.properties.filter).toEqual({ contrast: 1.1 });
  const backdrop = laid(handTalk(portrait, {}, {}, 'copy'), 'a', null).document;
  expect(copiesOf(backdrop)).toEqual([]);
  expect(cutawayLayout(backdrop, 'a')).toBeNull();
  const presenter = laid(handTalk(portrait, { box: { x: .6, y: .5, w: .3, h: .3 }, crop: { x: 0, y: .1, w: 1, h: .6 }, radius: .02 }, {}, true), 'a', null).document;
  for (const key of ['box', 'crop', 'radius']) expect(spineOf(presenter)[1]).not.toHaveProperty(key);
  expect(underTalk(presenter, 'a')).toBe(false);
  const split = laid(handTalk(portrait, { box: { x: 0, y: .5, w: 1, h: .5 } }, { box: { x: 0, y: 0, w: 1, h: .5 } }), 'a', null).document;
  expect(spineOf(split)[1]).not.toHaveProperty('box');
  expect(pictureOf(split, 'a')).not.toHaveProperty('box');
  const inset = laid(handTalk(portrait, { properties: { filter: { brightness: .38 } } }, {}), 'a', { layout: 'inset' }).document;
  expect(spineOf(inset)[1]!.properties).not.toHaveProperty('filter');
  expect(cutawayLayout(inset, 'a')).toMatchObject({ layout: 'inset' });
});

it('drops the layout label saved projects carry, and leaves a document without one as it is', () => {
  const document = laid(talk(portrait, [spineClip('m', 0, 600)], [picture('a', 30)]), 'a', { layout: 'presenter' }).document;
  const saved = JSON.parse(JSON.stringify(document)) as EditorDocumentV2;
  const spineTrack = saved.timeline.tracks.find(row => row.id === saved.semantics.primaryNarrativeTrackId)!;
  spineTrack.clips = spineTrack.clips.map((clip, index) => index === 1 ? { ...clip, layout: { layout: 'presenter' } } as unknown as TimelineClip : clip);
  const opened = parseEditorDocumentV2(saved)!;
  for (const clip of spineOf(opened)) expect(clip).not.toHaveProperty('layout');
  expect(cutawayLayout(opened, 'a')).toEqual({ layout: 'presenter', position: 'bottom-right', size: 'medium' });
  const again = parseEditorDocumentV2(opened)!;
  expect(again).toEqual(opened);
  expect(withoutLayoutLabels(opened)).toBe(opened);
});
