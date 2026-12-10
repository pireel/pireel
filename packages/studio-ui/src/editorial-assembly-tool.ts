const ID_PREFIX_MIN = 'local_'.length + 8;

export function healAssetId(raw: string, assetIds: ReadonlySet<string>): string | null {
  const canonical = raw.trim().replace(/^@/, '').replace(/^local:/, '');
  if (!canonical) return null;
  if (assetIds.has(canonical)) return canonical;
  if (canonical.length < ID_PREFIX_MIN) return null;
  let best: string | null = null;
  let bestLength = 0;
  let ambiguous = false;
  for (const id of assetIds) {
    let length = 0;
    while (length < canonical.length && length < id.length && canonical[length] === id[length]) length += 1;
    if (length > bestLength) {
      best = id;
      bestLength = length;
      ambiguous = false;
    } else if (length === bestLength && best && id !== best) {
      ambiguous = true;
    }
  }
  return !ambiguous && bestLength >= ID_PREFIX_MIN ? best : null;
}
