import { describe, expect, it } from 'vitest';
import { runAgentTimelineTool } from '@pireel/studio-engine/agent-timeline';
import { packStorySpine } from '@pireel/studio-engine/story-spine';
import { compositionToEditorDocument, emptyComposition } from '@pireel/studio-engine/composition';
import type { PlaybookSnapshot } from '@pireel/studio-engine/project-brand-metadata';
import { resolveEditingRunConfig } from '@pireel/studio-engine/editing-run-config';
import { firstNarrativeAssetId } from '@pireel/studio-engine/editor-document/read-model';
import { directorBeatWindows, directorPlanForModel, readDirectorBeats, saveEditingDirectorPlan, withDirectorInstruction } from '@pireel/studio-ui/editing-director-plan';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { EditingTaskCard } from '@pireel/studio-ui/editing-task-card';
import { setStudioLocale } from '@pireel/studio-ui/i18n';
import { reviewEditingTask } from '@pireel/studio-ui/editing-task-review';
import type { ChatTask } from '@pireel/studio-ui/chat-task';
const emptySnapshot = (id: string, name: string): PlaybookSnapshot => ({ schema: 3, id, name, version: 1, method: 'manual', blocks: {} });

function fixture() {
  const document = compositionToEditorDocument({ projectId: 'p-test', videoSig: 'sig', composition: { ...emptyComposition(), video: { url: 'blob:test', durationSec: 10 }, shots: [{ id: 'speaker', srcStart: 0, srcEnd: 10 }] } }).document;
  const assetId = firstNarrativeAssetId(document)!;
  document.semantics.transcripts[assetId] = [{ start: 2, end: 5, text: '这张年卡包含两场大会门票。' }];
  const brand = emptySnapshot('brand', '克制讲解');
  const config = resolveEditingRunConfig({ brand, skills: ['rough-cut', 'captions'] });
  const task: ChatTask = { id: 'edit', mode: 'one-click', state: 'running', goal: '讲清楚礼盒的价值', skills: config.skills, config, directorPlanRequired: true, reviewRequired: true,
    roughCut: { callId: 'rough', report: { state: 'done', credits: 0, steps: [{ id: 'transcribe', status: 'done' }, { id: 'cleanup', status: 'done' }, { id: 'captions', status: 'done' }] } } };
  const input = { direction: '先展示实际年卡，让观众理解权益，再解释价格，最后回到人物说明领取方式。', brandTreatment: '沿用品牌克制的节奏和细字排版，实物展示时保持画面安静，不用大卡片遮住年卡。', beats: [
    { id: 'annual-card', assetId, sourceInSec: 2, sourceOutSec: 5, quote: '这张年卡包含两场大会门票', direction: '保留人物举起年卡的原画面，留足看清卡面的时间，在人物说完权益后再进入价格段落。' },
  ] };
  const saved = saveEditingDirectorPlan(task, input, document);
  if (!saved.ok) throw new Error(saved.error);
  const planned = { ...task, directorPlan: saved.plan };
  const review = { beats: [{ beatId: 'annual-card', status: 'kept', result: '保留了年卡展示段落，卡面完整，没有被文字遮挡。', clipIds: ['speaker'] }] };
  return { task, document, input, planned, review };
}

