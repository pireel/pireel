/** @vitest-environment jsdom */
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { runAgentTimelineTool } from '@pireel/studio-engine/agent-timeline';
import { emptyEditorDocumentV2 } from '@pireel/studio-engine/editor-document';
import { defaultCrop, placementAtKeys, type ClipPlacement, type PlacementKey } from '@pireel/studio-engine/placement';
import { cameraMoveKeys, type CameraMove } from '@pireel/studio-engine/camera-move';
import { ClipPlacementPanel, ShotTreatmentPanel, pictureClipPlacement } from './shot-treatment-panel';
import { setStudioLocale, t } from './i18n';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: ReturnType<typeof createRoot>[] = [];
beforeAll(() => setStudioLocale('en'));
beforeEach(() => { Element.prototype.scrollIntoView ??= vi.fn(); });
afterEach(() => {
  roots.splice(0).forEach((root) => act(() => root.unmount()));
  document.body.innerHTML = '';
});

const source = { width: 1920, height: 1080 };
const canvas = { width: 1080, height: 1920 };

function mount(placement: ClipPlacement, size = source) {
  const onSetPlacement = vi.fn();
  const onPreviewPlacement = vi.fn();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(ClipPlacementPanel, { clipId: 'clip', placement, source: size, canvas, onSetPlacement, onPreviewPlacement })));
  return { host, onSetPlacement, onPreviewPlacement };
}

const group = (host: HTMLElement, label: string) => host.querySelector<HTMLElement>(`[role="group"][aria-label="${label}"]`)!;
const field = (scope: HTMLElement, label: string) => [...scope.querySelectorAll('label')].find((row) => row.textContent === label)!.querySelector('input')!;
const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
function type(input: HTMLInputElement, value: string) {
  act(() => {
    valueSetter.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => {
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
}

describe('clip placement panel', () => {
  it('commits the box edited in the position and size fields, previewing as it is typed', () => {
    const { host, onSetPlacement, onPreviewPlacement } = mount({ box: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 } });
    const box = group(host, t('panels.positionAndSize'));
    expect(field(box, t('workbench.propsX')).value).toBe('10');
    type(field(box, t('workbench.propsX')), '20');
    expect(onPreviewPlacement).toHaveBeenCalledWith('clip', { box: { x: 0.2, y: 0.1, w: 0.4, h: 0.4 } });
    expect(onSetPlacement).toHaveBeenLastCalledWith('clip', { box: { x: 0.2, y: 0.1, w: 0.4, h: 0.4 } });
    type(field(box, t('workbench.propsW')), '60');
    expect(onSetPlacement).toHaveBeenLastCalledWith('clip', { box: { x: 0.1, y: 0.1, w: 0.6, h: 0.4 } });
    type(field(box, t('workbench.propsW')), '95');
    expect(onSetPlacement).toHaveBeenLastCalledWith('clip', { box: { x: 0.1, y: 0.1, w: 0.9, h: 0.4 } });
  });

  it('boxes a full-frame clip from its width', () => {
    const { host, onSetPlacement } = mount({});
    type(field(group(host, t('panels.positionAndSize')), t('workbench.propsW')), '50');
    expect(onSetPlacement).toHaveBeenCalledWith('clip', { box: { x: 0, y: 0, w: 0.5, h: 1 } });
  });

  it('shows the default crop, sets an edited one, and resets it', () => {
    const plain = mount({});
    const shown = group(plain.host, t('panels.crop'));
    expect(Number(field(shown, t('workbench.propsW')).value)).toBeCloseTo(100 * (1080 * 1080 / 1920) / 1920, 0);
    const reset = [...shown.querySelectorAll('button')].find((button) => button.textContent === t('panels.reset'))!;
    expect(reset.disabled).toBe(true);
    type(field(shown, t('workbench.propsX')), '0');
    expect(plain.onSetPlacement.mock.lastCall![1].crop.x).toBe(0);

    const cropped = mount({ box: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 }, crop: { x: 0.2, y: 0.2, w: 0.3, h: 0.3 }, radius: 0.02 });
    const crop = group(cropped.host, t('panels.crop'));
    const button = [...crop.querySelectorAll('button')].find((candidate) => candidate.textContent === t('panels.reset'))!;
    expect(button.disabled).toBe(false);
    act(() => button.click());
    expect(cropped.onSetPlacement).toHaveBeenCalledWith('clip', { box: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 }, radius: 0.02 });
  });

  it('edits the corner radius as a share of the frame height', () => {
    const { host, onSetPlacement } = mount({ box: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 } });
    type(field(host, t('workbench.cornerRadius')), '3');
    expect(onSetPlacement).toHaveBeenCalledWith('clip', { box: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 }, radius: 0.03 });
  });

  it('places a B-roll image with the same panel', () => {
    let doc = emptyEditorDocumentV2({ width: 1080, height: 1920, fps: 30 });
    doc = runAgentTimelineTool(doc, 'register_media', { assets: [
      { id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 10, width: 1080, height: 1920, hasAudio: true },
      { id: 'still', kind: 'image', url: 'https://cdn.example/still.jpg', width: 1600, height: 900 },
    ] }).document!;
    doc = runAgentTimelineTool(doc, 'add_clips', { clips: [
      { id: 'spine', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 150 },
      { id: 'still-clip', assetId: 'still', role: 'broll', startFrame: 30, durationFrames: 30, box: { x: 0.1, y: 0.2, w: 0.5, h: 0.3 } },
    ] }).document!;
    const target = pictureClipPlacement(doc, 'still-clip')!;
    expect(target).toMatchObject({ clipId: 'still-clip', source: { width: 1600, height: 900 } });
    const { host, onSetPlacement } = mount(target.placement, target.source);
    expect(host.querySelectorAll('[role="radio"]').length).toBeGreaterThan(3);
    const box = group(host, t('panels.positionAndSize'));
    expect(field(box, t('workbench.propsY')).value).toBe('20');
    type(field(box, t('workbench.propsH')), '40');
    expect(onSetPlacement.mock.lastCall![1].box).toEqual({ x: 0.1, y: 0.2, w: 0.5, h: 0.4 });
    expect(group(host, t('panels.crop'))).not.toBeNull();
  });
});

