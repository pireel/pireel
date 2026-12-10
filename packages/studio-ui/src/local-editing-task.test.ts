import { beforeEach, describe, expect, it } from 'vitest';
import { t } from '@pireel/studio-ui/i18n';
import { emptyComposition } from '@pireel/studio-engine/composition-core';
import { compositionToEditorDocument } from '@pireel/studio-engine/project-document';
import type { StudioToolResult } from '@pireel/studio-engine/prompts';
import { failureOutstanding, lookedAfterLastChange, taskToolCall } from './editing-task-controller';
import { fineCutClipIds, type FirstPassReport, type RoughCutExecution } from './first-pass';
import { taskShown } from './editing-task-review';
import type { CutOffGraphic } from './text-cut-off';
import type { CaptionContrast, LowContrastGraphic } from './text-contrast';
import { beginLocalEditingTask, bindLocalEditingSession, carryOnLocalEditingTask, endLocalEditingTurn, localEditingTask, restoreLocalEditingTask, runLocalTaskTool, serveLocalEditingTasks } from './local-editing-task';

const document = compositionToEditorDocument({ projectId: 'p1', composition: emptyComposition() }).document;

function serve(options: { skills?: string[]; media?: boolean; document?: typeof document; cutOff?: () => CutOffGraphic[]; lowContrast?: () => LowContrastGraphic[]; captions?: CaptionContrast[] } = {}) {
  const shown = options.document ?? document;
  return serveLocalEditingTasks('p1', {
    document: () => shown,
    evidence: () => fineCutClipIds(shown),
    setup: () => (options.skills ? { skills: options.skills } : {}),
    hasMedia: () => !!options.media,
    source: () => ({ name: 'Talk.mov', durationSec: 60 }),
    sourceOf: (assetId) => (assetId === 'a1' ? { label: 'Talk.mov', durationSec: 60 } : undefined),
    runCover: async () => undefined,
    ...(options.cutOff || options.lowContrast || options.captions ? { textOnScreen: async () => ({ cutOff: options.cutOff?.() ?? [], lowContrast: options.lowContrast?.() ?? [], captions: options.captions ?? [] }) } : {}),
  });
}