describe('brand-informed director plan', () => {
  it('requires rough-cut completion and authentic source quotes; the brand treatment is the agent\'s to give', () => {
    const { task, input, document } = fixture();
    expect(saveEditingDirectorPlan({ ...task, roughCut: undefined }, input, document).ok).toBe(false);
    const plain = saveEditingDirectorPlan(task, { ...input, brandTreatment: '' }, document);
    expect(plain.ok).toBe(true);
    if (plain.ok) expect(plain.plan).not.toHaveProperty('brandTreatment');
    expect(saveEditingDirectorPlan(task, { ...input, beats: [{ ...input.beats[0], quote: '保证十倍收益' }] }, document).ok).toBe(false);
    expect(saveEditingDirectorPlan(task, { ...input, beats: [{ ...input.beats[0], sourceInSec: 30, sourceOutSec: 35 }] }, document).ok).toBe(false);
    expect(saveEditingDirectorPlan(task, { ...input, beats: [input.beats[0], input.beats[0]] }, document).ok).toBe(false);
    expect(saveEditingDirectorPlan(task, input, document).ok).toBe(true);
    expect(saveEditingDirectorPlan({ ...task, config: { ...task.config!, brand: null } }, { ...input, brandTreatment: undefined }, document).ok).toBe(true);
  });
  it('reads what each planned passage got from the timeline, with the agent\'s words only as detail', () => {
    const { document, planned } = fixture();
    expect(readDirectorBeats(planned.directorPlan, { beats: [{ beatId: 'annual-card', status: 'applied', result: '补了权益说明。' }] }, document)).toEqual([{ beatId: 'annual-card', status: 'kept', result: '补了权益说明。', clipIds: [] }]);
    expect(readDirectorBeats(planned.directorPlan, {}, document)).toEqual([{ beatId: 'annual-card', status: 'kept', result: '', clipIds: [] }]);
    const whole = packStorySpine(document);
    const [window] = directorBeatWindows(planned.directorPlan.beats[0], whole);
    const placed = runAgentTimelineTool(whole, 'set_texts', { items: [{ text: '两场大会门票', startFrame: Math.round(window!.startFrame), durationFrames: whole.canvas.fps }] }).document!;
    expect(readDirectorBeats(planned.directorPlan, {}, placed)).toMatchObject([{ status: 'applied', clipIds: [expect.any(String)] }]);
    expect(readDirectorBeats(planned.directorPlan, { beats: [{ beatId: 'annual-card', status: 'blocked', result: '实物特写没有找到。' }] }, placed)).toMatchObject([{ status: 'blocked' }]);
    const evidence = { graphics: [], 'b-roll': [], sound: [] };
    expect(reviewEditingTask(planned, {}, evidence, placed)).toMatchObject({ ok: true, review: { completed: true, director: { revision: 1, beats: [{ status: 'applied' }] } } });
    expect(reviewEditingTask(planned, { beats: [{ beatId: 'annual-card', status: 'blocked', result: '实物特写没有找到。' }] }, evidence, placed)).toMatchObject({ ok: true, review: { completed: false } });
  });
  it('reads each beat’s clips from the timeline, following the passage when it moves', () => {
    const { document, planned, review } = fixture();
    const clip = document.timeline.tracks.flatMap(track => track.clips).find(clip => clip.id === 'speaker')!;
    clip.startFrame += 300;
    expect(directorBeatWindows(planned.directorPlan.beats[0], document)[0].startFrame).toBeGreaterThanOrEqual(300);
    expect(readDirectorBeats(planned.directorPlan, review, document)).toMatchObject([{ status: 'kept', clipIds: [] }]);
    const whole = packStorySpine(document);
    const [window] = directorBeatWindows(planned.directorPlan.beats[0], whole);
    const fps = document.canvas.fps;
    const place = (atFrame: number) => runAgentTimelineTool(whole, 'set_texts', { items: [{ text: '两场大会门票', startFrame: atFrame, durationFrames: fps }] }).document!;
    const near = place(Math.round(window!.endFrame + fps));
    expect(readDirectorBeats(planned.directorPlan, {}, near)).toMatchObject([{ beatId: 'annual-card', status: 'applied', clipIds: [expect.any(String)] }]);
    expect(readDirectorBeats(planned.directorPlan, {}, place(Math.round(window!.endFrame + 4 * fps)))).toMatchObject([{ status: 'kept', clipIds: [] }]);
    clip.enabled = false;
    expect(readDirectorBeats(planned.directorPlan, review, document)).toMatchObject([{ status: 'applied', clipIds: [] }]);
  });
  it('takes a quote as transcribed or as it plays now, and shows the passage when neither matches', () => {
    const { task, document: original, input } = fixture();
    const assetId = input.beats[0]!.assetId;
    original.semantics.transcripts[assetId] = [{ start: 2, end: 5, text: '这张，呃，年卡包含两场大会门票。', words: [
      { text: '这张，', start: 2, end: 2.4 }, { text: '呃，', start: 2.5, end: 2.8 }, { text: '年卡', start: 3, end: 3.4 }, { text: '包含两场大会门票。', start: 3.5, end: 5 },
    ] }];
    const cut = runAgentTimelineTool(original, 'remove_words', { ranges: [[2.45, 2.95]], keepGapSec: 0 });
    if (!cut.ok || !cut.document) throw new Error(JSON.stringify(cut));
    const document = cut.document;
    const quoting = (quote: string) => saveEditingDirectorPlan(task, { ...input, beats: [{ ...input.beats[0]!, quote }] }, document);
    expect(quoting('这张，呃，年卡').ok).toBe(true);
    expect(quoting('这张年卡包含').ok).toBe(true);
    expect(quoting('年卡包含三场')).toMatchObject({ ok: false, error: expect.stringContaining('这张，呃，年卡包含两场大会门票') });
    const saved = quoting('这张年卡');
    if (!saved.ok) throw new Error(saved.error);
    expect(saved.plan.beats[0]!.coveredAtSave).toBeDefined();
    expect(directorPlanForModel(saved.plan).beats[0]).not.toHaveProperty('coveredAtSave');
    const placed = directorPlanForModel(saved.plan, document).beats[0] as { frames?: number[][] };
    expect(placed.frames?.length).toBeGreaterThan(0);
    expect(placed.frames!.every(([start, end]) => Number.isInteger(start) && Number.isInteger(end) && end! > start!)).toBe(true);
  });
  it('plans a passage the rough cut removed and counts its restoration as applied', () => {
    const { task, document, input } = fixture();
    const speaker = document.timeline.tracks.flatMap(track => track.clips).find(clip => clip.id === 'speaker')!;
    speaker.enabled = false;
    const saved = saveEditingDirectorPlan(task, input, document);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    const planned = { ...task, directorPlan: saved.plan };
    expect(readDirectorBeats(planned.directorPlan, {}, document)).toMatchObject([{ status: 'changed' }]);
    speaker.enabled = true;
    expect(readDirectorBeats(planned.directorPlan, {}, document)).toMatchObject([{ status: 'applied' }]);
  });
  it('revises the plan in place and never calls a blocked passage complete', () => {
    const { planned, document, input, review } = fixture();
    const revision = saveEditingDirectorPlan(planned, input, document);
    if (!revision.ok) throw new Error(revision.error);
    expect(revision.plan.revision).toBe(2);
    const blocked = { ...review, beats: [{ ...review.beats[0], status: 'blocked', clipIds: [], result: '需要的实物特写暂时没有找到，等待补充素材。' }] };
    const evidence = { graphics: [], 'b-roll': [], sound: [] };
    expect(reviewEditingTask(planned, { ...review, features: [], brandApplication: input.brandTreatment }, evidence, document)).toMatchObject({ ok: true, review: { completed: true, director: { revision: 1 } } });
    expect(reviewEditingTask(planned, { ...blocked, features: [], brandApplication: input.brandTreatment }, evidence, document)).toMatchObject({ ok: true, review: { completed: false } });
  });
  it('passes the saved style and relevant passage to component generation without altering placement', () => {
    const { planned, document } = fixture();
    const input = { generate: true, instruction: '解释年卡权益', atFrame: 60, durationFrames: 60 };
    const args = withDirectorInstruction(planned, 'apply_component', input, document);
    expect(args).toMatchObject({ atFrame: 60, durationFrames: 60, generate: true });
    expect(args.instruction).toContain(planned.directorPlan.brandTreatment);
    expect(args.instruction).toContain(planned.directorPlan.beats[0].quote);
    expect(input.instruction).toBe('解释年卡权益');
    expect(withDirectorInstruction(planned, 'apply_component', { ...input, generate: false }, document).instruction).toBe(input.instruction);
    expect(withDirectorInstruction(planned, 'generate_image', input, document)).toBe(input);
  });
  it('shows authored prose between rough and fine cut without technical anchors or approval controls', () => {
    setStudioLocale('zh');
    const { planned } = fixture();
    const html = renderToStaticMarkup(createElement(EditingTaskCard, { task: planned, messages: [], live: false, credits: 0 }));
    expect(html.indexOf('粗剪')).toBeLessThan(html.indexOf('构思剪辑'));
    expect(html.indexOf('构思剪辑')).toBeLessThan(html.indexOf('精剪'));
    expect(html).toContain(planned.directorPlan.direction);
    expect(html).toContain(planned.directorPlan.brandTreatment);
    expect(html).toContain('段落安排');
    expect(html).not.toContain('annual-card');
    expect(html).not.toContain('待确认');
    expect(html).not.toContain('sourceInSec');
  });
});

