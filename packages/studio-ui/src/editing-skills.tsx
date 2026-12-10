'use client';


import type { ComponentType } from 'react';
import { AudioLines, Captions, Film, ImageIcon, Scissors, Shapes, Volume2 } from 'lucide-react';
import { EDITING_SKILLS, OPT_IN_EDITING_SKILL_IDS, visualsOn, withVisuals, type EditingSkillId } from '@pireel/studio-engine/editing-skills';
import { Switch } from '@pireel/ui/switch';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@pireel/ui/tooltip';
import { t } from '@pireel/studio-ui/i18n';

const LOOK: Record<EditingSkillId, { icon: ComponentType<{ size?: number; className?: string }>; tile: string }> = {
  cover: { icon: ImageIcon, tile: '#3f5054' },
  graphics: { icon: Shapes, tile: 'linear-gradient(135deg,#7dd3fc,#6366f1)' },
  captions: { icon: Captions, tile: 'linear-gradient(135deg,#60a5fa,#0ea5e9)' },
  'rough-cut': { icon: Scissors, tile: 'linear-gradient(135deg,#fdba74,#f97316)' },
  'voice-cleanup': { icon: AudioLines, tile: 'linear-gradient(135deg,#475569,#1e293b)' },
  'b-roll': { icon: Film, tile: 'linear-gradient(135deg,#5eead4,#0d9488)' },
  sound: { icon: Volume2, tile: 'linear-gradient(135deg,#f9a8d4,#db2777)' },
};

export function EditingSkillTile({ id, size = 28, ring, z }: { id: EditingSkillId; size?: number; ring?: boolean; z?: number }) {
  const { icon: Icon, tile } = LOOK[id];
  return (
    <span
      className={`relative flex shrink-0 items-center justify-center rounded-[28%] text-white ${ring ? 'ring-2 ring-[var(--color-canvas)]' : ''}`}
      style={{ width: size, height: size, background: tile, ...(z !== undefined ? { zIndex: z } : {}) }}
    >
      <Icon size={Math.round(size * 0.52)} />
    </span>
  );
}

export const editingSkillName = (id: EditingSkillId) => t(`editingSkills.${id.replace(/-/g, '_')}.name`);
const name = editingSkillName;

export const visualsName = () => t('editingSkills.visuals.name');

export function EditingSkillSwitches({ value, onChange, disabled }: { value: readonly string[]; onChange: (ids: string[]) => void; disabled?: boolean }) {
  const [visuals, ...otherVisuals] = OPT_IN_EDITING_SKILL_IDS;
  const rows = EDITING_SKILLS.map((skill) => skill.id).filter((id) => !otherVisuals.includes(id)).map((id) => (id === visuals
    ? { id, label: visualsName(), on: visualsOn(value), set: (on: boolean) => onChange(withVisuals(value, on)) }
    : { id, label: name(id), on: value.includes(id), set: (on: boolean) => onChange(EDITING_SKILLS.map((skill) => skill.id).filter((skill) => (skill === id ? on : value.includes(skill)))) }));
  return (
    <section aria-label={t('editingSkills.title')} className="w-full max-w-[360px] px-2">
      <h3 className="text-ink-3 mb-1.5 px-1 text-[11px] font-medium">{t('editingSkills.title')}</h3>
      <ul className="flex flex-col">
        {rows.map(({ id, label, on, set }) => (
          <li key={id}>
            <label className="hover:bg-panel-2/60 flex cursor-pointer items-center gap-3 rounded-lg px-2 py-1.5">
              <EditingSkillTile id={id} size={26} />
              <span className="text-ink-2 min-w-0 flex-1 truncate text-[12.5px]">{label}</span>
              <Switch checked={on} disabled={disabled} aria-label={label} onCheckedChange={set} />
            </label>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function EditingStart({ value, onChange, busy, blocked, onStart }: {
  value: readonly string[];
  onChange: (ids: string[]) => void;
  busy: boolean;
  blocked: string;
  onStart?: () => void;
}) {
  return <>
    <EditingSkillSwitches value={value} onChange={onChange} disabled={busy} />
    {onStart && (
      <TooltipProvider delayDuration={200}>
        <Tooltip open={blocked ? undefined : false}>
          <TooltipTrigger asChild>
            <span tabIndex={blocked ? 0 : -1} className="block w-full max-w-[344px]">
              <button type="button" disabled={busy || !!blocked} onClick={onStart}
                className="bg-ink text-canvas w-full rounded-lg px-4 py-2 text-[12.5px] font-medium disabled:pointer-events-none disabled:opacity-40">
                {t('chatGen.startEdit')}
              </button>
            </span>
          </TooltipTrigger>
          <TooltipContent>{blocked}</TooltipContent>
        </Tooltip>
      </TooltipProvider>
    )}
  </>;
}
