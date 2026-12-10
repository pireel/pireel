'use client';


import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useUiI18n } from './i18n';

export interface TriggerPopoverHandle {
  open: (anchorEl?: HTMLElement | null) => void;
  close: () => void;
}

export interface TriggerPopoverPickContext {
  source: 'trigger' | 'manual';
}

export interface TriggerPopoverProps<T> {
  trigger?: string;
  editorRef: React.RefObject<HTMLElement | null>;
  enabled?: boolean;

  items: T[];
  itemSearchText: (item: T) => string;
  itemKey: (item: T) => string;

  title: string;

  tabs?: { key: string; label: string }[];
  tabMode?: 'filter' | 'jump';
  itemTab?: (item: T) => string;
  matchTab?: (item: T, tabKey: string) => boolean;

  emptyOriginal?: React.ReactNode;
  emptyMatched?: (query: string) => React.ReactNode;

  renderItem: (
    item: T,
    ctx: {
      active: boolean;
      pick: () => void;
      setActive: () => void;
      index: number;
      prev: T | undefined;
    },
  ) => React.ReactNode;

  onPick: (item: T, context: TriggerPopoverPickContext) => void;

  initialActiveKey?: string | null;

  onClose?: () => void;

  className?: string;
  listClassName?: string;
}

interface Anchor {
  left: number;
  top: number;
  bottom: number;
}

function keepTriggerRowInView(list: HTMLElement, row: HTMLElement) {
  const wrap = row.closest<HTMLElement>('[data-trigger-row]') ?? row;
  const before = wrap.previousElementSibling;
  const heading = before instanceof HTMLElement && before.hasAttribute('data-trigger-heading') ? before : null;
  const box = list.getBoundingClientRect();
  const top = (heading ?? wrap).getBoundingClientRect().top;
  const bottom = wrap.getBoundingClientRect().bottom;
  if (top < box.top) list.scrollTop -= box.top - top;
  else if (bottom > box.bottom) list.scrollTop += bottom - box.bottom;
}

function triggerGroupAtTop(list: HTMLElement, keys: readonly string[]): string | undefined {
  const at = list.scrollTop;
  if (at > 0 && at + list.clientHeight >= list.scrollHeight - 1) return keys.at(-1);
  let found = keys[0];
  for (const key of keys) {
    const group = list.querySelector<HTMLElement>(`[data-trigger-group="${key}"]`);
    if (group && group.offsetTop <= at + 1) found = key;
  }
  return found;
}

