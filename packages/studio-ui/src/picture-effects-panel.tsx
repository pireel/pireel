'use client';

import { useEffect, useRef, useState } from 'react';
import { Plus, SquareDashed, X } from 'lucide-react';
import { toast } from '@pireel/ui/toast';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@pireel/ui/tooltip';
import { clipColorOf } from '@pireel/studio-engine/agent-surface-v3/clip-color';
import { normalizeColor } from '@pireel/studio-engine/color-grade';
import type { ShotFilter } from '@pireel/studio-engine/composition';
import type { EditorDocumentV2, TimelineClip } from '@pireel/studio-engine/editor-document/types';
import {
  DEFAULT_PICTURE_EFFECT_REGION,
  MAX_PICTURE_EFFECT_REGIONS,
  PICTURE_EFFECT_STILL_SEC,
  PICTURE_EFFECTS,
  pictureEffectRegional,
  pictureEffectSpec,
  pictureEffectStrength,
  type PictureEffect,
  type PictureEffectId,
  type PictureEffectRegion,
  type PictureEffectSpec,
} from '@pireel/studio-engine/picture-effects';
import { createPictureEffectNode, type PictureEffectNode } from './picture-effect-node';
import { PLATE_H, PLATE_W, stockPlates } from './transition-panel';
import { t } from './i18n';

export interface EffectTarget {
  clipId: string;
  trackId: string;
  kind: 'video' | 'image';
  filter: ShotFilter | null;
  startFrame: number;
  endFrame: number;
}

export interface EffectUpdate {
  target: EffectTarget;
  next: ShotFilter | null;
}

export interface EffectPatch {
  strength?: number;
  regions?: PictureEffectRegion[] | null;
}

export type EffectEdit = (id: PictureEffectId | null, area?: number) => void;

const AREA_STEPS = [0, 0.08, -0.08, 0.16, -0.16, 0.24, -0.24, 0.3, -0.3];

export function freshEffectRegion(regions: readonly PictureEffectRegion[]): PictureEffectRegion {
  const { x, y, w, h } = DEFAULT_PICTURE_EFFECT_REGION;
  const free = AREA_STEPS.map((step) => ({ x: Math.round((x + step) * 10000) / 10000, y: Math.round((y + step) * 10000) / 10000, w, h }))
    .find((box) => regions.every((region) => Math.abs(region.x - box.x) > 0.02 || Math.abs(region.y - box.y) > 0.02));
  return free ?? DEFAULT_PICTURE_EFFECT_REGION;
}

function pictureTarget(document: EditorDocumentV2, trackId: string, clip: TimelineClip | undefined): EffectTarget | null {
  if (!clip || (clip.kind !== 'narrative' && clip.kind !== 'media')) return null;
  const kind = document.assets[clip.assetId]?.kind;
  if (kind !== 'video' && kind !== 'image') return null;
  return { clipId: clip.id, trackId, kind, filter: clipColorOf(clip), startFrame: clip.startFrame, endFrame: clip.startFrame + clip.durationFrames };
}

export function effectTargets(document: EditorDocumentV2, selectedClipIds: readonly string[], frame: number): EffectTarget[] {
  const chosen: EffectTarget[] = [];
  for (const id of new Set(selectedClipIds)) {
    for (const track of document.timeline.tracks) {
      const target = pictureTarget(document, track.id, track.clips.find((clip) => clip.id === id));
      if (target) {
        chosen.push(target);
        break;
      }
    }
  }
  if (chosen.length) return chosen;
  const spine = document.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId);
  if (!spine || spine.hidden) return [];
  const under = pictureTarget(document, spine.id, spine.clips.find((clip) => clip.enabled && frame >= clip.startFrame && frame < clip.startFrame + clip.durationFrames));
  return under ? [under] : [];
}

const effectsOf = (target: EffectTarget): PictureEffect[] => target.filter?.effects ?? [];

export function commonEffects(targets: readonly EffectTarget[]): PictureEffect[] {
  const [first, ...rest] = targets;
  if (!first) return [];
  return effectsOf(first).filter((effect) => rest.every((target) => effectsOf(target).some((other) => other.id === effect.id)));
}

export function patchedFilter(filter: ShotFilter | null | undefined, id: PictureEffectId, patch: EffectPatch | null): ShotFilter | null {
  const effects = filter?.effects ?? [];
  const next = patch
    ? effects.map((effect) => {
      if (effect.id !== id) return effect;
      const { regions: _regions, ...rest } = effect;
      const strength = patch.strength ?? effect.strength;
      const regions = patch.regions === undefined ? effect.regions : patch.regions;
      return { ...rest, ...(strength !== undefined ? { strength } : {}), ...(regions?.length && pictureEffectRegional(id) ? { regions } : {}) };
    })
    : effects.filter((effect) => effect.id !== id);
  return normalizeColor({ ...(filter ?? {}), effects: next });
}

