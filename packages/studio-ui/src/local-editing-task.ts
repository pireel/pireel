'use client';

import type { EditorDocumentV2 } from '@pireel/studio-engine/composition';
import { resolveEditingRunConfig } from '@pireel/studio-engine/editing-run-config';
import type { PlaybookSnapshot } from '@pireel/studio-engine/project-brand-metadata';
import type { StudioToolResult } from '@pireel/studio-engine/prompts';
import { mid } from '@pireel/studio-ui/chat-format';
import { t } from '@pireel/studio-ui/i18n';
import { resumeEditingTask, resumeTaskHint, type ChatTask } from '@pireel/studio-ui/chat-task';
import { withDirectorInstruction } from '@pireel/studio-ui/editing-director-plan';
import {
  finishEditCall, lookedAfterLastChange, newEditingTask, observeTask, ownCheckDue, recordRoughCut, recordTaskToolResult,
  failureOutstanding, roughCutHooks, runOwnCheck, saveTaskPlan, taskEndState, taskToolCall, type EditingTaskHost, type TaskToolCall,
} from '@pireel/studio-ui/editing-task-controller';
import { documentIsEdited, type EditingEvidence, type RoughCutExecution } from '@pireel/studio-ui/first-pass';
import type { TextOnScreen } from '@pireel/studio-ui/text-contrast';

export interface LocalTaskEditor {
  document(): EditorDocumentV2 | undefined;
  evidence: (() => EditingEvidence) | undefined;
  setup(): { brand?: PlaybookSnapshot | null; skills?: readonly string[] };
  hasMedia(): boolean;
  source(): ChatTask['source'] | undefined;
  sourceOf(assetId: string | undefined): { label: string; durationSec?: number | null; posterKey?: string | null } | undefined;
  runCover(): Promise<unknown>;
  textOnScreen?(): Promise<TextOnScreen>;
}

export type LocalTaskStart = 'request' | 'first-edit' | 'home';

interface Entry { task: ChatTask; calls: TaskToolCall[] }

const editors = new Map<string, LocalTaskEditor>();
const entries = new Map<string, Entry>();
const running = new Set<string>();
const sessions = new Map<string, { projectId: string; conversation: string }>();
const listeners = new Set<() => void>();
const notify = () => { for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const keyOf = (projectId: string, conversation: string) => `${projectId}\n${conversation}`;

export function serveLocalEditingTasks(projectId: string, editor: LocalTaskEditor): () => void {
  editors.set(projectId, editor);
  return () => { if (editors.get(projectId) === editor) editors.delete(projectId); };
}

export const subscribeLocalEditingTasks = subscribe;

export function localEditingDocument(projectId: string): EditorDocumentV2 | undefined {
  return editors.get(projectId)?.document();
}

export function localEditingTask(projectId: string, conversation: string): ChatTask | null {
  return entries.get(keyOf(projectId, conversation))?.task ?? null;
}

const startedBySwitches = (goal: string) => goal.trim().startsWith(t('chatGen.editWithSwitches'));

const UNCHANGED = 'The video is unchanged: none of the editing switched on for this project has been done.';

function asTyped(task: ChatTask): ChatTask {
  if (task.mode !== 'one-click' || task.roughCut || task.state !== 'partial' || task.unresolved?.[0] !== UNCHANGED || startedBySwitches(task.goal)) return task;
  return { ...task, mode: 'request', reviewRequired: false, state: 'done', unresolved: [] };
}

export function restoreLocalEditingTask(projectId: string, conversation: string, task: ChatTask | null): void {
  const key = keyOf(projectId, conversation);
  if (task && entries.get(key)?.task.id === task.id) return;
  if (task) entries.set(key, { task: asTyped(task), calls: [] });
  else if (!entries.delete(key)) return;
  notify();
}

export function bindLocalEditingSession(projectId: string, conversation: string, sessionId: string): () => void {
  const bound = { projectId, conversation };
  sessions.set(sessionId, bound);
  return () => { if (sessions.get(sessionId) === bound) sessions.delete(sessionId); };
}

function turnStarted(projectId: string, conversation: string): void {
  running.add(keyOf(projectId, conversation));
}

function turnEnded(projectId: string, conversation: string): void {
  running.delete(keyOf(projectId, conversation));
}

function conversationOf(projectId: string, sessionId: string | undefined): string | undefined {
  const bound = sessionId === undefined ? undefined : sessions.get(sessionId);
  if (!bound || bound.projectId !== projectId || !running.has(keyOf(projectId, bound.conversation))) return undefined;
  return bound.conversation;
}

function host(projectId: string, conversation: string): EditingTaskHost | null {
  const editor = editors.get(projectId);
  if (!editor) return null;
  const key = keyOf(projectId, conversation);
  return {
    task: (id) => { const entry = entries.get(key); return entry?.task.id === id ? entry.task : undefined; },
    update: (id, change) => {
      const entry = entries.get(key);
      if (entry?.task.id !== id) return;
      entries.set(key, { ...entry, task: change(entry.task) });
      notify();
    },
    document: () => editor.document(),
    get evidence() { return editor.evidence; },
    sourceOf: (assetId) => editor.sourceOf(assetId),
    runCover: () => editor.runCover(),
    ...(editor.textOnScreen ? { textOnScreen: () => editor.textOnScreen!() } : {}),
  };
}

export function beginLocalEditingTask(projectId: string, conversation: string, goal: string, start: LocalTaskStart): ChatTask | null {
  turnStarted(projectId, conversation);
  const editor = editors.get(projectId);
  if (!editor) return null;
  const setup = editor.setup();
  const config = resolveEditingRunConfig({ brand: setup.brand ?? null, ...(setup.skills ? { skills: setup.skills } : {}) });
  const oneClick = start === 'first-edit' || (start === 'home' && config.skills.length > 0 && startedBySwitches(goal));
  const document = editor.document();
  const compose = !oneClick && !!document
    && !document.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId)?.clips.length
    && (Object.keys(document.assets).length > 0 || editor.hasMedia());
  const source = editor.source();
  const asked = start !== 'request' && !!goal.trim() && goal.trim() !== t('chatGen.editWithSwitches');
  const task = newEditingTask({ goal, config, oneClick, compose, asked, ...(source ? { source } : {}) });
  entries.set(keyOf(projectId, conversation), { task, calls: [] });
  const taskHost = host(projectId, conversation);
  if (taskHost) observeTask(taskHost, task.id);
  notify();
  return entries.get(keyOf(projectId, conversation))!.task;
}

