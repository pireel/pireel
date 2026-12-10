import { describe, expect, it } from 'vitest';
import { editorDocumentRenderPlan, emptyEditorDocumentV2 } from '@pireel/studio-engine/composition';
import { primaryNarrativeRenderPlan } from './primary-render-plan';

describe('primary narrative render plan', () => {
  it('keeps disabled clip geometry while excluding it from media decode', () => {
    const document = emptyEditorDocumentV2({ fps: 30 });
    document.assets.main = { id: 'main', kind: 'video', locator: { localSig: 'main' }, metadata: { durationSec: 3 } };
    const track = document.timeline.tracks[0]!;
    track.hidden = true;
    track.muted = true;
    track.clips = [
      {
        id: 'disabled', kind: 'narrative', assetId: 'main', startFrame: 30, durationFrames: 60,
        sourceInSec: 0, sourceOutSec: 2, properties: {}, enabled: false,
      },
      {
        id: 'active', kind: 'narrative', assetId: 'main', startFrame: 120, durationFrames: 30,
        sourceInSec: 2, sourceOutSec: 3, box: { x: 0.1, y: 0.2, w: 0.7, h: 0.7 },
        properties: {}, enabled: true,
      },
    ];

    const renderPlan = editorDocumentRenderPlan(document);
    const primary = primaryNarrativeRenderPlan(renderPlan);
    expect(renderPlan.durationSec).toBe(5);
    expect(primary).toMatchObject({ trackId: track.id, hidden: true, muted: true });
    expect(primary.placements).toEqual([
      { shotId: 'disabled', startSec: 1, endSec: 3, enabled: false },
      { shotId: 'active', startSec: 4, endSec: 5, enabled: true, box: { x: 0.1, y: 0.2, w: 0.7, h: 0.7 } },
    ]);
    expect(primary.activePlacements).toEqual([{
      shotId: 'active', startSec: 4, endSec: 5, box: { x: 0.1, y: 0.2, w: 0.7, h: 0.7 },
    }]);
    expect(primary.activeEntries.map((entry) => entry.clipId)).toEqual(['active']);
  });

  it('carries only the box of a boxed talk piece to the renderers', () => {
    const document = emptyEditorDocumentV2({ fps: 30 });
    document.assets.main = { id: 'main', kind: 'video', locator: { localSig: 'main' }, metadata: { durationSec: 3 } };
    const box = { x: 0.04, y: 0.5, w: 0.3, h: 0.3 };
    document.timeline.tracks[0]!.clips = [{
      id: 'window', kind: 'narrative', assetId: 'main', startFrame: 0, durationFrames: 30, sourceInSec: 0, sourceOutSec: 1,
      box, properties: {}, enabled: true,
    }];
    expect(primaryNarrativeRenderPlan(editorDocumentRenderPlan(document)).activePlacements).toEqual([
      { shotId: 'window', startSec: 0, endSec: 1, box },
    ]);
  });
});
