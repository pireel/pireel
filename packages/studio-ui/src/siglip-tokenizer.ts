const EOS = 1;
const SPACE = '▁';
const PUNCTUATION = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/g;

export interface TextTokenizer {
  encode(text: string): Int32Array;
}

export function canonicalText(text: string): string {
  return text.normalize('NFC').replace(/_/g, ' ').replace(PUNCTUATION, '').toLowerCase().split(/\s+/).filter(Boolean).join(' ');
}

export function siglipTokenizer(pieces: readonly string[], contextLength = 64): TextTokenizer {
  const ids = new Map<string, number>();
  pieces.forEach((piece, id) => { if (!ids.has(piece)) ids.set(piece, id); });
  const bytes = Array.from({ length: 256 }, (_, b) => `<0x${b.toString(16).toUpperCase().padStart(2, '0')}>`);
  const encoder = new TextEncoder();
  return {
    encode(text) {
      const parts: string[] = [];
      for (const ch of canonicalText(text).replaceAll(' ', SPACE)) {
        if (ids.has(ch)) parts.push(ch);
        else for (const b of encoder.encode(ch)) parts.push(bytes[b]!);
      }
      while (parts.length > 1) {
        let best = Infinity;
        let at = -1;
        for (let i = 0; i < parts.length - 1; i++) {
          const id = ids.get(parts[i]! + parts[i + 1]!);
          if (id !== undefined && id < best) { best = id; at = i; }
        }
        if (at < 0) break;
        parts.splice(at, 2, parts[at]! + parts[at + 1]!);
      }
      const out = new Int32Array(contextLength);
      const kept = parts.slice(0, contextLength - 1).map((part) => ids.get(part) ?? 3);
      out.set([...kept, EOS]);
      return out;
    },
  };
}