export function patchEffectOn(targets: readonly EffectTarget[], id: PictureEffectId, patch: EffectPatch | null): EffectUpdate[] {
  return targets.filter((target) => effectsOf(target).some((effect) => effect.id === id)).map((target) => ({ target, next: patchedFilter(target.filter, id, patch) }));
}

export function pickEffect(targets: readonly EffectTarget[], id: PictureEffectId): { updates: EffectUpdate[]; skipped: number } {
  const lacking = targets.filter((target) => !effectsOf(target).some((effect) => effect.id === id));
  if (!lacking.length) return { updates: patchEffectOn(targets, id, null), skipped: 0 };
  return {
    updates: lacking.map((target) => ({ target, next: normalizeColor({ ...(target.filter ?? {}), effects: [...effectsOf(target), { id }] }) })),
    skipped: 0,
  };
}

let thumbs: PictureEffectNode | null | undefined;
function thumbNode(): PictureEffectNode | null {
  if (thumbs === undefined || thumbs?.lost()) thumbs = createPictureEffectNode();
  return thumbs;
}

function EffectThumb({ spec }: { spec: PictureEffectSpec }) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const rafRef = useRef(0);
  const hoverRef = useRef(false);
  const paint = async (time: number, strength: number) => {
    const { plateA } = await stockPlates();
    const g = ref.current?.getContext('2d');
    if (!g) return;
    const node = thumbNode();
    if (node?.render(plateA, PLATE_W, PLATE_H, [{ id: spec.id, strength }], time)) g.drawImage(node.canvas, 0, 0);
    else g.drawImage(plateA, 0, 0);
  };
  const rest = () => void paint(PICTURE_EFFECT_STILL_SEC, spec.strength);
  useEffect(() => {
    rest();
    return () => cancelAnimationFrame(rafRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spec]);
  const start = () => {
    hoverRef.current = true;
    const t0 = performance.now();
    const loop = (now: number) => {
      if (!hoverRef.current) return;
      const sec = (now - t0) / 1000;
      void paint(sec, spec.moving ? spec.strength : spec.strength * (0.5 - 0.5 * Math.cos(sec * Math.PI)));
      rafRef.current = requestAnimationFrame(loop);
    };
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(loop);
  };
  const stop = () => {
    hoverRef.current = false;
    cancelAnimationFrame(rafRef.current);
    rest();
  };
  return <canvas ref={ref} width={PLATE_W} height={PLATE_H} onMouseEnter={start} onMouseLeave={stop} className="block h-auto w-full rounded-md" />;
}

export function PictureEffectsPanel({ document, selectedClipIds, frame, onApply, onPreview, editing, onEdit }: {
  document: EditorDocumentV2;
  selectedClipIds: readonly string[];
  frame: number;
  onApply: (updates: EffectUpdate[]) => void;
  onPreview: (updates: EffectUpdate[]) => void;
  editing?: PictureEffectId | null;
  onEdit?: EffectEdit;
}) {
  const targets = effectTargets(document, selectedClipIds, frame);
  const shared = commonEffects(targets);
  const pick = (id: PictureEffectId) => {
    if (!targets.length) {
      toast.error(t('panels.effects.noClip'));
      return;
    }
    const { updates } = pickEffect(targets, id);
    if (updates.length) onApply(updates);
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-auto p-3">
        <div className="grid grid-cols-2 gap-2">
          {PICTURE_EFFECTS.map((spec) => {
            const active = targets.length > 0 && targets.every((target) => effectsOf(target).some((effect) => effect.id === spec.id));
            const order = active ? effectsOf(targets[0]!).findIndex((effect) => effect.id === spec.id) + 1 : 0;
            return (
              <button
                key={spec.id}
                type="button"
                onClick={() => pick(spec.id)}
                aria-label={t(spec.name)}
                aria-pressed={active}
                onMouseDown={(event) => event.preventDefault()}
                className="group flex flex-col items-center gap-1 rounded-lg outline-none focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-accent"
              >
                <div className={`relative w-full overflow-hidden rounded-lg transition ${active ? 'ring-accent ring-offset-panel ring-2 ring-offset-2' : 'group-hover:ring-line-2 group-hover:ring-1'}`}>
                  <EffectThumb spec={spec} />
                  {active && <span data-effect-order={order} className="bg-accent text-accent-foreground absolute top-1 right-1 flex size-5 items-center justify-center rounded-md text-[11px] font-semibold tabular-nums">{order}</span>}
                </div>
                <span className={`text-[10.5px] ${active ? 'text-ink font-medium' : 'text-ink-3 group-hover:text-ink'}`}>{t(spec.name)}</span>
              </button>
            );
          })}
        </div>
      </div>
      {shared.length > 0 && (
        <div data-applied-effects className="border-line max-h-[40%] shrink-0 overflow-auto border-t p-3 text-[11.5px]">
          <EffectRows
            effects={shared}
            onPreview={(id, patch) => onPreview(patchEffectOn(targets, id, patch))}
            onCommit={(id, patch) => {
              if (!patch && editing === id) onEdit?.(null);
              onApply(patchEffectOn(targets, id, patch));
            }}
            editing={editing ?? null}
            onEdit={onEdit}
          />
        </div>
      )}
    </div>
  );
}

