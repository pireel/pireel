'use client';


import { useEffect, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { ShotFilter, VideoShot } from '@pireel/studio-engine/composition';
import { CAMERA_MOVES, CAMERA_MOVE_SCALE_MAX, CAMERA_MOVE_SCALE_MIN, cameraMoveKeys, describeCameraMove, type CameraMove, type CameraMovePreset } from '@pireel/studio-engine/camera-move';
import { X } from 'lucide-react';
import type { EditorDocumentV2 } from '@pireel/studio-engine/editor-document/types';
import {
  cornerPlacement,
  defaultCrop,
  describePlacement,
  fullPlacement,
  halfPlacement,
  normalizePlacement,
  placementAtKeys,
  withPlacementKey,
  zoomedPlacement,
  type ClipPlacement,
  type CornerPosition,
  type HalfSide,
  type PictureRect,
  type PictureSize,
  type PlacementDescription,
  type PlacementKey,
} from '@pireel/studio-engine/placement';
import { Input } from '@pireel/ui/input';
import { SimpleSelect } from '@pireel/ui/simple-select';
import { AudioLevel } from './audio-level';
import { SceneSwitch } from './scene-form-controls';
import { PortraitPanel } from './portrait-panel';
import { portraitAvailable } from './portrait-frame';
import { ColorPanel } from './color-panel';
import { AppliedEffects, type EffectEdit } from './picture-effects-panel';
import type { PictureEffectId } from '@pireel/studio-engine/picture-effects';
import type { EditorLut } from '@pireel/studio-engine/editor-document/types';
import { t } from './i18n';
import {
  InlineLayoutPositionPicker,
  LayoutStrategyOption,
  type LayoutPositionId,
  type LayoutStrategyPreviewId,
} from './layout-strategy-picker';

type FramingLayoutId = Exclude<LayoutStrategyPreviewId, 'smart'>;

const SPEED_MIN = 0.25;
const SPEED_MAX = 4;
const SPEED_PRESETS = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;

const ZOOM_DEFAULT = 1.2;
const CORNER_WIDTH_DEFAULT = 0.35;
const CORNER_RADIUS = 0.03;
const HALF_SIZE_DEFAULT = 0.5;

const FRAMING_LAYOUTS: { id: FramingLayoutId; label: string }[] = [
  { id: 'none', label: 'common.none' },
  { id: 'zoom', label: 'common.zoomIn' },
  { id: 'split-top-bottom', label: 'customFrame.layout.splitTopBottom' },
  { id: 'split-left-right', label: 'customFrame.layout.splitLeftRight' },
  { id: 'presenter-corner', label: 'customFrame.layout.presenterCorner' },
];

const FRAMING_POSITIONS: Record<Exclude<FramingLayoutId, 'none' | 'zoom'>, { id: LayoutPositionId; label: string }[]> = {
  'split-top-bottom': [
    { id: 'top', label: 'customFrame.position.top' },
    { id: 'bottom', label: 'customFrame.position.bottom' },
  ],
  'split-left-right': [
    { id: 'left', label: 'customFrame.position.left' },
    { id: 'right', label: 'customFrame.position.right' },
  ],
  'presenter-corner': [
    { id: 'top-left', label: 'customFrame.corner.topLeft' },
    { id: 'top-right', label: 'customFrame.corner.topRight' },
    { id: 'bottom-left', label: 'customFrame.corner.bottomLeft' },
    { id: 'bottom-right', label: 'customFrame.corner.bottomRight' },
  ],
};

export interface FramingChoice {
  layout: FramingLayoutId;
  position?: LayoutPositionId;
  size?: number;
  cut?: number;
}

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function halfCut(placement: ClipPlacement, side: HalfSide): number {
  const crop = placement.crop;
  if (!crop) return 0.5;
  const along = side === 'left' || side === 'right';
  const slack = 1 - (along ? crop.w : crop.h);
  return slack > 1e-4 ? clamp01((along ? crop.x : crop.y) / slack) : 0.5;
}

export function framingChoice(placement: ClipPlacement, source?: PictureSize, canvas?: PictureSize): FramingChoice | null {
  const described: PlacementDescription = describePlacement(placement, source, canvas);
  if (described.kind === 'full') return { layout: 'none' };
  if (described.kind === 'zoom') return { layout: 'zoom', size: described.scale };
  if (described.kind === 'corner') return { layout: 'presenter-corner', position: described.position, size: described.width };
  if (described.kind === 'half') {
    return {
      layout: described.side === 'top' || described.side === 'bottom' ? 'split-top-bottom' : 'split-left-right',
      position: described.side,
      size: described.size,
      cut: halfCut(placement, described.side),
    };
  }
  return null;
}

export function framingPlacement(choice: FramingChoice, source: PictureSize, canvas: PictureSize, current?: ClipPlacement): ClipPlacement {
  if (choice.layout === 'none') return fullPlacement();
  if (choice.layout === 'zoom') {
    const before = current ? describePlacement(current, source, canvas) : null;
    const anchor = before?.kind === 'zoom' ? { anchorX: before.anchorX, anchorY: before.anchorY } : {};
    return zoomedPlacement(source, canvas, { scale: choice.size ?? ZOOM_DEFAULT, ...anchor });
  }
  if (choice.layout === 'presenter-corner') {
    return cornerPlacement(source, canvas, { position: (choice.position ?? 'bottom-right') as CornerPosition, width: choice.size ?? CORNER_WIDTH_DEFAULT, radius: CORNER_RADIUS });
  }
  const side = (choice.position ?? (choice.layout === 'split-top-bottom' ? 'bottom' : 'right')) as HalfSide;
  const cut = clamp01(choice.cut ?? 0.5);
  const focus = side === 'left' || side === 'top' ? cut : 1 - cut;
  return halfPlacement(source, canvas, { side, size: choice.size ?? HALF_SIZE_DEFAULT, focus });
}

export function choiceForLayout(layout: FramingLayoutId, current: FramingChoice | null): FramingChoice {
  if (current?.layout === layout) return current;
  if (layout === 'none' || layout === 'zoom') return { layout };
  if (layout === 'split-top-bottom') return { layout, position: 'bottom' };
  if (layout === 'split-left-right') return { layout, position: 'right' };
  return { layout, position: 'bottom-right' };
}

const SIZE_RANGE: Record<Exclude<FramingLayoutId, 'none'>, { min: number; max: number; step: number }> = {
  zoom: { min: 1, max: 4, step: 0.05 },
  'presenter-corner': { min: 0.15, max: 0.7, step: 0.01 },
  'split-top-bottom': { min: 0.3, max: 0.7, step: 0.01 },
  'split-left-right': { min: 0.3, max: 0.7, step: 0.01 },
};

const DEFAULT_SIZE: Record<Exclude<FramingLayoutId, 'none'>, number> = {
  zoom: ZOOM_DEFAULT,
  'presenter-corner': CORNER_WIDTH_DEFAULT,
  'split-top-bottom': HALF_SIZE_DEFAULT,
  'split-left-right': HALF_SIZE_DEFAULT,
};

const FULL_RECT: PictureRect = { x: 0, y: 0, w: 1, h: 1 };
const MIN_SPAN = 0.01;
const clampTo = (value: number, lo: number, hi: number) => Math.min(Math.max(lo, hi), Math.max(lo, value));
const percent = (value: number) => Math.round(value * 1000) / 10;

export function placementOf(clip: { box?: PictureRect; crop?: PictureRect; radius?: number }): ClipPlacement {
  return {
    ...(clip.box ? { box: clip.box } : {}),
    ...(clip.crop ? { crop: clip.crop } : {}),
    ...(clip.radius ? { radius: clip.radius } : {}),
  };
}

export function pictureClipPlacement(document: EditorDocumentV2, clipId: string): { clipId: string; placement: ClipPlacement; source: PictureSize } | null {
  for (const track of document.timeline.tracks) {
    const clip = track.clips.find((candidate) => candidate.id === clipId);
    if (!clip) continue;
    if (clip.kind !== 'narrative' && clip.kind !== 'media') return null;
    const metadata = document.assets[clip.assetId]?.metadata;
    const source = metadata?.width && metadata.height ? { width: metadata.width, height: metadata.height } : { width: document.canvas.width, height: document.canvas.height };
    return { clipId, placement: placementOf(clip), source };
  }
  return null;
}

export function editedRect(rect: PictureRect, key: keyof PictureRect, value: number): PictureRect {
  if (key === 'x') return { ...rect, x: clampTo(value, 0, 1 - rect.w) };
  if (key === 'y') return { ...rect, y: clampTo(value, 0, 1 - rect.h) };
  if (key === 'w') return { ...rect, w: clampTo(value, MIN_SPAN, 1 - rect.x) };
  return { ...rect, h: clampTo(value, MIN_SPAN, 1 - rect.y) };
}

function PercentField({ label, value, max = 100, onPreview, onCommit }: {
  label: string;
  value: number;
  max?: number;
  onPreview: (value: number) => void;
  onCommit: (value: number) => void;
}) {
  const shown = percent(value);
  const [draft, setDraft] = useState<string | null>(null);
  useEffect(() => setDraft(null), [shown]);
  const parsed = (text: string) => {
    const number = Number(text);
    return text.trim() !== '' && Number.isFinite(number) ? clampTo(number, 0, max) / 100 : null;
  };
  const commit = () => {
    if (draft == null) return;
    const next = parsed(draft);
    setDraft(null);
    if (next != null && Math.abs(next - value) > 1e-6) onCommit(next);
    else onPreview(value);
  };
  const key = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') commit();
    if (event.key === 'Escape') {
      setDraft(null);
      onPreview(value);
    }
  };
  return (
    <label className="flex min-w-0 items-center gap-1">
      <span className="text-ink-4 shrink-0 text-[10.5px]">{label}</span>
      <Input
        type="number"
        inputMode="decimal"
        min={0}
        max={max}
        step={0.1}
        value={draft ?? String(shown)}
        onChange={(event) => {
          setDraft(event.target.value);
          const next = parsed(event.target.value);
          if (next != null) onPreview(next);
        }}
        onBlur={commit}
        onKeyDown={key}
        className="h-7 rounded-md px-1.5 text-right text-[11px] tabular-nums md:text-[11px]"
      />
    </label>
  );
}

