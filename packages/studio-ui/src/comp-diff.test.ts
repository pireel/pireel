import { describe, expect, it } from 'vitest';
import {
  applyOverlayDocumentEdits,
  compositionToEditorDocument,
  projectDocumentToComposition,
  type Composition,
} from '@pireel/studio-engine/composition';
import {
  blockPatchableChange,
  canApplyBlockPatchInPlace,
  nativePlacementOnlyChange,
  sameExceptCapStyle,
  shotFramingOnlyChange,
} from './comp-diff';

const base = (): Composition => ({
  width: 1080,
  height: 1920,
  theme: 'general',
  video: null,
  blocks: [],
  shots: [{ id: 's1', srcStart: 0, srcEnd: 3 }],
});

describe('shotFramingOnlyChange', () => {
  it('a crop or corner radius takes the live preview/timeline fast path', () => {
    const a = base();
    const b = { ...a, shots: [{ ...a.shots![0]!, crop: { x: 0.2, y: 0.1, w: 0.5, h: 0.5 }, radius: 0.02 }] };
    expect(shotFramingOnlyChange(a, b)).toBe(true);
  });

  it('does not classify a value-identical V2 projection as a framing edit', () => {
    const document = compositionToEditorDocument({ projectId: 'projection-noop', composition: base() }).document;
    expect(shotFramingOnlyChange(projectDocumentToComposition(document), projectDocumentToComposition(document))).toBe(false);
  });
});

describe('sameExceptCapStyle', () => {
  it('requires the caption style to actually change', () => {
    const document = compositionToEditorDocument({ projectId: 'projection-caption-noop', composition: base() }).document;
    expect(sameExceptCapStyle(projectDocumentToComposition(document), projectDocumentToComposition(document))).toBe(false);
  });
});

describe('nativePlacementOnlyChange', () => {
  it('keeps primary-video move/resize commits off the iframe rebuild path', () => {
    const before = base();
    const after = { ...before, shots: [{ ...before.shots![0]!, box: { x: 0.1, y: 0.2, w: 0.7, h: 0.6 } }] };
    expect(nativePlacementOnlyChange(
      before,
      after,
      { videoPlacements: [{ shotId: 's1', startSec: 0, endSec: 3 }], supplementalVisuals: [] },
      { videoPlacements: [{ shotId: 's1', startSec: 0, endSec: 3, box: { x: 0.1, y: 0.2, w: 0.7, h: 0.6 } }], supplementalVisuals: [] },
    )).toBe(true);
  });

  it('keeps a static supplemental-video box commit off the iframe rebuild path', () => {
    const visual = {
      clipId: 'v1', trackId: 'visual-1', stackOrder: 1, kind: 'video' as const,
      source: 'video.mp4', startSec: 0, endSec: 3, sourceInSec: 0, sourceOutSec: 3,
      muted: false,
    };
    expect(nativePlacementOnlyChange(
      base(),
      base(),
      { videoPlacements: [], supplementalVisuals: [visual] },
      { videoPlacements: [], supplementalVisuals: [{ ...visual, box: { x: 0.2, y: 0.2, w: 0.6, h: 0.6 } }] },
    )).toBe(true);
  });

  it('rejects structural edits and animated media boxes', () => {
    const before = base();
    const after = { ...before, width: 720 };
    expect(nativePlacementOnlyChange(
      before,
      after,
      { videoPlacements: [{ shotId: 's1', startSec: 0, endSec: 3 }], supplementalVisuals: [] },
      { videoPlacements: [{ shotId: 's1', startSec: 0, endSec: 3, box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } }], supplementalVisuals: [] },
    )).toBe(false);

    const animated = {
      clipId: 'v1', trackId: 'visual-1', stackOrder: 1, kind: 'video' as const,
      source: 'video.mp4', startSec: 0, endSec: 3, sourceInSec: 0, sourceOutSec: 3,
      muted: false,
      keyframes: { placement: [{ atSec: 1, box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } }] },
    };
    expect(nativePlacementOnlyChange(
      before,
      before,
      { videoPlacements: [], supplementalVisuals: [animated] },
      { videoPlacements: [], supplementalVisuals: [{ ...animated, box: { x: 0.2, y: 0.2, w: 0.6, h: 0.6 } }] },
    )).toBe(false);
  });
});

