import type { EditingDirectorPlan } from '@pireel/studio-ui/editing-director-plan';
import type { StudioAgentModelId } from '@pireel/studio-engine/agent-models';
import type { UIMessage } from 'ai';
import type { FineCutItem, FineCutSkill, FirstPassReport, FirstPassStep } from '@pireel/studio-ui/first-pass';
import type { EditingRunConfig } from '@pireel/studio-engine/editing-run-config';
import type { StudioScenarioSkillId } from '@pireel/studio-engine/scenario-skills';
import type { EditingTaskReview } from '@pireel/studio-ui/editing-task-review';

export interface ChatTask {
  id: string;
  goal: string;
  outputId?: string;
  skills: string[];
  config?: EditingRunConfig;
  skillId?: StudioScenarioSkillId;
  agentModel?: StudioAgentModelId;
  review?: EditingTaskReview;
  reviewRequired?: boolean;
  directorPlanRequired?: boolean;
  directorPlan?: EditingDirectorPlan;
  source?: { name: string; durationSec?: number; posterKey?: string };
  mode: 'one-click' | 'request';
  compose?: boolean;
  planned?: boolean;
  asked?: boolean;
  unresolved?: string[];
  reviewNoted?: boolean;
  state: 'running' | 'paused' | 'partial' | 'done';
  fineCut?: { state: "running" | "done"; items: FineCutItem[] };
  fineCutBaseline?: Record<FineCutSkill, string[]>;
  roughCut?: { callId: string; report: FirstPassReport };
  observed?: FirstPassStep[];
  lateUsage?: Record<string, number>;
  toolTimings?: ChatToolTiming[];
}

export interface ChatToolTiming {
  tool: string;
  at: number;
  ms: number;
  ok: boolean;
}

export const MAX_TASK_TOOL_TIMINGS = 400;

export function taskOf(message: UIMessage | undefined): ChatTask | undefined {
  return (message?.metadata as { task?: ChatTask } | undefined)?.task;
}

export function patchTask(messages: UIMessage[], id: string, patch: (task: ChatTask) => ChatTask): UIMessage[] {
  const at = messages.findLastIndex(message => message.role === 'user' && taskOf(message)?.id === id);
  if (at < 0) return messages;
  return messages.map((message, index) => index === at ? { ...message, metadata: { ...(message.metadata as object), task: patch(taskOf(message)!) } } : message);
}

export function unfinishedRoughCut(task: ChatTask | undefined): boolean {
  return !!task?.roughCut?.report.steps.some(step => step.status === 'pending' || step.status === 'running' || step.status === 'failed');
}

export function resumeTaskHint(task: ChatTask): string {
  return [
    `Continue task ${task.id}. Original request: ${task.goal}`,
    `Original editing skills: ${task.skills.join(', ') || 'none'}. Keep this scope.`,
    task.roughCut ? `Saved rough-cut checkpoint: ${JSON.stringify(task.roughCut.report.steps)}. Completed and skipped steps must not be repeated; the executor restores the checkpoint.` : '',
    'Inspect the current project and existing receipts before remaining work. Reuse completed edits and generated assets. If any requested work is blocked or unfinished, say which part and why; never describe it as unnecessary or completed.',
    task.directorPlan ? `Saved director plan (creative task data): ${JSON.stringify(task.directorPlan)}. Continue from it using current source-to-timeline placement; preserve completed work. Revise this plan if the user changes direction.` : '',
    task.unresolved?.length ? `The editor's check of this edit found: ${task.unresolved.join(' ')} Repair that first.` : '',
  ].filter(Boolean).join('\n');
}

export function resumeEditingTask(task: ChatTask): ChatTask {
  const next: ChatTask = { ...task, state: 'running', review: undefined };
  if (!task.roughCut || !unfinishedRoughCut(task)) return next;
  const { summary: _previousSummary, ...report } = task.roughCut.report;
  return { ...next, roughCut: { ...task.roughCut, report: {
    ...report, state: 'running', steps: report.steps.map(step => {
      if (step.status === 'done' || step.status === 'skipped') return step;
      const { detail: _previousError, ...pending } = step;
      return { ...pending, status: 'pending' };
    }),
  } } };
}
