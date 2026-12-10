/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { runAgentTimelineTool } from '@pireel/studio-engine/agent-timeline';
import { emptyEditorDocumentV2 } from '@pireel/studio-engine/editor-document';
import type { ShotFilter } from '@pireel/studio-engine/composition';
import type { EditorDocumentV2 } from '@pireel/studio-engine/editor-document/types';
import { AppliedEffects, PictureEffectsPanel, effectTargets, freshEffectRegion, pickEffect, patchEffectOn, type EffectUpdate } from './picture-effects-panel';
import { DEFAULT_PICTURE_EFFECT_REGION, MAX_PICTURE_EFFECT_REGIONS } from '@pireel/studio-engine/picture-effects';
import { setStudioLocale, t } from './i18n';

const toastError = vi.hoisted(() => vi.fn());
const toastInfo = vi.hoisted(() => vi.fn());
vi.mock('@pireel/ui/toast', () => ({ toast: { error: toastError, info: toastInfo, success: vi.fn() } }));
vi.mock('./transition-panel', () => ({ PLATE_W: 168, PLATE_H: 104, stockPlates: () => new Promise(() => {}) }));
vi.mock('./picture-effect-node', () => ({ createPictureEffectNode: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: ReturnType<typeof createRoot>[] = [];
beforeAll(() => setStudioLocale('en'));
afterEach(() => {
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
  toastError.mockClear();
  toastInfo.mockClear();
});

function project(): EditorDocumentV2 {
  let doc = emptyEditorDocumentV2({ width: 1080, height: 1920, fps: 30 });
  doc = runAgentTimelineTool(doc, 'register_media', { assets: [
    { id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 10, width: 1080, height: 1920, hasAudio: true },
    { id: 'still', kind: 'image', url: 'https://cdn.example/still.jpg', width: 1080, height: 1920 },
  ] }).document!;
  doc = runAgentTimelineTool(doc, 'add_clips', { clips: [
    { id: 'spine', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 150 },
    { id: 'broll', assetId: 'cam', role: 'broll', startFrame: 30, durationFrames: 60, pip: { layout: 'none' } },
    { id: 'still-clip', assetId: 'still', role: 'broll', startFrame: 100, durationFrames: 30, pip: { layout: 'none' } },
  ] }).document!;
  return runAgentTimelineTool(doc, 'set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'vignette' }] }] }).document!;
}

function mount(element: Parameters<ReturnType<typeof createRoot>['render']>[0]) {
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(element));
  return host;
}

function panel(selectedClipIds: string[], frame: number, document = project()) {
  const applied: EffectUpdate[][] = [];
  const previewed: EffectUpdate[][] = [];
  const edits: Array<string | null> = [];
  const areas: Array<number | undefined> = [];
  const host = mount(createElement(PictureEffectsPanel, {
    document, selectedClipIds, frame,
    onApply: (updates) => applied.push(updates), onPreview: (updates) => previewed.push(updates), editing: null, onEdit: (id, area) => {
      edits.push(id);
      areas.push(area);
    },
  }));
  const card = (id: string) => [...host.querySelectorAll('button')].find((button) => button.getAttribute('aria-label') === t(`panels.effects.${id}`))!;
  return { applied, previewed, edits, areas, card, host };
}

describe('the effects panel', () => {
  it('adds an effect to the selected video clip', () => {
    const { applied, card } = panel(['broll'], 10);
    act(() => card('grain').click());
    expect(applied).toEqual([[{ target: expect.objectContaining({ clipId: 'broll', kind: 'video' }), next: { effects: [{ id: 'grain' }] } }]]);
  });

  it('adds to a selected image clip', () => {
    const { applied, card } = panel(['still-clip'], 10);
    act(() => card('letterbox').click());
    expect(applied[0]).toMatchObject([{ target: { clipId: 'still-clip', kind: 'image' }, next: { effects: [{ id: 'letterbox' }] } }]);
  });

  it('with nothing selected, adds after the effects already on the spine clip under the playhead; a lit card takes its effect off', () => {
    const { applied, card } = panel([], 40);
    expect(card('vignette').getAttribute('aria-pressed')).toBe('true');
    act(() => card('bw').click());
    expect(applied[0]).toMatchObject([{ target: { clipId: 'spine', kind: 'video' }, next: { effects: [{ id: 'vignette' }, { id: 'bw' }] } }]);
    act(() => card('vignette').click());
    expect(applied[1]).toMatchObject([{ target: { clipId: 'spine' }, next: null }]);
  });

  it('says so when there is no clip to take it', () => {
    const { applied, card } = panel([], 400);
    act(() => card('vhs').click());
    expect(applied).toEqual([]);
    expect(toastError).toHaveBeenCalledWith(t('panels.effects.noClip'));
  });
});

describe('a clip\'s applied effects', () => {
  const color: ShotFilter = { exposure: 0.5, effects: [{ id: 'vhs' }, { id: 'grain', strength: 0.3 }] };

  it('lists them in order, previews a strength while dragging and commits it, and removes one', () => {
    const committed: Array<ShotFilter | null> = [];
    const previewed: ShotFilter[] = [];
    const host = mount(createElement(AppliedEffects, { color, onCommit: (next) => committed.push(next), onPreview: (next) => previewed.push(next) }));
    const sliders = [...host.querySelectorAll('input[type="range"]')] as HTMLInputElement[];
    expect(sliders.map((slider) => slider.getAttribute('aria-label'))).toEqual([t('panels.effects.vhs'), t('panels.effects.grain')]);
    expect(sliders.map((slider) => slider.value)).toEqual(['0.7', '0.3']);
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      setValue.call(sliders[1], '0.8');
      sliders[1]!.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(previewed.at(-1)).toEqual({ exposure: 0.5, effects: [{ id: 'vhs' }, { id: 'grain', strength: 0.8 }] });
    act(() => { sliders[1]!.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true })); });
    expect(committed).toEqual([{ exposure: 0.5, effects: [{ id: 'vhs' }, { id: 'grain', strength: 0.8 }] }]);
    const remove = host.querySelector(`button[aria-label="${t('panels.effects.remove', { name: t('panels.effects.vhs') })}"]`) as HTMLButtonElement;
    act(() => remove.click());
    expect(committed.at(-1)).toEqual({ exposure: 0.5, effects: [{ id: 'grain', strength: 0.3 }] });
  });

  it('shows nothing for a clip without effects', () => {
    const host = mount(createElement(AppliedEffects, { color: { exposure: 0.5 }, onCommit: () => {}, onPreview: () => {} }));
    expect(host.textContent).toBe('');
  });
});

