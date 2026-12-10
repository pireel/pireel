import { coverSceneFromDocument, coverSceneInput } from '@pireel/studio-ui/cover-scene';
import { readDirectorBeats, type DirectorBeatResult } from '@pireel/studio-ui/editing-director-plan';
import type { EditorDocumentV2 } from '@pireel/studio-engine/composition';
import { unfinishedRoughCut, type ChatTask } from '@pireel/studio-ui/chat-task';
import type { EditingEvidence } from '@pireel/studio-ui/first-pass';
import { auditTimeline } from '@pireel/studio-engine/timeline-audit';
import { cutOffFaults } from '@pireel/studio-ui/text-cut-off';
import { contrastNotes, NO_TEXT_FINDINGS, unreadableFaults, type TextOnScreen } from '@pireel/studio-ui/text-contrast';
import { t } from './i18n';

export const EDIT_REVIEW_FEATURES = ['graphics', 'b-roll', 'sound', 'zoom', 'transitions'] as const;
export type EditReviewFeature = typeof EDIT_REVIEW_FEATURES[number];
export interface EditingTaskReview {
  completed: boolean;
  brandApplication?: string;
  cover?: { status: 'generated' | 'blocked' | 'skipped'; reason: string; jobId?: string };
  director?: { revision: number; summary: string; beats: DirectorBeatResult[] };
  items: { feature: EditReviewFeature; status: 'applied' | 'not_needed' | 'blocked'; reason: string; count: number }[];
  notes?: string[];
}
export function requestedEditFeatures(task: ChatTask): EditReviewFeature[] {
  if (task.planned) return EDIT_REVIEW_FEATURES.filter(id => id !== 'transitions' && task.skills.includes(id));
  return EDIT_REVIEW_FEATURES.filter(id => id === 'transitions' ? false : id === 'zoom' ? task.config?.visual?.zoom : task.skills.includes(id) || id === 'graphics' && task.config?.visual?.headlines);
}
export function needsDirectorPlan(task: Pick<ChatTask, 'skills' | 'config'>, start: { oneClick: boolean }): boolean {
  return start.oneClick && requestedEditFeatures(task as ChatTask).length > 0;
}
export function needsEditingReview(task: ChatTask): boolean {
  return taskTakesReview(task) && (!!task.directorPlanRequired || !!task.config?.brand || requestedEditFeatures(task).length > 0 || needsBrandCover(task));
}

export type EditingTaskReviewOutcome = { ok: true; review: EditingTaskReview } | { ok: false; error: string; problems: string[]; missing?: string[] };

function refused(problems: string[], missing: string[] = []): EditingTaskReviewOutcome {
  const error = problems.length === 1 ? problems[0]! : `Fix all of these, then call finish_edit once:\n${problems.map((problem, index) => `${index + 1}. ${problem}`).join('\n')}`;
  return { ok: false, error, problems, ...(missing.length ? { missing } : {}) };
}

export function taskTakesReview(task: ChatTask): boolean {
  return task.mode === 'one-click' || !!task.compose || !!task.planned;
}

export function taskShown(task: ChatTask): boolean {
  return task.mode === 'one-click' || !!task.planned || !!task.roughCut || !!task.fineCut || !!task.review;
}

export function composeReviewPending(task: ChatTask, built: boolean): boolean {
  return !!task.compose && built && !task.review?.completed;
}

