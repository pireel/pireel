import type { EditorDocumentV2 } from '@pireel/studio-engine/editor-document';
import { runAgentTimelineTool, type AgentTimelineOutcome } from '@pireel/studio-engine/agent-timeline';
import { wordsFromText } from '@pireel/studio-engine/caption-fx';


export interface MontageCutSlot { from: number; to: number }

export function narrationCutSlots(words: readonly { text: string; start: number; end: number }[]): MontageCutSlot[] {
  const slots: MontageCutSlot[] = [];
  for (let index = 0; index + 1 < words.length; index += 1) {
    const word = words[index]!;
    const next = words[index + 1]!;
    if (!/[\uFF0C\u3002\uFF01\uFF1F\uFF1B\uFF1A\u3001,.!?;:\u2026\u2014"\u201D\u300D\u300F]$/u.test(word.text.trim())) continue;
    slots.push({ from: word.end, to: Math.max(word.end, next.start) });
  }
  return slots;
}

export interface MontageFrameSignal {
  shake: number;
  pan: number;
  people: number;
  face: boolean;
  front: boolean;
  faceH: number;
  mouth: number | null;
  sharp: number;
  bright: number;
  cut: boolean;
}

export type MontageWant = 'front' | 'side' | 'back' | 'none' | 'any';

export type OpeningRule = 'subject' | 'face';
export type OpeningIssue = 'black' | 'cut' | 'no-subject' | 'no-face';

export function openingFrameIssues(frame: MontageFrameSignal, rule: OpeningRule): OpeningIssue[] {
  const issues: OpeningIssue[] = [];
  if (frame.bright < 0.08) issues.push('black');
  if (frame.cut) issues.push('cut');
  if (rule === 'face' && !(frame.front && frame.faceH >= 0.12)) issues.push('no-face');
  if (rule === 'subject' && frame.people === 0 && !frame.face && frame.sharp < -1) issues.push('no-subject');
  return issues;
}

export interface MontageFitShot {
  range: [number, number];
  want?: MontageWant;
  opening?: OpeningRule;
  signals?: readonly MontageFrameSignal[];
}

export interface MontageFitInput {
  endSec: number;
  cuts: readonly MontageCutSlot[];
  shots: readonly MontageFitShot[];
  signalFps: number;
  fps: number;
  minShotSec?: number;
}

export interface MontageFittedShot { startSec: number; endSec: number; sourceInSec: number; score: number }
export type MontageFitResult =
  | { ok: true; cuts: number[]; shots: MontageFittedShot[] }
  | { ok: false; error: string; shots: number[] };

const MIN_SHOT_SEC = 0.8;

function windowScore(shot: MontageFitShot, at: number, frames: number): number {
  const all = shot.signals ?? [];
  const window = all.slice(at, at + frames);
  if (!window.length) return 0;
  if (window.slice(1).some((frame) => frame.cut)) return -Infinity;
  if (shot.opening && openingFrameIssues(window[0]!, shot.opening).length) return -Infinity;
  const mean = (pick: (frame: MontageFrameSignal) => number, rows = window) => rows.reduce((sum, frame) => sum + pick(frame), 0) / rows.length;
  const motion = 80 * mean((frame) => frame.shake) + 40 * mean((frame) => Math.max(0, frame.pan - 0.0375));
  const edges = 40 * (mean((frame) => frame.shake, window.slice(0, 3)) + mean((frame) => frame.shake, window.slice(-3)));
  const crowd = mean((frame) => Math.max(0, frame.people - 1));
  const want = shot.want ?? 'any';
  const absent = want === 'none' || want === 'any' ? 0 : mean((frame) => (frame.people === 0 && !frame.face ? 1 : 0));
  const mouths = window.map((frame) => frame.mouth).filter((value): value is number => value !== null);
  let talk = 0;
  if (mouths.length > 3) {
    for (let index = 1; index < mouths.length; index += 1) talk += Math.abs(mouths[index]! - mouths[index - 1]!);
    talk /= mouths.length - 1;
  }
  const dark = Math.max(0, (0.275 - mean((frame) => frame.bright)) * 6.4);
  const sharp = mean((frame) => frame.sharp);
  const asked = want === 'front' ? mean((frame) => (frame.front ? 1 : 0)) + 2 * mean((frame) => frame.faceH)
    : want === 'side' ? 0.6 * mean((frame) => (frame.face ? 1 : 0))
    : want === 'back' ? 0.8 * mean((frame) => (frame.people > 0 && !frame.face ? 1 : 0))
    : want === 'none' ? -mean((frame) => (frame.people > 0 ? 1 : 0))
    : 0;
  return -motion - 0.5 * edges - 0.8 * crowd - absent - 8 * talk - dark + 0.15 * sharp + asked;
}

function bestWindow(shot: MontageFitShot, lengthSec: number, signalFps: number): { sourceInSec: number; score: number } {
  const [from, to] = shot.range;
  if (lengthSec > to - from + 1e-6) return { sourceInSec: from, score: -Infinity };
  const samples = shot.signals?.length ?? 0;
  const frames = Math.max(1, Math.round(lengthSec * signalFps));
  const last = Math.floor((to - from - lengthSec) * signalFps + 1e-6);
  if (!samples) return { sourceInSec: from, score: 0 };
  let best = { sourceInSec: from, score: -Infinity };
  for (let at = 0; at <= last; at += 1) {
    const score = windowScore(shot, at, frames);
    if (score > best.score) best = { sourceInSec: from + at / signalFps, score };
  }
  return best;
}

export function fitMontage(input: MontageFitInput): MontageFitResult {
  const { shots, cuts, endSec, fps, signalFps } = input;
  const minShot = input.minShotSec ?? MIN_SHOT_SEC;
  if (!shots.length) return { ok: false, error: 'no shots to fit', shots: [] };
  if (cuts.length !== shots.length - 1) return { ok: false, error: `expected ${shots.length - 1} cut slots, got ${cuts.length}`, shots: [] };
  const onFrame = (sec: number) => Math.round(sec * fps) / fps;
  const options: number[][] = [[0]];
  for (const slot of cuts) {
    const first = Math.ceil(slot.from * fps - 1e-6);
    const last = Math.floor(slot.to * fps + 1e-6);
    const frames = last >= first ? Array.from({ length: last - first + 1 }, (_, index) => (first + index) / fps) : [onFrame((slot.from + slot.to) / 2)];
    options.push(frames);
  }
  options.push([onFrame(endSec)]);
  const cache = new Map<string, { sourceInSec: number; score: number }>();
  const fitted = (index: number, start: number, end: number) => {
    const length = end - start;
    if (length < minShot - 1e-6) return { sourceInSec: shots[index]!.range[0], score: -Infinity };
    const key = `${index}:${Math.round(length * fps)}`;
    if (!cache.has(key)) cache.set(key, bestWindow(shots[index]!, length, signalFps));
    return cache.get(key)!;
  };
  let layer = new Map<number, { score: number; back: number[] }>([[0, { score: 0, back: [0] }]]);
  const stuck: number[] = [];
  for (let index = 0; index < shots.length; index += 1) {
    const next = new Map<number, { score: number; back: number[] }>();
    for (const end of options[index + 1]!) {
      let winner: { score: number; back: number[] } | undefined;
      for (const [start, value] of layer) {
        const score = value.score + fitted(index, start, end).score;
        if (score > -Infinity && (!winner || score > winner.score)) winner = { score, back: [...value.back, end] };
      }
      if (winner) next.set(end, winner);
    }
    if (!next.size) { stuck.push(index); break; }
    layer = next;
  }
  if (stuck.length) {
    const alone = shots.flatMap((shot, index) => {
      const shortest = Math.max(minShot, options[index + 1]![0]! - options[index]![options[index]!.length - 1]!);
      return shot.range[1] - shot.range[0] + 1e-6 < shortest ? [index] : [];
    });
    const blocked = alone.length ? alone : stuck;
    return { ok: false, error: `no placement holds shot${blocked.length === 1 ? '' : 's'} ${blocked.join(', ')}: give ${blocked.length === 1 ? 'it' : 'them'} a longer range or other material`, shots: blocked };
  }
  const [only] = [...layer.values()];
  const times = only!.back;
  const fittedShots = shots.map((_, index) => {
    const startSec = times[index]!;
    const end = times[index + 1]!;
    const window = fitted(index, startSec, end);
    return { startSec, endSec: end, sourceInSec: window.sourceInSec, score: Math.round(window.score * 1000) / 1000 };
  });
  return { ok: true, cuts: times.slice(1, -1), shots: fittedShots };
}

export interface MontageCompileShot { assetId: string; sourceInSec: number; startSec: number; endSec: number }

export function compileMontage(document: EditorDocumentV2, shots: readonly MontageCompileShot[]): AgentTimelineOutcome {
  const fps = document.canvas.fps;
  if (!shots.length) return { ok: false, error: 'no shots to place' };
  const frames = [Math.round(shots[0]!.startSec * fps), ...shots.map((shot) => Math.round(shot.endSec * fps))];
  if (frames[0] !== 0) return { ok: false, error: 'the montage must start at 0' };
  for (let index = 0; index < shots.length; index += 1) {
    const shot = shots[index]!;
    if (index && Math.round(shot.startSec * fps) !== frames[index]) return { ok: false, error: `shot ${index} does not start where shot ${index - 1} ends` };
    if (frames[index + 1]! <= frames[index]!) return { ok: false, error: `shot ${index} has no length` };
    const available = document.assets[shot.assetId]?.metadata.durationSec;
    if (!document.assets[shot.assetId]) return { ok: false, error: `asset not found: ${shot.assetId}` };
    const out = shot.sourceInSec + (frames[index + 1]! - frames[index]!) / fps;
    if (typeof available === 'number' && out > available + 1e-3) return { ok: false, error: `shot ${index} needs ${out.toFixed(3)}s of ${shot.assetId}, which has ${available.toFixed(3)}s` };
  }
  const spineId = document.semantics.primaryNarrativeTrackId;
  const spine = document.timeline.tracks.find((track) => track.id === spineId);
  let next = document;
  if (spine?.clips.length) {
    const cleared = runAgentTimelineTool(next, 'remove_clips', { clipIds: spine.clips.map((clip) => clip.id), includeLinked: false });
    if (!cleared.ok || !cleared.document) return cleared;
    next = cleared.document;
  }
  const placed = runAgentTimelineTool(next, 'add_clips', {
    clips: shots.map((shot, index) => {
      const durationFrames = frames[index + 1]! - frames[index]!;
      return {
        role: 'primary',
        assetId: shot.assetId,
        startFrame: frames[index]!,
        durationFrames,
        source: [shot.sourceInSec, Math.round((shot.sourceInSec + durationFrames / fps) * 1000) / 1000],
        mute: true,
      };
    }),
  });
  if (!placed.ok || !placed.document) return placed;
  const end = placed.document.timeline.tracks.find((track) => track.id === placed.document!.semantics.primaryNarrativeTrackId)?.clips
    .reduce((last, clip) => Math.max(last, clip.startFrame + clip.durationFrames), 0);
  if (end !== frames[frames.length - 1]) return { ok: false, error: `placed spine ends at frame ${end}, expected ${frames[frames.length - 1]}` };
  return { ...placed, summary: `Laid ${shots.length} shots to the narration` };
}

export interface MontageBeat { index: number; text: string; startSec: number; endSec: number; flex?: number }

export function evenBeats(targetSec: number, beatSec = 2.5): MontageBeat[] {
  const count = Math.max(1, Math.round(targetSec / beatSec));
  const length = targetSec / count;
  return Array.from({ length: count }, (_, index) => ({ index, text: '', startSec: index * length, endSec: (index + 1) * length, flex: Math.min(0.4, length / 4) }));
}

export function narrationBeats(document: EditorDocumentV2): { ok: true; endSec: number; beats: MontageBeat[] } | { ok: false; error: string } {
  const fps = document.canvas.fps;
  const lane = document.timeline.tracks.find((track) => track.role === 'narration' && !track.muted && track.clips.some((clip) => clip.kind === 'audio' && clip.enabled !== false));
  if (!lane) return { ok: false, error: 'no voice-over on the timeline: place the narration first (generate_speech, then add_clips role narration)' };
  const words: { text: string; start: number; end: number }[] = [];
  let endSec = 0;
  for (const clip of [...lane.clips].sort((left, right) => left.startFrame - right.startFrame)) {
    if (clip.kind !== 'audio' || clip.enabled === false) continue;
    const offset = clip.startFrame / fps - clip.sourceInSec;
    const out = clip.sourceOutSec ?? clip.sourceInSec + clip.durationFrames / fps;
    endSec = Math.max(endSec, (clip.startFrame + clip.durationFrames) / fps);
    for (const segment of document.semantics.transcripts[clip.assetId] ?? []) {
      for (const word of segment.words?.length ? segment.words : wordsFromText(segment.text, segment.start, segment.end)) {
        if (word.end <= clip.sourceInSec || word.start >= out) continue;
        words.push({ text: word.text, start: Math.max(word.start, clip.sourceInSec) + offset, end: Math.min(word.end, out) + offset });
      }
    }
  }
  if (!words.length) return { ok: false, error: 'the narration has no transcript yet: read it with get_transcript first' };
  const beats: MontageBeat[] = [];
  let open: typeof words = [];
  const close = () => {
    if (!open.length) return;
    beats.push({ index: beats.length, text: open.map((word) => word.text).join(''), startSec: open[0]!.start, endSec: open[open.length - 1]!.end });
    open = [];
  };
  for (const word of words) {
    open.push(word);
    if (narrationCutSlots([word, word]).length) close();
  }
  close();
  return { ok: true, endSec, beats };
}

export interface MontagePick { beats: [number, number]; assetId: string; source: [number, number]; want?: MontageWant }

export function montageFitFromPicks(
  document: EditorDocumentV2,
  beats: readonly MontageBeat[],
  endSec: number,
  picks: readonly MontagePick[],
  opening?: OpeningRule,
): { ok: true; cuts: MontageCutSlot[]; shots: MontageFitShot[] } | { ok: false; error: string } {
  if (!picks.length) return { ok: false, error: 'no picks' };
  let next = 0;
  for (const [index, pick] of picks.entries()) {
    const [from, to] = pick.beats;
    if (from !== next) return { ok: false, error: `picks[${index}] starts at beat ${from}; beat ${next} comes next (picks cover the beats in order, each beat once)` };
    if (to < from || to >= beats.length) return { ok: false, error: `picks[${index}].beats [${from}, ${to}] is outside beats 0–${beats.length - 1}` };
    const asset = document.assets[pick.assetId];
    if (!asset || asset.kind !== 'video') return { ok: false, error: `picks[${index}].assetId ${pick.assetId} is not a video in this project` };
    const [inSec, outSec] = pick.source;
    if (!(outSec > inSec) || inSec < 0) return { ok: false, error: `picks[${index}].source [${inSec}, ${outSec}] is not a range` };
    const available = asset.metadata.durationSec;
    if (typeof available === 'number' && outSec > available + 1e-3) return { ok: false, error: `picks[${index}].source ends at ${outSec}s; ${pick.assetId} is ${available.toFixed(2)}s long` };
    next = to + 1;
  }
  if (next !== beats.length) return { ok: false, error: `the picks stop at beat ${next - 1}; the narration has ${beats.length} beats (0–${beats.length - 1})` };
  const cuts = picks.slice(0, -1).map((pick) => {
    const last = beats[pick.beats[1]]!;
    const following = beats[pick.beats[1] + 1]!;
    if (last.flex) return { from: last.endSec - last.flex, to: last.endSec + last.flex };
    return { from: last.endSec, to: Math.max(last.endSec, following.startSec) };
  });
  const shots = picks.map((pick, index): MontageFitShot => ({ range: pick.source, ...(pick.want ? { want: pick.want } : {}), ...(index === 0 && opening ? { opening } : {}) }));
  if (endSec <= 0) return { ok: false, error: 'the narration has no length' };
  return { ok: true, cuts, shots };
}
