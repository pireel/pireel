'use client';

import { useEffect, useRef, useState } from 'react';
import { Plus, Pencil, Highlighter, Trash2, MoreHorizontal, Type, Image as ImageIcon, AudioLines, Shapes, MessageSquare } from 'lucide-react';
import type { WordDecorationPatch } from '@pireel/studio-engine/word-decorations';
import { t } from './i18n';

export type SrcRange = [number, number];
export type ScriptCut = { src: string | null; range: SrcRange };
export type TimelineScriptCut = {
  trackId: string;
  clipId: string;
  assetId: string;
  range: SrcRange;
};

export type ScriptMaskTarget = { src: string | null; si: number; wi: number };

export type TranscriptAddKind = 'text' | 'media' | 'sfx' | 'mg';

const ADD_KINDS: readonly TranscriptAddKind[] = ['text', 'media', 'sfx', 'mg'];

function ColorOnClose({ onCommit, ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'onChange'> & { onCommit: (color: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const commitRef = useRef(onCommit);
  commitRef.current = onCommit;
  useEffect(() => {
    const input = ref.current;
    if (!input) return;
    const changed = () => commitRef.current(input.value);
    input.addEventListener('change', changed);
    return () => input.removeEventListener('change', changed);
  }, []);
  return <input ref={ref} type="color" {...props} />;
}

export function TranscriptSelectionBar({ text, kind = 'text', canEdit, onEdit, onRequestEdit, onDecorate, styleHighlight, onAsk, onAdd, addKinds, onDelete, deleteLabel, onRestore, onMaskAudio, onMaskText, onUnmask }: {
  text: string;
  kind?: 'text' | 'pause';
  canEdit: boolean;
  onEdit?: (text: string) => void;
  onRequestEdit?: () => void;
  onDecorate?: (patch: WordDecorationPatch) => void;
  styleHighlight?: string;
  onAsk?: () => void;
  onAdd?: (kind: TranscriptAddKind) => void;
  addKinds?: readonly TranscriptAddKind[];
  onDelete?: () => void;
  deleteLabel?: string;
  onRestore?: () => void;
  onMaskAudio?: () => void;
  onMaskText?: () => void;
  onUnmask?: () => void;
}) {
  const [menu, setMenu] = useState<'add' | 'highlight' | 'more' | null>(null);
  const can = (item: TranscriptAddKind) => !addKinds || addKinds.includes(item);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(text);
  const action = 'text-ink-2 hover:bg-panel-2 hover:text-ink inline-flex h-8 items-center gap-1.5 rounded-md px-2 text-[11.5px] whitespace-nowrap';
  const choice = 'text-ink-2 hover:bg-panel-2 hover:text-ink block w-full rounded px-2 py-1.5 text-left text-[11.5px]';
  const finish = () => { if (draft.trim()) onEdit?.(draft.trim()); setEditing(false); };
  return (
    <div className="relative">
      {editing ? (
        <div className="flex items-center gap-1 p-0.5">
          <input autoFocus value={draft} onChange={(event) => setDraft(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') finish(); if (event.key === 'Escape') setEditing(false); }} className="border-line bg-panel-2 text-ink w-44 rounded border px-2 py-1 text-[12px] outline-none" aria-label={t('captions.editSelection')} />
          <button type="button" disabled={!draft.trim()} onClick={finish} className={action}>{t('panels.ok')}</button>
        </div>
      ) : (
        <div className="flex max-w-full flex-wrap items-center gap-0.5">
          {onAsk && kind === 'text' && <button type="button" className={action} onClick={() => { setMenu(null); onAsk(); }}><MessageSquare size={13} />{t('captions.askInChat')}</button>}
          {onAdd && (addKinds ?? ADD_KINDS).some(can) && <button type="button" className={action} onClick={() => setMenu(menu === 'add' ? null : 'add')}><Plus size={14} />{t('captions.addToSelection')}</button>}
          {kind === 'text' && <>
            <button type="button" className={action} disabled={!canEdit} title={!canEdit ? t('captions.editOneSentence') : undefined} onClick={() => { setMenu(null); if (onRequestEdit) onRequestEdit(); else { setDraft(text); setEditing(true); } }}><Pencil size={13} />{t('captions.editSelection')}</button>
            {onDecorate && <button type="button" className={action} onClick={() => setMenu(menu === 'highlight' ? null : 'highlight')}><Highlighter size={14} />{t('captions.highlightSelection')}</button>}
          </>}
          {onDelete && <button type="button" className={action} title={deleteLabel ?? t('tools.delete_block.label')} aria-label={deleteLabel ?? t('tools.delete_block.label')} onClick={onDelete}><Trash2 size={14} /></button>}
          {(onRestore || onMaskAudio || onMaskText || onUnmask) && <button type="button" className={action} aria-label={t('captions.moreSelectionActions')} onClick={() => setMenu(menu === 'more' ? null : 'more')}><MoreHorizontal size={14} /></button>}
        </div>
      )}
      {menu && !editing && <div className="border-popup-line bg-panel absolute left-0 top-full z-[60] mt-1 w-48 rounded-lg border p-1 shadow-xl">
        {menu === 'add' && <>
          {onAdd && can('text') && kind === 'text' && <button type="button" className={`${choice} flex items-center gap-2`} onClick={() => { setMenu(null); onAdd('text'); }}><Type size={13} />{t('captions.addText')}</button>}
          {onAdd && can('media') && <button type="button" className={`${choice} flex items-center gap-2`} onClick={() => { setMenu(null); onAdd('media'); }}><ImageIcon size={13} />{t('captions.addMedia')}</button>}
          {onAdd && can('sfx') && <button type="button" className={`${choice} flex items-center gap-2`} onClick={() => { setMenu(null); onAdd('sfx'); }}><AudioLines size={13} />{t('captions.addSfx')}</button>}
          {onAdd && can('mg') && <button type="button" className={`${choice} flex items-center gap-2`} onClick={() => { setMenu(null); onAdd('mg'); }}><Shapes size={13} />{t('captions.addMG')}</button>}
        </>}
        {menu === 'highlight' && <>
          <div className="text-ink-3 px-2 py-1 text-[10.5px]">{t('captions.highlightColor')}</div>
          <div className="flex items-center gap-2 px-2 pb-1.5">
            <button type="button" title={t('captions.followStyleHighlight')} aria-label={t('captions.followStyleHighlight')} onClick={() => onDecorate?.({ highlight: 'color', color: null })}
              className="border-accent h-5 w-5 rounded-full border-2 text-[9px] font-bold leading-4 text-[#111]" style={{ backgroundColor: styleHighlight ?? '#FFE34F' }}>A</button>
            <span className="bg-line h-4 w-px" />
            {['#FFE34F', '#C6FF48', '#FF82A9', '#72D7FF'].map((color) => (
              <button key={color} type="button" aria-label={`${t('captions.highlightColor')} ${color}`} onClick={() => onDecorate?.({ highlight: 'color', color })} className="border-line h-5 w-5 rounded-full border" style={{ backgroundColor: color }} />
            ))}
            <label className="text-ink-3 relative h-5 w-5 cursor-pointer overflow-hidden rounded-full border border-dashed border-current text-center text-[12px] leading-[18px]" title={t('captions.customHighlightColor')}>
              +<ColorOnClose aria-label={t('captions.customHighlightColor')} onCommit={(color) => onDecorate?.({ highlight: 'color', color })} className="absolute inset-0 h-full w-full cursor-pointer opacity-0" />
            </label>
          </div>
          <button type="button" className={choice} onClick={() => onDecorate?.({ highlight: 'underline' })}>{t('captions.highlightUnderline')}</button>
          <button type="button" className={choice} onClick={() => onDecorate?.({ highlight: null, color: null })}>{t('captions.clearHighlight')}</button>
        </>}
        {menu === 'more' && <>
          {onRestore && <button type="button" className={choice} onClick={onRestore}>{t('captions.restoreSelection')}</button>}
          {onMaskAudio && <button type="button" className={choice} onClick={onMaskAudio}>{t('captions.maskSelectionAudio')}</button>}
          {onMaskText && <button type="button" className={choice} onClick={onMaskText}>{t('captions.maskSelectionText')}</button>}
          {onUnmask && <button type="button" className={choice} onClick={onUnmask}>{t('panels.unmaskSelected')}</button>}
        </>}
      </div>}
    </div>
  );
}

export type TimelineMaskTarget = { assetId: string; si: number; wi: number };
