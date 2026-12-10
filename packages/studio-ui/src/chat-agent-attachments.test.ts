import { describe, expect, it } from 'vitest';
import { MAX_TEXT_CHARS, oversizedText } from './chat-agent-attachments';

const file = (name: string, chars: number, truncated = false) => ({ name, content: 'x'.repeat(chars), truncated });

describe('text files attached to a message', () => {
  it('go along while together they fit', () => {
    expect(oversizedText([])).toBeNull();
    expect(oversizedText([file('script.txt', 50_000), file('notes.md', 60_000)])).toBeNull();
  });

  it('name the file that is too long, alone or as the longest of several', () => {
    expect(oversizedText([file('notes.md', 10), file('words.json', MAX_TEXT_CHARS, true)])).toBe('words.json');
    expect(oversizedText([file('a.srt', 70_000), file('b.srt', 80_000)])).toBe('b.srt');
  });

  it('stay under what one message to an agent may carry', () => {
    expect(MAX_TEXT_CHARS).toBeLessThan(200_000 - 50_000);
  });
});