function RectFields({ label, rect, onPreview, onCommit, action }: {
  label: string;
  rect: PictureRect;
  onPreview: (rect: PictureRect) => void;
  onCommit: (rect: PictureRect) => void;
  action?: ReactNode;
}) {
  const fields: { key: keyof PictureRect; label: string }[] = [
    { key: 'x', label: t('workbench.propsX') },
    { key: 'y', label: t('workbench.propsY') },
    { key: 'w', label: t('workbench.propsW') },
    { key: 'h', label: t('workbench.propsH') },
  ];
  return (
    <div role="group" aria-label={label} className="flex flex-col gap-1.5">
      <div className="text-ink flex items-center justify-between font-medium">
        <span>{label}</span>
        {action}
      </div>
      <div className="grid grid-cols-2 gap-x-2 gap-y-1.5">
        {fields.map((field) => (
          <PercentField
            key={field.key}
            label={field.label}
            value={rect[field.key]}
            onPreview={(value) => onPreview(editedRect(rect, field.key, value))}
            onCommit={(value) => onCommit(editedRect(rect, field.key, value))}
          />
        ))}
      </div>
    </div>
  );
}

const NO_MOVE = 'none';

export interface PlacementMotion {
  keys: readonly PlacementKey[];
  frame: number;
  clipFrames: number;
  fps: number;
  onSetKeys: (clipId: string, keys: PlacementKey[] | null) => void;
  onSeekFrame?: (clipId: string, frame: number) => void;
}

