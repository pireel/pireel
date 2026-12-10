'use client';


import { Music } from 'lucide-react';
import { SceneSwitch } from './scene-form-controls';
import { Button } from '@pireel/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@pireel/ui/dropdown-menu';
import { Spinner } from '@pireel/ui/spinner';
import { AUDIO_DEFAULT_DB, AUDIO_FADE_MAX_SEC, AUDIO_SPEED_MAX, AUDIO_SPEED_MIN, SHOT_FADE_MAX_SEC, type AudioClip, type VideoShot, audioClipDefaults } from '@pireel/studio-engine/composition';
import { AudioLevel } from './audio-level';
import { t } from './i18n';


const STEM_ACTIONS = [
  ['panels.stemsNoDrums', ['bass', 'other', 'vocals', 'guitar', 'piano']],
  ['panels.stemsNoDrumsVocals', ['bass', 'other', 'guitar', 'piano']],
  ['panels.stemsDrumsOnly', ['drums']],
  ['panels.stemsBassOnly', ['bass']],
] as const;

export function MusicPanel({
  clips,
  selectedId,
  usable,
  onPatch,
  peakOf,
  shots,
  onSetShotAudio,
  onReplaceSound,
  separation,
  loudness,
}: {
  clips: AudioClip[];
  selectedId: string | null;
  usable: (c: AudioClip) => boolean;
  onPatch: (id: string, patch: Partial<Pick<AudioClip, 'startSec' | 'volumeDb' | 'fadeInSec' | 'fadeOutSec' | 'speed' | 'inSec' | 'outSec' | 'muted'>>) => void;
  peakOf: (c: AudioClip) => number | null;
  shots: VideoShot[];
  onSetShotAudio: (patch: { volumeDb?: number; fadeInSec?: number; fadeOutSec?: number }) => void;
  onReplaceSound?: (clip: AudioClip) => void;
  loudness?: { targetLufs: number | null; busy: boolean; onChange: (on: boolean) => void };
  separation?: { progress: number | null; stems?: boolean; start: (keep: 'voice' | 'background') => void; startStems?: (keep: string[]) => void; cancel: () => void };
}) {
  const sel = clips.find((c) => c.id === selectedId) ?? null;
  const selD = sel ? audioClipDefaults(sel) : null;
  const shot = shots[0] ?? null;
  const dbValue = Math.round(sel?.volumeDb ?? AUDIO_DEFAULT_DB);
  const selPeak = sel ? peakOf(sel) : null;
  const clipsAt = selPeak && selPeak > 0 ? Math.floor(20 * Math.log10(1 / selPeak)) : null;
  const clipping = clipsAt != null && dbValue > clipsAt;

  const slider = (label: string, value: number, min: number, max: number, step: number, fmt: (v: number) => string, commit: (v: number) => void) => (
    <div className="flex flex-col gap-1">
      <div className="text-ink-3 flex items-center justify-between">
        <span>{label}</span>
        <span className="text-ink-4 tabular-nums">{fmt(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => commit(Number(e.target.value))}
        className="zoom-range w-full"
        aria-label={label}
      />
    </div>
  );

  const separateRow = separation && (
    <div className="flex flex-col gap-1.5">
      <div className="flex gap-1.5">
        <Button size="sm" variant="outline" disabled={separation.progress != null} onClick={() => separation.start('voice')}>{t('panels.keepVoiceOnly')}</Button>
        <Button size="sm" variant="outline" disabled={separation.progress != null} onClick={() => separation.start('background')}>{t('panels.removeVoice')}</Button>
        {separation.startStems && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" variant="outline" disabled={separation.progress != null}>{t('panels.stems')}</Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {STEM_ACTIONS.map(([label, keep]) => (
                <DropdownMenuItem key={label} onSelect={() => separation.startStems?.([...keep])}>{t(label)}</DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      {separation.progress != null && (
        <div className="text-ink-4 flex items-center gap-1.5 text-[10.5px]">
          <Spinner className="size-3" />
          <span className="flex-1">{t(separation.stems ? 'panels.separatingStems' : 'panels.separatingVoice', { pct: String(Math.round(separation.progress * 100)) })}</span>
          <Button size="sm" variant="ghost" onClick={separation.cancel}>{t('panels.cancel')}</Button>
        </div>
      )}
    </div>
  );

  return (
    <div className="bg-canvas flex h-full min-h-0 w-full flex-col">
      <div className="bg-panel text-ink-4 flex h-8 shrink-0 items-center px-3 text-[10.5px]">{t('panels.musicBedHint')}</div>
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-3 text-[11.5px]">
        {loudness && (
          <SceneSwitch
            label={loudness.targetLufs === null ? t('panels.loudness') : t('panels.loudnessAt', { lufs: String(loudness.targetLufs) })}
            checked={loudness.targetLufs !== null}
            disabled={loudness.busy}
            onChange={loudness.onChange}
          />
        )}
        {!sel && (
          <section className="flex flex-col gap-2.5">
            <div className="text-ink flex items-center justify-between font-medium">
              <span>{t('panels.videoSound')}</span>
              {shots.length > 1 && <span className="text-ink-4 text-[10.5px]">{t('panels.nShotsSelected', { n: shots.length })}</span>}
            </div>
            {!shot ? (
              <div className="text-ink-4">{t('panels.selectShotOrAudioFirst')}</div>
            ) : (
              <>
                <AudioLevel db={shot.volumeDb ?? 0} disabled={!!shot.audioMuted} onChange={(db) => onSetShotAudio({ volumeDb: db })} />
                {shot.audioMuted && <div className="text-ink-4 text-[10.5px]">{t('panels.trackMutedHint')}</div>}
                {slider(t('panels.fadeIn'), shot.audioFadeInSec ?? 0, 0, SHOT_FADE_MAX_SEC, 0.1, (v) => `${v.toFixed(1)}s`, (v) => onSetShotAudio({ fadeInSec: v }))}
                {slider(t('panels.fadeOut'), shot.audioFadeOutSec ?? 0, 0, SHOT_FADE_MAX_SEC, 0.1, (v) => `${v.toFixed(1)}s`, (v) => onSetShotAudio({ fadeOutSec: v }))}
                {shots.length === 1 && separateRow}
              </>
            )}
          </section>
        )}
        {sel && (
          <section className="flex flex-col gap-2.5">
            <div className="text-ink flex items-center gap-1.5 font-medium">
              <Music className="text-accent-ink size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{sel.label || t('panels.musicBed')}</span>
              {!usable(sel) && <span className="text-accent-ink shrink-0 text-[10px]">{t('panels.musicFileMissingShort')}</span>}
              {sel.role === 'sfx' && onReplaceSound && <button type="button" onClick={() => onReplaceSound(sel)} className="text-ink-3 hover:text-ink hover:bg-panel-2 shrink-0 rounded px-1.5 py-0.5 text-[10.5px] font-normal">{t('panels.replaceSound')}</button>}
            </div>
            <AudioLevel db={dbValue} disabled={!!sel.muted} onChange={(db) => onPatch(sel.id, { volumeDb: db })} />
            {sel.muted && <div className="text-ink-4 text-[10.5px]">{t('panels.trackMutedHint')}</div>}
            {clipping && !sel.muted && <div className="text-accent-ink text-[10.5px]">{t('panels.audioClippingHint', { db: String(clipsAt) })}</div>}
            {slider(t('panels.fadeIn'), selD!.fadeInSec, 0, AUDIO_FADE_MAX_SEC, 0.1, (v) => `${v.toFixed(1)}s`, (v) => onPatch(sel.id, { fadeInSec: v }))}
            {slider(t('panels.fadeOut'), selD!.fadeOutSec, 0, AUDIO_FADE_MAX_SEC, 0.1, (v) => `${v.toFixed(1)}s`, (v) => onPatch(sel.id, { fadeOutSec: v }))}
            {slider(t('panels.speedRate'), selD!.speed, AUDIO_SPEED_MIN, AUDIO_SPEED_MAX, 0.05, (v) => `${v.toFixed(2)}×`, (v) => onPatch(sel.id, { speed: v }))}
            <div className="text-ink-4 text-[10.5px]">{t('panels.speedPitchNote')}</div>
            {separateRow}
          </section>
        )}

      </div>
    </div>
  );
}
