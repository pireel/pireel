import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShotFilter, SupplementalVisualMediaClip } from '@pireel/studio-engine/composition';

const steps = vi.hoisted(() => [] as string[]);
const renders = vi.hoisted(() => [] as Array<{ source: unknown; effects: unknown; time: number }>);

vi.mock('./color-lut-store', () => ({
  gradedDrawable: (sample: { draw: (...args: unknown[]) => void }, _w: number, _h: number, color: ShotFilter | null | undefined) => (color?.exposure
    ? { draw: (...args: unknown[]) => { steps.push('grade'); sample.draw(...args); } }
    : sample),
  gradedBitmap: () => null,
}));
vi.mock('./picture-effect-node', () => ({
  createPictureEffectNode: () => ({
    canvas: 'effects-out',
    render: (source: unknown, _w: number, _h: number, effects: unknown, time: number) => { steps.push('effects'); renders.push({ source, effects, time }); return true; },
    bitmap: () => null,
    lost: () => false,
    dispose: () => {},
  }),
}));

class StageCanvas {
  width = 2;
  height = 2;
  drawn: unknown[] = [];
  getContext() {
    return { clearRect: () => {}, drawImage: (image: unknown) => { this.drawn.push(image); } };
  }
}
vi.stubGlobal('OffscreenCanvas', StageCanvas);

const { treatedDrawable, treatStages } = await import('./picture-effects-frame');
const { gradeVisualVideos } = await import('./export-visual-media');

const sample = { draw: () => { steps.push('picture'); } };

beforeEach(() => {
  steps.length = 0;
  renders.length = 0;
});

describe('a clip\'s treatment on a frame', () => {
  it('runs the grade first and the effects over the graded picture, at the clip\'s own time', () => {
    const stages = treatStages();
    const shown = treatedDrawable(sample, 320, 180, { exposure: 1, effects: [{ id: 'grain' }, { id: 'vignette', strength: 0.2 }] }, 1.5, stages);
    expect(steps).toEqual(['grade', 'picture', 'effects']);
    expect(renders).toEqual([{ source: stages.effects, effects: [{ id: 'grain' }, { id: 'vignette', strength: 0.2 }], time: 1.5 }]);
    expect((stages.effects as unknown as StageCanvas).drawn).toEqual(['effects-out']);
    const target = new StageCanvas();
    shown.draw(target.getContext() as never, 0, 0, 320, 180);
    expect(target.drawn).toEqual([stages.effects]);
  });

  it('leaves a clip without effects to the grade alone', () => {
    const shown = treatedDrawable(sample, 320, 180, { exposure: 1 }, 1.5);
    expect(renders).toEqual([]);
    shown.draw(new StageCanvas().getContext() as never, 0, 0, 320, 180);
    expect(steps).toEqual(['grade', 'picture']);
  });

  it('times a B-roll clip\'s effects from its own start on the timeline', () => {
    const visual = { clipId: 'b1', kind: 'video', source: 'b.mp4', startSec: 2, endSec: 6, sourceInSec: 0, sourceOutSec: 4, filter: { effects: [{ id: 'shake' }] } } as unknown as SupplementalVisualMediaClip;
    const samples = new Map([['b1', { sourceWidth: 640, sourceHeight: 360, sample }]]);
    gradeVisualVideos([visual], samples, 3.25, new Map());
    expect(renders).toMatchObject([{ effects: [{ id: 'shake' }], time: 1.25 }]);
  });
});
