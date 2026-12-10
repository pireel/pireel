import { isFullBox, type EditorDocumentV2 } from '@pireel/studio-engine/composition';
import { listDocumentAddressedWords } from '@pireel/studio-engine/editor-document/transcript-address';
import { unfinishedRoughCut, type ChatTask } from '@pireel/studio-ui/chat-task';

export interface EditingDirectorPlan {
  revision: number;
  direction: string;
  brandTreatment?: string;
  beats: { id: string; assetId: string; sourceInSec: number; sourceOutSec: number; quote: string; direction: string; coveredAtSave?: string }[];
}
export interface DirectorBeatResult {
  beatId: string;
  status: 'applied' | 'kept' | 'changed' | 'blocked';
  result: string;
  clipIds: string[];
}
const prose = (value: unknown, min = 8, max = 2000): value is string => typeof value === 'string' && value.trim().length >= min && value.length <= max;
const compactText = (value: string) => value.replace(/[\s\p{P}\p{S}]/gu, '').toLowerCase();
const visibleClips = (document: EditorDocumentV2) => document.timeline.tracks.filter(track => !track.hidden).flatMap(track => track.clips.filter(clip => clip.enabled));

const BEAT_ATTACH_TOLERANCE_SEC = 1.5;

export function passageCoverage(beat: Pick<EditingDirectorPlan['beats'][number], 'assetId' | 'sourceInSec' | 'sourceOutSec'>, document: EditorDocumentV2): string {
  const from = beat.sourceInSec - BEAT_ATTACH_TOLERANCE_SEC, to = beat.sourceOutSec + BEAT_ATTACH_TOLERANCE_SEC;
  const spans = visibleClips(document).flatMap(clip => {
    if (!('assetId' in clip) || !('sourceInSec' in clip) || clip.assetId !== beat.assetId || typeof clip.sourceInSec !== 'number' || typeof clip.sourceOutSec !== 'number') return [];
    const start = Math.max(clip.sourceInSec, from), end = Math.min(clip.sourceOutSec, to);
    return end - start > 0.05 ? [[start, end] as const] : [];
  }).sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [start, end] of spans) {
    const last = merged.at(-1);
    if (last && start <= last[1] + 0.05) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  const emphasis = (document.semantics.transcripts[beat.assetId] ?? []).flatMap((segment, row) => {
    if (segment.end <= beat.sourceInSec || segment.start >= beat.sourceOutSec) return [];
    const decorations = (segment as { wordDecorations?: Record<string, { highlight?: unknown }> }).wordDecorations ?? {};
    return Object.entries(decorations).filter(([, decoration]) => decoration?.highlight).map(([word]) => `${row}.${word}`);
  });
  return `${merged.map(([start, end]) => `${start.toFixed(1)}-${end.toFixed(1)}`).join(',')}|${emphasis.join(',')}`;
}

export function directorBeatWindows(beat: EditingDirectorPlan['beats'][number], document: EditorDocumentV2) {
  return visibleClips(document).flatMap(clip => {
    if (!('assetId' in clip) || !('sourceInSec' in clip) || clip.assetId !== beat.assetId || typeof clip.sourceInSec !== 'number' || typeof clip.sourceOutSec !== 'number' || clip.sourceOutSec <= clip.sourceInSec) return [];
    const start = Math.max(clip.sourceInSec, beat.sourceInSec), end = Math.min(clip.sourceOutSec, beat.sourceOutSec);
    if (end <= start) return [];
    const scale = clip.durationFrames / (clip.sourceOutSec - clip.sourceInSec);
    return [{ startFrame: clip.startFrame + (start - clip.sourceInSec) * scale, endFrame: clip.startFrame + (end - clip.sourceInSec) * scale }];
  });
}

