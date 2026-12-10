'use client';

import { X } from 'lucide-react';
import type { ClipMotionItem, ClipMotionKind } from '@pireel/studio-engine/clip-motion';
import { MEDIA_ENTERS, MEDIA_EXITS } from './media-anim-panel';
import { MotionKeysRow, type PlacementMotion } from './shot-treatment-panel';
import { t } from './i18n';

const presetName = (options: ReadonlyArray<readonly [string, string]>, preset: string) => t(options.find(([id]) => id === preset)?.[1] ?? preset);

export function clipMotionLabel(item: ClipMotionItem): string {
  switch (item.kind) {
    case 'placement': return t('panels.motionKeys');
    case 'opacity': return t('panels.clipMotion.opacity', { count: item.keys });
    case 'follow': return item.point ? t('panels.clipMotion.follow', { point: item.point }) : t('panels.clipMotion.followAny');
    case 'enter': return t('panels.clipMotion.enter', { name: presetName(MEDIA_ENTERS, item.preset) });
    case 'exit': return t('panels.clipMotion.exit', { name: presetName(MEDIA_EXITS, item.preset) });
    case 'text': return item.preset ? t('panels.clipMotion.text', { name: t(`displayText.animation.${item.preset}`) }) : t('panels.clipMotion.textBuiltIn');
    case 'component': return t('panels.clipMotion.component');
  }
}

export function ClipMotionList({ clipId, items, placement, onRemove }: {
  clipId: string;
  items: readonly ClipMotionItem[];
  placement?: PlacementMotion;
  onRemove: (kind: ClipMotionKind) => void;
}) {
  if (!items.length) return null;
  return (
    <section role="group" aria-label={t('panels.clipMotion')} className="border-line flex shrink-0 flex-col gap-2 border-b p-3 text-[11.5px]">
      {items.map((item) => {
        if (item.kind === 'placement' && placement) return <MotionKeysRow key={item.kind} clipId={clipId} motion={placement} />;
        const label = clipMotionLabel(item);
        return (
          <div key={item.kind} className="text-ink flex items-center justify-between gap-2 font-medium">
            <span className="min-w-0 truncate">{label}</span>
            <button
              type="button"
              aria-label={t('panels.clipMotion.remove', { name: label })}
              title={t('panels.clipMotion.remove', { name: label })}
              onClick={() => onRemove(item.kind)}
              className="text-ink-4 hover:bg-panel-2 hover:text-ink shrink-0 rounded-md p-0.5"
            >
              <X className="size-3.5" />
            </button>
          </div>
        );
      })}
    </section>
  );
}
