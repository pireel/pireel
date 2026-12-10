import { describe, expect, it } from 'vitest';
import type { EditorDocumentV2 } from '@pireel/studio-engine/composition';
import { creatorChanges } from './chat-agent-changes';

const doc = (clips: { id: string; start: number; frames: number }[], assets: string[] = ['talk']): EditorDocumentV2 => ({
  version: 2,
  canvas: { width: 1920, height: 1080, fps: 30 },
  appearance: {},
  assets: Object.fromEntries(assets.map((id) => [id, { id, kind: 'video', metadata: {} }])),
  semantics: { primaryNarrativeTrackId: 'v1', scenes: [] },
  timeline: {
    tracks: [{ id: 'v1', type: 'visual', role: 'primary', stackOrder: 0, clips: clips.map((clip) => ({ id: clip.id, kind: 'narrative', assetId: 'talk', startFrame: clip.start, durationFrames: clip.frames, sourceInSec: clip.start / 30, enabled: true })) }],
  },
} as unknown as EditorDocumentV2);

describe('what the creator changed between turns', () => {
  it('is nothing when the project is as the agent left it or there is no earlier picture', () => {
    const left = doc([{ id: 'c1', start: 0, frames: 90 }]);
    expect(creatorChanges(left, left)).toBeNull();
    expect(creatorChanges(undefined, left)).toBeNull();
    expect(creatorChanges(left, doc([{ id: 'c1', start: 0, frames: 90 }]))).toBeNull();
  });

  it('names the clips and media the creator removed, changed or added, and asks for a fresh read', () => {
    const left = doc([{ id: 'c1', start: 0, frames: 90 }, { id: 'c2', start: 90, frames: 60 }]);
    const now = doc([{ id: 'c1', start: 0, frames: 45 }], ['talk', 'broll']);
    const said = creatorChanges(left, now)!;
    expect(said).toContain('clips added or changed: c1');
    expect(said).toContain('clips removed: c2');
    expect(said).toContain('media added: broll');
    expect(said).toContain('length 150 → 45 frames');
    expect(said).toMatch(/Read get_state before you change anything\.$/);
  });
});