describe('several clips at once', () => {
  function many(): EditorDocumentV2 {
    const split = runAgentTimelineTool(project(), 'split_clips', { items: [{ clipId: 'spine', atFrame: 75 }] });
    expect(split.ok, JSON.stringify(split)).toBe(true);
    return split.document!;
  }
  const spineIds = (doc: EditorDocumentV2) => doc.timeline.tracks.find((track) => track.id === doc.semantics.primaryNarrativeTrackId)!.clips.map((clip) => clip.id);

  it('targets every selected picture clip, and the spine clip under the playhead with nothing selected', () => {
    const doc = project();
    expect(effectTargets(doc, ['spine', 'still-clip', 'ghost'], 400).map((target) => target.clipId)).toEqual(['spine', 'still-clip']);
    expect(effectTargets(doc, [], 40).map((target) => target.clipId)).toEqual(['spine']);
    expect(effectTargets(doc, [], 400)).toEqual([]);
    expect(effectTargets(doc, ['broll'], 0)[0]).toMatchObject({ clipId: 'broll', startFrame: 30, endFrame: 90 });
  });

  it('a card adds to every clip that lacks it even past six effects, and takes it off all when all have it', () => {
    let doc = project();
    doc = runAgentTimelineTool(doc, 'set_clip_effects', { items: [{ clipId: 'broll', effects: ['bw', 'vhs', 'crt', 'glitch', 'grain', 'blur'].map((id) => ({ id })) }] }).document!;
    const targets = effectTargets(doc, ['spine', 'broll', 'still-clip'], 0);
    const added = pickEffect(targets, 'vignette');
    expect(added.skipped).toBe(0);
    expect(added.updates.map((update) => update.target.clipId)).toEqual(['broll', 'still-clip']);
    expect(added.updates[0]!.next?.effects?.at(-1)).toEqual({ id: 'vignette' });
    expect(added.updates[1]!.next?.effects?.at(-1)).toEqual({ id: 'vignette' });

    const all = effectTargets(runAgentTimelineTool(doc, 'set_clip_effects', { items: [{ clipId: 'still-clip', effects: [{ id: 'vignette' }] }, { clipId: 'broll', effects: [{ id: 'vignette' }] }] }).document!, ['spine', 'broll', 'still-clip'], 0);
    const removed = pickEffect(all, 'vignette');
    expect(removed.skipped).toBe(0);
    expect(removed.updates.map((update) => [update.target.clipId, update.next])).toEqual([['spine', null], ['broll', null], ['still-clip', null]]);
  });

  it('writes a strength or areas to every target that has the effect', () => {
    const doc = runAgentTimelineTool(project(), 'set_clip_effects', { items: [{ clipId: 'still-clip', effects: [{ id: 'bw' }, { id: 'vignette', strength: 0.2 }] }] }).document!;
    const targets = effectTargets(doc, ['spine', 'still-clip'], 0);
    expect(patchEffectOn(targets, 'vignette', { strength: 0.9 }).map((update) => update.next)).toEqual([
      { effects: [{ id: 'vignette', strength: 0.9 }] },
      { effects: [{ id: 'bw' }, { id: 'vignette', strength: 0.9 }] },
    ]);
    const area = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
    const other = { x: 0.6, y: 0.6, w: 0.2, h: 0.2 };
    expect(patchEffectOn(targets, 'vignette', { regions: [area, other] }).map((update) => update.next?.effects?.find((effect) => effect.id === 'vignette'))).toEqual([
      { id: 'vignette', regions: [area, other] },
      { id: 'vignette', strength: 0.2, regions: [area, other] },
    ]);
    expect(patchEffectOn(targets, 'vignette', { regions: [] }).map((update) => update.next?.effects?.find((effect) => effect.id === 'vignette'))).toEqual([
      { id: 'vignette' },
      { id: 'vignette', strength: 0.2 },
    ]);
    expect(patchEffectOn(targets, 'bw', null).map((update) => [update.target.clipId, update.next])).toEqual([['still-clip', { effects: [{ id: 'vignette', strength: 0.2 }] }]]);
  });

  it('a card click on several clips applies to every target even when a clip already has many effects', () => {
    const doc = runAgentTimelineTool(many(), 'set_clip_effects', { items: [{ clipId: 'broll', effects: ['bw', 'vhs', 'crt', 'glitch', 'grain', 'blur'].map((id) => ({ id })) }] }).document!;
    const { applied, card } = panel([...spineIds(doc), 'broll'], 0, doc);
    act(() => card('glow').click());
    expect(applied).toHaveLength(1);
    expect(spineIds(doc)).toHaveLength(2);
    expect(applied[0]!.map((update) => update.target.clipId)).toEqual([...spineIds(doc), 'broll']);
    expect(toastInfo).not.toHaveBeenCalled();
  });
});

