import type { CutRenderRequest, CutRenderState } from '@pireel/studio-engine/providers';

export interface CutRenderDeps {
  render(sinkUrl: string): Promise<{ ok: boolean; error?: string; delivered?: string; sinkError?: string }>;
  cancel(): void;
  progress(): number;
}

export function cutRenderer(deps: CutRenderDeps): (request: CutRenderRequest) => CutRenderState {
  let job = 0;
  let state: CutRenderState = { status: 'idle' };
  return (request) => {
    if (request.action === 'cancel') {
      if (state.status === 'running') {
        job += 1;
        deps.cancel();
      }
      state = { status: 'idle' };
      return state;
    }
    if (request.action === 'status') return state.status === 'running' ? { status: 'running', progress: deps.progress() } : state;
    if (state.status === 'running') return { status: 'busy' };
    const mine = (job += 1);
    state = { status: 'running' };
    const settle = (next: CutRenderState) => {
      if (job === mine) state = next;
    };
    deps.render(request.sinkUrl).then(
      (result) => settle(result.ok && result.delivered === 'local_sink'
        ? { status: 'done' }
        : { status: 'failed', error: result.error ?? result.sinkError ?? 'the render did not reach the app' }),
      (error: unknown) => settle({ status: 'failed', error: error instanceof Error ? error.message : String(error) }),
    );
    return { status: 'running', progress: 0 };
  };
}
