'use client';

import { useState } from 'react';
import { Check, Loader2, Trash2 } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@pireel/ui/dialog';
import { STUDIO_AUTO_SKILL_ID, type StudioScenarioSkillId } from '@pireel/studio-engine/scenario-skills';
import type { StudioScenarioSkillOption } from '@pireel/studio-ui/shell-context';
import { ScenarioSkillIcon } from '@pireel/studio-ui/scenario-skill-icon';
import { t } from '@pireel/studio-ui/i18n';

export function SkillGallery({
  open,
  onOpenChange,
  skills,
  skillId,
  onPick,
  onDeleteCustom,
  deletingId,
  actions,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  skills: readonly StudioScenarioSkillOption[];
  skillId: StudioScenarioSkillId;
  onPick: (id: StudioScenarioSkillId) => void;
  onDeleteCustom?: (id: string) => void;
  deletingId?: string | null;
  actions?: readonly { id: string; label: string; icon: 'create' | 'market'; run: () => void }[];
}) {
  const groups = groupsOf(skills);
  const pick = (id: StudioScenarioSkillId) => {
    onPick(id);
    onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-panel border-popup-line flex max-h-[min(760px,calc(100vh-4rem))] w-[min(920px,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] sm:max-w-[920px] flex-col gap-0 overflow-hidden p-0">
        <DialogHeader className="border-line flex-row items-center justify-between border-b px-5 py-4 pr-12">
          <DialogTitle className="text-ink text-[15px]">{t('chatGen.skill.gallery.title')}</DialogTitle>
          <button
            type="button"
            onClick={() => pick(STUDIO_AUTO_SKILL_ID)}
            className={`inline-flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-colors ${
              skillId === STUDIO_AUTO_SKILL_ID ? 'bg-panel-2 text-ink' : 'text-ink-3 hover:bg-panel-2 hover:text-ink'
            }`}
          >
            {skillId === STUDIO_AUTO_SKILL_ID && <Check size={12} strokeWidth={2.5} />}
            {t('chatGen.skill.auto.title')}
          </button>
        </DialogHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-5">
          {groups.map((group) => (
            <section key={group.id} className="pt-4">
              <h3 className="text-ink-3 mb-2.5 text-[12px] font-medium">{group.label}</h3>
              <ul className={group.samples ? 'grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4' : 'grid grid-cols-1 gap-1.5 sm:grid-cols-2'}>
                {group.skills.map((skill) => (
                  <li key={skill.id}>
                    {skill.sample
                      ? <SampleCard skill={skill} selected={skill.id === skillId} onPick={() => pick(skill.id as StudioScenarioSkillId)} />
                      : <NamedRow skill={skill} selected={skill.id === skillId} onPick={() => pick(skill.id as StudioScenarioSkillId)}
                          {...(skill.custom && onDeleteCustom ? { onDelete: () => onDeleteCustom(skill.id), deleting: deletingId === skill.id } : {})} />}
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        {actions?.length ? (
          <div className="border-line flex flex-wrap gap-1.5 border-t px-5 py-3">
            {actions.map((action) => (
              <button
                key={action.id}
                type="button"
                onClick={() => {
                  onOpenChange(false);
                  action.run();
                }}
                className="text-ink-2 hover:bg-panel-2 hover:text-ink inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium"
              >
                <ScenarioSkillIcon icon={action.icon} size={14} />
                {action.label}
              </button>
            ))}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

interface Group {
  id: string;
  label: string;
  samples: boolean;
  skills: StudioScenarioSkillOption[];
}

function groupsOf(skills: readonly StudioScenarioSkillOption[]): Group[] {
  const groups = new Map<string, Group>();
  const mine: StudioScenarioSkillOption[] = [];
  for (const skill of skills) {
    if (!skill.group) {
      mine.push(skill);
      continue;
    }
    const group = groups.get(skill.group.id) ?? { id: skill.group.id, label: skill.group.label, samples: false, skills: [] };
    group.skills.push(skill);
    group.samples ||= !!skill.sample;
    groups.set(skill.group.id, group);
  }
  return [...groups.values(), ...(mine.length ? [{ id: '__mine__', label: t('chatGen.skill.gallery.mine'), samples: false, skills: mine }] : [])];
}

function SampleCard({ skill, selected, onPick }: { skill: StudioScenarioSkillOption; selected: boolean; onPick: () => void }) {
  const [playing, setPlaying] = useState(false);
  const sample = skill.sample!;
  return (
    <button
      type="button"
      onClick={onPick}
      onMouseEnter={() => setPlaying(true)}
      onMouseLeave={() => setPlaying(false)}
      onFocus={() => setPlaying(true)}
      onBlur={() => setPlaying(false)}
      aria-pressed={selected}
      className={`group flex w-full flex-col overflow-hidden rounded-lg border text-left transition-colors ${
        selected ? 'border-ink' : 'border-line hover:border-line-2'
      }`}
    >
      <span className="bg-panel-2 relative block aspect-[3/4] w-full overflow-hidden">
        <img src={sample.still} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover" />
        {sample.clip && playing && (
          <video src={sample.clip} poster={sample.still} muted loop autoPlay playsInline className="absolute inset-0 h-full w-full object-cover" />
        )}
        {selected && (
          <span className="bg-ink text-canvas absolute right-2 top-2 grid size-5 place-items-center rounded-full">
            <Check size={12} strokeWidth={2.5} />
          </span>
        )}
      </span>
      <span className="flex flex-col gap-0.5 px-2.5 py-2">
        <span className="text-ink truncate text-[12.5px] font-medium">{skill.title}</span>
        <span className="text-ink-4 line-clamp-2 text-[11px] leading-snug">{skill.summary}</span>
      </span>
    </button>
  );
}

function NamedRow({ skill, selected, onPick, onDelete, deleting }: { skill: StudioScenarioSkillOption; selected: boolean; onPick: () => void; onDelete?: () => void; deleting?: boolean }) {
  return (
    <div className={`group flex items-center rounded-lg border pr-1.5 ${selected ? 'border-ink' : 'border-line hover:border-line-2'}`}>
      <button type="button" onClick={onPick} aria-pressed={selected} className="flex min-w-0 flex-1 items-start gap-2.5 px-3 py-2.5 text-left">
        <ScenarioSkillIcon icon={skill.icon ?? 'skill-director'} size={20} />
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-1.5">
            <span className="text-ink truncate text-[12.5px] font-medium">{skill.title}</span>
            {selected && <Check size={12} className="text-accent-ink shrink-0" strokeWidth={2.5} />}
          </span>
          <span className="text-ink-4 mt-0.5 line-clamp-2 text-[11px] leading-snug">{skill.summary}</span>
        </span>
      </button>
      {onDelete && (
        <button
          type="button"
          aria-label={t('chatGen.skill.delete')}
          title={t('chatGen.skill.delete')}
          onClick={onDelete}
          className="text-ink-4 hover:bg-line hover:text-ink grid size-7 place-items-center rounded-md opacity-0 transition-opacity group-hover:opacity-100 focus:opacity-100"
        >
          {deleting ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
        </button>
      )}
    </div>
  );
}
