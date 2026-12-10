
const EPS = 0.05;

export interface Clip {
  srcStart: number;
  srcEnd: number;
}

export function clipLen(c: Clip): number {
  return Math.max(0, c.srcEnd - c.srcStart);
}

export function editedDuration(clips: Clip[]): number {
  return clips.reduce((a, c) => a + clipLen(c), 0);
}

export interface ClipSpan<T extends Clip> {
  clip: T;
  index: number;
  editedStart: number;
  editedEnd: number;
}

export function spans<T extends Clip>(clips: T[]): ClipSpan<T>[] {
  let acc = 0;
  return clips.map((clip, index) => {
    const editedStart = acc;
    acc += clipLen(clip);
    return { clip, index, editedStart, editedEnd: acc };
  });
}

export function editedToSrc(clips: Clip[], edited: number): { index: number; src: number } | null {
  if (!clips.length || !Number.isFinite(edited)) return null;
  const total = editedDuration(clips);
  const te = Math.max(0, Math.min(total, edited));
  let acc = 0;
  for (let i = 0; i < clips.length; i++) {
    const l = clipLen(clips[i]!);
    if (te <= acc + l || i === clips.length - 1) {
      const c = clips[i]!;
      return { index: i, src: Math.min(Math.max(c.srcStart, c.srcEnd), c.srcStart + Math.max(0, te - acc)) };
    }
    acc += l;
  }
  return null;
}

export type InSource<T extends Clip = Clip> = (c: T) => boolean;

export function srcToEdited<T extends Clip>(clips: T[], src: number, inSource: InSource<T> = () => true): number | null {
  let acc = 0;
  for (const c of clips) {
    const l = clipLen(c);
    if (inSource(c) && src >= c.srcStart && src <= c.srcEnd) return acc + (src - c.srcStart);
    acc += l;
  }
  return null;
}


export interface ClipEdit<T extends Clip> {
  clips: T[];
  removed: [number, number] | null;
}

export function splitAtEdited<T extends Clip>(
  clips: T[],
  edited: number,
  makeRight: (base: T, srcStart: number, srcEnd: number) => T,
): ClipEdit<T> {
  const hit = editedToSrc(clips, edited);
  if (!hit) return { clips, removed: null };
  const { index, src } = hit;
  const c = clips[index]!;
  if (!(src > c.srcStart + EPS && src < c.srcEnd - EPS)) return { clips, removed: null };
  const left = { ...c, srcEnd: src };
  const right = makeRight(c, src, c.srcEnd);
  return { clips: [...clips.slice(0, index), left, right, ...clips.slice(index + 1)], removed: null };
}

export function removeEditedRange<T extends Clip>(
  clips: T[],
  a: number,
  b: number,
  makeRight: (base: T, srcStart: number, srcEnd: number) => T,
): ClipEdit<T> {
  const total = editedDuration(clips);
  const lo = Math.max(0, Math.min(total, Math.min(a, b)));
  const hi = Math.max(0, Math.min(total, Math.max(a, b)));
  if (hi - lo < EPS) return { clips, removed: null };
  const out: T[] = [];
  for (const sp of spans(clips)) {
    const { clip, editedStart, editedEnd } = sp;
    if (editedEnd <= lo + 1e-9 || editedStart >= hi - 1e-9) {
      out.push(clip);
      continue;
    }
    if (editedStart < lo - 1e-9) out.push({ ...clip, srcEnd: clip.srcStart + (lo - editedStart) });
    if (editedEnd > hi + 1e-9) out.push(makeRight(clip, clip.srcStart + (hi - editedStart), clip.srcEnd));
  }
  return { clips: out, removed: [lo, hi] };
}

export function removeSrcRanges<T extends Clip>(
  clips: T[],
  srcRanges: [number, number][],
  makeRight: (base: T, srcStart: number, srcEnd: number) => T,
  inSource: InSource<T> = () => true,
): { clips: T[]; removed: [number, number][] } {
  let cur = clips;
  const removed: [number, number][] = [];
  for (const [s, e] of srcRanges) {
    const segs: [number, number][] = [];
    for (const sp of spans(cur)) {
      if (!inSource(sp.clip)) continue;
      const a = Math.max(sp.clip.srcStart, s);
      const b = Math.min(sp.clip.srcEnd, e);
      if (b - a > 0.04) segs.push([sp.editedStart + (a - sp.clip.srcStart), sp.editedStart + (b - sp.clip.srcStart)]);
    }
    segs.sort((x, y) => y[0] - x[0]);
    for (const [from, to] of segs) {
      const r = removeEditedRange(cur, from, to, makeRight);
      if (!r.removed) continue;
      cur = r.clips;
      removed.push(r.removed);
    }
  }
  return { clips: cur, removed };
}