describe('framing that moves over time', () => {
  const fps = 30;
  const clipFrames = 90;
  function mountMotion(keys: PlacementKey[], frame: number, placement: ClipPlacement = {}) {
    const onSetKeys = vi.fn();
    const onSeekFrame = vi.fn();
    const onSetPlacement = vi.fn();
    const onPreviewPlacement = vi.fn();
    const host = document.createElement('div');
    document.body.append(host);
    const root = createRoot(host);
    roots.push(root);
    act(() => root.render(createElement(ClipPlacementPanel, {
      clipId: 'clip', placement, source, canvas, onSetPlacement, onPreviewPlacement,
      motion: { keys, frame, clipFrames, fps, onSetKeys, onSeekFrame },
    })));
    return { host, onSetKeys, onSeekFrame, onSetPlacement, onPreviewPlacement };
  }
  const punch: CameraMove = { preset: 'punch', atFrame: 15, durationFrames: 45, scale: 1.33, anchorX: 0.3 };
  const punchKeys = () => cameraMoveKeys({}, source, canvas, fps, clipFrames, punch);
  const trigger = (host: HTMLElement) => host.querySelector<HTMLElement>(`[aria-label="${t('panels.cameraMove')}"]`)!;
  const slider = (host: HTMLElement) => host.querySelector<HTMLInputElement>(`input[type="range"][aria-label="${t('panels.cameraMoveScale')}"]`);
  const card = (host: HTMLElement, label: string) => [...host.querySelectorAll<HTMLElement>('[role="radio"]')].find((option) => option.textContent?.includes(label))!;
  const pick = async (host: HTMLElement, label: string) => {
    await act(async () => trigger(host).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })));
    await act(async () => [...document.querySelectorAll<HTMLElement>('[role=option]')].find((option) => option.textContent === label)!.click());
  };

  it('reads a punch-in as a zoomed crop at a frame inside the move', () => {
    const keys = punchKeys();
    const { host } = mountMotion(keys, 30);
    expect(card(host, t('common.zoomIn')).getAttribute('aria-checked')).toBe('true');
    expect(card(host, t('common.none')).getAttribute('aria-checked')).toBe('false');
    expect(trigger(host).textContent).toBe(t('common.zoomPunch'));
    const crop = group(host, t('panels.crop'));
    const shown = placementAtKeys({}, keys, 30).crop!;
    expect(Number(field(crop, t('workbench.propsW')).value)).toBeCloseTo(shown.w * 100, 0);
    expect(shown.w).toBeLessThan(defaultCrop(source, canvas).w / 1.3);
    expect(Number(slider(host)!.value)).toBeCloseTo(1.33, 2);
    expect(field(group(host, t('panels.cameraMoveAnchor')), t('workbench.propsX')).value).toBe('30');
  });

  it('shows the resting framing before the move starts', () => {
    const { host } = mountMotion(punchKeys(), 5);
    expect(card(host, t('common.none')).getAttribute('aria-checked')).toBe('true');
    expect(trigger(host).textContent).toBe(t('common.zoomPunch'));
  });

  it('writes the size edited at the playhead into the key there', () => {
    const keys = punchKeys();
    const { host, onSetKeys, onSetPlacement } = mountMotion(keys, 40);
    type(field(group(host, t('panels.positionAndSize')), t('workbench.propsW')), '50');
    expect(onSetPlacement).not.toHaveBeenCalled();
    const written = onSetKeys.mock.lastCall![1] as PlacementKey[];
    expect(onSetKeys.mock.lastCall![0]).toBe('clip');
    const at = written.find((key) => key.frame === 40)!;
    expect(at.box).toEqual({ x: 0, y: 0, w: 0.5, h: 1 });
    expect(at.crop).toBeUndefined();
    expect(written.filter((key) => key.crop)).toEqual(keys);
  });

  it('keeps the radius on the clip itself', () => {
    const { host, onSetKeys, onSetPlacement } = mountMotion(punchKeys(), 40, { box: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 } });
    type(field(host, t('workbench.cornerRadius')), '3');
    expect(onSetKeys).not.toHaveBeenCalled();
    expect(onSetPlacement).toHaveBeenCalledWith('clip', { box: { x: 0.1, y: 0.1, w: 0.4, h: 0.4 }, radius: 0.03 });
  });

  it('leaves the list of keys to the clip motion list, so they are listed once', () => {
    const { host } = mountMotion(punchKeys(), 30);
    expect(group(host, t('panels.motionKeys'))).toBeNull();
  });

  it('starts a camera move at the playhead and removes it with none', async () => {
    const still = mountMotion([], 20);
    expect(trigger(still.host).textContent).toBe(t('common.none'));
    expect(slider(still.host)).toBeNull();
    expect(group(still.host, t('panels.motionKeys'))).toBeNull();
    await pick(still.host, t('common.zoomSlowPush'));
    expect(still.onSetKeys).toHaveBeenCalledWith('clip', cameraMoveKeys({}, source, canvas, fps, clipFrames, { preset: 'slow-push', atFrame: 20, scale: 1.15 }));

    const moving = mountMotion(punchKeys(), 30);
    await pick(moving.host, t('common.none'));
    expect(moving.onSetKeys).toHaveBeenLastCalledWith('clip', null);
  });

  it('rewrites the move when its scale is dragged, previewing the picture at the playhead', () => {
    const { host, onSetKeys, onPreviewPlacement } = mountMotion(punchKeys(), 30);
    const range = slider(host)!;
    act(() => {
      valueSetter.call(range, '1.6');
      range.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const expected = cameraMoveKeys({}, source, canvas, fps, clipFrames, { ...punch, scale: 1.6 });
    expect(onPreviewPlacement).toHaveBeenLastCalledWith('clip', placementAtKeys({}, expected, 30));
    expect(onSetKeys).not.toHaveBeenCalled();
    act(() => { range.dispatchEvent(new Event('pointerup', { bubbles: true })); });
    expect(onSetKeys).toHaveBeenLastCalledWith('clip', expected);
  });
});