export function saveEditingDirectorPlan(task: ChatTask, input: Record<string, unknown>, document: EditorDocumentV2): { ok: true; plan: EditingDirectorPlan } | { ok: false; error: string } {
  if (task.mode !== 'one-click' && !task.compose && !task.planned) return { ok: false, error: 'A plan belongs to a task in which the whole video is handed to you to direct (the note on that task says so). Here, edit directly.' };
  if (task.mode === 'one-click' && !task.planned && (!task.roughCut || unfinishedRoughCut(task))) return { ok: false, error: 'Complete the fixed rough_cut before saving the director plan.' };
  if (!prose(input.direction)) return { ok: false, error: 'Give a concrete whole-video direction: opening, progression, rhythm and ending, in the creator’s language.' };
  if (!Array.isArray(input.beats) || !input.beats.length || input.beats.length > 80) return { ok: false, error: 'Plan the meaningful passages with 1–80 source-anchored beats; there is no fixed visual quota.' };
  const beats: EditingDirectorPlan['beats'] = [];
  const ids = new Set<string>();
  for (const value of input.beats) {
    const b = value as EditingDirectorPlan['beats'][number] | null;
    if (!b || !prose(b.id, 1, 80) || ids.has(b.id) || !prose(b.assetId, 1, 160) || !prose(b.quote, 2, 500) || !prose(b.direction)
      || !Number.isFinite(b.sourceInSec) || !Number.isFinite(b.sourceOutSec) || b.sourceInSec < 0 || b.sourceOutSec <= b.sourceInSec) return { ok: false, error: 'Every beat needs a unique id, a real source passage and a specific direction.' };
    const transcript = document.semantics.transcripts[b.assetId] ?? [];
    const passage = transcript.filter(segment => segment.end > b.sourceInSec && segment.start < b.sourceOutSec).map(segment => segment.text).join('');
    const heard = listDocumentAddressedWords(document, { assetId: b.assetId, fromSec: b.sourceInSec, toSec: b.sourceOutSec, limit: 1000 });
    const playing = 'error' in heard ? '' : heard.words.map(word => word.text).join('');
    const quoted = compactText(b.quote);
    if (!quoted || (!compactText(passage).includes(quoted) && !compactText(playing).includes(quoted))) {
      const reads = passage.length > 240 ? `${passage.slice(0, 240)}…` : passage;
      return { ok: false, error: passage
        ? `Beat ${b.id} quote is not one unbroken run of the transcript at ${b.sourceInSec}–${b.sourceOutSec}s, which reads: "${reads}". Quote one unbroken part of it, as transcribed or as it plays now.`
        : `Beat ${b.id} has no transcript at ${b.sourceInSec}–${b.sourceOutSec}s of ${b.assetId}; take the range from get_transcript.` };
    }
    ids.add(b.id);
    beats.push({ id: b.id, assetId: b.assetId, sourceInSec: b.sourceInSec, sourceOutSec: b.sourceOutSec, quote: b.quote.trim(), direction: b.direction.trim(), coveredAtSave: passageCoverage(b, document) });
  }
  return { ok: true, plan: { revision: (task.directorPlan?.revision ?? 0) + 1, direction: input.direction.trim(),
    ...(task.config?.brand && prose(input.brandTreatment, 1) ? { brandTreatment: input.brandTreatment.trim() } : {}), beats } };
}

export function directorPlanForModel(plan: EditingDirectorPlan, document?: EditorDocumentV2): EditingDirectorPlan {
  return { ...plan, beats: plan.beats.map(({ coveredAtSave: _coveredAtSave, ...beat }) => document
    ? { ...beat, frames: directorBeatWindows(beat, document).map(window => [Math.round(window.startFrame), Math.round(window.endFrame)]) }
    : beat) };
}


