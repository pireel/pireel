import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canonicalText, siglipTokenizer } from './siglip-tokenizer';

const PIECES = ['<pad>', '<eos>', '<bos>', '<unk>', ...Array.from({ length: 256 }, (_, b) => `<0x${b.toString(16).toUpperCase().padStart(2, '0')}>`), 'a', '▁', 'c', 't', 'ca', 'cat', '▁cat', 'h', 'i', 'hi', 'b', 'ab'];
const id = (piece: string) => PIECES.indexOf(piece);

describe('the frame-search tokenizer', () => {
  const tok = siglipTokenizer(PIECES, 8);

  it('lower-cases, drops punctuation and merges the pair whose piece comes first', () => {
    expect(canonicalText('  It\'s  a_RED car! ')).toBe('its a red car');
    expect([...tok.encode('Hi, cat!')]).toEqual([id('hi'), id('▁cat'), 1, 0, 0, 0, 0, 0]);
    expect([...tok.encode('cab')]).toEqual([id('ca'), id('b'), 1, 0, 0, 0, 0, 0]);
  });

  it('spells what it has no piece for as UTF-8 bytes', () => {
    expect([...tok.encode('é')]).toEqual([id('<0xC3>'), id('<0xA9>'), 1, 0, 0, 0, 0, 0]);
  });

  it('cuts long text to the context and keeps the end token', () => {
    const ids = [...tok.encode('hi hi hi hi hi hi hi hi')];
    expect(ids).toHaveLength(8);
    expect(ids[7]).toBe(1);
  });
});

const VOCAB = [join(__dirname, '..', '..', '..', '..', 'desktop', 'models', 'siglip2', 'b16', 'vocab.json'), join(__dirname, '..', '..', '..', '..', 'public', 'models', 'siglip2', 'b16', 'vocab.json')].find(existsSync);

describe.runIf(!!VOCAB)('with the shipped vocabulary', () => {
  const REFERENCE: Record<string, number[]> = {
    'a cartoon drawing of a woman holding a phone': [235250, 16279, 10478, 576, 476, 4323, 8576, 476, 5248, 1],
    "It's a RED car!": [1218, 476, 3118, 1226, 1],
    '戴棒球帽和眼镜的男人': [238087, 237997, 236257, 238229, 235581, 162962, 142674, 1],
    'ヘッドホンをつけた女性': [88496, 94420, 235432, 107708, 24533, 1],
    'café crème brûlée 🙂': [81453, 60750, 83544, 42829, 33359, 1],
    snake_case_words: [53276, 2270, 3907, 1],
    'a 4K OLED TV at 120 Hz': [235250, 235248, 235310, 235273, 177695, 9445, 696, 235248, 235274, 235284, 235276, 161617, 1],
  };

  it('gives the ids the model\'s own tokenizer gives', () => {
    const tok = siglipTokenizer(JSON.parse(readFileSync(VOCAB!, 'utf8')) as string[], 64);
    for (const [text, want] of Object.entries(REFERENCE)) {
      const got = [...tok.encode(text)];
      expect(got.slice(0, want.length), text).toEqual(want);
      expect(got.slice(want.length).every((v) => v === 0)).toBe(true);
    }
  });
});