function EffectRows({ effects, onPreview, onCommit, editing, onEdit }: {
  effects: readonly PictureEffect[];
  onPreview: (id: PictureEffectId, patch: EffectPatch) => void;
  onCommit: (id: PictureEffectId, patch: EffectPatch | null) => void;
  editing: PictureEffectId | null;
  onEdit?: EffectEdit;
}) {
  const [drag, setDrag] = useState<{ id: PictureEffectId; strength: number } | null>(null);
  const signature = JSON.stringify(effects);
  useEffect(() => setDrag(null), [signature]);
  const commit = () => {
    if (drag) onCommit(drag.id, { strength: drag.strength });
    setDrag(null);
  };
  return (
    <TooltipProvider delayDuration={200}>
    <div className="flex flex-col gap-1.5">
      {effects.map((effect) => {
        const name = t(pictureEffectSpec(effect.id).name);
        const value = drag?.id === effect.id ? drag.strength : pictureEffectStrength(effect);
        const regions = effect.regions ?? [];
        const area = regions.length > 0;
        return (
          <div key={effect.id} data-effect-row={effect.id} className="flex items-center gap-2" onPointerDown={() => { if (area && editing !== effect.id) onEdit?.(effect.id); }}>
            <span className="text-ink-3 w-14 shrink-0 truncate">{name}</span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={value}
              onChange={(e) => {
                const strength = Number(e.target.value);
                setDrag({ id: effect.id, strength });
                onPreview(effect.id, { strength });
              }}
              onPointerUp={commit}
              onKeyUp={commit}
              onBlur={commit}
              className="zoom-range w-full"
              aria-label={name}
            />
            <span className="text-ink-4 w-8 shrink-0 text-right tabular-nums">{Math.round(value * 100)}</span>
            {onEdit && pictureEffectRegional(effect.id) && (
              <Tooltip>
                <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => {
                  if (area) {
                    onEdit(null);
                    onCommit(effect.id, { regions: null });
                    return;
                  }
                  onCommit(effect.id, { regions: [DEFAULT_PICTURE_EFFECT_REGION] });
                  onEdit(effect.id, 0);
                }}
                aria-label={t('panels.effects.area')}
                aria-pressed={area}
                className={`shrink-0 rounded-sm p-0.5 ${area ? 'bg-accent text-accent-foreground' : 'text-ink-4 hover:text-ink'}`}
              >
                <SquareDashed size={12} />
              </button>
                </TooltipTrigger>
                <TooltipContent side="top" align="end" className="max-w-56">{t(area ? 'panels.effects.areaOff' : 'panels.effects.areaHint')}</TooltipContent>
              </Tooltip>
            )}
            {onEdit && area && regions.length < MAX_PICTURE_EFFECT_REGIONS && pictureEffectRegional(effect.id) && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <button
                    type="button"
                    onClick={() => {
                      onCommit(effect.id, { regions: [...regions, freshEffectRegion(regions)] });
                      onEdit(effect.id, regions.length);
                    }}
                    aria-label={t('panels.effects.addArea')}
                    className="text-ink-4 hover:text-ink shrink-0 rounded-sm p-0.5"
                  >
                    <Plus size={12} />
                  </button>
                </TooltipTrigger>
                <TooltipContent side="top" align="end">{t('panels.effects.addArea')}</TooltipContent>
              </Tooltip>
            )}
            <button
              type="button"
              onClick={() => onCommit(effect.id, null)}
              aria-label={t('panels.effects.remove', { name })}
              className="text-ink-4 hover:text-ink shrink-0 rounded-sm p-0.5"
            >
              <X size={12} />
            </button>
          </div>
        );
      })}
    </div>
    </TooltipProvider>
  );
}

export function AppliedEffects({ color, onCommit, onPreview, editing = null, onEdit }: {
  color: ShotFilter | null | undefined;
  onCommit: (next: ShotFilter | null) => void;
  onPreview: (next: ShotFilter) => void;
  editing?: PictureEffectId | null;
  onEdit?: EffectEdit;
}) {
  const effects = color?.effects ?? [];
  if (!effects.length) return null;
  return (
    <section className="flex flex-col gap-1.5">
      <div className="text-ink font-medium">{t('panels.effects.title')}</div>
      <EffectRows
        effects={effects}
        onPreview={(id, patch) => {
          const next = patchedFilter(color, id, patch);
          if (next) onPreview(next);
        }}
        onCommit={(id, patch) => {
          if (!patch && editing === id) onEdit?.(null);
          onCommit(patchedFilter(color, id, patch));
        }}
        editing={editing}
        onEdit={onEdit}
      />
    </section>
  );
}
