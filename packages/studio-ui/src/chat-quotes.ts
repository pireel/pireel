import { useSyncExternalStore } from 'react';

export interface ChatQuote { id: string; source: string; text: string }

export const MAX_CHAT_QUOTE_CHARS = 4000;

const NONE: readonly ChatQuote[] = [];
const quotes = new Map<string, readonly ChatQuote[]>();
const listeners = new Set<() => void>();
let made = 0;

const change = (projectId: string, next: readonly ChatQuote[]) => {
  if (next.length) quotes.set(projectId, next);
  else quotes.delete(projectId);
  for (const listener of [...listeners]) listener();
};

export const chatQuotes = (projectId: string): readonly ChatQuote[] => quotes.get(projectId) ?? NONE;

export function addChatQuote(projectId: string, quote: { source: string; text: string }): boolean {
  const text = quote.text.trim().slice(0, MAX_CHAT_QUOTE_CHARS).trimEnd();
  const source = quote.source.trim();
  if (!text || !source) return false;
  const current = chatQuotes(projectId);
  if (current.some((item) => item.source === source && item.text === text)) return false;
  change(projectId, [...current, { id: `quote-${++made}`, source, text }]);
  return true;
}

export function removeChatQuote(projectId: string, id: string): void {
  const current = chatQuotes(projectId);
  if (current.some((item) => item.id === id)) change(projectId, current.filter((item) => item.id !== id));
}

export function clearChatQuotes(projectId: string): void {
  if (quotes.has(projectId)) change(projectId, NONE);
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export function useChatQuotes(projectId: string | undefined): readonly ChatQuote[] {
  return useSyncExternalStore(subscribe, () => (projectId ? chatQuotes(projectId) : NONE), () => NONE);
}

const quoted = (text: string) => text.split('\n').map((line) => (line ? `> ${line}` : '>')).join('\n');

export function withChatQuotes(text: string, list: readonly Pick<ChatQuote, 'source' | 'text'>[]): string {
  if (!list.length) return text;
  return [...list.map((quote) => `${quote.source}:\n${quoted(quote.text)}`), ...(text.trim() ? [text] : [])].join('\n\n');
}

const SOURCE = /^([^\n>].*\.[A-Za-z0-9]+):$/;
const QUOTED = /^>(?: (.*))?$/;

export function splitChatQuotes(message: string): { quotes: { source: string; text: string }[]; text: string } {
  const lines = message.split('\n');
  const found: { source: string; text: string }[] = [];
  let at = 0;
  for (;;) {
    const source = SOURCE.exec(lines[at] ?? '')?.[1];
    if (!source || !QUOTED.test(lines[at + 1] ?? '')) break;
    at += 1;
    const body: string[] = [];
    for (let line = QUOTED.exec(lines[at] ?? ''); line; line = QUOTED.exec(lines[at] ?? '')) {
      body.push(line[1] ?? '');
      at += 1;
    }
    found.push({ source, text: body.join('\n') });
    if (at >= lines.length) return { quotes: found, text: '' };
    if (lines[at] !== '') break;
    at += 1;
    if (!SOURCE.test(lines[at] ?? '') || !QUOTED.test(lines[at + 1] ?? '')) return { quotes: found, text: lines.slice(at).join('\n') };
  }
  return { quotes: [], text: message };
}
