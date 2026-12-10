import { describe, expect, it } from 'vitest';
import { videoQualityActions } from './video-quality-row';

describe('picture quality actions', () => {
  it('offers only the sizes a clip can grow to and only the modes the app has', () => {
    expect(videoQualityActions(['denoise', 'upscale', 'slow_motion', 'frame_rate'], 720)).toEqual([
      [{ mode: 'denoise' }],
      [{ mode: 'upscale', size: 1080 }, { mode: 'upscale', size: 1440 }, { mode: 'upscale', size: 2160 }],
      [{ mode: 'slow_motion', slowdown: 2 }, { mode: 'slow_motion', slowdown: 4 }],
      [{ mode: 'frame_rate', fps: 30 }, { mode: 'frame_rate', fps: 60 }],
    ]);
    expect(videoQualityActions(['upscale'], 1080)).toEqual([[{ mode: 'upscale', size: 1440 }, { mode: 'upscale', size: 2160 }]]);
    expect(videoQualityActions(['upscale'], 2160)).toEqual([]);
    expect(videoQualityActions(['upscale'], 240)).toEqual([]);
    expect(videoQualityActions(['denoise'], null)).toEqual([[{ mode: 'denoise' }]]);
  });
});