describe('the applied list at the top of the effects tab', () => {
  const rows = (host: HTMLElement) => [...host.querySelectorAll('[data-applied-effects] input[type="range"]')].map((slider) => slider.getAttribute('aria-label'));

  it('follows the target: the spine under the playhead, a selected clip, then several clips showing what they share', () => {
    const doc = runAgentTimelineTool(project(), 'set_clip_effects', { items: [{ clipId: 'broll', effects: [{ id: 'vignette', strength: 0.4 }, { id: 'grain' }] }] }).document!;
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    roots.push(root);
    const render = (selectedClipIds: string[], frame: number) => act(() => root.render(createElement(PictureEffectsPanel, { document: doc, selectedClipIds, frame, onApply: () => {}, onPreview: () => {} })));
    render([], 40);
    expect(rows(host)).toEqual([t('panels.effects.vignette')]);
    render(['broll'], 40);
    expect(rows(host)).toEqual([t('panels.effects.vignette'), t('panels.effects.grain')]);
    render(['broll', 'spine'], 40);
    expect(rows(host)).toEqual([t('panels.effects.vignette')]);
    render(['still-clip'], 40);
    expect(host.querySelector('[data-applied-effects]')).toBeNull();
  });

  it('a row previews and commits a strength on every target, and removes from all', () => {
    const doc = runAgentTimelineTool(project(), 'set_clip_effects', { items: [{ clipId: 'broll', effects: [{ id: 'vignette' }] }] }).document!;
    const { applied, previewed, host } = panel(['spine', 'broll'], 40, doc);
    const slider = host.querySelector('[data-applied-effects] input[type="range"]') as HTMLInputElement;
    const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    act(() => {
      setValue.call(slider, '0.25');
      slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(previewed.at(-1)!.map((update) => [update.target.clipId, update.next])).toEqual([['spine', { effects: [{ id: 'vignette', strength: 0.25 }] }], ['broll', { effects: [{ id: 'vignette', strength: 0.25 }] }]]);
    expect(applied).toEqual([]);
    act(() => { slider.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true })); });
    expect(applied).toHaveLength(1);
    expect(applied[0]!.map((update) => update.next)).toEqual([{ effects: [{ id: 'vignette', strength: 0.25 }] }, { effects: [{ id: 'vignette', strength: 0.25 }] }]);
    const remove = host.querySelector(`[data-applied-effects] button[aria-label="${t('panels.effects.remove', { name: t('panels.effects.vignette') })}"]`) as HTMLButtonElement;
    act(() => remove.click());
    expect(applied.at(-1)!.map((update) => update.next)).toEqual([null, null]);
  });

  it('the area toggle sets a centred area and edits it, and turning it off gives the whole picture back; effects that move the picture have none', () => {
    const doc = runAgentTimelineTool(project(), 'set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'vignette' }, { id: 'shake' }] }] }).document!;
    const { applied, edits, host } = panel([], 40, doc);
    const areas = host.querySelectorAll(`[data-applied-effects] button[aria-label="${t('panels.effects.area')}"]`);
    expect(areas).toHaveLength(1);
    act(() => (areas[0] as HTMLButtonElement).click());
    expect(applied[0]![0]!.next?.effects?.[0]).toEqual({ id: 'vignette', regions: [DEFAULT_PICTURE_EFFECT_REGION] });
    expect(edits).toEqual(['vignette']);
    expect(host.querySelector(`button[aria-label="${t('panels.effects.addArea')}"]`)).toBeNull();

    const withArea = runAgentTimelineTool(doc, 'set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'vignette', regions: [{ x: 0.1, y: 0.1, w: 0.5, h: 0.5 }] }] }] }).document!;
    const second = panel([], 40, withArea);
    const toggle = second.host.querySelector(`[data-applied-effects] button[aria-label="${t('panels.effects.area')}"]`) as HTMLButtonElement;
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    act(() => (second.host.querySelector('[data-effect-row="vignette"]') as HTMLElement).dispatchEvent(new Event('pointerdown', { bubbles: true })));
    expect(second.edits).toEqual(['vignette']);
    act(() => toggle.click());
    expect(second.applied.at(-1)![0]!.next).toEqual({ effects: [{ id: 'vignette' }] });
    expect(second.edits.at(-1)).toBeNull();
  });

  it('adds an area beside the ones there, makes it the one edited, and hides the button at the limit', () => {
    const face = { x: 0.1, y: 0.1, w: 0.2, h: 0.2 };
    const doc = runAgentTimelineTool(project(), 'set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'pixelate', regions: [face, DEFAULT_PICTURE_EFFECT_REGION] }] }] }).document!;
    const { applied, edits, areas, host } = panel([], 40, doc);
    const add = host.querySelector(`[data-applied-effects] button[aria-label="${t('panels.effects.addArea')}"]`) as HTMLButtonElement;
    act(() => add.click());
    const regions = applied[0]![0]!.next?.effects?.[0]?.regions;
    expect(regions).toHaveLength(3);
    expect(regions!.slice(0, 2)).toEqual([face, DEFAULT_PICTURE_EFFECT_REGION]);
    expect(regions![2]).toEqual(freshEffectRegion([face, DEFAULT_PICTURE_EFFECT_REGION]));
    expect(regions![2]).not.toEqual(DEFAULT_PICTURE_EFFECT_REGION);
    expect([edits.at(-1), areas.at(-1)]).toEqual(['pixelate', 2]);

    const full = runAgentTimelineTool(doc, 'set_clip_effects', { items: [{ clipId: 'spine', effects: [{ id: 'pixelate', regions: Array.from({ length: MAX_PICTURE_EFFECT_REGIONS }, (_, i) => ({ ...face, x: i * 0.2 })) }] }] }).document!;
    expect(panel([], 40, full).host.querySelector(`button[aria-label="${t('panels.effects.addArea')}"]`)).toBeNull();
  });

  it('a fresh area never sits exactly on one already there', () => {
    let regions = [] as ReturnType<typeof freshEffectRegion>[];
    for (let i = 0; i < MAX_PICTURE_EFFECT_REGIONS; i++) regions = [...regions, freshEffectRegion(regions)];
    expect(regions[0]).toEqual(DEFAULT_PICTURE_EFFECT_REGION);
    expect(new Set(regions.map((region) => `${region.x},${region.y}`)).size).toBe(MAX_PICTURE_EFFECT_REGIONS);
    for (const region of regions) expect(region.x + region.w).toBeLessThanOrEqual(1);
  });
});