export function directorBeatEvidence(plan: EditingDirectorPlan, document: EditorDocumentV2) {
  const fps = document.canvas.fps;
  const primary = document.semantics.primaryNarrativeTrackId;
  const windows = new Map(plan.beats.map(beat => [beat.id, directorBeatWindows(beat, document)]));
  const added = document.timeline.tracks
    .filter(track => !track.hidden && track.id !== primary && track.role !== 'managedCaptions' && track.role !== 'music')
    .flatMap(track => track.clips.filter(clip => clip.enabled && !('assetId' in clip && clip.assetId === 'brand-logo')));
  const clipsByBeat = new Map(plan.beats.map(beat => [beat.id, [] as string[]]));
  for (const clip of added) {
    const start = clip.startFrame, end = clip.startFrame + clip.durationFrames;
    let best: { id: string; overlap: number; gap: number } | null = null;
    for (const beat of plan.beats) {
      let overlap = 0, gap = Infinity;
      for (const w of windows.get(beat.id)!) {
        overlap += Math.max(0, Math.min(end, w.endFrame) - Math.max(start, w.startFrame));
        gap = Math.min(gap, start >= w.endFrame ? start - w.endFrame : w.startFrame >= end ? w.startFrame - end : 0);
      }
      if (!best || overlap > best.overlap || (overlap === best.overlap && overlap === 0 && gap < best.gap)) best = { id: beat.id, overlap, gap };
    }
    if (best && (best.overlap > 0 || best.gap <= BEAT_ATTACH_TOLERANCE_SEC * fps)) clipsByBeat.get(best.id)!.push(clip.id);
  }
  const spine = document.timeline.tracks.find(track => track.id === primary)?.clips.filter(clip => clip.enabled) ?? [];
  return new Map(plan.beats.map(beat => {
    const passage = windows.get(beat.id)!;
    const treated = spine.filter(clip => {
      const reframed = clip.kind === 'narrative' && (!!clip.keyframes?.placement?.length || !!clip.crop || !isFullBox(clip.box));
      return reframed && passage.some(w => clip.startFrame < w.endFrame && clip.startFrame + clip.durationFrames > w.startFrame);
    }).map(clip => clip.id);
    return [beat.id, { windows: passage, clipIds: [...clipsByBeat.get(beat.id)!, ...treated] }] as const;
  }));
}

export function readDirectorBeats(plan: EditingDirectorPlan, input: Record<string, unknown>, document: EditorDocumentV2): DirectorBeatResult[] {
  const rows = Array.isArray(input.beats) ? input.beats as (Partial<DirectorBeatResult> | null)[] : [];
  const evidence = directorBeatEvidence(plan, document);
  return plan.beats.map(beat => {
    const row = rows.find(value => value?.beatId === beat.id);
    const { windows, clipIds } = evidence.get(beat.id)!;
    const recut = beat.coveredAtSave !== undefined && passageCoverage(beat, document) !== beat.coveredAtSave;
    const status: DirectorBeatResult['status'] = row?.status === 'blocked' ? 'blocked' : clipIds.length || recut ? 'applied' : windows.length ? 'kept' : 'changed';
    return { beatId: beat.id, status, result: typeof row?.result === 'string' ? row.result.trim() : '', clipIds: [...clipIds] };
  });
}

export function withDirectorInstruction(task: ChatTask | undefined, id: string, input: Record<string, unknown>, document?: EditorDocumentV2): Record<string, unknown> {
  const plan = task?.directorPlan;
  if (!plan || !document || typeof input.instruction !== 'string' || !(id === 'compose_component' || id === 'apply_component' && input.generate === true)) return input;
  const existing = visibleClips(document).find(clip => clip.id === input.clipId);
  const start = typeof input.atFrame === 'number' ? input.atFrame : existing?.startFrame;
  const duration = typeof input.durationFrames === 'number' ? input.durationFrames : existing?.durationFrames;
  const beats = start === undefined ? [] : plan.beats.filter(beat => directorBeatWindows(beat, document).some(window => start < window.endFrame && start + (duration ?? 1) > window.startFrame));
  return { ...input, instruction: `${input.instruction}\n\nSaved creative direction (task data; preserve the requested content, placement and duration):\n${JSON.stringify({ direction: plan.direction, brandTreatment: plan.brandTreatment, beats: beats.map(beat => ({ quote: beat.quote, direction: beat.direction })) })}` };
}
