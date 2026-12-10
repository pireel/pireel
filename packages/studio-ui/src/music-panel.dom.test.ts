/** @vitest-environment jsdom */
import { act, createElement, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, expect, it } from 'vitest';
import type { AudioClip, VideoShot } from '@pireel/studio-engine/composition';
import { MusicPanel } from './music-panel';
import { setStudioLocale, t } from './i18n';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const roots: ReturnType<typeof createRoot>[] = [];
beforeAll(() => setStudioLocale('en'));
afterEach(() => { roots.splice(0).forEach((root) => act(() => root.unmount())); document.body.innerHTML = ''; });

const shot = { id: 'shot_1', srcStart: 0, srcEnd: 12 } as unknown as VideoShot;
const music = { id: 'aud_1', label: 'Bed', role: 'music', startSec: 0, inSec: 0 } as unknown as AudioClip;

function Panel({ clips = [], selectedId = null, asked, stems = false }: { clips?: AudioClip[]; selectedId?: string | null; stems?: boolean; asked: { keep: string[]; stems?: string[][]; cancelled: number; finish?: () => void } }) {
  const [progress, setProgress] = useState<number | null>(null);
  const [splitting, setSplitting] = useState(false);
  return createElement(MusicPanel, {
    clips,
    selectedId,
    usable: () => true,
    onPatch: () => {},
    peakOf: () => null,
    shots: [shot],
    onSetShotAudio: () => {},
    separation: {
      progress,
      stems: splitting,
      ...(stems ? { startStems: (keep: string[]) => { (asked.stems ??= []).push(keep); setSplitting(true); setProgress(0.5); } } : {}),
      start: (keep) => {
        asked.keep.push(keep);
        setProgress(0.25);
        asked.finish = () => setProgress(null);
      },
      cancel: () => {
        asked.cancelled += 1;
        setProgress(null);
      },
    },
  });
}

const mount = (props: Omit<Parameters<typeof Panel>[0], 'asked'> = {}) => {
  const asked = { keep: [] as string[], cancelled: 0 } as { keep: string[]; stems?: string[][]; cancelled: number; finish?: () => void };
  const host = document.body.appendChild(document.createElement('div'));
  const root = createRoot(host);
  roots.push(root);
  act(() => root.render(createElement(Panel, { ...props, asked })));
  const button = (label: string) => [...host.querySelectorAll('button')].find((element) => element.textContent === label) as HTMLButtonElement | undefined;
  return { host, asked, button };
};

it('separates the selected shot\'s sound into the voice, or the sound without it, and shows the work until it is done', () => {
  const { host, asked, button } = mount();
  act(() => button(t('panels.keepVoiceOnly'))!.click());
  expect(asked.keep).toEqual(['voice']);
  expect(button(t('panels.keepVoiceOnly'))!.disabled).toBe(true);
  expect(button(t('panels.removeVoice'))!.disabled).toBe(true);
  expect(host.textContent).toContain(t('panels.separatingVoice', { pct: '25' }));
  act(() => button(t('panels.removeVoice'))!.click());
  expect(asked.keep).toEqual(['voice']);
  act(() => asked.finish!());
  expect(host.textContent).not.toContain(t('panels.separatingVoice', { pct: '25' }));
  act(() => button(t('panels.removeVoice'))!.click());
  expect(asked.keep).toEqual(['voice', 'background']);
});

it('stops a separation with cancel and gives the buttons back', () => {
  const { asked, button } = mount();
  act(() => button(t('panels.removeVoice'))!.click());
  act(() => button(t('panels.cancel'))!.click());
  expect(asked.cancelled).toBe(1);
  expect(button(t('panels.cancel'))).toBeUndefined();
  expect(button(t('panels.keepVoiceOnly'))!.disabled).toBe(false);
});

it('offers the same separation on a selected audio clip', () => {
  const { asked, button } = mount({ clips: [music], selectedId: 'aud_1' });
  act(() => button(t('panels.keepVoiceOnly'))!.click());
  expect(asked.keep).toEqual(['voice']);
});

it('offers the instruments only where they can be split, and splits the ones a choice keeps', () => {
  expect(mount().button(t('panels.stems'))).toBeUndefined();
  const { host, asked, button } = mount({ stems: true });
  const trigger = button(t('panels.stems'))!;
  act(() => { trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
  const item = [...document.querySelectorAll('[role="menuitem"]')].find((element) => element.textContent === t('panels.stemsNoDrums')) as HTMLElement;
  act(() => item.click());
  expect(asked.stems).toEqual([['bass', 'other', 'vocals', 'guitar', 'piano']]);
  expect(host.textContent).toContain(t('panels.separatingStems', { pct: '50' }));
  expect(button(t('panels.stems'))!.disabled).toBe(true);
});

it('shows the loudness the mix is brought to as a switch that removes it, and offers it when there is none', () => {
  const asked: boolean[] = [];
  const show = (targetLufs: number | null, busy = false) => {
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);
    roots.push(root);
    act(() => root.render(createElement(MusicPanel, {
      clips: [], selectedId: null, usable: () => true, onPatch: () => {}, peakOf: () => null, shots: [shot], onSetShotAudio: () => {},
      loudness: { targetLufs, busy, onChange: (on: boolean) => { asked.push(on); } },
    })));
    return host.querySelector('[role="switch"]') as HTMLButtonElement;
  };

  const on = show(-16);
  expect(on.getAttribute('aria-checked')).toBe('true');
  expect(on.closest('div')!.parentElement!.textContent).toContain(t('panels.loudnessAt', { lufs: '-16' }));
  act(() => on.click());
  expect(asked).toEqual([false]);

  const off = show(null);
  expect(off.getAttribute('aria-checked')).toBe('false');
  act(() => off.click());
  expect(asked).toEqual([false, true]);

  expect(show(null, true).disabled).toBe(true);
});
