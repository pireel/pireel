'use client';

import { Button } from '@pireel/ui/button';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@pireel/ui/dropdown-menu';
import { Spinner } from '@pireel/ui/spinner';
import type { VideoQualityMode } from '@pireel/studio-engine/providers';
import { t } from './i18n';

export interface VideoQualityAction {
  mode: VideoQualityMode;
  size?: number;
  slowdown?: number;
  fps?: number;
}

const UPSCALE_SIZES = [1080, 1440, 2160] as const;

export function videoQualityActions(modes: readonly VideoQualityMode[], shortSide: number | null): VideoQualityAction[][] {
  const groups: VideoQualityAction[][] = [];
  if (modes.includes('denoise')) groups.push([{ mode: 'denoise' }]);
  if (modes.includes('upscale')) {
    const sizes = UPSCALE_SIZES.filter((size) => !shortSide || (size > shortSide && size <= shortSide * 4));
    if (sizes.length) groups.push(sizes.map((size) => ({ mode: 'upscale', size })));
  }
  if (modes.includes('slow_motion')) groups.push([2, 4].map((slowdown) => ({ mode: 'slow_motion', slowdown })));
  if (modes.includes('frame_rate')) groups.push([30, 60].map((fps) => ({ mode: 'frame_rate', fps })));
  return groups;
}

const labelOf = (action: VideoQualityAction): string => {
  if (action.mode === 'denoise') return t('panels.quality.denoise');
  if (action.mode === 'upscale') return t('panels.quality.upscale', { size: action.size === 2160 ? '4K' : `${action.size}p` });
  if (action.mode === 'slow_motion') return t('panels.quality.slowMotion', { n: String(action.slowdown) });
  return t('panels.quality.frameRate', { fps: String(action.fps) });
};

export function VideoQualityRow({
  modes,
  shortSide,
  running,
  onStart,
  onCancel,
}: {
  modes: readonly VideoQualityMode[];
  shortSide: number | null;
  running: { action: VideoQualityAction; progress: number } | null;
  onStart: (action: VideoQualityAction) => void;
  onCancel: () => void;
}) {
  const groups = videoQualityActions(modes, shortSide);
  if (!groups.length) return null;
  return (
    <div className="border-line flex flex-col gap-1.5 border-t px-3 py-2 text-[11.5px]">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="sm" variant="outline" disabled={!!running}>{t('panels.quality.improve')}</Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          {groups.map((group, index) => [
            ...(index ? [<DropdownMenuSeparator key={`sep-${index}`} />] : []),
            ...group.map((action) => (
              <DropdownMenuItem key={labelOf(action)} onSelect={() => onStart(action)}>{labelOf(action)}</DropdownMenuItem>
            )),
          ])}
        </DropdownMenuContent>
      </DropdownMenu>
      {running && (
        <div className="text-ink-4 flex items-center gap-1.5 text-[10.5px]">
          <Spinner className="size-3" />
          <span className="flex-1">{t('panels.quality.working', { what: labelOf(running.action), pct: String(Math.round(running.progress * 100)) })}</span>
          <Button size="sm" variant="ghost" onClick={onCancel}>{t('panels.cancel')}</Button>
        </div>
      )}
    </div>
  );
}
