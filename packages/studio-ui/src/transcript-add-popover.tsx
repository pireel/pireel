'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { t } from '@pireel/studio-ui/i18n';

export type TranscriptAddPopoverKind = 'media' | 'sfx' | 'mg';

export interface TranscriptAddTarget {
  kind: TranscriptAddPopoverKind;
  text: string;
  startSec: number;
  endSec: number;
  before: string;
  after: string;
  left: number;
  top: number;
}

const TITLES: Record<TranscriptAddPopoverKind, string> = {
  media: 'captions.addTabMine',
  sfx: 'captions.addTabAudio',
  mg: 'captions.addTabComponents',
};

const WIDTH = 380;

export function TranscriptAddPopover({ target, library, onClose }: {
  target: TranscriptAddTarget;
  library: ReactNode;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const outside = (event: MouseEvent) => {
      const node = event.target as Node;
      if (rootRef.current?.contains(node) || (node instanceof Element && node.closest('[data-floating-layer],[data-radix-popper-content-wrapper],[role="dialog"],[role="menu"]'))) return;
      onClose();
    };
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('mousedown', outside);
    window.addEventListener('keydown', escape);
    return () => { window.removeEventListener('mousedown', outside); window.removeEventListener('keydown', escape); };
  }, [onClose]);
  const left = Math.max(12, Math.min(target.left, window.innerWidth - WIDTH - 12));
  const top = Math.max(12, Math.min(target.top, window.innerHeight - 480));
  const range = `${target.startSec.toFixed(1)}–${target.endSec.toFixed(1)}s`;
  return createPortal(
    <div ref={rootRef} data-transcript-add-popover className="border-popup-line bg-panel text-ink fixed z-[110] flex max-h-[min(520px,calc(100vh-24px))] flex-col overflow-hidden rounded-lg border shadow-2xl" style={{ left, top, width: WIDTH }}>
      <div className="flex shrink-0 items-center gap-1 border-b border-line px-3 py-1.5">
        <span className="text-[11.5px] font-medium">{t(TITLES[target.kind])}</span>
        <span className="text-ink-4 ml-auto truncate font-mono text-[10.5px] tabular-nums">{range}</span>
        <button type="button" aria-label={t('workbench.close')} onClick={onClose} className="text-ink-3 hover:bg-panel-2 rounded p-1"><X size={13} /></button>
      </div>
      <div className="flex h-[440px] min-h-0 flex-col">{library}</div>
    </div>,
    window.document.body,
  );
}