describe('a local agent\'s editing task', () => {
  let stop = () => {};
  const run = async (_args: Record<string, unknown>, roughCut?: RoughCutExecution): Promise<StudioToolResult> => {
    roughCut?.onProgress?.({ state: 'done', steps: [{ id: 'cleanup', status: 'done' }], credits: 0, sourceAssetId: 'a1' } as unknown as FirstPassReport);
    return { ok: true, summary: 'done' };
  };
  const unbind: Array<() => void> = [];
  beforeEach(async () => {
    stop();
    unbind.splice(0).forEach((done) => done());
    unbind.push(bindLocalEditingSession('p1', 'a', 'sa'), bindLocalEditingSession('p1', 'b', 'sb'));
    for (const conversation of ['a', 'b']) {
      await endLocalEditingTurn('p1', conversation, { answered: true });
      restoreLocalEditingTask('p1', conversation, null);
    }
  });

  it('starts as Studio Chat\'s would: a first edit is a whole edit, a request on an empty track with media builds one', () => {
    stop = serve({ skills: ['rough-cut', 'captions'], media: true });
    expect(beginLocalEditingTask('p1', 'a', 'Edit it', 'first-edit')).toMatchObject({ mode: 'one-click', reviewRequired: true, source: { name: 'Talk.mov' } });
    expect(beginLocalEditingTask('p1', 'a', 'Make a promo', 'request')).toMatchObject({ mode: 'request', compose: true, reviewRequired: false });
    expect(beginLocalEditingTask('p1', 'a', 'Edit it\nKeep it short', 'home')).toMatchObject({ mode: 'request' });
    expect(beginLocalEditingTask('p1', 'a', 'Keep it short', 'home')).toMatchObject({ mode: 'request' });
    expect(beginLocalEditingTask('p1', 'a', t('chatGen.editWithSwitches'), 'home')).not.toHaveProperty('asked');
    expect(beginLocalEditingTask('p2', 'a', 'Edit it', 'first-edit')).toBeNull();
  });

  it('takes a rough cut\'s progress, and answers the plan and the check only for a task', async () => {
    stop = serve({ skills: ['rough-cut'] });
    expect(await runLocalTaskTool('p1', 'sa', 'finish_edit', {}, run)).toMatchObject({ ok: false });
    const task = beginLocalEditingTask('p1', 'a', 'Edit it', 'first-edit')!;
    await runLocalTaskTool('p1', 'sa', 'rough_cut', {}, run);
    expect(localEditingTask('p1', 'a')).toMatchObject({ id: task.id, roughCut: { report: { state: 'done' } }, source: { name: 'Talk.mov' } });
    beginLocalEditingTask('p1', 'a', 'Add a title', 'request');
    expect(await runLocalTaskTool('p1', 'sa', 'finish_edit', {}, run)).toMatchObject({ ok: true, skipped: true });
  });

  it('leaves a request done when its turn ended with an answer, partial otherwise', async () => {
    stop = serve();
    beginLocalEditingTask('p1', 'a', 'Add a title', 'request');
    await endLocalEditingTurn('p1', 'a', { answered: false });
    expect(localEditingTask('p1', 'a')?.state).toBe('partial');
    await endLocalEditingTurn('p1', 'a', { answered: true });
    expect(localEditingTask('p1', 'a')?.state).toBe('done');
    carryOnLocalEditingTask('p1', 'a');
    await runLocalTaskTool('p1', 'sa', 'add_clips', {}, async () => ({ ok: false, error: 'no such asset' }));
    await endLocalEditingTurn('p1', 'a', { answered: true });
    expect(localEditingTask('p1', 'a')?.state).toBe('partial');
  });

  it('keeps one task per conversation: another conversation neither takes it nor ends it', async () => {
    stop = serve({ skills: ['rough-cut'] });
    const whole = beginLocalEditingTask('p1', 'a', 'Edit it', 'first-edit')!;
    restoreLocalEditingTask('p1', 'b', null);
    expect(localEditingTask('p1', 'a')?.id).toBe(whole.id);
    await runLocalTaskTool('p1', 'sa', 'rough_cut', {}, run);
    expect(localEditingTask('p1', 'a')).toMatchObject({ roughCut: { report: { state: 'done' } } });
    const other = beginLocalEditingTask('p1', 'b', 'How long is it?', 'request')!;
    expect(localEditingTask('p1', 'a')?.id).toBe(whole.id);
    await endLocalEditingTurn('p1', 'b', { answered: true });
    expect(localEditingTask('p1', 'b')).toMatchObject({ id: other.id, state: 'done' });
    expect(localEditingTask('p1', 'a')).toMatchObject({ id: whole.id, state: 'running' });
    expect(await runLocalTaskTool('p1', 'sa', 'finish_edit', {}, run)).not.toMatchObject({ skipped: true });
  });

  it('counts a call for the conversation whose agent made it, not the one whose turn started last', async () => {
    stop = serve({ skills: ['rough-cut'] });
    const whole = beginLocalEditingTask('p1', 'a', 'Edit it', 'first-edit')!;
    const other = beginLocalEditingTask('p1', 'b', 'Add a title', 'request')!;
    await runLocalTaskTool('p1', 'sa', 'rough_cut', {}, run);
    expect(localEditingTask('p1', 'a')).toMatchObject({ id: whole.id, roughCut: { report: { state: 'done' } } });
    expect(localEditingTask('p1', 'b')).toMatchObject({ id: other.id });
    expect(localEditingTask('p1', 'b')?.roughCut).toBeUndefined();
    expect(await runLocalTaskTool('p1', 'sb', 'finish_edit', {}, run)).toMatchObject({ ok: true, skipped: true });
    expect(await runLocalTaskTool('p1', 'sa', 'finish_edit', {}, run)).not.toMatchObject({ skipped: true });
  });

  it('answers a call from a session no conversation holds without a task', async () => {
    stop = serve({ skills: ['rough-cut'] });
    beginLocalEditingTask('p1', 'a', 'Edit it', 'first-edit');
    expect(await runLocalTaskTool('p1', 'elsewhere', 'finish_edit', {}, run)).toMatchObject({ ok: false, error: expect.stringContaining('No whole-video editing task') });
    expect(await runLocalTaskTool('p1', undefined, 'finish_edit', {}, run)).toMatchObject({ ok: false });
    expect(await runLocalTaskTool('p2', 'sa', 'finish_edit', {}, run)).toMatchObject({ ok: false });
  });

  it('carries a task on through an answer or a follow-up, with what it knew of its calls', async () => {
    stop = serve({ skills: ['rough-cut'] });
    const whole = beginLocalEditingTask('p1', 'a', 'Edit it', 'first-edit')!;
    await runLocalTaskTool('p1', 'sa', 'add_clips', {}, async () => ({ ok: false, error: 'no such asset' }));
    await endLocalEditingTurn('p1', 'a', { answered: true });
    expect(localEditingTask('p1', 'a')).toMatchObject({ id: whole.id, state: 'partial' });
    restoreLocalEditingTask('p1', 'a', localEditingTask('p1', 'a'));
    expect(carryOnLocalEditingTask('p1', 'a')).toMatchObject({ id: whole.id, state: 'running', mode: 'one-click' });
    await endLocalEditingTurn('p1', 'a', { answered: true });
    expect(localEditingTask('p1', 'a')).toMatchObject({ id: whole.id, state: 'partial' });
  });

  it('reads a first edit from the video, whichever tools the agent used for it', async () => {
    const captioned = { ...document, appearance: { ...document.appearance, captionStyle: { on: true } } };
    stop = serve({ skills: ['captions'], document: captioned });
    beginLocalEditingTask('p1', 'a', 'Edit it', 'first-edit');
    expect(localEditingTask('p1', 'a')?.observed).toEqual(expect.arrayContaining([{ id: 'captions', status: 'done' }, { id: 'denoise', status: 'skipped' }]));
    await runLocalTaskTool('p1', 'sa', 'set_captions', { on: true }, run);
    await endLocalEditingTurn('p1', 'a', { answered: true });
    expect(localEditingTask('p1', 'a')).toMatchObject({ state: 'done' });
    expect(localEditingTask('p1', 'a')?.roughCut).toBeUndefined();
    expect(localEditingTask('p1', 'a')?.unresolved).toBeUndefined();
  });

  it('checks a directed edit whether or not the agent looked, and says once when it did not', async () => {
    stop = serve({ skills: ['rough-cut', 'graphics'] });
    beginLocalEditingTask('p1', 'a', 'Edit it', 'first-edit');
    await runLocalTaskTool('p1', 'sa', 'rough_cut', {}, run);
    const unseen = await runLocalTaskTool('p1', 'sa', 'finish_edit', {}, run);
    expect(unseen).toMatchObject({ ok: true, data: { review: { notes: expect.arrayContaining([expect.stringContaining('has not been looked at')]) } } });
    await runLocalTaskTool('p1', 'sa', 'inspect_timeline', {}, run);
    const seen = await runLocalTaskTool('p1', 'sa', 'finish_edit', {}, run);
    expect(seen).toMatchObject({ ok: true });
    expect(JSON.stringify(seen)).not.toContain('has not been looked at');
  });

  it('leaves the edit started by the switches unfinished while the video is unchanged', async () => {
    stop = serve({ skills: ['rough-cut', 'captions'] });
    beginLocalEditingTask('p1', 'a', t('chatGen.editWithSwitches'), 'first-edit');
    await endLocalEditingTurn('p1', 'a', { answered: true });
    expect(localEditingTask('p1', 'a')).toMatchObject({ state: 'partial', unresolved: [expect.stringContaining('The video is unchanged')] });
    expect(taskShown(localEditingTask('p1', 'a')!)).toBe(true);
  });

  it('takes what the creator typed when starting a project as a request, and only the start by the switches as a whole edit', () => {
    stop = serve({ skills: ['rough-cut', 'captions'] });
    expect(beginLocalEditingTask('p1', 'a', 'Write a script about the launch', 'home')).toMatchObject({ mode: 'request' });
    expect(taskShown(localEditingTask('p1', 'a')!)).toBe(false);
    expect(beginLocalEditingTask('p1', 'b', `${t('chatGen.editWithSwitches')}\nKeep it short`, 'home')).toMatchObject({ mode: 'one-click', asked: true });
    expect(taskShown(localEditingTask('p1', 'b')!)).toBe(true);
  });

  it('turns a typed first message kept as an unfinished edit into a plain request when its conversation is opened again', () => {
    stop = serve({ skills: ['rough-cut'] });
    const kept = { ...beginLocalEditingTask('p1', 'a', 'Write a script', 'first-edit')!, id: 'kept', state: 'partial' as const, unresolved: ['The video is unchanged: none of the editing switched on for this project has been done.'] };
    restoreLocalEditingTask('p1', 'b', kept);
    expect(localEditingTask('p1', 'b')).toMatchObject({ id: 'kept', mode: 'request', state: 'done', unresolved: [] });
    expect(taskShown(localEditingTask('p1', 'b')!)).toBe(false);
  });

  it('refuses to finish while text is cut off on screen, and finishes once it fits', async () => {
    let cut: CutOffGraphic[] = [{ clipId: 'look_3', piece: 'title-card', frame: 66, box: { x: 100, y: 400, w: 800, h: 200 }, texts: [{ text: 'One domain clicked…', cut: { top: 58, bottom: 69 } }] }];
    stop = serve({ skills: [], media: true, cutOff: () => cut });
    expect(beginLocalEditingTask('p1', 'a', 'Make a promo', 'request')).toMatchObject({ compose: true });
    const refused = await runLocalTaskTool('p1', 'sa', 'finish_edit', {}, run);
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining('The timeline has faults a viewer sees') });
    expect(refused.error).toContain('text cut off in look_3 (title-card) at frame 66: "One domain clicked…" loses 58px at the top (29% of its box) and 69px at the bottom (35% of its box): enlarge its box');
    cut = [];
    expect(await runLocalTaskTool('p1', 'sa', 'finish_edit', {}, run)).toMatchObject({ ok: true });
  });

  it('refuses to finish while text is too faint to read, and lets text that only reads poorly through as worth a look', async () => {
    const faint = { text: 'Revenue up 40%', ratio: 1.42, color: '#ffffff', ground: '#e8e4dc' };
    const weak = { text: 'per quarter', ratio: 3.61, color: '#ffffff', ground: '#8a8a8a' };
    let low: LowContrastGraphic[] = [{ clipId: 'look_4', piece: 'stat-card', frame: 90, texts: [faint, weak] }];
    const captions: CaptionContrast[] = [{ frame: 240, text: 'so we built it', ratio: 2.08, color: '#ffffff', ground: '#cfcac0' }];
    stop = serve({ skills: [], media: true, lowContrast: () => low, captions });
    expect(beginLocalEditingTask('p1', 'a', 'Make a promo', 'request')).toMatchObject({ compose: true });
    const refused = await runLocalTaskTool('p1', 'sa', 'finish_edit', {}, run);
    expect(refused).toMatchObject({ ok: false, error: expect.stringContaining('The timeline has faults a viewer sees') });
    expect(refused.error).toContain('text too faint to read in look_4 (stat-card) at frame 90: "Revenue up 40%" is #ffffff on #e8e4dc, 1.4:1 (a viewer needs 3:1 at least, 4.5:1 reads well): darken or lighten the text or its ground in the look\'s colour variables with set_look, or put a plate behind the text');
    expect(refused.error).not.toContain('per quarter');
    low = [{ clipId: 'look_4', piece: 'stat-card', frame: 90, texts: [weak] }];
    const finished = await runLocalTaskTool('p1', 'sa', 'finish_edit', {}, run);
    expect(finished).toMatchObject({ ok: true });
    const notes = (finished.data as { review: { notes: string[] } }).review.notes;
    expect(notes).toContain('Worth a look: low contrast in look_4 (stat-card) at frame 90: "per quarter" is #ffffff on #8a8a8a, 3.6:1 (4.5:1 reads well): darken or lighten the text or its ground in the look\'s colour variables with set_look, or put a plate behind the text.');
    expect(notes).toContain('Worth a look: captions hard to read over the picture at frame 240 ("so we built it" is #ffffff on #cfcac0, 2.0:1) (4.5:1 reads well): choose a preset with a plate or an outline, or move them over a calmer part of the picture, with set_captions.');
  });

  it('answers a call made outside any turn of a conversation without a task', async () => {
    stop = serve({ skills: ['rough-cut'] });
    beginLocalEditingTask('p1', 'a', 'Edit it', 'first-edit');
    await endLocalEditingTurn('p1', 'a', { answered: true });
    expect(await runLocalTaskTool('p1', 'sa', 'finish_edit', {}, run)).toMatchObject({ ok: false, error: expect.stringContaining('No whole-video editing task') });
  });
});

describe('what a task reads of its calls', () => {
  it('knows whether the agent looked at the timeline after its last change', () => {
    expect(lookedAfterLastChange([{ id: 'add_clips', ok: true }, { id: 'inspect_timeline', ok: true }])).toBe(true);
    expect(lookedAfterLastChange([{ id: 'inspect_timeline', ok: true }, { id: 'add_clips', ok: true }])).toBe(false);
    expect(lookedAfterLastChange([{ id: 'inspect_timeline', ok: true }, { id: 'add_clips', ok: false }])).toBe(true);
  });

  it('counts a tool\'s latest failure until a passed check', () => {
    const failed = taskToolCall('add_clips', true, { ok: false });
    expect(failureOutstanding([failed])).toBe(true);
    expect(failureOutstanding([failed, taskToolCall('add_clips', true, { ok: true })])).toBe(false);
    expect(failureOutstanding([failed, taskToolCall('finish_edit', true, { ok: true, data: { review: { completed: true } } })])).toBe(false);
    expect(failureOutstanding([taskToolCall('read_brand', true, { ok: false, error: 'no_brand' })])).toBe(false);
    expect(failureOutstanding([taskToolCall('add_clips', false, undefined)])).toBe(true);
  });
});
