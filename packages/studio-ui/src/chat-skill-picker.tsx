'use client';

import { useMemo, useRef, useState, type RefObject } from 'react';
import { CalendarDays, Check, CircleUserRound, Info, Loader2, Trash2 } from 'lucide-react';
import { TriggerPopover, type TriggerPopoverHandle } from '@pireel/ui/trigger-popover';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@pireel/ui/dialog';
import { toast } from '@pireel/ui/toast';
import { confirm } from '@pireel/ui/confirm';
import {
  STUDIO_AUTO_SKILL_ID,
  type StudioScenarioSkillId,
} from '@pireel/studio-engine/scenario-skills';
import type { StudioScenarioSkillOption, StudioSkillMarketMetadata } from '@pireel/studio-ui/shell-context';
import { ScenarioSkillIcon } from '@pireel/studio-ui/scenario-skill-icon';
import { t } from '@pireel/studio-ui/i18n';
import { SkillGallery } from '@pireel/studio-ui/chat-skill-gallery';

interface SkillOption {
  id: string;
  label: string;
  summary: string;
  icon?: string;
  custom?: boolean;
  market?: StudioSkillMarketMetadata;
  action?: 'market' | 'create';
}

const OPEN_SKILL_MARKET_ID = '__open_skill_market__';
const CREATE_SKILL_ID = '__create_skill__';

function SkillGlyph({ id, compact = false }: { id: StudioScenarioSkillId; compact?: boolean }) {
  const size = compact ? 16 : 22;
  const accent = 'var(--color-accent)';
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.65,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };

  switch (id) {
    case STUDIO_AUTO_SKILL_ID:
      return (
        <svg {...common}>
          <path d="m4.25 18.2 10.9-10.9 2.55 2.55L6.8 20.75z" />
          <path d="m13.75 8.7 2.55 2.55" />
          <path d="m17.1 3 .55 1.45L19.1 5l-1.45.55L17.1 7l-.55-1.45L15.1 5l1.45-.55z" stroke={accent} />
          <path d="m20.15 12.5.35.9.9.35-.9.35-.35.9-.35-.9-.9-.35.9-.35z" stroke={accent} />
          <path d="m9.1 3.75.4 1.05 1.05.4-1.05.4-.4 1.05-.4-1.05-1.05-.4 1.05-.4z" />
        </svg>
      );
    default:
      return (
        <svg {...common}>
          <path d="M12 3.5v17M3.5 12h17M6 6l12 12M18 6 6 18" />
        </svg>
      );
  }
}

function SkillMark({ option, compact = false }: { option: SkillOption; compact?: boolean }) {
  if (option.action === 'market') return <ScenarioSkillIcon icon="market" size={compact ? 14 : 18} />;
  if (option.action === 'create') return <ScenarioSkillIcon icon="create" size={compact ? 14 : 18} />;
  if (option.icon || option.market) {
    return <ScenarioSkillIcon icon={option.icon ?? 'skill-director'} size={compact ? 16 : 22} />;
  }
  return <SkillGlyph id={option.id as StudioScenarioSkillId} compact={compact} />;
}

function detailSourceLabel(source: StudioSkillMarketMetadata['source']): string {
  if (source === 'official') return t('chatGen.skill.detail.source.official');
  if (source === 'market') return t('chatGen.skill.detail.source.market');
  return t('chatGen.skill.detail.source.owned');
}

function visibilityLabel(visibility: StudioSkillMarketMetadata['visibility']): string {
  return t(`chatGen.skill.detail.visibility.${visibility}`);
}

function formatDetailDate(value: number): string {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));
}