export function restoreSrcRange<T extends Clip>(
  clips: T[],
  s: number,
  e: number,
  make: (srcStart: number, srcEnd: number) => T,
  canMerge: (c: T) => boolean = () => true,
  inSource: InSource<T> = () => true,
): T[] {
  const foreign = clips.filter((c) => !inSource(c));
  if (foreign.length) {
    const anchors: { clip: T; afterSrcStart: number | null }[] = [];
    let lastSrc: T | null = null;
    for (const c of clips) {
      if (inSource(c)) {
        lastSrc = c;
        continue;
      }
      anchors.push({ clip: c, afterSrcStart: lastSrc ? lastSrc.srcStart : null });
    }
    const restored = restoreSrcRange(clips.filter(inSource), s, e, make, canMerge);
    const placed = new Set<number>();
    const out: T[] = [];
    anchors.forEach((a, index) => {
      if (a.afterSrcStart == null) {
        out.push(a.clip);
        placed.add(index);
      }
    });
    for (const c of restored) {
      out.push(c);
      anchors.forEach((a, index) => {
        if (!placed.has(index) && a.afterSrcStart != null && a.afterSrcStart >= c.srcStart - 1e-6 && a.afterSrcStart < c.srcEnd - 1e-6) {
          out.push(a.clip);
          placed.add(index);
        }
      });
    }
    anchors.forEach((a, index) => {
      if (!placed.has(index)) out.push(a.clip);
    });
    return out;
  }
  const sorted = [...clips].sort((a, b) => a.srcStart - b.srcStart);
  const pieces: [number, number][] = [];
  let cur = s;
  for (const c of sorted) {
    if (c.srcEnd <= cur + EPS) continue;
    if (c.srcStart >= e - EPS) break;
    if (c.srcStart > cur + EPS) pieces.push([cur, Math.min(c.srcStart, e)]);
    cur = Math.max(cur, c.srcEnd);
    if (cur >= e - EPS) break;
  }
  if (cur < e - EPS) pieces.push([cur, e]);
  const real = pieces.filter(([a, b]) => b - a > 0.02);
  if (!real.length) return clips;
  let out = sorted;
  for (const [a, b] of real) {
    const prevI = out.findIndex((c) => Math.abs(c.srcEnd - a) < 0.03 && canMerge(c));
    if (prevI >= 0) {
      out = out.map((c, i) => (i === prevI ? { ...c, srcEnd: b } : c));
      continue;
    }
    const nextI = out.findIndex((c) => Math.abs(c.srcStart - b) < 0.03 && canMerge(c));
    if (nextI >= 0) {
      out = out.map((c, i) => (i === nextI ? { ...c, srcStart: a } : c));
      continue;
    }
    const idx = out.findIndex((c) => c.srcStart >= b - EPS);
    const nb = make(a, b);
    out = idx < 0 ? [...out, nb] : [...out.slice(0, idx), nb, ...out.slice(idx)];
  }
  return out;
}

interface Timed {
  startSec: number;
  durationSec: number;
}

export function removeEditedInterval<B extends Timed>(blocks: B[], a: number, b: number, minDur = 0.1): B[] {
  if (!Number.isFinite(a) || !Number.isFinite(b) || b - a <= 0) return blocks;
  const gap = b - a;
  const out: B[] = [];
  for (const blk of blocks) {
    const s = blk.startSec;
    const e = blk.startSec + blk.durationSec;
    if (e <= a) {
      out.push(blk);
    } else if (s >= b) {
      out.push({ ...blk, startSec: s - gap });
    } else {
      const keptBefore = Math.max(0, a - s);
      const keptAfter = Math.max(0, e - b);
      const newDur = keptBefore + keptAfter;
      if (newDur < minDur) continue;
      out.push({ ...blk, startSec: Math.min(s, a), durationSec: newDur });
    }
  }
  return out;
}

export function tightenCutRanges(
  ranges: { from: number; to: number }[],
  keepGapSec: number,
  minCut = 0.1,
): { from: number; to: number }[] {
  const keep = Number.isFinite(keepGapSec) ? keepGapSec : 0;
  const half = Math.min(Math.max(keep, 0), 1.5) / 2;
  if (half <= 0) return ranges.filter((r) => r.to - r.from >= minCut);
  return ranges
    .map((r) => ({ from: r.from + half, to: r.to - half }))
    .filter((r) => r.to - r.from >= minCut);
}

export function aliveDurWhere(clips: { srcStart: number; srcEnd: number }[], pred: (c: never) => boolean, s: number, e: number): number {
  let d = 0;
  for (const c of clips) if (pred(c as never)) d += Math.max(0, Math.min(c.srcEnd, e) - Math.max(c.srcStart, s));
  return d;
}

export interface NarrationGap {
  after: number;
  wi?: number;
  a: number;
  b: number;
  edge?: 'head' | 'tail';
}

