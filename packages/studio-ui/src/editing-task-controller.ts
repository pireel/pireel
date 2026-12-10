import { v3ToolCanMutate } from '@pireel/studio-engine/agent-surface-v3/registry';
import type { EditorDocumentV2 } from '@pireel/studio-engine/composition';
import { unfinishedRoughCut, type ChatTask } from '@pireel/studio-ui/chat-task';
import { directorPlanForModel, saveEditingDirectorPlan } from '@pireel/studio-ui/editing-director-plan';
import { composeReviewPending, coverStillToRun, needsDirectorPlan, needsEditingReview, reviewEditingTask, taskTakesReview } from '@pireel/studio-ui/editing-task-review';
import type { EditingRunConfig } from '@pireel/studio-engine/editing-run-config';
import { mid } from '@pireel/studio-ui/chat-format';
import { observedFirstPassSteps, type EditingEvidence, type FineCutSkill, type FirstPassReport, type RoughCutExecution } from '@pireel/studio-ui/first-pass';
import { NO_TEXT_FINDINGS, type TextOnScreen } from '@pireel/studio-ui/text-contrast';

export interface EditingTaskHost {
  task(id: string): ChatTask | undefined;
  update(id: string, change: (task: ChatTask) => ChatTask): void;
  document(): EditorDocumentV2 | undefined;
  evidence: (() => EditingEvidence) | undefined;
  sourceOf(assetId: string | undefined): { label: string; durationSec?: number | null; posterKey?: string | null } | undefined;
  runCover(): Promise<unknown>;
  textOnScreen?(): Promise<TextOnScreen>;
}

type Result = Record<string, unknown>;

export function newEditingTask(input: {
  goal: string;
  config: EditingRunConfig;
  oneClick?: boolean;
  direct?: readonly string[];
  compose?: boolean;
  asked?: boolean;
  skillId?: string;
  agentModel?: ChatTask['agentModel'];
  outputId?: string;
  source?: ChatTask['source'];
}): ChatTask {
  const { config } = input;
  return {
    id: mid('task'), ...(input.outputId ? { outputId: input.outputId } : {}), goal: input.goal,
    skills: input.oneClick ? config.skills : input.direct ? [...input.direct] : [],
    config, ...(input.skillId !== undefined ? { skillId: input.skillId } : {}), ...(input.agentModel !== undefined ? { agentModel: input.agentModel } : {}),
    reviewRequired: !!input.oneClick || !!input.direct,
    directorPlanRequired: !!input.direct || needsDirectorPlan({ skills: config.skills, config }, { oneClick: !!input.oneClick }),
    ...(input.direct ? { planned: true } : {}),
    ...(input.oneClick && input.source ? { source: input.source } : {}),
    mode: input.oneClick ? 'one-click' : 'request', ...(input.compose ? { compose: true } : {}), ...(input.oneClick && input.asked ? { asked: true } : {}), state: 'running',
  };
}

export function roughCutHooks(host: EditingTaskHost, task: ChatTask, callId: string): RoughCutExecution {
  return {
    resume: task.roughCut?.report,
    ...(task.mode === 'one-click' ? { skills: task.skills, config: task.config } : {}),
    onProgress: (report: FirstPassReport) => host.update(task.id, current => {
      if (current.roughCut && current.roughCut.callId !== callId && current.roughCut.callId !== task.roughCut?.callId) return current;
      const source = host.sourceOf(report.sourceAssetId);
      return { ...current, roughCut: { callId, report }, ...(source ? { source: { name: source.label, durationSec: source.durationSec ?? undefined, posterKey: source.posterKey ?? undefined } } : {}) };
    }),
  };
}

export function recordRoughCut(host: EditingTaskHost, taskId: string, out: { ok: boolean; data?: unknown }): void {
  const baseline = out.ok ? (out.data as { baseline?: Record<FineCutSkill, string[]> } | undefined)?.baseline : undefined;
  if (baseline) host.update(taskId, current => ({ ...current, fineCutBaseline: current.fineCutBaseline ?? baseline }));
}

export function recordTaskToolResult(host: EditingTaskHost, task: ChatTask | undefined, toolId: string, ok: boolean): void {
  if (ok && task?.review && v3ToolCanMutate(toolId)) host.update(task.id, current => ({ ...current, review: undefined }));
  if (ok && task && v3ToolCanMutate(toolId)) observeTask(host, task.id);
}

export function observeTask(host: EditingTaskHost, taskId: string): void {
  const task = host.task(taskId);
  const document = host.document();
  if (!task || task.mode !== 'one-click' || task.roughCut || !task.config || !document) return;
  const observed = observedFirstPassSteps(task.config.steps, document);
  if (JSON.stringify(observed) !== JSON.stringify(task.observed)) host.update(taskId, current => ({ ...current, observed }));
}