describe('nativePlacementOnlyChange with crop and radius', () => {
  const visual = {
    clipId: 'v1', trackId: 'visual-1', stackOrder: 1, kind: 'video' as const,
    source: 'video.mp4', startSec: 0, endSec: 3, sourceInSec: 0, sourceOutSec: 3,
    muted: false,
  };

  it('keeps a B-roll crop and corner radius commit off the iframe rebuild path', () => {
    expect(nativePlacementOnlyChange(
      base(),
      base(),
      { videoPlacements: [], supplementalVisuals: [visual] },
      { videoPlacements: [], supplementalVisuals: [{ ...visual, crop: { x: 0.1, y: 0.1, w: 0.6, h: 0.6 }, radius: 0.03 }] },
    )).toBe(true);
  });

  it('rebuilds a B-roll clip with placement keys when its resting framing changes, since the keys are drawn from it', () => {
    const animated = { ...visual, keyframes: { placement: [{ atSec: 1, box: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } }] } };
    expect(nativePlacementOnlyChange(
      base(),
      base(),
      { videoPlacements: [], supplementalVisuals: [animated] },
      { videoPlacements: [], supplementalVisuals: [{ ...animated, crop: { x: 0.2, y: 0.2, w: 0.5, h: 0.5 } }] },
    )).toBe(false);
  });

  it('takes a spine crop change that only the shots carry', () => {
    const before = base();
    const after = { ...before, shots: [{ ...before.shots![0]!, crop: { x: 0.25, y: 0, w: 0.5, h: 1 } }] };
    const placements = [{ shotId: 's1', startSec: 0, endSec: 3 }];
    expect(nativePlacementOnlyChange(
      before,
      after,
      { videoPlacements: placements, supplementalVisuals: [] },
      { videoPlacements: placements, supplementalVisuals: [] },
    )).toBe(true);
  });

  it('rejects a placement update combined with another media or composition edit', () => {
    const framed = { ...visual, crop: { x: 0.1, y: 0, w: 0.8, h: 1 } };
    expect(nativePlacementOnlyChange(
      base(),
      base(),
      { videoPlacements: [], supplementalVisuals: [visual] },
      { videoPlacements: [], supplementalVisuals: [{ ...framed, source: 'other.mp4' }] },
    )).toBe(false);
    expect(nativePlacementOnlyChange(
      base(),
      { ...base(), width: 720 },
      { videoPlacements: [], supplementalVisuals: [visual] },
      { videoPlacements: [], supplementalVisuals: [framed] },
    )).toBe(false);
    expect(nativePlacementOnlyChange(
      base(),
      base(),
      { videoPlacements: [], supplementalVisuals: [visual] },
      { videoPlacements: [], supplementalVisuals: [visual] },
    )).toBe(false);
  });
});

