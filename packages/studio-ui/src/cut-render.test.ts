import { describe, expect, it } from 'vitest';
import { cutRenderer } from './cut-render';

type Result = { ok: boolean; error?: string; delivered?: string };

function setup() {
  const renders: Array<{ sinkUrl: string; finish: (result: Result) => void }> = [];
  let cancels = 0;
  const run = cutRenderer({
    render: (sinkUrl) => new Promise<Result>((finish) => renders.push({ sinkUrl, finish })),
    cancel: () => { cancels += 1; },
    progress: () => 42,
  });
  return { run, renders, cancels: () => cancels };
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('the cut rendered for the app to watch', () => {
  it('renders to the address it was given and says when the file arrived', async () => {
    const { run, renders } = setup();
    expect(run({ action: 'status' })).toEqual({ status: 'idle' });
    expect(run({ action: 'start', sinkUrl: 'http://127.0.0.1:1/a' }).status).toBe('running');
    expect(run({ action: 'status' })).toEqual({ status: 'running', progress: 42 });
    renders[0]!.finish({ ok: true, delivered: 'local_sink' });
    await tick();
    expect(run({ action: 'status' })).toEqual({ status: 'done' });
  });

  it('owns its render: a second request while one runs is told so and changes nothing', async () => {
    const { run, renders } = setup();
    run({ action: 'start', sinkUrl: 'http://127.0.0.1:1/a' });
    expect(run({ action: 'start', sinkUrl: 'http://127.0.0.1:1/b' })).toEqual({ status: 'busy' });
    expect(renders.map((render) => render.sinkUrl)).toEqual(['http://127.0.0.1:1/a']);
    expect(run({ action: 'status' }).status).toBe('running');
  });

  it('reports why a render failed, the creator\'s own export running included', async () => {
    const { run, renders } = setup();
    run({ action: 'start', sinkUrl: 'http://127.0.0.1:1/a' });
    renders[0]!.finish({ ok: false, error: 'An export is already in progress' });
    await tick();
    expect(run({ action: 'status' })).toEqual({ status: 'failed', error: 'An export is already in progress' });
    run({ action: 'start', sinkUrl: 'http://127.0.0.1:1/b' });
    renders[1]!.finish({ ok: true, delivered: 'browser_download' });
    await tick();
    expect(run({ action: 'status' }).status).toBe('failed');
  });

  it('cancels only a render of its own, and forgets what that render answers later', async () => {
    const { run, renders, cancels } = setup();
    run({ action: 'cancel' });
    expect(cancels()).toBe(0);
    run({ action: 'start', sinkUrl: 'http://127.0.0.1:1/a' });
    expect(run({ action: 'cancel' })).toEqual({ status: 'idle' });
    expect(cancels()).toBe(1);
    renders[0]!.finish({ ok: false, error: 'Export was canceled' });
    await tick();
    expect(run({ action: 'status' })).toEqual({ status: 'idle' });
    run({ action: 'cancel' });
    expect(cancels()).toBe(1);
  });
});
