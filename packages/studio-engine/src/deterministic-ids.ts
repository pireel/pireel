
let scope: { seed: string; count: number } | null = null;

export function withDeterministicIds<T>(seed: string, fn: () => T): T {
  const previous = scope;
  scope = { seed, count: 0 };
  try {
    return fn();
  } finally {
    scope = previous;
  }
}

export function deterministicIdsActive(): boolean {
  return scope !== null;
}

function fnv1a36(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

export function mintIdSuffix(fallback: () => { ordinal: number; suffix: string }): string {
  if (scope) {
    scope.count += 1;
    return `${scope.count}_${fnv1a36(`${scope.seed}:${scope.count}`)}`;
  }
  const { ordinal, suffix } = fallback();
  return `${ordinal}_${suffix}`;
}