const staticOf = (placement: ClipPlacement): ClipPlacement => ({
  ...(placement.box ? { box: placement.box } : {}),
  ...(placement.crop ? { crop: placement.crop } : {}),
});

export function cameraMoveWithPreset(move: CameraMove | null, preset: string, startFrame: number): CameraMove | null {
  const entry = CAMERA_MOVES.find((candidate) => candidate.id === preset);
  if (!entry) return null;
  return move ? { ...move, preset: entry.id } : { preset: entry.id, atFrame: startFrame, scale: entry.scale };
}

export function CameraMoveSection({ clipId, placement, source, canvas, motion, onPreviewPlacement }: {
  clipId: string;
  placement: ClipPlacement;
  source: PictureSize;
  canvas: PictureSize;
  motion: PlacementMotion;
  onPreviewPlacement?: (clipId: string, placement: ClipPlacement) => void;
}) {
  const { keys, fps, clipFrames } = motion;
  const base = staticOf(placement);
  const move = describeCameraMove(keys, base, source, canvas, fps, clipFrames);
  const keysKey = JSON.stringify(keys);
  const [dragScale, setDragScale] = useState<number | null>(null);
  useEffect(() => setDragScale(null), [clipId, keysKey]);
  const boxKeys = keys.flatMap(({ crop: _crop, ...key }) => (key.box ? [key] : []));
  const keysFor = (next: CameraMove): PlacementKey[] => [...boxKeys, ...cameraMoveKeys(base, source, canvas, fps, clipFrames, next)];
  const commit = (next: CameraMove | null) => motion.onSetKeys(clipId, next ? keysFor(next) : null);
  const preview = (next: CameraMove | null) => {
    if (next) onPreviewPlacement?.(clipId, placementAtKeys(placement, keysFor(next), motion.frame));
  };
  const startFrame = Math.min(Math.max(0, Math.round(motion.frame)), Math.max(0, clipFrames - 1));
  const options = [
    { value: NO_MOVE, label: t('common.none') },
    ...CAMERA_MOVES.map((entry) => ({ value: entry.id as CameraMovePreset | typeof NO_MOVE, label: t(entry.name) })),
  ];
  const committedScale = move?.scale ?? 1;
  const scaleValue = dragScale ?? committedScale;
  const commitScale = () => {
    if (move && dragScale != null && Math.abs(dragScale - committedScale) > 1e-4) commit({ ...move, scale: dragScale });
    setDragScale(null);
  };
  const anchor = { x: move?.anchorX ?? 0.5, y: move?.anchorY ?? 0.5 };
  const withAnchor = (axis: 'anchorX' | 'anchorY', value: number): CameraMove | null => (move ? { ...move, [axis]: clamp01(value) } : null);
  return (
    <section className="flex flex-col gap-1.5">
      <div className="flex items-center gap-2">
        <span className="text-ink w-16 shrink-0 truncate font-medium">{t('panels.cameraMove')}</span>
        <SimpleSelect
          value={move?.preset ?? NO_MOVE}
          options={options}
          ariaLabel={t('panels.cameraMove')}
          onValueChange={(preset) => commit(cameraMoveWithPreset(move, preset, startFrame))}
          className="w-full py-1 text-[11.5px]"
        />
      </div>
      {move && (
        <>
          <div className="text-ink-3 mt-1 flex items-center justify-between">
            <span>{t('panels.cameraMoveScale')}</span>
            <span className="text-ink-4 tabular-nums">{`${scaleValue.toFixed(2).replace(/\.?0+$/, '')}×`}</span>
          </div>
          <input
            type="range"
            min={CAMERA_MOVE_SCALE_MIN}
            max={CAMERA_MOVE_SCALE_MAX}
            step={0.01}
            value={scaleValue}
            onChange={(e) => {
              const v = Number(e.target.value);
              setDragScale(v);
              preview({ ...move, scale: v });
            }}
            onPointerUp={commitScale}
            onKeyUp={commitScale}
            onBlur={commitScale}
            className="zoom-range w-full"
            aria-label={t('panels.cameraMoveScale')}
          />
          <div role="group" aria-label={t('panels.cameraMoveAnchor')} className="flex flex-col gap-1.5">
            <span className="text-ink-3">{t('panels.cameraMoveAnchor')}</span>
            <div className="grid grid-cols-2 gap-x-2">
              <PercentField
                label={t('workbench.propsX')}
                value={anchor.x}
                onPreview={(value) => preview(withAnchor('anchorX', value))}
                onCommit={(value) => commit(withAnchor('anchorX', value))}
              />
              <PercentField
                label={t('workbench.propsY')}
                value={anchor.y}
                onPreview={(value) => preview(withAnchor('anchorY', value))}
                onCommit={(value) => commit(withAnchor('anchorY', value))}
              />
            </div>
          </div>
        </>
      )}
    </section>
  );
}