function SkillMarketDetailDialog({
  option,
  onClose,
}: {
  option: SkillOption | null;
  onClose: () => void;
}) {
  const market = option?.market;
  return (
    <Dialog open={!!option && !!market} onOpenChange={(open) => { if (!open) onClose(); }}>
      {option && market && (
        <DialogContent className="bg-panel border-popup-line w-[min(520px,calc(100vw-2rem))] gap-0 overflow-hidden p-0">
          <DialogHeader className="border-line border-b px-5 pb-4 pt-5 pr-12">
            <div className="flex items-start gap-3.5">
              <span className="border-line bg-bg text-ink grid size-11 shrink-0 place-items-center rounded-xl border shadow-sm">
                <SkillMark option={option} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <DialogTitle className="text-ink text-[16px] leading-tight">{option.label}</DialogTitle>
                  <span className="border-line bg-panel-2 text-ink-3 rounded-full border px-2 py-0.5 text-[10px] font-medium">
                    {detailSourceLabel(market.source)}
                  </span>
                </div>
                <DialogDescription className="text-ink-3 mt-1.5 text-[12.5px] leading-relaxed">
                  {option.summary}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="px-5 py-4">
            <dl className="border-line grid grid-cols-2 overflow-hidden rounded-lg border">
              <div className="border-line border-b border-r px-3.5 py-3">
                <dt className="text-ink-4 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.08em]">
                  <CircleUserRound size={12} /> {t('chatGen.skill.detail.publisher')}
                </dt>
                <dd className="text-ink mt-1 truncate text-[12.5px] font-medium">
                  {market.publisherName || (market.source === 'owned' ? t('chatGen.skill.detail.you') : '—')}
                </dd>
              </div>
              <div className="border-line border-b px-3.5 py-3">
                <dt className="text-ink-4 text-[10px] font-medium uppercase tracking-[0.08em]">
                  {t('chatGen.skill.detail.visibility')}
                </dt>
                <dd className="text-ink mt-1 text-[12.5px] font-medium">{visibilityLabel(market.visibility)}</dd>
              </div>
              <div className="col-span-2 px-3.5 py-3">
                <dt className="text-ink-4 flex items-center gap-1.5 text-[10px] font-medium uppercase tracking-[0.08em]">
                  <CalendarDays size={12} />
                  {market.publishedAt ? t('chatGen.skill.detail.publishedAt') : t('chatGen.skill.detail.updatedAt')}
                </dt>
                <dd className="text-ink mt-1 text-[12.5px] font-medium">
                  {market.publishedAt
                    ? formatDetailDate(market.publishedAt)
                    : market.updatedAt
                      ? formatDetailDate(market.updatedAt)
                      : '—'}
                </dd>
              </div>
            </dl>

            <section className="mt-5">
              <h3 className="text-ink-4 text-[10px] font-medium uppercase tracking-[0.08em]">
                {t('chatGen.skill.detail.description')}
              </h3>
              <p className="text-ink-2 mt-2 text-[13px] leading-6">{market.description}</p>
            </section>

            <p className="text-ink-4 mt-3 truncate font-mono text-[10px]">{market.listingId}</p>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}

export function ChatSkillPicker({
  editorRef,
  skillId,
  skills,
  disabled,
  onChange,
  onOpenSkillMarket,
  onCreateSkill,
  onDeleteCustom,
  onTriggerPick,
}: {
  editorRef: RefObject<HTMLElement | null>;
  skillId: StudioScenarioSkillId;
  skills: readonly StudioScenarioSkillOption[];
  disabled?: boolean;
  onChange: (id: StudioScenarioSkillId) => void;
  onOpenSkillMarket?: () => void;
  onCreateSkill?: () => void;
  onDeleteCustom?: (id: string) => Promise<void>;
  onTriggerPick?: () => void;
}) {
  const popoverRef = useRef<TriggerPopoverHandle>(null);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const deleteCustom = async (id: string, title: string) => {
    if (deletingId || !onDeleteCustom || !(await confirm({ title: t('chatGen.skill.deleteConfirm', { title }), tone: 'danger' }))) return;
    setDeletingId(id);
    void onDeleteCustom(id)
      .then(() => {
        if (id === skillId) onChange(STUDIO_AUTO_SKILL_ID);
        toast.success(t('chatGen.skill.deleted'));
      })
      .catch(() => toast.error(t('chatGen.skill.deleteFailed')))
      .finally(() => setDeletingId(null));
  };
  const [detail, setDetail] = useState<SkillOption | null>(null);
  const selectableOptions = useMemo<SkillOption[]>(
    () => [
      {
        id: STUDIO_AUTO_SKILL_ID,
        label: t('chatGen.skill.auto.title'),
        summary: t('chatGen.skill.auto.summary'),
      },
      ...skills.map((skill) => ({
        id: skill.id,
        label: skill.title,
        summary: skill.summary,
        icon: skill.icon,
        custom: skill.custom,
        market: skill.market,
      })),
    ],
    [skills],
  );
  const options = useMemo<SkillOption[]>(() => [
    ...selectableOptions,
    ...(onCreateSkill ? [{
      id: CREATE_SKILL_ID,
      label: t('chatGen.skill.create.title'),
      summary: t('chatGen.skill.create.summary'),
      action: 'create' as const,
    }] : []),
    ...(onOpenSkillMarket ? [{
      id: OPEN_SKILL_MARKET_ID,
      label: t('chatGen.skill.market.title'),
      summary: t('chatGen.skill.market.summary'),
      action: 'market' as const,
    }] : []),
  ], [selectableOptions, onCreateSkill, onOpenSkillMarket]);
  const selected = selectableOptions.find((item) => item.id === skillId) ?? selectableOptions[0]!;

  if (selectableOptions.length === 1 && !onOpenSkillMarket && !onCreateSkill) return null;

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setGalleryOpen(true)}
        title={t('chatGen.skillCurrent', { title: selected.label })}
        aria-label={t('chatGen.skillCurrent', { title: selected.label })}
        className={`inline-flex h-7 max-w-[124px] items-center gap-1.5 rounded-md px-2 text-[11px] font-medium transition-colors disabled:pointer-events-none disabled:opacity-30 ${
          skillId === STUDIO_AUTO_SKILL_ID
            ? 'text-ink-3 hover:bg-line hover:text-ink'
            : 'bg-accent/12 text-ink hover:bg-accent/20'
        }`}
      >
        <SkillMark option={selected} compact />
        <span className="truncate">{selected.label}</span>
      </button>

      <TriggerPopover<SkillOption>
        ref={popoverRef}
        trigger="/"
        editorRef={editorRef}
        enabled={!disabled}
        items={options}
        itemSearchText={(item) => `${item.label} ${item.summary}`}
        itemKey={(item) => item.id}
        title={t('chatGen.pickSkillN', { n: selectableOptions.length })}
        initialActiveKey={skillId}
        className="w-[330px]"
        onPick={(item, context) => {
          if (context.source === 'trigger') onTriggerPick?.();
          if (item.action === 'market') {
            onOpenSkillMarket?.();
            return;
          }
          if (item.action === 'create') {
            onCreateSkill?.();
            return;
          }
          onChange(item.id as StudioScenarioSkillId);
        }}
        renderItem={(item, { active, pick, setActive }) => {
          if (item.action) {
            const firstAction = item.action === 'create' || !onCreateSkill;
            return (
              <button
                type="button"
                data-active={active || undefined}
                onMouseEnter={setActive}
                onMouseDown={(event) => event.preventDefault()}
                onClick={pick}
                className={`border-line flex w-full items-start gap-2.5 px-2.5 py-2.5 text-left disabled:opacity-50 ${
                  firstAction ? 'mt-1 border-t pt-3' : ''
                } ${active ? 'bg-panel-2/35' : ''}`}
              >
                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${
                  item.action === 'create' ? 'bg-panel-2 text-ink-2' : 'text-ink-3'
                }`}>
                  <SkillMark option={item} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="text-ink truncate text-[12.5px] font-medium">{item.label}</span>
                  <span className="text-ink-4 mt-0.5 block text-[11px] leading-snug">{item.summary}</span>
                </span>
              </button>
            );
          }
          const selectedItem = item.id === skillId;
          return (
            <div
              data-active={active || undefined}
              onMouseEnter={setActive}
              className={`group flex w-full items-center rounded-md pr-1.5 transition-colors ${active ? 'bg-panel-2/35' : ''}`}
            >
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={pick}
                className="flex min-w-0 flex-1 items-start gap-2.5 px-2.5 py-2 text-left"
              >
                <span className={`grid h-8 w-8 shrink-0 place-items-center ${selectedItem ? 'text-ink' : 'text-ink-3'}`}>
                  <SkillMark option={item} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5">
                    <span className="text-ink truncate text-[12.5px] font-medium">{item.label}</span>
                    {selectedItem && <Check size={12} className="text-accent-ink shrink-0" strokeWidth={2.5} />}
                  </span>
                  <span className="text-ink-4 mt-0.5 line-clamp-2 text-[11px] leading-snug">{item.summary}</span>
                </span>
              </button>
              <span className={`flex shrink-0 items-center gap-0.5 transition-opacity ${active ? 'opacity-100' : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100'}`}>
                {item.market && (
                  <button
                    type="button"
                    aria-label={t('chatGen.skill.detail.open', { title: item.label })}
                    title={t('chatGen.skill.detail.openShort')}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => {
                      event.stopPropagation();
                      popoverRef.current?.close();
                      setDetail(item);
                    }}
                    className="text-ink-4 hover:bg-line hover:text-ink grid size-7 place-items-center rounded-md transition-colors"
                  >
                    <Info size={13.5} />
                  </button>
                )}
                {item.custom && onDeleteCustom && (
                  <button
                    type="button"
                    aria-label={t('chatGen.skill.delete')}
                    title={t('chatGen.skill.delete')}
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={(event) => {
                      event.stopPropagation();
                      void deleteCustom(item.id, item.label);
                    }}
                    className="text-ink-4 hover:bg-line hover:text-ink grid size-7 place-items-center rounded-md transition-colors"
                  >
                    {deletingId === item.id ? <Loader2 size={13} className="animate-spin" /> : <Trash2 size={13} />}
                  </button>
                )}
              </span>
            </div>
          );
        }}
      />
      <SkillMarketDetailDialog option={detail} onClose={() => setDetail(null)} />
      <SkillGallery
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        skills={skills}
        skillId={skillId}
        onPick={onChange}
        deletingId={deletingId}
        {...(onDeleteCustom ? { onDeleteCustom: (id: string) => void deleteCustom(id, skills.find((skill) => skill.id === id)?.title ?? id) } : {})}
        actions={[
          ...(onCreateSkill ? [{ id: 'create', label: t('chatGen.skill.create.title'), icon: 'create' as const, run: onCreateSkill }] : []),
          ...(onOpenSkillMarket ? [{ id: 'market', label: t('chatGen.skill.market.title'), icon: 'market' as const, run: onOpenSkillMarket }] : []),
        ]}
      />
    </>
  );
}
