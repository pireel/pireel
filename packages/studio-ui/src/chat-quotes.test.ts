import { afterEach, describe, expect, it } from 'vitest';
import { addChatQuote, chatQuotes, clearChatQuotes, MAX_CHAT_QUOTE_CHARS, removeChatQuote, splitChatQuotes, withChatQuotes } from '@pireel/studio-ui/chat-quotes';

afterEach(() => {
  clearChatQuotes('p1');
  clearChatQuotes('p2');
});

describe('quotes waiting to be sent', () => {
  it('keeps them per project, trimmed, once each', () => {
    expect(addChatQuote('p1', { source: 'docs/Launch.md', text: '  First line\n' })).toBe(true);
    expect(addChatQuote('p1', { source: 'docs/Launch.md', text: 'First line' })).toBe(false);
    expect(addChatQuote('p1', { source: 'docs/Other.md', text: 'First line' })).toBe(true);
    expect(addChatQuote('p1', { source: 'docs/Launch.md', text: '   ' })).toBe(false);
    expect(chatQuotes('p1').map(({ source, text }) => ({ source, text }))).toEqual([
      { source: 'docs/Launch.md', text: 'First line' },
      { source: 'docs/Other.md', text: 'First line' },
    ]);
    expect(chatQuotes('p2')).toEqual([]);
  });

  it('keeps every quote added, and cuts an overly long one', () => {
    for (let index = 1; index <= 7; index += 1) addChatQuote('p1', { source: 'docs/a.md', text: `Quote ${index}` });
    expect(chatQuotes('p1').map((quote) => quote.text)).toEqual(['Quote 1', 'Quote 2', 'Quote 3', 'Quote 4', 'Quote 5', 'Quote 6', 'Quote 7']);
    clearChatQuotes('p1');
    addChatQuote('p1', { source: 'docs/a.md', text: 'x'.repeat(MAX_CHAT_QUOTE_CHARS + 50) });
    expect(chatQuotes('p1')[0]!.text).toHaveLength(MAX_CHAT_QUOTE_CHARS);
  });

  it('removes one, or all', () => {
    addChatQuote('p1', { source: 'docs/a.md', text: 'One' });
    addChatQuote('p1', { source: 'docs/a.md', text: 'Two' });
    removeChatQuote('p1', chatQuotes('p1')[0]!.id);
    expect(chatQuotes('p1').map((quote) => quote.text)).toEqual(['Two']);
    clearChatQuotes('p1');
    expect(chatQuotes('p1')).toEqual([]);
  });
});

describe('a message with quotes', () => {
  const quotes = [
    { source: 'docs/Launch script.md', text: 'first selected line\n\nsecond paragraph' },
    { source: 'docs/Hook.md', text: 'one\ntwo' },
  ];

  it('puts each quote, marked line by line under its source, before the typed text', () => {
    expect(withChatQuotes('Make this shorter.', quotes.slice(0, 1))).toBe('docs/Launch script.md:\n> first selected line\n>\n> second paragraph\n\nMake this shorter.');
    expect(withChatQuotes('Both.', quotes)).toBe('docs/Launch script.md:\n> first selected line\n>\n> second paragraph\n\ndocs/Hook.md:\n> one\n> two\n\nBoth.');
  });

  it('is only the quotes when nothing is typed, and only the text without quotes', () => {
    expect(withChatQuotes('', quotes.slice(1))).toBe('docs/Hook.md:\n> one\n> two');
    expect(withChatQuotes('Just this.', [])).toBe('Just this.');
  });

  it('reads back into the quotes and the text', () => {
    for (const text of ['Make this shorter.', '', 'Line one\n\n> not a quote\nLine three']) {
      for (const list of [quotes.slice(0, 1), quotes]) expect(splitChatQuotes(withChatQuotes(text, list))).toEqual({ quotes: list, text });
    }
    const quoting = [{ source: 'docs/a.md', text: '> already quoted\n>\nend' }];
    expect(splitChatQuotes(withChatQuotes('Ok', quoting))).toEqual({ quotes: quoting, text: 'Ok' });
  });

  it('leaves any other message whole', () => {
    for (const message of ['> a quote I typed\n\nand text', 'Note:\n> quoted', 'docs/a.md:\nno marks', 'docs/a.md:\n> one\nstraight after', 'Plain text', '']) {
      expect(splitChatQuotes(message)).toEqual({ quotes: [], text: message });
    }
  });
});