const keyTime = (frame: number, fps: number) => `${(frame / Math.max(1, fps)).toFixed(2).replace(/\.?0+$/, '')}s`;

export function MotionKeysRow({ clipId, motion }: { clipId: string; motion: PlacementMotion }) {
  const { keys } = motion;
  if (!keys.length) return null;
  const remove = (index: number) => {
    const rest = keys.filter((_, candidate) => candidate !== index);
    motion.onSetKeys(clipId, rest.length ? rest : null);
  };
  return (
    <section role="group" aria-label={t('panels.motionKeys')} className="flex flex-col gap-1.5">
      <div className="text-ink flex items-center justify-between font-medium">
        <span>{t('panels.motionKeys')}</span>
        <button
          type="button"
          onClick={() => motion.onSetKeys(clipId, null)}
          className="text-ink-3 hover:bg-panel-2 hover:text-ink rounded-md px-1.5 py-0.5 text-[10.5px] font-normal"
        >
          {t('panels.clearMotion')}
        </button>
      </div>
      <div className="flex flex-wrap gap-1">
        {keys.map((key, index) => {
          const time = keyTime(key.frame, motion.fps);
          const current = Math.abs(key.frame - motion.frame) <= 0.5;
          return (
            <span
              key={`${key.frame}-${index}`}
              className={`flex items-center rounded-md border text-[11px] tabular-nums ${current ? 'border-line-2 bg-panel-2 text-ink' : 'border-line-2 text-ink-3'}`}
            >
              <button
                type="button"
                aria-label={t('panels.motionKeyAt', { time })}
                onClick={() => motion.onSeekFrame?.(clipId, key.frame)}
                className="hover:text-ink px-1.5 py-0.5"
              >
                {time}
              </button>
              <button
                type="button"
                aria-label={t('panels.deleteMotionKey', { time })}
                onClick={() => remove(index)}
                className="text-ink-4 hover:text-ink rounded-sm pr-1"
              >
                <X className="size-3" />
              </button>
            </span>
          );
        })}
      </div>
    </section>
  );
}

