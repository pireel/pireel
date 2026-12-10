
const quotedKeys = new Map<string, string>();
function quotedKey(key: string): string {
  let quoted = quotedKeys.get(key);
  if (quoted === undefined) {
    quoted = `${JSON.stringify(key)}:`;
    if (quotedKeys.size < 4096) quotedKeys.set(key, quoted);
  }
  return quoted;
}

function sortedKeys(object: Record<string, unknown>): string[] {
  const keys = Object.keys(object);
  if (keys.length > 24) return keys.sort();
  for (let index = 1; index < keys.length; index += 1) {
    const key = keys[index]!;
    let at = index - 1;
    if (keys[at]! <= key) continue;
    while (at >= 0 && keys[at]! > key) { keys[at + 1] = keys[at]!; at -= 1; }
    keys[at + 1] = key;
  }
  return keys;
}

interface CanonicalSink {
  text(piece: string): void;
  string(value: string): void;
}

function writeCanonical(value: unknown, sink: CanonicalSink): void {
  if (value === undefined || value === null) { sink.text('null'); return; }
  if (typeof value !== 'object') {
    if (typeof value === 'string') sink.string(value);
    else if (typeof value === 'number') sink.text(Number.isFinite(value) ? String(value) : 'null');
    else if (typeof value === 'boolean') sink.text(value ? 'true' : 'false');
    else sink.text(String(JSON.stringify(value)));
    return;
  }
  if (Array.isArray(value)) {
    sink.text('[');
    for (let index = 0; index < value.length; index += 1) {
      if (index) sink.text(',');
      const item: unknown = value[index];
      if (item !== undefined || index in value) writeCanonical(item, sink);
    }
    sink.text(']');
    return;
  }
  const object = value as Record<string, unknown>;
  const keys = sortedKeys(object);
  sink.text('{');
  let written = false;
  for (const key of keys) {
    const item = object[key];
    if (item === undefined) continue;
    if (written) sink.text(',');
    written = true;
    sink.text(quotedKey(key));
    writeCanonical(item, sink);
  }
  sink.text('}');
}

export function canonicalJson(value: unknown): string {
  const out: string[] = [];
  writeCanonical(value, { text: (piece) => { out.push(piece); }, string: (text) => { out.push(JSON.stringify(text)); } });
  return out.length === 1 ? out[0]! : out.join('');
}

// eslint-disable-next-line no-control-regex -- control characters are exactly what JSON escapes
const NEEDS_ESCAPING = /["\\\u0000-\u001f\ud800-\udfff]/;

export function canonicalHash(value: unknown): string {
  let a = 0x811c9dc5;
  let b = 0x12345679;
  let length = 0;
  const text = (piece: string) => {
    for (let index = 0; index < piece.length; index += 1) {
      const code = piece.charCodeAt(index);
      a = Math.imul(a ^ code, 0x01000193);
      b = (Math.imul(b + code, 0x85ebca6b) ^ (b >>> 13)) | 0;
    }
    length += piece.length;
  };
  writeCanonical(value, {
    text,
    string: (content) => {
      if (NEEDS_ESCAPING.test(content)) { text(JSON.stringify(content)); return; }
      text('"'); text(content); text('"');
    },
  });
  return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}.${length}`;
}

function canonicalToken(value: unknown): unknown {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'function' || typeof value === 'symbol') return canonicalToken;
  return value;
}

export function canonicalEqual(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  const leftObject = left !== null && typeof left === 'object';
  const rightObject = right !== null && typeof right === 'object';
  if (!leftObject || !rightObject) return !leftObject && !rightObject && canonicalToken(left) === canonicalToken(right);
  const leftArray = Array.isArray(left);
  if (leftArray !== Array.isArray(right)) return false;
  if (leftArray) {
    const a = left as unknown[];
    const b = right as unknown[];
    if (a.length !== b.length) return false;
    for (let index = 0; index < a.length; index += 1) {
      const x = a[index];
      const y = b[index];
      if (x === undefined || y === undefined) {
        if ((x === undefined && !(index in a)) !== (y === undefined && !(index in b))) return false;
      }
      if (x !== y && !canonicalEqual(x, y)) return false;
    }
    return true;
  }
  const a = left as Record<string, unknown>;
  const b = right as Record<string, unknown>;
  let defined = 0;
  for (const key of Object.keys(a)) {
    const x = a[key];
    if (x === undefined) continue;
    defined += 1;
    if (!Object.prototype.hasOwnProperty.call(b, key)) return false;
    const y = b[key];
    if (y === undefined || (x !== y && !canonicalEqual(x, y))) return false;
  }
  for (const key of Object.keys(b)) if (b[key] !== undefined) defined -= 1;
  return defined === 0;
}

export function hashSection(value: string): string {
  let a = 0x811c9dc5;
  let b = 0x12345679;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193);
    b = (Math.imul(b + code, 0x85ebca6b) ^ (b >>> 13)) | 0;
  }
  return `${(a >>> 0).toString(36)}.${(b >>> 0).toString(36)}.${value.length}`;
}