function TriggerPopoverImpl<T>(
  props: TriggerPopoverProps<T>,
  ref: React.Ref<TriggerPopoverHandle>,
) {
  const messages = useUiI18n();
  const {
    trigger,
    editorRef,
    enabled = true,
    items,
    itemSearchText,
    itemKey,
    title,
    tabs,
    tabMode = 'filter',
    itemTab,
    matchTab,
    emptyOriginal,
    emptyMatched,
    renderItem,
    onPick,
    initialActiveKey,
    onClose,
    className,
    listClassName,
  } = props;

  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [activeTab, setActiveTab] = useState<string>(tabs?.[0]?.key ?? '');
  const [manualMode, setManualMode] = useState(false);
  const kbNavRef = useRef(false);
  const isComposingRef = useRef(false);
  const popoverRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const jumpedRef = useRef<{ key: string; top: number } | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const anchorElRef = useRef<HTMLElement | null>(null);
  const openRef = useRef(false);
  useEffect(() => {
    openRef.current = anchor != null;
  }, [anchor]);

  const matchesTab = useCallback(
    (item: T, tabKey: string) => {
      if (matchTab) return matchTab(item, tabKey);
      if (itemTab) return itemTab(item) === tabKey;
      return true;
    },
    [matchTab, itemTab],
  );

  const queryFiltered = useMemo(() => {
    if (!query) return items;
    const q = query.toLowerCase();
    return items.filter((it) => itemSearchText(it).toLowerCase().includes(q));
  }, [items, query, itemSearchText]);

  const isJumpMode = tabMode === 'jump' && !!tabs && tabs.length >= 2 && Boolean(itemTab || matchTab);

  const groupedSections = useMemo(() => {
    if (!isJumpMode || !tabs) return null;
    const sections: { key: string; label: string; items: T[]; start: number }[] = [];
    let start = 0;
    for (const tb of tabs) {
      const bucket = queryFiltered.filter((it) => matchesTab(it, tb.key));
      if (!bucket.length) continue;
      sections.push({ key: tb.key, label: tb.label, items: bucket, start });
      start += bucket.length;
    }
    return sections;
  }, [isJumpMode, tabs, queryFiltered, matchesTab]);

  const effectiveTab = useMemo(() => {
    if (groupedSections) {
      if (!groupedSections.length) return '';
      return groupedSections.some((section) => section.key === activeTab) ? activeTab : groupedSections[0]!.key;
    }
    if (!tabs?.length) return '';
    return tabs.some((tb) => tb.key === activeTab) ? activeTab : tabs[0]!.key;
  }, [groupedSections, tabs, activeTab]);

  const filtered = useMemo(() => {
    if (groupedSections) return groupedSections.flatMap((section) => section.items);
    if (!tabs || tabs.length < 2 || (!itemTab && !matchTab)) return queryFiltered;
    return queryFiltered.filter((it) => matchesTab(it, effectiveTab));
  }, [groupedSections, queryFiltered, tabs, itemTab, matchTab, matchesTab, effectiveTab]);

  const filterTabKey = isJumpMode ? '' : effectiveTab;
  useEffect(() => {
    setActiveIdx(0);
  }, [filtered.length, query, filterTabKey]);

  const sectionOfIndex = useCallback(
    (index: number): string | null => {
      if (!groupedSections) return null;
      for (const section of groupedSections) {
        if (index >= section.start && index < section.start + section.items.length) return section.key;
      }
      return null;
    },
    [groupedSections],
  );

  const jumpToTab = useCallback(
    (key: string) => {
      if (!groupedSections) {
        setActiveTab(key);
        return;
      }
      const section = groupedSections.find((item) => item.key === key);
      if (!section) return;
      setActiveTab(key);
      setActiveIdx(section.start);
      const list = listRef.current;
      const group = list?.querySelector<HTMLElement>(`[data-trigger-group="${key}"]`);
      if (list && group) {
        list.scrollTop = key === groupedSections[0]?.key ? 0 : group.offsetTop;
        jumpedRef.current = { key, top: list.scrollTop };
      }
    },
    [groupedSections],
  );

  const close = useCallback(
    (opts?: { silent?: boolean }) => {
      setAnchor(null);
      setQuery('');
      setManualMode(false);
      setActiveIdx(0);
      setActiveTab(tabs?.[0]?.key ?? '');
      jumpedRef.current = null;
      anchorElRef.current = null;
      if (!opts?.silent) onClose?.();
    },
    [tabs, onClose],
  );

  const applyInitialActive = useCallback(() => {
    const idx = initialActiveKey ? items.findIndex((it) => itemKey(it) === initialActiveKey) : -1;
    setActiveIdx(idx >= 0 ? idx : 0);
  }, [initialActiveKey, items, itemKey]);

  const openedRef = useRef(false);
  useLayoutEffect(() => {
    if (!anchor) {
      openedRef.current = false;
      return;
    }
    if (openedRef.current) return;
    openedRef.current = true;
    const list = popoverRef.current?.querySelector('[data-trigger-list]') as HTMLElement | null;
    const active = list?.querySelector('[data-active]') as HTMLElement | null;
    if (!list || !active) return;
    const lr = list.getBoundingClientRect();
    const ar = active.getBoundingClientRect();
    list.scrollTop += ar.top - lr.top - (lr.height - ar.height) / 2;
  }, [anchor]);

  const readQuery = useCallback((): string | null => {
    if (typeof window === 'undefined' || !trigger) return null;
    const el = editorRef.current;
    if (!el) return null;
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0) return null;
    const range = sel.getRangeAt(0);
    if (!range.collapsed) return null;
    const node = range.startContainer;
    if (node.nodeType !== Node.TEXT_NODE) return null;
    const text = node.textContent ?? '';
    const upToCursor = text.slice(0, range.startOffset);
    const triggerIdx = upToCursor.lastIndexOf(trigger);
    if (triggerIdx < 0) return null;
    const q = upToCursor.slice(triggerIdx + 1);
    if (/\s/.test(q)) return null;
    return q;
  }, [editorRef, trigger]);

  const readCaretAnchor = useCallback((): Anchor | null => {
    if (typeof window === 'undefined') return null;
    const sel = window.getSelection();
    if (sel && sel.rangeCount > 0) {
      const r = sel.getRangeAt(0).cloneRange();
      r.collapse(true);
      const rects = r.getClientRects();
      if (rects.length > 0) {
        const rect = rects[0];
        return { left: rect.left, top: rect.top, bottom: rect.bottom };
      }
    }
    const el = editorRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    return { left: rect.left, top: rect.top, bottom: rect.bottom };
  }, [editorRef]);

  useEffect(() => {
    if (!enabled || !trigger) return;
    const el = editorRef.current;
    if (!el) return;

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== trigger) return;
      setTimeout(() => {
        const a = readCaretAnchor();
        if (a) {
          setAnchor(a);
          setQuery('');
          applyInitialActive();
          setActiveTab(tabs?.[0]?.key ?? '');
        }
      }, 0);
    };

    const handleInputCheck = () => {
      const opened = popoverRef.current !== null;
      if (!opened && !anchor) return;
      if (manualMode) return;
      const q = readQuery();
      if (q === null) {
        close();
      } else {
        setQuery(q);
      }
    };

    const onInput = () => {
      if (isComposingRef.current) return;
      handleInputCheck();
    };

    const onCompositionStart = () => {
      isComposingRef.current = true;
    };

    const onCompositionEnd = () => {
      isComposingRef.current = false;
      handleInputCheck();
    };

    el.addEventListener('keydown', onKeyDown);
    el.addEventListener('input', onInput);
    el.addEventListener('compositionstart', onCompositionStart);
    el.addEventListener('compositionend', onCompositionEnd);
    return () => {
      el.removeEventListener('keydown', onKeyDown);
      el.removeEventListener('input', onInput);
      el.removeEventListener('compositionstart', onCompositionStart);
      el.removeEventListener('compositionend', onCompositionEnd);
    };
  }, [enabled, editorRef, trigger, readCaretAnchor, readQuery, close, anchor, manualMode, tabs, applyInitialActive]);

  useImperativeHandle(
    ref,
    () => ({
      close,
      open: (anchorEl?: HTMLElement | null) => {
        if (openRef.current) {
          close();
          return;
        }
        const target = anchorEl ?? editorRef.current;
        if (!target) return;
        anchorElRef.current = anchorEl ?? null;
        const rect = target.getBoundingClientRect();
        setAnchor({ left: rect.left, top: rect.top, bottom: rect.bottom });
        setQuery('');
        setManualMode(true);
        applyInitialActive();
        setTimeout(() => searchInputRef.current?.focus(), 0);
      },
    }),
    [editorRef, close, applyInitialActive],
  );

  useEffect(() => {
    if (!anchor) return;
    const handle = (e: KeyboardEvent) => {
      let consumed = true;
      if (e.key === 'Escape') {
        close();
      } else if (groupedSections && groupedSections.length >= 2 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const i = groupedSections.findIndex((section) => section.key === effectiveTab);
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        const next = groupedSections[(i + dir + groupedSections.length) % groupedSections.length];
        if (next) jumpToTab(next.key);
      } else if (!isJumpMode && tabs && tabs.length >= 2 && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
        const i = tabs.findIndex((tb) => tb.key === effectiveTab);
        const dir = e.key === 'ArrowRight' ? 1 : -1;
        const next = tabs[(i + dir + tabs.length) % tabs.length];
        if (next) setActiveTab(next.key);
      } else if (e.key === 'ArrowDown' && filtered.length > 0) {
        kbNavRef.current = true;
        const nextIdx = Math.min(activeIdx + 1, filtered.length - 1);
        setActiveIdx(nextIdx);
        const groupKey = sectionOfIndex(nextIdx);
        if (groupKey) setActiveTab(groupKey);
      } else if (e.key === 'ArrowUp' && filtered.length > 0) {
        kbNavRef.current = true;
        const nextIdx = Math.max(activeIdx - 1, 0);
        setActiveIdx(nextIdx);
        const groupKey = sectionOfIndex(nextIdx);
        if (groupKey) setActiveTab(groupKey);
      } else if (e.key === 'Enter' && filtered.length > 0) {
        const item = filtered[activeIdx];
        if (item) {
          onPick(item, { source: manualMode ? 'manual' : 'trigger' });
          close();
        }
      } else {
        consumed = false;
      }
      if (consumed) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    document.addEventListener('keydown', handle, true);
    return () => document.removeEventListener('keydown', handle, true);
  }, [anchor, filtered, activeIdx, onPick, close, tabs, effectiveTab, manualMode, groupedSections, isJumpMode, jumpToTab, sectionOfIndex]);

  useEffect(() => {
    if (!anchor) return;
    const handle = (e: MouseEvent) => {
      if (popoverRef.current?.contains(e.target as Node)) return;
      if (anchorElRef.current?.contains(e.target as Node)) return;
      close({ silent: true });
    };
    document.addEventListener('mousedown', handle);
    return () => document.removeEventListener('mousedown', handle);
  }, [anchor, close]);

  useEffect(() => {
    if (!kbNavRef.current) return;
    kbNavRef.current = false;
    const list = listRef.current;
    if (!list) return;
    const active = list.querySelector<HTMLElement>('[data-active]');
    if (!active) return;
    if (groupedSections) {
      keepTriggerRowInView(list, active);
      const key = sectionOfIndex(activeIdx);
      if (key) jumpedRef.current = { key, top: list.scrollTop };
    } else {
      active.scrollIntoView({ block: 'nearest' });
    }
  }, [activeIdx, groupedSections, sectionOfIndex]);

  useLayoutEffect(() => {
    if (!anchor) return;
    const el = popoverRef.current;
    if (!el || typeof window === 'undefined') return;
    const margin = 8;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    el.style.transform = 'none';
    const rect = el.getBoundingClientRect();
    const w = rect.width;
    const h = rect.height;
    let left = anchor.left;
    if (left + w > vw - margin) left = vw - margin - w;
    if (left < margin) left = margin;
    let top = anchor.top - 8 - h;
    if (top < margin) {
      const below = anchor.bottom + 8;
      top = below + h <= vh - margin ? below : Math.max(margin, vh - margin - h);
    }
    el.style.left = `${left}px`;
    el.style.top = `${top}px`;
  });

  if (!anchor) return null;

  const isOriginalEmpty = items.length === 0;
  const isMatchedEmpty = !isOriginalEmpty && filtered.length === 0;
  const showTabs = groupedSections ? groupedSections.length >= 2 : Boolean(tabs && tabs.length >= 2);
  const tabButtons = groupedSections
    ? groupedSections.map((section) => ({ key: section.key, label: section.label, count: section.items.length }))
    : (tabs ?? []).map((tb) => ({
        key: tb.key,
        label: tb.label,
        count: itemTab || matchTab ? queryFiltered.filter((it) => matchesTab(it, tb.key)).length : 0,
      }));
  const onListScroll = () => {
    const list = listRef.current;
    if (!list || !groupedSections || groupedSections.length < 2) return;
    const jumped = jumpedRef.current;
    if (jumped && Math.abs(list.scrollTop - jumped.top) < 1) return;
    jumpedRef.current = null;
    const next = triggerGroupAtTop(list, groupedSections.map((section) => section.key));
    if (next) setActiveTab(next);
  };

  return (
    <div
      ref={popoverRef}
      style={{
        position: 'fixed',
        left: anchor.left,
        top: anchor.top,
        zIndex: 90,
        maxHeight: 'calc(100vh - 16px)',
        maxWidth: 'calc(100vw - 16px)',
      }}
      className={`rounded-md border border-popup-line bg-panel shadow-md flex flex-col ${className ?? ''}`}
    >
      <div className="flex items-center justify-between px-2 py-1 text-[11px] text-ink-3 shrink-0">
        <span>{title}</span>
        <span className="text-ink-4">{showTabs ? '←→ ↑↓ ↵' : '↑↓ ↵ esc'}</span>
      </div>
      {showTabs && (
        <div
          role="tablist"
          data-trigger-tabs=""
          className="border-line flex flex-nowrap items-center gap-1 overflow-x-auto border-b px-2 py-1.5 shrink-0 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {tabButtons.map((tb) => {
            const isActive = tb.key === effectiveTab;
            return (
              <button
                key={tb.key}
                type="button"
                role="tab"
                data-trigger-tab={tb.key}
                aria-selected={isActive}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => jumpToTab(tb.key)}
                className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2 py-1 text-[11.5px] transition-colors ${
                  isActive
                    ? 'bg-panel-2 text-ink font-semibold'
                    : 'text-ink-3 font-medium hover:bg-panel-2/60 hover:text-ink'
                }`}
              >
                <span>{tb.label}</span>
                <span className={`font-mono text-[10px] tabular-nums ${isActive ? 'text-ink-3' : 'text-ink-4'}`}>
                  {tb.count}
                </span>
              </button>
            );
          })}
        </div>
      )}
      {manualMode && (
        <div className="px-2 pb-1 pt-1.5 shrink-0">
          <input
            ref={searchInputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={messages.searchPlaceholder}
            className="w-full rounded-md border border-line bg-panel-2 px-2 py-1 text-[12px] outline-none focus:border-ink"
          />
        </div>
      )}
      <div
        ref={listRef}
        data-trigger-list=""
        onScroll={onListScroll}
        className={`relative overflow-y-auto p-2 ${listClassName ?? 'max-h-[60vh]'}`}
      >
        {isOriginalEmpty ? (
          emptyOriginal ?? (
            <div className="px-2 py-3 text-[12px] text-ink-3 text-center">{messages.emptyOptions}</div>
          )
        ) : isMatchedEmpty ? (
          emptyMatched?.(query) ?? (
            <div className="px-2 py-3 text-[12px] text-ink-3 text-center">
              {messages.noMatches(query)}
            </div>
          )
        ) : groupedSections ? (
          groupedSections.map((section, sectionIdx) => (
            <div key={section.key} data-trigger-group={section.key}>
              {groupedSections.length > 1 && (
                <div
                  data-trigger-heading=""
                  className={`text-ink-4 px-2 pb-1 text-[11px] font-medium ${sectionIdx === 0 ? 'pt-0.5' : 'pt-2'}`}
                >
                  {section.label}
                </div>
              )}
              {section.items.map((item, localIdx) => {
                const i = section.start + localIdx;
                return (
                  <div key={itemKey(item)} data-trigger-row="">
                    {renderItem(item, {
                      active: i === activeIdx,
                      pick: () => {
                        onPick(item, { source: manualMode ? 'manual' : 'trigger' });
                        close();
                      },
                      setActive: () => {
                        setActiveIdx(i);
                        setActiveTab(section.key);
                      },
                      index: i,
                      prev: i > 0 ? filtered[i - 1] : undefined,
                    })}
                  </div>
                );
              })}
            </div>
          ))
        ) : (
          filtered.map((item, i) => (
            <div key={itemKey(item)} data-trigger-row="">
              {renderItem(item, {
                active: i === activeIdx,
                pick: () => {
                  onPick(item, { source: manualMode ? 'manual' : 'trigger' });
                  close();
                },
                setActive: () => setActiveIdx(i),
                index: i,
                prev: i > 0 ? filtered[i - 1] : undefined,
              })}
            </div>
          ))
        )}
      </div>
    </div>
  );
}

export const TriggerPopover = forwardRef(TriggerPopoverImpl) as <T>(
  props: TriggerPopoverProps<T> & { ref?: React.Ref<TriggerPopoverHandle> },
) => React.ReactElement | null;