export function ClipPlacementPanel({
  clipId,
  placement,
  source,
  canvas,
  onSetPlacement,
  onPreviewPlacement,
  motion,
}: {
  clipId: string;
  placement: ClipPlacement;
  source: PictureSize;
  canvas: PictureSize;
  onSetPlacement: (clipId: string, placement: ClipPlacement) => void;
  onPreviewPlacement: (clipId: string, placement: ClipPlacement) => void;
  motion?: PlacementMotion;
}) {
  const keyed = !!motion && motion.keys.length > 0;
  const shown: ClipPlacement = keyed ? placementAtKeys(placement, motion!.keys, motion!.frame) : placement;
  const placementKey = JSON.stringify([placement, shown]);
  const choice = framingChoice(shown, source, canvas);
  const [dragSize, setDragSize] = useState<number | null>(null);
  const [dragCut, setDragCut] = useState<number | null>(null);
  useEffect(() => {
    setDragSize(null);
    setDragCut(null);
  }, [clipId, placementKey]);
  const sized = choice && choice.layout !== 'none' ? choice.layout : null;
  const committedSize = sized ? (choice?.size ?? DEFAULT_SIZE[sized]) : 0;
  const sizeValue = dragSize ?? committedSize;
  const committedCut = choice?.cut ?? 0.5;
  const cutValue = dragCut ?? committedCut;
  const exact = (next: ClipPlacement) => normalizePlacement(next, source, canvas);
  const write = (next: ClipPlacement, parts: { box?: boolean; crop?: boolean }) => {
    if (!keyed) {
      onSetPlacement(clipId, next);
      return;
    }
    const box = next.box ?? FULL_RECT;
    const frame = Math.round(Math.min(Math.max(0, motion!.frame), motion!.clipFrames));
    motion!.onSetKeys(clipId, withPlacementKey(motion!.keys, {
      frame,
      ...(parts.box ? { box } : {}),
      ...(parts.crop ? { crop: next.crop ?? defaultCrop(source, canvas, next.box) } : {}),
    }));
    if ((next.radius ?? 0) !== (placement.radius ?? 0)) {
      const { radius: _radius, ...rest } = placement;
      onSetPlacement(clipId, next.radius ? { ...rest, radius: next.radius } : rest);
    }
  };
  const placed = (next: FramingChoice) => framingPlacement(next, source, canvas, shown);
  const both = { box: true, crop: true };
  const commitSize = () => {
    if (choice && dragSize != null && Math.abs(dragSize - committedSize) > 1e-4) write(placed({ ...choice, size: dragSize }), both);
    setDragSize(null);
  };
  const commitCut = () => {
    if (choice && dragCut != null && Math.abs(dragCut - committedCut) > 1e-4) write(placed({ ...choice, cut: dragCut }), both);
    setDragCut(null);
  };
  const activeLayout = choice?.layout ?? null;
  const activePositions = !activeLayout || activeLayout === 'none' || activeLayout === 'zoom' ? null : FRAMING_POSITIONS[activeLayout];
  const activePosition = choice?.position;
  const vertical = activeLayout === 'split-top-bottom';
  const sizeLabel = activeLayout === 'zoom' ? `${sizeValue.toFixed(2).replace(/\.?0+$/, '')}×` : `${Math.round(sizeValue * 100)}%`;
  const box = shown.box ?? FULL_RECT;
  const crop = shown.crop ?? defaultCrop(source, canvas, shown.box);
  const radius = placement.radius ?? 0;
  const withBox = (next: PictureRect) => exact({ ...shown, box: next });
  const withCrop = (next: PictureRect) => exact({ ...shown, crop: next });
  const withRadius = (next: number) => exact({ ...placement, radius: next });
  const { crop: _crop, ...uncropped } = shown;
  return (
    <>
      <div>
        <div className="grid grid-cols-3 gap-2">
          {FRAMING_LAYOUTS.map((layout) => (
            <LayoutStrategyOption
              key={layout.id}
              id={layout.id}
              label={t(layout.label)}
              selected={activeLayout === layout.id}
              onPick={() => write(placed(choiceForLayout(layout.id, choice)), both)}
            />
          ))}
        </div>
        {activePositions && activePosition && (
          <InlineLayoutPositionPicker
            title={t('customFrame.corner.position')}
            options={activePositions.map((option) => ({ id: option.id, label: t(option.label) }))}
            value={activePosition}
            onPick={(position) => {
              if (choice) write(placed({ ...choice, position }), both);
            }}
          />
        )}
      </div>

      {sized && choice && (
        <section className="flex flex-col gap-1.5">
          <div className="text-ink flex items-center justify-between font-medium">
            <span>{t('panels.size')}</span>
            <span className="text-ink-4 tabular-nums">{sizeLabel}</span>
          </div>
          <input
            type="range"
            min={SIZE_RANGE[sized].min}
            max={SIZE_RANGE[sized].max}
            step={SIZE_RANGE[sized].step}
            value={sizeValue}
            onChange={(e) => {
              const v = Number(e.target.value);
              setDragSize(v);
              onPreviewPlacement(clipId, placed({ ...choice, size: v }));
            }}
            onPointerUp={commitSize}
            onKeyUp={commitSize}
            onBlur={commitSize}
            className="zoom-range w-full"
            aria-label={t('panels.framingSize')}
          />
        </section>
      )}

      {(activeLayout === 'split-top-bottom' || activeLayout === 'split-left-right') && choice && (
        <section className="flex flex-col gap-1.5">
          <div className="text-ink flex items-center justify-between font-medium">
            <span>{t('panels.cropPosition')}</span>
            <span className="text-ink-4 tabular-nums">{Math.round(cutValue * 100)}</span>
          </div>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={cutValue}
            onChange={(e) => {
              const v = Number(e.target.value);
              setDragCut(v);
              onPreviewPlacement(clipId, placed({ ...choice, cut: v }));
            }}
            onPointerUp={commitCut}
            onKeyUp={commitCut}
            onBlur={commitCut}
            className="zoom-range w-full"
            aria-label={t('panels.cropPosition')}
          />
          <div className="text-ink-4 flex justify-between text-[10px]">
            <span>{vertical ? t('panels.cropTop') : t('panels.cropLeft')}</span>
            <span>{vertical ? t('panels.cropBottom') : t('panels.cropRight')}</span>
          </div>
        </section>
      )}

      {motion && (
        <CameraMoveSection clipId={clipId} placement={placement} source={source} canvas={canvas} motion={motion} onPreviewPlacement={onPreviewPlacement} />
      )}

      <section className="flex flex-col gap-3">
        <RectFields
          label={t('panels.positionAndSize')}
          rect={box}
          onPreview={(next) => onPreviewPlacement(clipId, withBox(next))}
          onCommit={(next) => write(withBox(next), { box: true })}
        />
        <div className="grid grid-cols-2 gap-x-2">
          <PercentField
            label={t('workbench.cornerRadius')}
            value={radius}
            max={50}
            onPreview={(next) => onPreviewPlacement(clipId, { ...shown, ...(next ? { radius: next } : {}) })}
            onCommit={(next) => onSetPlacement(clipId, withRadius(next))}
          />
        </div>
        <RectFields
          label={t('panels.crop')}
          rect={crop}
          onPreview={(next) => onPreviewPlacement(clipId, withCrop(next))}
          onCommit={(next) => write(withCrop(next), { crop: true })}
          action={(
            <button
              type="button"
              disabled={!shown.crop}
              onClick={() => write(uncropped, { crop: true })}
              className="text-ink-3 hover:bg-panel-2 hover:text-ink rounded-md px-1.5 py-0.5 text-[10.5px] font-normal disabled:pointer-events-none disabled:opacity-40"
            >
              {t('panels.reset')}
            </button>
          )}
        />
      </section>
    </>
  );
}

