'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import {
  Copy,
  Download,
  Power,
  Scissors,
  SlidersHorizontal,
  Trash2,
  Volume2,
  VolumeX,
  WandSparkles,
} from 'lucide-react';
import { t } from './i18n';

export type TimelineClipContextKind = 'shot' | 'visual' | 'block' | 'caption' | 'audio' | 'transition';

export interface TimelineClipContextTarget {
  kind: TimelineClipContextKind;
  id: string;
  trackId?: string;
  startSec: number;
  endSec: number;
  atSec: number;
  clientX: number;
  clientY: number;
}

export interface TimelineClipContextMenuProps {
  target: TimelineClipContextTarget | null;
  enabled: boolean;
  muted?: boolean;
  canDuplicate: boolean;
  canSplit: boolean;
  canToggleEnabled: boolean;
  canToggleMute: boolean;
  canEffects: boolean;
  canSettings: boolean;
  canExport: boolean;
  onClose: () => void;
  onDuplicate: () => void;
  onSplit: () => void;
  onEffects: () => void;
  onSettings: () => void;
  onToggleEnabled: () => void;
  onToggleMute: () => void;
  onExport: () => void;
  onDelete: () => void;
}

const MENU_PAD = 8;

export function clampMenuPosition(
  clientX: number,
  clientY: number,
  width: number,
  height: number,
  viewportWidth: number,
  viewportHeight: number,
): { left: number; top: number } {
  const maxLeft = Math.max(MENU_PAD, viewportWidth - width - MENU_PAD);
  const maxTop = Math.max(MENU_PAD, viewportHeight - height - MENU_PAD);
  return {
    left: Math.max(MENU_PAD, Math.min(clientX, maxLeft)),
    top: Math.max(MENU_PAD, Math.min(clientY, maxTop)),
  };
}

export function TimelineClipContextMenu({
  target,
  enabled,
  muted = false,
  canDuplicate,
  canSplit,
  canToggleEnabled,
  canToggleMute,
  canEffects,
  canSettings,
  canExport,
  onClose,
  onDuplicate,
  onSplit,
  onEffects,
  onSettings,
  onToggleEnabled,
  onToggleMute,
  onExport,
  onDelete,
}: TimelineClipContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number }>({ left: 0, top: 0 });

  useLayoutEffect(() => {
    if (!target) return;
    const rect = menuRef.current?.getBoundingClientRect();
    setPos(
      clampMenuPosition(
        target.clientX,
        target.clientY,
        rect?.width ?? 188,
        rect?.height ?? 260,
        window.innerWidth,
        window.innerHeight,
      ),
    );
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const onPointerDown = (event: PointerEvent) => {
      if (menuRef.current?.contains(event.target as Node)) return;
      onClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    };
    const onBlur = () => onClose();
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onBlur);
    };
  }, [target, onClose]);

  if (!target) return null;

  const run = (fn: () => void) => {
    onClose();
    fn();
  };

  const itemClass =
    'text-ink-2 hover:bg-panel-2 hover:text-ink flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-[12px] transition-colors disabled:pointer-events-none disabled:opacity-40';

  return (
    <div
      ref={menuRef}
      role="menu"
      data-clip-context-menu
      onContextMenu={(event) => event.preventDefault()}
      style={{ left: pos.left, top: pos.top }}
      className="bg-panel border-line fixed z-[90] min-w-[172px] rounded-md border p-1 shadow-xl"
    >
      {canDuplicate && (
        <button type="button" role="menuitem" className={itemClass} onClick={() => run(onDuplicate)}>
          <Copy size={13} className="text-ink-3 shrink-0" />
          <span>{t('workbench.clipMenuDuplicate')}</span>
        </button>
      )}
      {canSplit && (
        <button type="button" role="menuitem" className={itemClass} onClick={() => run(onSplit)}>
          <Scissors size={13} className="text-ink-3 shrink-0" />
          <span>{t('workbench.clipMenuSplit')}</span>
        </button>
      )}
      {canEffects && (
        <button type="button" role="menuitem" className={itemClass} onClick={() => run(onEffects)}>
          <WandSparkles size={13} className="text-ink-3 shrink-0" />
          <span>{t('workbench.clipMenuEffects')}</span>
        </button>
      )}
      {canSettings && (
        <button type="button" role="menuitem" className={itemClass} onClick={() => run(onSettings)}>
          <SlidersHorizontal size={13} className="text-ink-3 shrink-0" />
          <span>{t('workbench.clipMenuSettings')}</span>
        </button>
      )}
      {canToggleEnabled && (
        <button type="button" role="menuitem" className={itemClass} onClick={() => run(onToggleEnabled)}>
          <Power size={13} className={enabled ? 'text-ink-3 shrink-0' : 'text-accent-ink shrink-0'} />
          <span>{t(enabled ? 'workbench.clipMenuDisable' : 'workbench.clipMenuEnable')}</span>
        </button>
      )}
      {canToggleMute && (
        <button type="button" role="menuitem" className={itemClass} onClick={() => run(onToggleMute)}>
          {muted ? <Volume2 size={13} className="text-ink-3 shrink-0" /> : <VolumeX size={13} className="text-ink-3 shrink-0" />}
          <span>{t(muted ? 'workbench.clipMenuUnmute' : 'workbench.clipMenuMute')}</span>
        </button>
      )}
      {canExport && (
        <button type="button" role="menuitem" className={itemClass} onClick={() => run(onExport)}>
          <Download size={13} className="text-ink-3 shrink-0" />
          <span>{t('workbench.clipMenuExport')}</span>
        </button>
      )}
      <div role="separator" className="bg-line my-1 h-px" />
      <button
        type="button"
        role="menuitem"
        className="text-destructive hover:bg-destructive/10 flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-[12px] transition-colors"
        onClick={() => run(onDelete)}
      >
        <Trash2 size={13} className="shrink-0" />
        <span>{t('workbench.clipMenuDelete')}</span>
      </button>
    </div>
  );
}