export function narrationGaps(
  segs: { start: number; end: number; words?: { start: number; end: number }[] }[],
  videoDurationSec?: number,
  minPauseSec = 0.8,
): NarrationGap[] {
  if (!segs.length) return [];
  const out: NarrationGap[] = [];
  const add = (g: NarrationGap) => {
    if (g.b - g.a >= minPauseSec) out.push(g);
  };
  add({ after: -1, a: 0, b: segs[0]!.start, edge: 'head' });
  segs.forEach((seg, i) => {
    const words = seg.words;
    if (words?.length) for (let k = 0; k < words.length - 1; k++) add({ after: i, wi: k, a: words[k]!.end, b: words[k + 1]!.start });
    if (i < segs.length - 1) add({ after: i, a: seg.end, b: segs[i + 1]!.start });
  });
  if (videoDurationSec != null && videoDurationSec > 0) add({ after: segs.length - 1, a: segs[segs.length - 1]!.end, b: videoDurationSec, edge: 'tail' });
  return out;
}

export function narrationRowMarks(
  segs: { start: number; end: number; words?: { start: number; end: number }[] }[],
  clips: { srcStart: number; srcEnd: number }[],
  pred: (c: never) => boolean,
  videoDurationSec?: number,
): { rows: { prefix: string; gapNote: string }[]; head: string; tail: string } {
  const r1 = (x: number) => Math.round(x * 10) / 10;
  const edited = clips.length > 0;
  const gapState = (a: number, b: number): string => {
    if (!edited) return '';
    const kept = aliveDurWhere(clips, pred, a, b);
    return kept < 0.8 ? ` — CUT, ${r1(kept)}s kept` : '';
  };
  const noteOf = (g: NarrationGap): string =>
    g.edge
      ? `(+${r1(g.b - g.a)}s dead air at the ${g.edge}, ${r1(g.a)}–${r1(g.b)}s${gapState(g.a, g.b)})`
      : g.wi != null
        ? `${r1(g.b - g.a)}s pause inside at ${r1(g.a)}–${r1(g.b)}s${gapState(g.a, g.b)}`
        : `+${r1(g.b - g.a)}s gap after${gapState(g.a, g.b)}`;
  const gaps = narrationGaps(segs, videoDurationSec);
  const byRow = new Map<number, string[]>();
  let head = '';
  let tail = '';
  for (const g of gaps) {
    if (g.edge === 'head') head = noteOf(g);
    else if (g.edge === 'tail') tail = noteOf(g);
    else byRow.set(g.after, [...(byRow.get(g.after) ?? []), noteOf(g)]);
  }
  const rows = segs.map((seg, i) => {
    const alive = edited ? aliveDurWhere(clips, pred, seg.start, seg.end) : seg.end - seg.start;
    const dur = seg.end - seg.start;
    const prefix = alive < 0.05 ? '[REMOVED] ' : dur - alive > 0.3 ? `[partly cut, ${r1(alive)}s kept] ` : '';
    const notes = byRow.get(i);
    return { prefix, gapNote: notes?.length ? ` (${notes.join('; ')})` : '' };
  });
  return { rows, head, tail };
}

export interface CutSeamEntry {
  at: number;
  len: number;
  text?: string;
}

export function finalizeCutSeams(entries: CutSeamEntry[]): { atSec: number; removedSec: number; text?: string }[] {
  const indexed: Array<{ entry: CutSeamEntry; slot: number }> = [];
  for (const entry of entries) {
    if (Number.isFinite(entry.at) && Number.isFinite(entry.len)) indexed.push({ entry, slot: indexed.length });
  }
  if (!indexed.length) return [];
  indexed.sort((a, b) => (a.entry.at < b.entry.at ? -1 : a.entry.at > b.entry.at ? 1 : a.slot - b.slot));
  const out = new Array<{ atSec: number; removedSec: number; text?: string }>(indexed.length);
  let removedBefore = 0;
  let groupStart = 0;
  while (groupStart < indexed.length) {
    const at = indexed[groupStart]!.entry.at;
    let groupEnd = groupStart;
    let groupLen = 0;
    while (groupEnd < indexed.length && indexed[groupEnd]!.entry.at === at) {
      const item = indexed[groupEnd]!;
      out[item.slot] = {
        atSec: Math.round((at - removedBefore) * 10) / 10,
        removedSec: Math.round(item.entry.len * 10) / 10,
        ...(item.entry.text ? { text: item.entry.text } : {}),
      };
      groupLen += item.entry.len;
      groupEnd += 1;
    }
    removedBefore += groupLen;
    groupStart = groupEnd;
  }
  return out.sort((a, b) => (a.atSec < b.atSec ? -1 : a.atSec > b.atSec ? 1 : 0));
}