describe('blockPatchableChange', () => {
  it('keeps fitScale-only resize settlement on the in-place path', () => {
    const a = { ...base(), blocks: [{ id: 'b1', templateId: 'custom', slots: { innerHtml: '<b>x</b>' }, startSec: 0, durationSec: 2, trackIndex: 2, box: { x: 0.1, y: 0.1, w: 0.4, h: 0.2 } }] };
    const b = { ...a, blocks: [{ ...a.blocks[0]!, fitScale: 0.92 }] };
    expect(blockPatchableChange(a, b)).toEqual({ pairs: [], removed: [], added: [] });
  });

  it('resends a held component when its length changes, so its held moment follows', () => {
    const a = { ...base(), blocks: [{ id: 'b1', templateId: 'custom', slots: { innerHtml: '<b>x</b>' }, startSec: 0, durationSec: 4, trackIndex: 2, motion: { off: true as const } }] };
    const b = { ...a, blocks: [{ ...a.blocks[0]!, durationSec: 2 }] };
    expect(blockPatchableChange(a, b)?.pairs[0]).toMatchObject({ timing: true, slots: true });
    const moving = { ...a, blocks: [{ ...a.blocks[0]!, motion: undefined }] };
    expect(blockPatchableChange(moving, { ...moving, blocks: [{ ...moving.blocks[0]!, durationSec: 2 }] })?.pairs[0]).toMatchObject({ timing: true, slots: false });
  });

  it('recognizes one custom-component update across real V2 projections', () => {
    const source: Composition = {
      ...base(),
      video: { url: 'https://example.com/source.mp4', durationSec: 3 },
      blocks: [
        {
          id: 'b1',
          templateId: 'custom',
          slots: { innerHtml: '<b>before</b>', timelineBody: '' },
          startSec: 0,
          durationSec: 2,
          trackIndex: 2,
          box: { x: 0.1, y: 0.1, w: 0.4, h: 0.2 },
        },
        {
          id: 'b2',
          templateId: 'custom',
          slots: { innerHtml: '<i>unchanged</i>', timelineBody: '' },
          startSec: 0,
          durationSec: 2,
          trackIndex: 3,
          box: { x: 0.2, y: 0.3, w: 0.3, h: 0.2 },
        },
      ],
    };
    const document = compositionToEditorDocument({ projectId: 'projection-patch', composition: source }).document;
    const before = projectDocumentToComposition(document);
    const edit = applyOverlayDocumentEdits({
      document,
      updates: [{ clipId: 'b1', block: { slots: { innerHtml: '<b>after</b>', timelineBody: '' } } }],
    });
    expect(edit.ok).toBe(true);
    if (!edit.ok) return;
    const after = projectDocumentToComposition(edit.document);

    expect(after.shots).not.toBe(before.shots);
    const patch = blockPatchableChange(before, after);
    expect(patch).not.toBeNull();
    expect(patch?.pairs).toHaveLength(1);
    expect(patch?.pairs[0]).toMatchObject({ a: { id: 'b1' }, b: { id: 'b1' }, slots: true });
    expect(patch?.added).toEqual([]);
    expect(patch?.removed).toEqual([]);
  });

  it('recognizes one kit props update across real V2 projections', () => {
    const source: Composition = {
      ...base(),
      blocks: [{
        id: 'kit1',
        templateId: 'kit:stat',
        slots: { props: { value: '42', label: 'Before' } },
        startSec: 0,
        durationSec: 2,
        trackIndex: 2,
        box: { x: 0.1, y: 0.1, w: 0.4, h: 0.2 },
      }],
    };
    const document = compositionToEditorDocument({ projectId: 'projection-kit-patch', composition: source }).document;
    const before = projectDocumentToComposition(document);
    const edit = applyOverlayDocumentEdits({
      document,
      updates: [{ clipId: 'kit1', block: { slots: { props: { value: '43', label: 'After' } } } }],
    });
    expect(edit.ok).toBe(true);
    if (!edit.ok) return;
    const patch = blockPatchableChange(before, projectDocumentToComposition(edit.document));

    expect(patch?.pairs).toHaveLength(1);
    expect(patch?.pairs[0]).toMatchObject({ a: { id: 'kit1' }, b: { id: 'kit1' }, kitProps: true });
  });

  it('routes a bespoke component whose only slots delta is props to the live props channel', () => {
    const manifest = JSON.stringify({ accent: { type: 'string', format: 'color', title: 'Accent', default: '#ff5a36' } });
    const innerHtml = `<div data-props='${manifest}'><style>#c1 .k{color:var(--p-accent)}</style><i class="k"></i></div>`;
    const source: Composition = {
      ...base(),
      blocks: [{ id: 'c1', templateId: 'custom', slots: { innerHtml, timelineBody: '' }, startSec: 0, durationSec: 2, trackIndex: 2, box: { x: 0.1, y: 0.1, w: 0.4, h: 0.2 } }],
    };
    const document = compositionToEditorDocument({ projectId: 'projection-props-patch', composition: source }).document;
    const before = projectDocumentToComposition(document);
    const propsOnly = applyOverlayDocumentEdits({ document, updates: [{ clipId: 'c1', block: { slots: { innerHtml, timelineBody: '', props: { accent: '#000000' } } } }] });
    expect(propsOnly.ok).toBe(true);
    if (!propsOnly.ok) return;
    const patch = blockPatchableChange(before, projectDocumentToComposition(propsOnly.document));
    expect(patch?.pairs).toHaveLength(1);
    expect(patch?.pairs[0]).toMatchObject({ props: true, slots: false, kitProps: false });
    const both = applyOverlayDocumentEdits({ document, updates: [{ clipId: 'c1', block: { slots: { innerHtml: innerHtml + '<b></b>', timelineBody: '', props: { accent: '#000000' } } } }] });
    expect(both.ok).toBe(true);
    if (!both.ok) return;
    expect(blockPatchableChange(before, projectDocumentToComposition(both.document))?.pairs[0]).toMatchObject({ props: false, slots: true });
  });

  it('classifies a media animation edit as a timeline-only patch', () => {
    const media = {
      id: 'sticker',
      templateId: 'media',
      slots: { media: { type: 'image', url: 'https://example.com/sticker.png' } },
      startSec: 0,
      durationSec: 2,
      trackIndex: 2,
      box: { x: 0.2, y: 0.2, w: 0.4, h: 0.4 },
    };
    const before = { ...base(), blocks: [media] };
    const after = {
      ...before,
      blocks: [{ ...media, slots: { ...media.slots, anim: { enter: 'scale', exit: 'fade', dur: 0.5 } } }],
    };

    expect(blockPatchableChange(before, after)?.pairs[0]).toMatchObject({
      a: { id: 'sticker' },
      b: { id: 'sticker' },
      mediaTimeline: true,
      slots: false,
      replace: false,
    });
  });

  it('keeps existing-node replacements in place on layered canvases', () => {
    const a = {
      ...base(),
      blocks: [{
        id: 'b1',
        templateId: 'custom',
        slots: { innerHtml: '<b>before</b>', timelineBody: '' },
        startSec: 0,
        durationSec: 2,
        trackIndex: 2,
      }],
    };
    const b = {
      ...a,
      blocks: [{ ...a.blocks[0]!, slots: { innerHtml: '<b>after</b>', timelineBody: '' } }],
    };
    const patch = blockPatchableChange(a, b);
    expect(patch).not.toBeNull();
    expect(canApplyBlockPatchInPlace(patch!, { hasSupplementalVisuals: true })).toBe(true);
  });

  it('keeps layered-canvas additions on the full rebuild path', () => {
    const a = base();
    const b = {
      ...a,
      blocks: [{
        id: 'b1',
        templateId: 'custom',
        slots: { innerHtml: '<b>new</b>', timelineBody: '' },
        startSec: 0,
        durationSec: 2,
        trackIndex: 2,
      }],
    };
    const patch = blockPatchableChange(a, b);
    expect(patch).not.toBeNull();
    expect(canApplyBlockPatchInPlace(patch!, { hasSupplementalVisuals: true })).toBe(false);
    expect(canApplyBlockPatchInPlace(patch!, { hasSupplementalVisuals: false })).toBe(true);
  });
});