describe('a plan outside a one-click edit', () => {
  const asked = (): ChatTask => ({ id: 'ask', mode: 'request', state: 'running', goal: '给整条视频配上画面', skills: [], config: resolveEditingRunConfig({ skills: ['rough-cut', 'captions'] }) });
  it('is not saved for an ordinary request, which is never held back for one either', () => {
    const { input, document } = fixture();
    const before = asked();
    expect(saveEditingDirectorPlan(before, { ...input, brandTreatment: undefined }, document)).toMatchObject({ ok: false, error: expect.stringContaining('edit directly') });
    expect(reviewEditingTask(before, { features: [] }, { clips: {} } as never, document).ok).toBe(false);
  });
  it('is saved for a whole video made in the conversation, without a rough cut first', () => {
    const { input, document } = fixture();
    const saved = saveEditingDirectorPlan({ ...asked(), compose: true } as ChatTask, { ...input, brandTreatment: undefined }, document);
    expect(saved).toMatchObject({ ok: true, plan: { revision: 1 } });
  });
  it('asks for the plan to be read against the brief once, on its first save', async () => {
    const { saveTaskPlan } = await import('@pireel/studio-ui/editing-task-controller');
    const { input, document } = fixture();
    let task = { ...asked(), compose: true } as ChatTask;
    const host = { document: () => document, update: (_id: string, change: (current: ChatTask) => ChatTask) => { task = change(task); } } as never;
    const next = () => (saveTaskPlan(host, task, { ...input, brandTreatment: undefined }) as { data: { next: string } }).data.next;
    expect(next()).toMatch(/^Before you gather or place anything, read the brief and any theme or way of working you were given once more against this plan/);
    expect(next()).toMatch(/^Each beat's frames/);
  });
  it('is saved without a rough cut for a task an earlier client handed over, and checked on what it named', () => {
    const { input, document } = fixture();
    const task: ChatTask = { ...asked(), planned: true, directorPlanRequired: true, reviewRequired: true, skills: ['b-roll'] };
    expect(reviewEditingTask(task, {}, { clips: {} } as never, document)).toMatchObject({ ok: true, review: { items: [{ feature: 'b-roll', status: 'not_needed', count: 0 }] } });
    const saved = saveEditingDirectorPlan(task, { ...input, brandTreatment: undefined }, document);
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    const review = reviewEditingTask({ ...task, directorPlan: saved.plan }, { features: [] }, { clips: {} } as never, document);
    expect(review).toMatchObject({ ok: true, review: { items: [{ feature: 'b-roll', status: 'not_needed', count: 0 }], notes: expect.arrayContaining([expect.stringContaining('b-roll was asked for')]) } });
  });
});