describe('clip settings', () => {
  it('cuts the clip out with one button, which then opens what to keep', () => {
    const onCutout = vi.fn();
    const onChooseCutout = vi.fn();
    const render = (props: { cutout?: boolean; onCutout?: () => void; onChooseCutout?: () => void }) => {
      const host = document.createElement('div');
      document.body.append(host);
      const root = createRoot(host);
      roots.push(root);
      const noop = () => {};
      act(() => root.render(createElement(ShotTreatmentPanel, {
        shot: { id: 'talk', srcStart: 0, srcEnd: 4 }, source, canvas,
        onSetPlacement: noop, onPreviewPlacement: noop, onSetFilter: noop, onPreviewFilter: noop, onSetAudio: noop, ...props,
      })));
      const labels = [t('panels.cutout'), t('ui.cutoutPicker.open')];
      return [...host.querySelectorAll('button')].filter((button) => labels.includes(button.textContent ?? ''));
    };
    expect(render({})).toEqual([]);
    const [cut, ...more] = render({ cutout: false, onCutout, onChooseCutout });
    expect(more).toEqual([]);
    expect(cut!.textContent).toBe(t('panels.cutout'));
    act(() => { cut!.click(); });
    expect(onCutout).toHaveBeenCalledTimes(1);
    const [choose] = render({ cutout: true, onCutout, onChooseCutout });
    expect(choose!.textContent).toBe(t('ui.cutoutPicker.open'));
    act(() => { choose!.click(); });
    expect(onChooseCutout).toHaveBeenCalledTimes(1);
    expect(render({ cutout: true, onCutout })).toEqual([]);
  });
});
