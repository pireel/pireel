"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Play } from "lucide-react";
import { Input } from "@pireel/ui/input";
import { SkillIcon } from "@pireel/studio-ui/skill-icon";
import type { ChatSkillOption } from "@pireel/studio-ui/chat-agents";
import { SKILL_GROUPS, skillGroups, type SkillGroup } from "@pireel/studio-ui/chat-skills";
import { t } from "@pireel/studio-ui/i18n";

function SkillRow({ option }: { option: ChatSkillOption }) {
  return (
    <>
      {option.image ? (
        <img data-skill-art="" src={option.image} alt="" loading="lazy" draggable={false} className="h-11 w-11 shrink-0 rounded-md object-cover" />
      ) : (
        <span data-skill-art="" className="bg-panel-2 text-ink-3 flex h-11 w-11 shrink-0 items-center justify-center rounded-md">
          <SkillIcon className="h-4 w-4" strokeWidth={2} />
        </span>
      )}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="text-ink truncate text-[13px] leading-snug">{option.title}</span>
        {option.line ? <span className="text-ink-3 line-clamp-2 text-[11.5px] leading-snug">{option.line}</span> : null}
      </span>
    </>
  );
}

const SKILL_GROUP_HEADINGS: Record<SkillGroup, string> = { method: "chatGen.methodSkills", ability: "chatGen.abilitySkills", theme: "chatGen.themeSkills", mine: "chatGen.mySkills" };

export function keepRowInView(list: HTMLElement, row: HTMLElement) {
  const before = (row.closest("[data-skill-row]") ?? row).previousElementSibling;
  const heading = before instanceof HTMLElement && before.hasAttribute("data-skill-heading") ? before : null;
  const box = list.getBoundingClientRect();
  const top = (heading ?? row).getBoundingClientRect().top;
  const bottom = row.getBoundingClientRect().bottom;
  if (top < box.top) list.scrollTop = list.scrollTop - (box.top - top);
  else if (bottom > box.bottom) list.scrollTop = list.scrollTop + (bottom - box.bottom);
}

function groupAtTop(list: HTMLElement, keys: readonly SkillGroup[]): SkillGroup | undefined {
  const at = list.scrollTop;
  if (at > 0 && at + list.clientHeight >= list.scrollHeight - 1) return keys.at(-1);
  let found = keys[0];
  for (const key of keys) {
    const group = list.querySelector<HTMLElement>(`[data-skill-group="${key}"]`);
    if (group && group.offsetTop <= at + 1) found = key;
  }
  return found;
}