export function carryOnLocalEditingTask(projectId: string, conversation: string): ChatTask | null {
  turnStarted(projectId, conversation);
  const key = keyOf(projectId, conversation);
  const entry = entries.get(key);
  if (!entry) return null;
  if (entry.task.state === 'running') return entry.task;
  const task: ChatTask = { ...entry.task, state: 'running' };
  entries.set(key, { ...entry, task });
  notify();
  return task;
}

export function continueLocalEditingTask(projectId: string, conversation: string): string | null {
  const key = keyOf(projectId, conversation);
  const entry = entries.get(key);
  if (!entry) return null;
  turnStarted(projectId, conversation);
  const task = resumeEditingTask(entry.task);
  entries.set(key, { ...entry, task });
  notify();
  return resumeTaskHint(entry.task);
}

export function localEditingTurnRuns(projectId: string, conversation: string): void {
  turnStarted(projectId, conversation);
}

export async function runLocalTaskTool(
  projectId: string,
  sessionId: string | undefined,
  name: string,
  args: Record<string, unknown>,
  run: (args: Record<string, unknown>, roughCut?: RoughCutExecution) => Promise<StudioToolResult>,
): Promise<StudioToolResult> {
  const conversation = conversationOf(projectId, sessionId);
  const key = conversation === undefined ? null : keyOf(projectId, conversation);
  const entry = key ? entries.get(key) : undefined;
  const taskHost = conversation === undefined ? null : host(projectId, conversation);
  if (name === 'save_edit_plan' || name === 'finish_edit') {
    if (!key || !entry || !taskHost) return { ok: false, error: 'No whole-video editing task is running in this conversation: this call is for one.' };
    const out = (name === 'save_edit_plan'
      ? saveTaskPlan(taskHost, entry.task, args)
      : await finishEditCall(taskHost, entry.task, args, lookedAfterLastChange(entry.calls))) as unknown as StudioToolResult;
    entries.get(key)?.calls.push(taskToolCall(name, true, out));
    return out;
  }
  if (!key || !entry || !taskHost) return run(args);
  const task = entry.task;
  const roughCut = name === 'rough_cut' ? roughCutHooks(taskHost, task, mid('call')) : undefined;
  let out: StudioToolResult;
  try {
    out = await run(withDirectorInstruction(task, name, args, taskHost.document()), roughCut);
  } catch (error) {
    entries.get(key)?.calls.push(taskToolCall(name, false, undefined));
    throw error;
  }
  if (name === 'rough_cut') recordRoughCut(taskHost, task.id, out);
  recordTaskToolResult(taskHost, entries.get(key)?.task ?? task, name, out.ok);
  entries.get(key)?.calls.push(taskToolCall(name, true, out));
  return out;
}

export async function endLocalEditingTurn(projectId: string, conversation: string, ended: { answered: boolean }): Promise<void> {
  turnEnded(projectId, conversation);
  const taskHost = host(projectId, conversation);
  const key = keyOf(projectId, conversation);
  const task = entries.get(key)?.task;
  if (!taskHost || !task) return;
  const document = taskHost.document();
  const built = !!document && documentIsEdited(document);
  const failed = () => failureOutstanding(entries.get(key)?.calls ?? []);
  observeTask(taskHost, task.id);
  if (ownCheckDue(task, built) && ended.answered && !failed()) await runOwnCheck(taskHost, task.id);
  const after = entries.get(key)?.task;
  if (after?.id !== task.id) return;
  if (after.mode === 'one-click' && !after.roughCut && !built && Object.values(after.config?.steps ?? {}).some(Boolean)) {
    taskHost.update(task.id, (current) => ({ ...current, state: 'partial', unresolved: [UNCHANGED] }));
    return;
  }
  const state = taskEndState(after, built, failed(), ended.answered);
  taskHost.update(task.id, (current) => ({ ...current, state }));
}