export function reviewEditingTask(task: ChatTask, input: Record<string, unknown>, evidence: EditingEvidence, document?: EditorDocumentV2, text: TextOnScreen = NO_TEXT_FINDINGS): EditingTaskReviewOutcome {
  if (!taskTakesReview(task)) return refused(['finish_edit is for a whole-video editing task.']);
  const problems: string[] = [];
  const missing: string[] = [];
  if (evidence.emptyMusicTracks?.length) problems.push(`Remove unused empty music tracks before finishing: ${evidence.emptyMusicTracks.join(', ')}. Create music lanes with actual placed audio, not pending suggestions.`);
  if (unfinishedRoughCut(task)) problems.push('Complete the unfinished rough-cut steps first; preserve completed checkpoints.');
  if (task.compose && document && task.config?.skills.includes('captions') && !documentHasCaptions(document)) problems.push('Captions are switched on for this project but the video has none: lay them with set_captions (from the narration, or its script) before finishing.');
  const findings = document ? auditTimeline(document) : [];
  const faults = [
    ...findings.filter((finding) => finding.severity === 'error').map((finding) => `${finding.message} (clips ${finding.clipIds.slice(0, 4).join(', ')})`),
    ...cutOffFaults(text.cutOff),
    ...unreadableFaults(text.lowContrast),
  ];
  if (faults.length) {
    const shown = faults.slice(0, 12);
    problems.push(`The timeline has faults a viewer sees. Repair them before finishing: ${shown.join('; ')}${faults.length > shown.length ? `; and ${faults.length - shown.length} more` : ''}.`);
  }
  const coverResult = reviewBrandCover(task, input.cover, document);
  if (!coverResult.ok) {
    problems.push(coverResult.error);
    if (coverResult.missing) missing.push(...coverResult.missing);
  }
  const wanted = requestedEditFeatures(task);
  const raw = Array.isArray(input.features) ? input.features as Record<string, unknown>[] : [];
  if (problems.length || !coverResult.ok) return refused(problems, missing);
  const listed = EDIT_REVIEW_FEATURES.filter(feature => wanted.includes(feature) || raw.some(item => item?.feature === feature));
  const read: EditingTaskReview['items'] = listed.map(feature => {
    const row = raw.find(item => item?.feature === feature);
    const count = evidence[feature]?.length ?? 0;
    return { feature, status: row?.status === 'blocked' ? 'blocked' : count ? 'applied' : 'not_needed', reason: typeof row?.reason === 'string' ? row.reason.trim() : '', count };
  });
  const beats = task.directorPlan && document ? readDirectorBeats(task.directorPlan, input, document) : undefined;
  const visuals = read.filter(item => item.feature === 'graphics' || item.feature === 'b-roll');
  const hasVisuals = visuals.some(item => item.count > 0);
  const silent = read.filter(item => wanted.includes(item.feature) && !item.count && !item.reason && !(hasVisuals && visuals.includes(item))).map(item => item.feature);
  const unmade = task.roughCut ? [] : (task.observed ?? []).filter(step => step.status === 'pending' && STEP_NAMES[step.id]).map(step => STEP_NAMES[step.id]!);
  const advice = document && !task.reviewNoted ? [
    ...(silent.length ? [`${silent.join(', ')} ${silent.length > 1 ? 'were' : 'was'} asked for and nothing of it is in the video. If that is your decision, tell the creator why in your reply; otherwise add it.`] : []),
    ...(unmade.length ? [`${unmade.join(', ')} ${unmade.length > 1 ? 'are' : 'is'} switched on for this project and not in the video. If that is your decision, tell the creator why in your reply; otherwise do it.`] : []),
    ...reviewNotes(document), ...findings.filter((finding) => finding.severity === 'warning').slice(0, 8).map((finding) => `Worth a look: ${finding.message}.`),
    ...contrastNotes(text.lowContrast, text.captions),
  ] : [];
  const applied = typeof input.brandApplication === 'string' ? input.brandApplication.trim() : '';
  return { ok: true, review: {
    ...(advice.length ? { notes: advice } : {}),
    completed: read.every(item => item.status !== 'blocked') && (beats?.every(beat => beat.status !== 'blocked') ?? true) && coverResult.cover?.status !== 'blocked',
    items: read, ...(coverResult.cover ? { cover: coverResult.cover } : {}),
    ...(beats ? { director: { revision: task.directorPlan!.revision, summary: '', beats } } : {}),
    ...(applied ? { brandApplication: applied } : {}),
  } };
}

const STEP_NAMES: Partial<Record<string, string>> = { pauses: 'pause trimming', cleanup: 'speech cleanup', captions: 'captions', denoise: 'voice cleanup', logo: 'the brand logo', loudness: 'loudness' };

