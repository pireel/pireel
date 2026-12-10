export function defineOwnProperty(target: Record<string, unknown>, key: string, value: unknown): void {
  if (key === '__proto__') {
    Object.defineProperty(target, key, { value, enumerable: true, writable: true, configurable: true });
    return;
  }
  target[key] = value;
}

const isPlainProto = (proto: unknown): boolean => proto === Object.prototype || proto === null;

function viewsEqual(a: ArrayBufferView, b: ArrayBufferView): boolean {
  if (a.constructor !== b.constructor || a.byteLength !== b.byteLength) return false;
  if (a instanceof DataView && b instanceof DataView) {
    for (let i = 0; i < a.byteLength; i += 1) {
      if (a.getUint8(i) !== b.getUint8(i)) return false;
    }
    return true;
  }
  const ta = a as unknown as ArrayLike<number | bigint>;
  const tb = b as unknown as ArrayLike<number | bigint>;
  if (ta.length !== tb.length) return false;
  for (let i = 0; i < ta.length; i += 1) {
    const va = ta[i];
    const vb = tb[i];
    if (va === vb) continue;
    if (typeof va === 'number' && typeof vb === 'number' && Number.isNaN(va) && Number.isNaN(vb)) continue;
    return false;
  }
  return true;
}

function markSeen(
  a: object,
  b: object,
  seen: WeakMap<object, WeakSet<object>> | undefined,
): { cycle: boolean; seen: WeakMap<object, WeakSet<object>> } {
  const map = seen ?? new WeakMap<object, WeakSet<object>>();
  const existing = map.get(a);
  if (existing?.has(b)) return { cycle: true, seen: map };
  if (existing) existing.add(b);
  else map.set(a, new WeakSet([b]));
  return { cycle: false, seen: map };
}

function equalInner(
  a: unknown,
  b: unknown,
  depth: number,
  seen: WeakMap<object, WeakSet<object>> | undefined,
): boolean {
  if (a === b) return true;
  if (typeof a === 'number' && typeof b === 'number') return Number.isNaN(a) && Number.isNaN(b);
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') return false;

  const isArrA = Array.isArray(a);
  const isArrB = Array.isArray(b);
  if (isArrA || isArrB) {
    if (isArrA !== isArrB) return false;
    const len = (a as unknown[]).length;
    if (len !== (b as unknown[]).length) return false;
    let nextSeen = seen;
    if (depth >= 32) {
      const checked = markSeen(a, b, seen);
      if (checked.cycle) return true;
      nextSeen = checked.seen;
    }
    const arrA = a as unknown[];
    const arrB = b as unknown[];
    for (let i = 0; i < len; i += 1) {
      if (!equalInner(arrA[i], arrB[i], depth + 1, nextSeen)) return false;
    }
    return true;
  }

  const protoA = Object.getPrototypeOf(a);
  const protoB = Object.getPrototypeOf(b);
  if (!isPlainProto(protoA) || !isPlainProto(protoB)) {
    if (a instanceof Date || b instanceof Date) {
      if (!(a instanceof Date && b instanceof Date)) return false;
      const ta = a.getTime();
      const tb = b.getTime();
      return ta === tb || (Number.isNaN(ta) && Number.isNaN(tb));
    }
    if (a instanceof RegExp || b instanceof RegExp) {
      return a instanceof RegExp && b instanceof RegExp && a.source === b.source && a.flags === b.flags;
    }
    if (ArrayBuffer.isView(a) || ArrayBuffer.isView(b)) {
      return ArrayBuffer.isView(a) && ArrayBuffer.isView(b) && viewsEqual(a, b);
    }
  }

  let nextSeen = seen;
  if (depth >= 32) {
    const checked = markSeen(a, b, seen);
    if (checked.cycle) return true;
    nextSeen = checked.seen;
  }

  const recA = a as Record<string, unknown>;
  const recB = b as Record<string, unknown>;
  let definedCount = 0;
  for (const key in recA) {
    if (!Object.hasOwn(recA, key)) continue;
    const va = recA[key];
    if (va === undefined) continue;
    definedCount += 1;
    if (!Object.hasOwn(recB, key)) return false;
    if (!equalInner(va, recB[key], depth + 1, nextSeen)) return false;
  }
  for (const key in recB) {
    if (!Object.hasOwn(recB, key)) continue;
    if (recB[key] === undefined) continue;
    definedCount -= 1;
    if (definedCount < 0) return false;
  }
  return definedCount === 0;
}

export function structuralEqual(a: unknown, b: unknown): boolean {
  return equalInner(a, b, 0, undefined);
}

export function structuralEqualExcept(a: unknown, b: unknown, skipKey: string): boolean {
  if (a === b) return true;
  if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) || Array.isArray(b)) {
    return equalInner(a, b, 0, undefined);
  }
  const recA = a as Record<string, unknown>;
  const recB = b as Record<string, unknown>;
  let definedCount = 0;
  for (const key in recA) {
    if (key === skipKey || !Object.hasOwn(recA, key)) continue;
    const va = recA[key];
    if (va === undefined) continue;
    definedCount += 1;
    if (!Object.hasOwn(recB, key)) return false;
    if (!equalInner(va, recB[key], 1, undefined)) return false;
  }
  for (const key in recB) {
    if (key === skipKey || !Object.hasOwn(recB, key)) continue;
    if (recB[key] === undefined) continue;
    definedCount -= 1;
    if (definedCount < 0) return false;
  }
  return definedCount === 0;
}

function cloneJsonInner(value: unknown, depth: number, active: Set<object> | undefined): unknown {
  if (value === null || typeof value !== 'object') {
    if (typeof value === 'number') return Number.isFinite(value) ? (Object.is(value, -0) ? 0 : value) : null;
    return value;
  }
  let nextActive = active;
  if (depth >= 64) {
    nextActive = active ?? new Set<object>();
    if (nextActive.has(value)) throw new TypeError('Converting circular structure to JSON');
    nextActive.add(value);
  }
  try {
    const withToJson = value as { toJSON?: unknown };
    if (typeof withToJson.toJSON === 'function') {
      return cloneJsonInner((withToJson.toJSON as (this: unknown) => unknown).call(value), depth + 1, nextActive);
    }
    if (Array.isArray(value)) {
      const len = value.length;
      const out = new Array<unknown>(len);
      for (let i = 0; i < len; i += 1) {
        const item = value[i];
        out[i] = item === undefined || typeof item === 'function' || typeof item === 'symbol'
          ? null
          : cloneJsonInner(item, depth + 1, nextActive);
      }
      return out;
    }
    const src = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key in src) {
      if (!Object.hasOwn(src, key)) continue;
      const item = src[key];
      if (item === undefined || typeof item === 'function' || typeof item === 'symbol') continue;
      defineOwnProperty(out, key, cloneJsonInner(item, depth + 1, nextActive));
    }
    return out;
  } finally {
    if (depth >= 64 && nextActive) nextActive.delete(value);
  }
}

export function cloneJsonValue<T>(value: T): T {
  return cloneJsonInner(value, 0, undefined) as T;
}
