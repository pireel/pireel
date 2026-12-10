import type { ChatSkillOption } from '@pireel/studio-ui/chat-agents';

const NONE: readonly string[] = [];

export function slashQuery(before: string): string | null {
  const match = /(?:^|[\s\uFFFC])\/([^\s\uFFFC]*)$/.exec(before);
  return match ? match[1]! : null;
}

export function matchingSkills(options: readonly ChatSkillOption[], query: string, taken: readonly string[] = NONE): ChatSkillOption[] {
  const q = query.trim().toLowerCase();
  const free = options.filter((option) => !taken.includes(option.name));
  if (!q) return free;
  const rank = (option: ChatSkillOption) => {
    const names = [option.title.toLowerCase(), option.name.toLowerCase()];
    if (names.some((name) => name.startsWith(q))) return 0;
    if (names.some((name) => name.includes(q))) return 1;
    return option.line.toLowerCase().includes(q) ? 2 : 3;
  };
  return free.map((option, index) => ({ option, index, rank: rank(option) })).filter((entry) => entry.rank < 3).sort((a, b) => a.rank - b.rank || a.index - b.index).map((entry) => entry.option);
}

export const SKILL_GROUPS = ['method', 'ability', 'theme', 'mine'] as const;

export type SkillGroup = (typeof SKILL_GROUPS)[number];

export const skillGroupOf = (option: ChatSkillOption): SkillGroup => (option.kind === 'method' ? 'method' : option.kind === 'theme' ? 'theme' : option.kind === 'ability' || option.pireel ? 'ability' : 'mine');

export function skillGroups(options: readonly ChatSkillOption[]): Record<SkillGroup, ChatSkillOption[]> {
  const groups: Record<SkillGroup, ChatSkillOption[]> = { method: [], ability: [], theme: [], mine: [] };
  for (const option of options) groups[skillGroupOf(option)].push(option);
  return groups;
}

export const shownSkillOrder = (options: readonly ChatSkillOption[]): ChatSkillOption[] => {
  const groups = skillGroups(options);
  return SKILL_GROUPS.flatMap((key) => groups[key]);
};

export function neighbourGroup(options: readonly ChatSkillOption[], active: number, step: 1 | -1): SkillGroup | null {
  const groups = skillGroups(options);
  const shown = SKILL_GROUPS.filter((key) => groups[key].length > 0);
  const option = options[Math.min(Math.max(active, 0), options.length - 1)];
  if (shown.length < 2 || !option) return null;
  const at = shown.indexOf(skillGroupOf(option));
  return shown[(at + step + shown.length) % shown.length]!;
}

export type SkillListAction = { kind: 'move'; active: number } | { kind: 'group'; step: 1 | -1 } | { kind: 'pick'; index: number } | { kind: 'close' };

export function skillListKey(key: string, active: number, count: number): SkillListAction | null {
  if (key === 'Escape') return { kind: 'close' };
  if (!count) return null;
  if (key === 'ArrowDown') return { kind: 'move', active: (active + 1) % count };
  if (key === 'ArrowUp') return { kind: 'move', active: (active - 1 + count) % count };
  if (key === 'ArrowRight') return { kind: 'group', step: 1 };
  if (key === 'ArrowLeft') return { kind: 'group', step: -1 };
  if (key === 'Enter' || key === 'Tab') return { kind: 'pick', index: Math.min(Math.max(active, 0), count - 1) };
  return null;
}

const OPEN = '\uFFF9';
const SPLIT = '\uFFFA';
const CLOSE = '\uFFFB';
const MARKS = /[\uFFF9-\uFFFB]/g;
export const SKILL_TOKEN = /\uFFF9([^\uFFF9-\uFFFB]+)\uFFFA([^\uFFF9-\uFFFB]*)\uFFFB/g;

export const skillToken = (name: string, title: string): string => `${OPEN}${name.replace(MARKS, '')}${SPLIT}${title.replace(MARKS, '')}${CLOSE}`;

export type SkillTextPart = { text: string } | { skill: string; title: string };

export function skillTextParts(text: string): SkillTextPart[] {
  const parts: SkillTextPart[] = [];
  let last = 0;
  for (const match of text.matchAll(SKILL_TOKEN)) {
    if (match.index > last) parts.push({ text: text.slice(last, match.index) });
    parts.push({ skill: match[1]!, title: match[2] || match[1]! });
    last = match.index + match[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  return parts;
}

export const skillTokenNames = (text: string): string[] => [...new Set([...text.matchAll(SKILL_TOKEN)].map((match) => match[1]!))];

export const skillTokensAsText = (text: string): string => text.replace(SKILL_TOKEN, (_, name: string, title: string) => title || name);