export function ShotTreatmentPanel({
  shot,
  source,
  canvas,
  onSetPlacement,
  onPreviewPlacement,
  motion,
  onSetFilter,
  onPreviewFilter,
  onSetAudio,
  speed,
  onSetSpeed,
  luts,
  onAddLut,
  effectEditing,
  onEffectEdit,
  cutout,
  onCutout,
  onChooseCutout,
}: {
  shot: VideoShot;
  source: PictureSize;
  canvas: PictureSize;
  onSetPlacement: (shotId: string, placement: ClipPlacement) => void;
  onPreviewPlacement: (shotId: string, placement: ClipPlacement) => void;
  motion?: PlacementMotion;
  onSetFilter: (shotId: string, f: ShotFilter | null) => void;
  onPreviewFilter: (shotId: string, f: ShotFilter) => void;
  onSetAudio: (shotId: string, patch: { volumeDb?: number; mute?: boolean }) => void;
  speed?: number;
  onSetSpeed?: (shotId: string, speed: number) => void;
  luts?: readonly EditorLut[];
  onAddLut?: (file: File) => Promise<string | null>;
  effectEditing?: PictureEffectId | null;
  onEffectEdit?: EffectEdit;
  cutout?: boolean;
  onCutout?: () => void;
  onChooseCutout?: () => void;
}) {
  const committedSpeed = Number.isFinite(speed) && speed! > 0 ? speed! : 1;
  const [dragSpeed, setDragSpeed] = useState<number | null>(null);
  useEffect(() => setDragSpeed(null), [shot.id, committedSpeed]);
  const speedValue = dragSpeed ?? committedSpeed;
  const commitSpeed = (v: number) => {
    const next = Math.max(SPEED_MIN, Math.min(SPEED_MAX, Math.round(v * 100) / 100));
    setDragSpeed(null);
    if (Math.abs(next - committedSpeed) > 0.005) onSetSpeed?.(shot.id, next);
  };
  const muted = !!shot.audioMuted;
  return (
    <div className="flex h-full min-h-0 w-full flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-auto p-3 text-[11.5px]">
        {onCutout && (!cutout || onChooseCutout) && (
          <button
            type="button"
            onClick={cutout ? onChooseCutout : onCutout}
            className="border-line text-ink hover:bg-panel-2 w-full rounded-md border px-3 py-1.5 text-xs"
          >
            {cutout ? t('ui.cutoutPicker.open') : t('panels.cutout')}
          </button>
        )}

        <ClipPlacementPanel
          clipId={shot.id}
          placement={placementOf(shot)}
          source={source}
          canvas={canvas}
          onSetPlacement={onSetPlacement}
          onPreviewPlacement={onPreviewPlacement}
          {...(motion ? { motion } : {})}
        />

        <ColorPanel
          color={shot.filter}
          luts={luts ?? []}
          onCommit={(next) => onSetFilter(shot.id, next)}
          onPreview={(next) => onPreviewFilter(shot.id, next)}
          {...(onAddLut ? { onAddLut } : {})}
        />

        {portraitAvailable() && (
          <PortraitPanel
            color={shot.filter}
            onCommit={(next) => onSetFilter(shot.id, next)}
            onPreview={(next) => onPreviewFilter(shot.id, next)}
          />
        )}

        <AppliedEffects
          color={shot.filter}
          onCommit={(next) => onSetFilter(shot.id, next)}
          onPreview={(next) => onPreviewFilter(shot.id, next)}
          editing={effectEditing ?? null}
          {...(onEffectEdit ? { onEdit: onEffectEdit } : {})}
        />

        {onSetSpeed && (
          <section className="flex flex-col gap-1.5">
            <div className="text-ink flex items-center justify-between font-medium">
              <span>{t('panels.speedRate')}</span>
              <span className="text-ink-3 tabular-nums">{speedValue.toFixed(2).replace(/\.?0+$/, '')}×</span>
            </div>
            <div className="flex flex-wrap gap-1">
              {SPEED_PRESETS.map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => commitSpeed(v)}
                  className={`rounded-md border px-2 py-0.5 text-[11px] tabular-nums transition-colors ${
                    Math.abs(speedValue - v) < 0.005 ? 'border-line-2 bg-panel-2 text-ink' : 'border-line-2 hover:bg-panel-2/20'
                  }`}
                >
                  {v}×
                </button>
              ))}
            </div>
            <input
              type="range"
              min={SPEED_MIN}
              max={SPEED_MAX}
              step={0.05}
              value={speedValue}
              onChange={(e) => setDragSpeed(Number(e.target.value))}
              onPointerUp={() => commitSpeed(dragSpeed ?? speedValue)}
              onKeyUp={() => commitSpeed(dragSpeed ?? speedValue)}
              onBlur={() => commitSpeed(dragSpeed ?? speedValue)}
              className="zoom-range w-full"
              aria-label={t('panels.speedRate')}
            />
            <div className="text-ink-4 text-[10.5px]">{t('panels.speedPitchNote')}</div>
          </section>
        )}

        <section className="flex flex-col gap-1.5">
          <div className="text-ink font-medium">{t('panels.sound')}</div>
          <AudioLevel db={shot.volumeDb ?? 0} disabled={muted} onChange={(db) => onSetAudio(shot.id, { volumeDb: db })} />
          {muted && <div className="text-ink-4 text-[10.5px]">{t('panels.trackMutedHint')}</div>}
        </section>
      </div>
    </div>
  );
}