export function SkillPanel({ anchor, panelRef, options, active, onActive, onPick, onPreview, search, groupJump }: {
  anchor: "button" | "editor" | "below";
  panelRef: React.RefObject<HTMLDivElement | null>;
  options: readonly ChatSkillOption[] | null;
  active: number;
  onActive: (index: number) => void;
  onPick: (option: ChatSkillOption) => void;
  onPreview?: (option: ChatSkillOption) => void;
  search?: { value: string; onChange: (value: string) => void; onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => void };
  groupJump?: { key: SkillGroup; n: number } | null;
}) {
  const id = useId();
  const listRef = useRef<HTMLDivElement>(null);
  const jumpedRef = useRef<{ key: SkillGroup; top: number } | null>(null);
  const [current, setCurrent] = useState<SkillGroup | null>(null);
  const groups = options ? skillGroups(options) : null;
  const shown = groups ? SKILL_GROUPS.filter((key) => groups[key].length > 0) : [];
  const grouped = !!groups && shown.length > 1;
  const starts = Object.fromEntries(shown.map((key, at) => [key, shown.slice(0, at).reduce((sum, before) => sum + groups![before].length, 0)])) as Partial<Record<SkillGroup, number>>;
  const currentTab = current && shown.includes(current) ? current : shown[0];
  const jump = (key: SkillGroup) => {
    const list = listRef.current;
    const group = list?.querySelector<HTMLElement>(`[data-skill-group="${key}"]`);
    if (!list || !group) return;
    list.scrollTop = key === shown[0] ? 0 : group.offsetTop;
    jumpedRef.current = { key, top: list.scrollTop };
    setCurrent(key);
    onActive(starts[key] ?? 0);
  };
  const handledJump = useRef(groupJump?.n);
  useEffect(() => {
    if (!groupJump || groupJump.n === handledJump.current) return;
    handledJump.current = groupJump.n;
    jump(groupJump.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [groupJump?.n]);
  const onScroll = () => {
    const list = listRef.current;
    if (!list || !grouped) return;
    const jumped = jumpedRef.current;
    if (jumped && Math.abs(list.scrollTop - jumped.top) < 1) return;
    jumpedRef.current = null;
    setCurrent(groupAtTop(list, shown) ?? null);
  };
  const row = (option: ChatSkillOption, index: number) => (
    <div key={option.name} role="presentation" data-skill-row="" className="group relative" onMouseEnter={() => onActive(index)}>
      <button
        type="button"
        role="option"
        id={`${id}-${index}`}
        aria-selected={index === active}
        data-skill-option={option.name}
        data-active={index === active || undefined}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => onPick(option)}
        className={`flex w-full items-center gap-2.5 rounded-sm px-2 py-1.5 text-left ${index === active ? "bg-panel-2" : ""}`}
      >
        <SkillRow option={option} />
      </button>
      {option.preview && onPreview ? (
        <span className="pointer-events-none absolute left-2 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center">
          <button
            type="button"
            tabIndex={-1}
            data-skill-preview={option.name}
            aria-label={t("chatGen.previewTheme")}
            title={t("chatGen.previewTheme")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={(e) => {
              e.stopPropagation();
              onPreview(option);
            }}
            className={`pointer-events-auto flex h-7 w-7 items-center justify-center rounded-full bg-black/55 text-white transition-opacity hover:bg-black/70 ${index === active ? "opacity-100" : "opacity-0 group-hover:opacity-100"}`}
          >
            <Play className="ml-px h-3 w-3 fill-current" strokeWidth={0} />
          </button>
        </span>
      ) : null}
    </div>
  );
  const group = (key: SkillGroup, heading: string, rows: readonly ChatSkillOption[], from: number) => (
    <div key={key} role="group" aria-labelledby={`${id}-${key}`} data-skill-group={key}>
      <div id={`${id}-${key}`} data-skill-heading="" className="text-ink-4 px-2 pb-0.5 pt-1.5 text-[11px]">{heading}</div>
      {rows.map((option, index) => row(option, from + index))}
    </div>
  );
  return (
    <div
      ref={panelRef}
      data-skill-list=""
      data-skill-anchor={anchor}
      className={`border-popup-line bg-panel overflow-hidden rounded-md border shadow-md ${anchor === "button" ? "w-80 max-w-[calc(100vw-1.5rem)]" : anchor === "below" ? "absolute left-0 right-0 top-full z-[100] mt-1.5" : "absolute bottom-full left-0 right-0 z-[100] mb-1.5"}`}
    >
      {search ? (
        <div className="border-line border-b px-2 pb-2 pt-1.5">
          <Input
            autoFocus
            data-skill-search=""
            role="combobox"
            aria-expanded
            aria-controls={`${id}-list`}
            aria-activedescendant={options?.length ? `${id}-${active}` : undefined}
            aria-label={t("chatGen.findSkill")}
            placeholder={t("chatGen.findSkill")}
            value={search.value}
            onChange={(e) => search.onChange(e.target.value)}
            onKeyDown={search.onKeyDown}
            className="h-7 rounded-none border-0 bg-transparent px-1 text-[12.5px] shadow-none focus-visible:ring-0 md:text-[12.5px] dark:bg-transparent"
          />
          <p className="text-ink-4 px-1 text-[11px] leading-snug">{t("chatGen.skillPickHint")}</p>
        </div>
      ) : null}
      {grouped && options?.length ? (
        <div data-skill-tabs="" className="flex gap-1 overflow-x-auto px-2 pb-1 pt-1.5 [scrollbar-width:none]">
          {shown.map((key) => (
            <button
              key={key}
              type="button"
              data-skill-tab={key}
              aria-current={key === currentTab ? "true" : undefined}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => jump(key)}
              className={`shrink-0 whitespace-nowrap rounded-sm px-2 py-1 text-[11.5px] leading-none transition-colors ${key === currentTab ? "bg-panel-2 text-ink" : "text-ink-3 hover:text-ink"}`}
            >
              {t(SKILL_GROUP_HEADINGS[key])}
            </button>
          ))}
        </div>
      ) : null}
      {options ? (
        <div ref={listRef} id={`${id}-list`} role="listbox" aria-label={t("chatGen.skills")} data-skill-scroll="" onScroll={onScroll} className="relative max-h-[min(26rem,50vh)] overflow-y-auto p-1">
          {!options.length ? (
            <div role="option" aria-selected={false} aria-disabled="true" className="text-ink-3 px-2 py-1.5 text-[12.5px]">{t("chatGen.noMatchingSkill")}</div>
          ) : grouped ? shown.map((key) => group(key, t(SKILL_GROUP_HEADINGS[key]), groups![key], starts[key] ?? 0)) : options.map(row)}
        </div>
      ) : null}
    </div>
  );
}
