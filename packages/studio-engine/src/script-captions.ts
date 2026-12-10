import type { AsrSegment } from './build-blocks';


export interface ScriptCaptionShot {
  src?: string;
  srcStart: number;
  srcEnd: number;
}

export interface ScriptCaptionPlan {
  main: AsrSegment[];
  clips: Record<string, AsrSegment[]>;
  lineCount: number;
}

const MAX_SCRIPT_LINES = 160;
const MIN_LINE_SEC = 0.6;

export function splitScriptLines(script: string): string[] {
  const explicit = script.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  const lines = explicit.length > 1
    ? explicit
    : explicit.flatMap((line) => line.split(/(?<=[。！？；])\s*|(?<=[.!?;])\s+/u).map((part) => part.trim()).filter(Boolean));
  return lines.slice(0, MAX_SCRIPT_LINES);
}

function lineWeight(text: string): number {
  const cjk = (text.match(/\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/gu) ?? []).length;
  const rest = text.replace(/\p{Script=Han}|\p{Script=Hiragana}|\p{Script=Katakana}|\p{Script=Hangul}/gu, ' ');
  const words = rest.split(/\s+/).filter(Boolean).length;
  return Math.max(1, cjk + words * 2);
}

const round3 = (value: number) => Math.round(value * 1000) / 1000;

export function planScriptCaptionSegments(
  shots: readonly ScriptCaptionShot[],
  lines: readonly string[],
): ScriptCaptionPlan {
  const placed = shots
    .filter((shot) => Number.isFinite(shot.srcStart) && Number.isFinite(shot.srcEnd) && shot.srcEnd > shot.srcStart)
    .reduce<Array<ScriptCaptionShot & { start: number; end: number }>>((list, shot) => {
      const start = list.length ? list[list.length - 1]!.end : 0;
      list.push({ ...shot, start, end: round3(start + (shot.srcEnd - shot.srcStart)) });
      return list;
    }, []);
  const plan: ScriptCaptionPlan = { main: [], clips: {}, lineCount: 0 };
  const total = placed.length ? placed[placed.length - 1]!.end : 0;
  if (!total || !lines.length) return plan;
  const weights = lines.map(lineWeight);
  const weightSum = weights.reduce((sum, weight) => sum + weight, 0);
  let cursor = 0;
  const lastBySrc = new Map<string | undefined, number>();
  lines.forEach((text, index) => {
    const t0 = cursor;
    const t1 = index === lines.length - 1 ? total : round3(cursor + (total * weights[index]!) / weightSum);
    cursor = t1;
    const mid = (t0 + t1) / 2;
    const shot = placed.find((candidate) => mid >= candidate.start && mid < candidate.end) ?? placed[placed.length - 1]!;
    let start = Math.max(t0, shot.start);
    let end = Math.min(t1, shot.end);
    if (end - start < MIN_LINE_SEC) {
      end = Math.min(shot.end, start + MIN_LINE_SEC);
      start = Math.max(shot.start, end - MIN_LINE_SEC);
    }
    const previousEnd = lastBySrc.get(shot.src);
    let sourceStart = round3(shot.srcStart + (start - shot.start));
    let sourceEnd = round3(shot.srcStart + (end - shot.start));
    if (previousEnd != null && sourceStart < previousEnd + 0.02) {
      sourceStart = round3(previousEnd + 0.02);
      sourceEnd = Math.max(sourceEnd, round3(sourceStart + MIN_LINE_SEC));
    }
    lastBySrc.set(shot.src, sourceEnd);
    const segment: AsrSegment = { start: sourceStart, end: sourceEnd, text };
    if (shot.src) (plan.clips[shot.src] ??= []).push(segment);
    else plan.main.push(segment);
    plan.lineCount += 1;
  });
  return plan;
}

export interface NarrationScriptClip {
  src: string;
  srcStart: number;
  srcEnd: number;
  timing?: readonly AsrSegment[];
}

interface ReadingKnot { clip: number; weight: number; start: number; end: number; startAt: number; endAt: number }

export function planNarrationScriptSegments(
  clips: readonly NarrationScriptClip[],
  lines: readonly string[],
): ScriptCaptionPlan {
  const plan: ScriptCaptionPlan = { main: [], clips: {}, lineCount: 0 };
  const usable = clips.filter((clip) => Number.isFinite(clip.srcStart) && Number.isFinite(clip.srcEnd) && clip.srcEnd > clip.srcStart);
  if (!usable.length || !lines.length) return plan;
  const spans = usable.map((clip, index) => {
    const rows = (clip.timing ?? [])
      .filter((row) => row.end > clip.srcStart && row.start < clip.srcEnd && row.text.trim())
      .map((row) => ({ clip: index, start: Math.max(row.start, clip.srcStart), end: Math.min(row.end, clip.srcEnd), weight: lineWeight(row.text) }))
      .sort((left, right) => left.start - right.start);
    return rows.length ? rows : [{ clip: index, start: clip.srcStart, end: clip.srcEnd, weight: 0 }];
  });
  const known = spans.flat().filter((span) => span.weight > 0);
  const rate = known.length ? known.reduce((sum, span) => sum + span.weight, 0) / Math.max(0.001, known.reduce((sum, span) => sum + span.end - span.start, 0)) : 1;
  let cursor = 0;
  const knots: ReadingKnot[] = spans.flat().map((span) => {
    const weight = span.weight || Math.max(0.001, (span.end - span.start) * rate);
    const knot = { clip: span.clip, weight, start: span.start, end: span.end, startAt: cursor, endAt: cursor + weight };
    cursor += weight;
    return knot;
  });
  const lineWeights = lines.map(lineWeight);
  const scale = cursor / lineWeights.reduce((sum, weight) => sum + weight, 0);
  const knotAt = (at: number, edge: 'start' | 'end') => knots.find((knot) => (edge === 'start' ? at < knot.endAt : at <= knot.endAt)) ?? knots[knots.length - 1]!;
  const timeIn = (knot: ReadingKnot, at: number) => knot.start + (knot.end - knot.start) * Math.min(1, Math.max(0, (at - knot.startAt) / (knot.endAt - knot.startAt)));
  let position = 0;
  const lastBySrc = new Map<string, number>();
  lines.forEach((text, index) => {
    const from = position;
    const to = index === lines.length - 1 ? cursor : position + lineWeights[index]! * scale;
    position = to;
    const home = knotAt((from + to) / 2, 'start');
    const clip = usable[home.clip]!;
    const first = knotAt(from, 'start');
    const last = knotAt(to, 'end');
    let start = first.clip === home.clip ? timeIn(first, from) : clip.srcStart;
    let end = last.clip === home.clip ? timeIn(last, to) : clip.srcEnd;
    const previousEnd = lastBySrc.get(clip.src);
    if (previousEnd != null && start < previousEnd + 0.02) start = previousEnd + 0.02;
    if (end - start < MIN_LINE_SEC) end = Math.min(clip.srcEnd, start + MIN_LINE_SEC);
    start = round3(start); end = round3(Math.max(end, start + 0.05));
    lastBySrc.set(clip.src, end);
    (plan.clips[clip.src] ??= []).push({ start, end, text });
    plan.lineCount += 1;
  });
  return plan;
}