function reviewNotes(document: EditorDocumentV2): string[] {
  const fps = document.canvas.fps;
  const end = (clips: readonly { startFrame: number; durationFrames: number; enabled?: boolean }[]) => clips.reduce((last, clip) => clip.enabled === false ? last : Math.max(last, clip.startFrame + clip.durationFrames), 0);
  const picture = end(document.timeline.tracks.find(track => track.id === document.semantics.primaryNarrativeTrackId)?.clips ?? []);
  const voice = end(document.timeline.tracks.filter(track => track.role === 'narration' && !track.muted).flatMap(track => track.clips));
  if (!picture || voice - picture < Math.round(fps / 2)) return [];
  const sec = (frames: number) => Math.round(frames / fps * 10) / 10;
  return [`The picture ends at ${sec(picture)}s but the narration runs to ${sec(voice)}s, so its last ${sec(voice - picture)}s plays over no picture. Unless that is intended, extend or add footage to cover it; otherwise tell the user in your reply.`];
}

function documentHasCaptions(document: EditorDocumentV2): boolean {
  const id = document.semantics.managedCaptionTrackId;
  return !!id && !!document.timeline.tracks.find(track => track.id === id)?.clips.length;
}

export function coverStillToRun(task: ChatTask, document: EditorDocumentV2 | undefined, input: Record<string, unknown>): boolean {
  if (!needsBrandCover(task) || !document) return false;
  if (document.semantics.editingSkills && !document.semantics.editingSkills.includes('cover')) return false;
  const declared = (input.cover as { status?: unknown } | undefined)?.status;
  if (declared === 'skipped' || declared === 'blocked') return false;
  return !coverSceneFromDocument(document);
}

export function needsBrandCover(task: ChatTask): boolean {
  return task.mode === 'one-click' && !!(task.config?.skills.includes('cover') || task.skills.includes('cover'));
}

function reviewBrandCover(task: ChatTask, value: unknown, document: EditorDocumentV2 | undefined): { ok: true; cover?: EditingTaskReview['cover'] } | { ok: false; error: string; missing?: string[] } {
  if (!needsBrandCover(task)) return { ok: true };
  if (document?.semantics.editingSkills && !document.semantics.editingSkills.includes('cover')) return { ok: true, cover: { status: 'skipped', reason: t('ui.editingReview.coverOff') } };
  const scene = document ? coverSceneFromDocument(document) : null;
  if (scene) {
    if (scene.phase === 'ready' && scene.images.length && scene.inputFingerprint === coverSceneInput(document!).fingerprint) return { ok: true, cover: { status: 'generated', reason: t('ui.editingReview.coverDone'), jobId: scene.jobId } };
    return { ok: true, cover: { status: 'blocked', reason: scene.phase === 'failed' ? t('ui.editingReview.coverIncomplete') : scene.phase === 'ready' ? t('ui.editingReview.coverStale') : t('ui.editingReview.coverRunning') } };
  }
  if (!value || typeof value !== 'object') return { ok: false, error: 'Call generate_cover for the enabled cover before finishing; no confirmation is needed.', missing: ['cover'] };
  const row = value as Record<string, unknown>;
  const reason = typeof row.reason === 'string' ? row.reason.trim() : '';
  if (reason.length < 8) return { ok: false, error: 'Explain the actual cover outcome.' };
  if (row.status === 'blocked') return { ok: true, cover: { status: 'blocked', reason } };
  if (row.status === 'skipped') {
    if (!/(?:不要|无需|不需要|不用|别)(?:.{0,8})(?:封面|缩略图)|(?:no|without|skip|omit|do not|don’t|don't)(?:.{0,24})(?:cover|thumbnail)/i.test(task.goal)) return { ok: false, error: 'The selected brand includes a cover. Generate it or report blocked; do not silently skip it.' };
    return { ok: true, cover: { status: 'skipped', reason } };
  }
  return { ok: false, error: 'Call generate_cover for the enabled cover before finishing; completion reads its scene. Report blocked only when it cannot run.', missing: ['cover'] };
}