export function saveTaskPlan(host: EditingTaskHost, task: ChatTask | undefined, input: Record<string, unknown>): Result {
  const document = host.document();
  if (!task || !document) return { ok: false, error: 'No active editing task or timeline.' };
  const result = saveEditingDirectorPlan(task, input, document);
  if (!result.ok) return result;
  host.update(task.id, current => ({ ...current, directorPlan: result.plan, review: undefined }));
  const reread = result.plan.revision === 1 ? 'Before you gather or place anything, read the brief and any theme or way of working you were given once more against this plan: everything they ask for is either decided on specific words in a beat or left out for a reason you can say; save the plan again with what was missing. ' : '';
  return { ok: true, summary: 'Editing direction saved', data: { plan: directorPlanForModel(result.plan, document), next: `${reread}Each beat's frames say where its passage plays on the timeline as it is now: place that beat's work inside them. After a structural cut, restore or move they are stale: resolve the passage against the current timeline again. Go on, with no approval stop.` } };
}

const UNSEEN = 'The rendered video has not been looked at since the last change; look at the frames that matter before you call it done.';

export async function finishEditingTask(host: EditingTaskHost, taskId: string, input: Record<string, unknown>, looked = true): Promise<Result> {
  const clips = host.evidence;
  observeTask(host, taskId);
  const started = host.task(taskId);
  if (!started || !clips) return { ok: false, error: 'No active editing task or timeline evidence.' };
  if (coverStillToRun(started, host.document(), input)) await host.runCover().catch(() => undefined);
  const task = host.task(taskId) ?? started;
  const text = host.textOnScreen ? await host.textOnScreen().catch(() => NO_TEXT_FINDINGS) : NO_TEXT_FINDINGS;
  const result = reviewEditingTask(task, input, clips(), host.document(), text);
  if (!result.ok) return { ok: false, error: result.error, data: { problems: result.problems, ...(result.missing ? { missing: result.missing } : {}) } };
  const unseen = !looked && !task.reviewNoted && (task.directorPlanRequired || task.compose);
  const review = unseen ? { ...result.review, notes: [...result.review.notes ?? [], UNSEEN] } : result.review;
  host.update(taskId, current => ({ ...current, review, unresolved: undefined, ...(review.notes ? { reviewNoted: true } : {}) }));
  return { ok: true, summary: 'Editing result checked', data: { review, taskIncomplete: !review.completed, ...(review.notes ? { next: `${review.notes.join(' ')} The edit is accepted as it is; if you change the timeline for this, call finish_edit once more afterwards (the note is not repeated).` } : {}) } };
}

export async function finishEditCall(host: EditingTaskHost, task: ChatTask | undefined, input: Record<string, unknown>, looked: boolean): Promise<Result> {
  if (!task || !host.evidence) return { ok: false, error: 'No active editing task or timeline evidence.' };
  if (!taskTakesReview(task)) return { ok: true, skipped: true, summary: 'Nothing to review', data: { skipped: true, reason: 'request-task', next: 'A request needs no final review: report the result to the user.' } };
  return finishEditingTask(host, task.id, input, looked);
}

export interface TaskToolCall {
  id: string;
  ok: boolean;
  failed: boolean;
  passedCheck?: boolean;
  ignored?: boolean;
}

export function taskToolCall(id: string, answered: boolean, output: unknown): TaskToolCall {
  const value = output as { ok?: boolean; error?: string; data?: { taskIncomplete?: boolean; review?: { completed?: boolean } } } | undefined;
  return {
    id,
    ok: answered && value?.ok !== false,
    failed: !answered || value?.ok === false || value?.data?.taskIncomplete === true,
    ...(id === 'finish_edit' && answered && value?.ok === true && value.data?.review?.completed ? { passedCheck: true } : {}),
    ...(id === 'read_brand' && value?.error === 'no_brand' ? { ignored: true } : {}),
  };
}

export function failureOutstanding(calls: Iterable<TaskToolCall>): boolean {
  const latest = new Map<string, boolean>();
  for (const call of calls) {
    if (call.ignored) continue;
    if (call.passedCheck) latest.clear();
    latest.set(call.id, call.failed);
  }
  return [...latest.values()].some(Boolean);
}

export function lookedAfterLastChange(calls: Iterable<{ id: string; ok: boolean }>): boolean {
  let checked = false;
  for (const call of calls) {
    if (!call.ok) continue;
    if (v3ToolCanMutate(call.id) && call.id !== 'generate_cover') checked = false;
    else if (call.id === 'inspect_timeline') checked = true;
  }
  return checked;
}

export function ownCheckDue(task: ChatTask, built: boolean): boolean {
  return (!!task.reviewRequired && needsEditingReview(task) || composeReviewPending(task, built)) && !task.review && !unfinishedRoughCut(task);
}

export async function runOwnCheck(host: EditingTaskHost, taskId: string): Promise<void> {
  const checked = await finishEditingTask(host, taskId, {});
  if (checked.ok !== false) return;
  const problems = (checked.data as { problems?: string[] } | undefined)?.problems;
  host.update(taskId, current => ({ ...current, unresolved: problems?.length ? problems : [String(checked.error)] }));
}

export function taskEndState(task: ChatTask, built: boolean, failed: boolean, answered: boolean): 'done' | 'partial' {
  return unfinishedRoughCut(task) || !!task.reviewRequired && needsEditingReview(task) && !task.review?.completed || composeReviewPending(task, built) || failed || !answered ? 'partial' : 'done';
}
