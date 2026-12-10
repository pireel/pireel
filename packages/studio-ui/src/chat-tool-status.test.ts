import { beforeEach, expect, it } from 'vitest';
import { toolStatus } from '@pireel/studio-ui/chat-tool-parts';
import { setStudioLocale } from '@pireel/studio-ui/i18n';

beforeEach(() => setStudioLocale('en'));

const answered = (type: string, output: unknown) => ({ type, toolCallId: 'c1', state: 'output-available' as const, input: { prompt: 'a fox' }, output });

it('reads a picture or video another agent is still making as being made, not done', () => {
  expect(toolStatus(answered('tool-generate_image', { ok: true, status: 'running', jobId: 'local_ab12' }))).toEqual({ kind: 'started', text: 'Generating image' });
  expect(toolStatus(answered('tool-generate_video', { ok: true, status: 'running', jobId: 'local_ab12' }))).toEqual({ kind: 'started', text: 'Generating video' });
});

it('leaves a finished or refused call, and a job it does not run here, as they were', () => {
  expect(toolStatus(answered('tool-generate_image', { ok: true, status: 'done', jobId: 'local_ab12' })).kind).toBe('done');
  expect(toolStatus(answered('tool-generate_image', { ok: true, data: { ids: ['c1'] } })).kind).toBe('done');
  expect(toolStatus(answered('tool-generate_image', { ok: false, error: 'agent_not_connected' })).kind).toBe('error');
  expect(toolStatus(answered('tool-export', { ok: true, status: 'running', jobId: 'local_ab12' })).kind).toBe('done');
});
