import { describe, expect, it } from 'vitest';
import { emptyEditorDocumentV2, type NarrativeTimelineClip } from '@pireel/studio-engine/editor-document';
import { documentSigs } from './work-surface-timeline';

describe('documentSigs', () => {
  it('names the media every track of an output uses, and only those', () => {
    const document = emptyEditorDocumentV2({ fps: 30 });
    document.assets.main = { id: 'main', kind: 'video', locator: { localSig: 'main-sig' }, metadata: { durationSec: 10 } };
    document.assets.broll = { id: 'broll', kind: 'video', locator: { localSig: 'broll-sig' }, metadata: { durationSec: 4 } };
    document.assets.spare = { id: 'spare', kind: 'video', locator: { localSig: 'spare-sig' }, metadata: { durationSec: 4 } };
    const clip: NarrativeTimelineClip = {
      id: 'talk', kind: 'narrative', assetId: 'main', startFrame: 0, durationFrames: 30,
      sourceInSec: 2, sourceOutSec: 3, properties: {}, enabled: true,
    };
    document.timeline.tracks[0]!.clips = [clip];
    document.timeline.tracks.push({
      id: 'broll-track', type: 'visual', role: 'broll', muted: false, hidden: false,
      locked: false, syncLocked: true, stackOrder: 1,
      clips: [{ id: 'broll-clip', kind: 'media', assetId: 'broll', startFrame: 0, durationFrames: 30, sourceInSec: 0, sourceOutSec: 1, enabled: true }],
    });
    expect([...documentSigs(document)].sort()).toEqual(['broll-sig', 'main-sig']);
    expect(documentSigs(emptyEditorDocumentV2({ fps: 30 })).size).toBe(0);
  });
});
