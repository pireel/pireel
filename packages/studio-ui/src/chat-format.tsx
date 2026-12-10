'use client';


import { BrandMark } from '@pireel/ui/brand-mark';
import { t } from '@pireel/studio-ui/i18n';
import type { StudioElementRef } from '@pireel/studio-ui/studio-chat';
import { SKILL_ICON_PATHS } from '@pireel/studio-ui/skill-icon';

let _mid = 0;
export const mid = (p = 'm') => `${p}${++_mid}_${Math.random().toString(36).slice(2, 7)}`;

const ELEMENT_ICON: Record<string, string> = {
  caption: '✨',
  title: '🔠',
  stat: '🔢',
  list: '☰',
  transition: '⤬',
  custom: '✦',
  shot: '🎬',
  document: '📄',
  table: '📊',
};
export const elementIcon = (el: { kind: string; isShot: boolean }) =>
  el.isShot ? '🎬' : (ELEMENT_ICON[el.kind] ?? '✦');

export function PiAvatar({ thinking = false, size = 22 }: { thinking?: boolean; size?: number }) {
  const glyph = Math.round(size * 0.72);
  return (
    <span
      className="bg-ink/8 text-ink ring-ink/10 relative flex shrink-0 items-center justify-center rounded-full ring-1 ring-inset"
      style={{ width: size, height: size }}
      aria-hidden
    >
      <BrandMark
        size={glyph}
        variant="adaptive"
        className={thinking ? 'animate-pulse' : undefined}
      />
    </span>
  );
}

export const CHAT_PILL_CLASS =
  'sc-pill group/chat-pill relative mx-0.5 inline-flex h-6 max-w-[160px] cursor-default select-none items-center gap-1 rounded border border-accent/30 bg-accent/10 px-1.5 align-middle text-[12px] font-medium leading-none text-accent-ink';

export const CHAT_ACTION_PILL_CLASS =
  'sc-pill group/chat-pill relative mx-0.5 inline-flex h-6 max-w-[160px] cursor-default select-none items-center gap-1 rounded border border-accent/20 bg-accent/5 px-1.5 align-middle text-[12px] font-medium leading-none text-ink-2';

export const CHAT_PILL_ICON_CLASS =
  'bg-accent/10 inline-flex h-4 w-5 shrink-0 items-center justify-center overflow-hidden rounded-sm text-[11px] leading-none';

export const CHAT_PILL_LABEL_CLASS = 'min-w-0 truncate text-[11px] leading-none';

export function appendChatPillRemoveIcon(
  pill: HTMLElement,
  label: string,
  onRemove: () => void,
) {
  const remove = document.createElement('button');
  remove.type = 'button';
  remove.contentEditable = 'false';
  remove.className =
    'border-line bg-panel text-ink-3 absolute -right-1 -top-1 z-10 inline-flex size-4 scale-90 cursor-pointer items-center justify-center rounded-sm border opacity-0 shadow-sm transition-[background-color,color,opacity,transform] hover:bg-ink hover:text-bg focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ink group-hover/chat-pill:pointer-events-auto group-hover/chat-pill:scale-100 group-hover/chat-pill:opacity-100 group-focus-within/chat-pill:pointer-events-auto group-focus-within/chat-pill:scale-100 group-focus-within/chat-pill:opacity-100';
  remove.setAttribute('aria-label', label);

  const icon = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  icon.setAttribute('viewBox', '0 0 16 16');
  icon.setAttribute('width', '12');
  icon.setAttribute('height', '12');
  icon.setAttribute('fill', 'none');
  icon.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', 'M4.5 4.5l7 7m0-7-7 7');
  path.setAttribute('stroke', 'currentColor');
  path.setAttribute('stroke-width', '1.5');
  path.setAttribute('stroke-linecap', 'round');
  icon.appendChild(path);
  remove.appendChild(icon);

  remove.addEventListener('mousedown', (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  remove.addEventListener('click', (event) => {
    event.preventDefault();
    event.stopPropagation();
    onRemove();
  });
  pill.appendChild(remove);
}

export function makeElementPill(
  el: StudioElementRef,
  opts: { auto?: boolean; onRemove?: () => void } = {},
): HTMLSpanElement {
  const span = document.createElement('span');
  span.contentEditable = 'false';
  span.dataset.refId = el.id;
  if (opts.auto) span.dataset.auto = '1';
  span.className = CHAT_PILL_CLASS;
  span.title = `@${el.label}`;
  const text = document.createElement('span');
  text.className = CHAT_PILL_LABEL_CLASS;
  text.textContent = `@${el.label}`;
  span.appendChild(text);
  if (opts.onRemove) appendChatPillRemoveIcon(span, t('chatGen.removeElementTag'), opts.onRemove);
  return span;
}

export function makeSkillPill(name: string, title: string, onRemove: () => void): HTMLSpanElement {
  const span = document.createElement('span');
  span.contentEditable = 'false';
  span.dataset.chatSkill = name;
  span.className = CHAT_PILL_CLASS;
  span.title = title;
  const icon = document.createElement('span');
  icon.className = CHAT_PILL_ICON_CLASS;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '11');
  svg.setAttribute('height', '11');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  for (const d of SKILL_ICON_PATHS) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  }
  icon.appendChild(svg);
  span.appendChild(icon);
  const text = document.createElement('span');
  text.className = CHAT_PILL_LABEL_CLASS;
  text.textContent = title;
  span.appendChild(text);
  appendChatPillRemoveIcon(span, t('chatGen.removeSkill'), onRemove);
  return span;
}

const REF_TOKEN_RE = /@([a-zA-Z0-9._-]+)/g;
export function renderTextWithElementPills(text: string, elements: StudioElementRef[]): React.ReactNode {
  if (!text) return null;
  const map = new Map(elements.map((e) => [e.id, e]));
  const out: React.ReactNode[] = [];
  let lastIdx = 0;
  let m: RegExpExecArray | null;
  REF_TOKEN_RE.lastIndex = 0;
  while ((m = REF_TOKEN_RE.exec(text)) !== null) {
    if (m.index > lastIdx) out.push(text.slice(lastIdx, m.index));
    const el = map.get(m[1]!);
    if (el) {
      out.push(
        <span key={`${m.index}-${m[1]}`} className={CHAT_PILL_CLASS} title={`@${el.label}`}>
          <span className={CHAT_PILL_LABEL_CLASS}>@{el.label}</span>
        </span>,
      );
    } else {
      out.push(m[0]);
    }
    lastIdx = REF_TOKEN_RE.lastIndex;
  }
  if (lastIdx < text.length) out.push(text.slice(lastIdx));
  return <>{out}</>;
}
