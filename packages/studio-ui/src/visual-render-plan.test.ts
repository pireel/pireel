import { describe, expect, it } from 'vitest';
import {
  assembleHtml,
  editorDocumentRenderPlan,
  emptyComposition,
  emptyEditorDocumentV2,
  type SupplementalVisualMediaClip,
} from '@pireel/studio-engine/composition';
import {
  supplementalVisualAudioMixSegments,
  supplementalVisualAudioSpecs,
  supplementalVisualLayers,
  supplementalVisualMedia,
} from './visual-render-plan';
import { runAgentTimelineTool } from '@pireel/studio-engine/agent-timeline';
import { compositionVisualLayerPlan } from '@pireel/studio-engine/visual-layer-plan';
import type { Block } from '@pireel/studio-engine/composition-core';
import type { EditorTrack, TimelineClip } from '@pireel/studio-engine/editor-document/types';

describe('supplemental visual render plan', () => {
  it('turns every visible video clip into a picture-only engine layer on its own canvas', () => {
    const visual = (
      clipId: string,
      kind: SupplementalVisualMediaClip['kind'],
      source: string,
    ): SupplementalVisualMediaClip => ({
      clipId,
      trackId: 'visual-track',
      stackOrder: 1,
      kind,
      source,
      startSec: 2,
      endSec: 5,
      sourceInSec: 1,
      sourceOutSec: 4,
      muted: true,
    });
    expect(supplementalVisualLayers([
      visual('inserted-local', 'video', 'blob:inserted'),
      visual('remote', 'video', 'https://cdn.test/remote.mp4'),
      visual('still', 'image', 'blob:still'),
    ])).toEqual([
      { id: 'inserted-local', elKey: 'hf-visual-inserted-local', key: 'blob:inserted', srcStart: 1, srcEnd: 4, timelineStart: 2, timelineEnd: 5 },
      { id: 'remote', elKey: 'hf-visual-remote', key: 'https://cdn.test/remote.mp4', srcStart: 1, srcEnd: 4, timelineStart: 2, timelineEnd: 5 },
    ]);
  });

  it('keeps native overlap/order and applies hidden/enabled/source gates', () => {
    const document = emptyEditorDocumentV2({ fps: 30 });
    document.assets.broll = { id: 'broll', kind: 'video', locator: { remoteUrl: 'https://cdn.test/b.mp4' }, metadata: { durationSec: 4 } };
    document.timeline.tracks.push({
      id: 'broll-track', type: 'graphics', role: 'graphics', muted: true, hidden: false, locked: false,
      syncLocked: false, stackOrder: 3, clips: [
        {
          id: 'label', kind: 'graphic', startFrame: 0, durationFrames: 30, enabled: true,
          anchor: { type: 'timeline' }, block: { templateId: 'custom', slots: {} },
        },
        {
          id: 'on', kind: 'media', assetId: 'broll', startFrame: 60, durationFrames: 90, enabled: true,
          sourceInSec: 1, sourceOutSec: 4, box: { x: 0.1, y: 0.2, w: 0.6, h: 0.5 },
          crop: { x: 0.1, y: 0, w: 0.7, h: 1 }, radius: 0.02,
          video: {
            filter: { brightness: 1.1 }, volumeDb: -6,
            audioFadeInSec: 0.5, audioFadeOutSec: 0.7,
          },
        },
        { id: 'off', kind: 'media', assetId: 'broll', startFrame: 180, durationFrames: 30, enabled: false, sourceInSec: 0, sourceOutSec: 1 },
      ],
    });
    document.timeline.tracks.push({
      id: 'hidden-track', type: 'visual', role: 'broll', muted: false, hidden: true, locked: false,
      syncLocked: false, stackOrder: 4, clips: [
        { id: 'hidden', kind: 'media', assetId: 'broll', startFrame: 0, durationFrames: 30, enabled: true, sourceInSec: 0, sourceOutSec: 1 },
      ],
    });
    const plan = editorDocumentRenderPlan(document, { resolveAssetUrl: (asset) => asset.locator.remoteUrl });
    const visuals = supplementalVisualMedia(plan);
    expect(visuals).toEqual([{
      clipId: 'on', trackId: 'broll-track', stackOrder: 3, kind: 'video', source: 'https://cdn.test/b.mp4',
      startSec: 2, endSec: 5, sourceInSec: 1, sourceOutSec: 4, muted: true,
      box: { x: 0.1, y: 0.2, w: 0.6, h: 0.5 },
      crop: { x: 0.1, y: 0, w: 0.7, h: 1 }, radius: 0.02,
      filter: { brightness: 1.1 }, volumeDb: -6, audioFadeInSec: 0.5, audioFadeOutSec: 0.7,
    }]);
    const html = assembleHtml(emptyComposition(), undefined, [], visuals);
    expect(html).toContain('data-hf-visual-clip="on"');
    expect(html).toContain('<div class="hf-native-visual" id="hf-visual-on"');
    expect(html).toContain('<canvas class="hf-native-canvas" id="hf-visual-on-media" data-hf-visual-media');
    expect(html).toContain('window.__parentClock = true;');
    expect(html).toContain('data-source-in="1" data-source-out="4"');
    expect(html).not.toContain('<video');
    expect(html).not.toContain('object-fit');
    expect(html).toContain('left:10%;top:20%;width:60%;height:50%;overflow:hidden');
    expect(html).toContain('data-hf-placement="{&quot;crop&quot;:{&quot;x&quot;:0.1,&quot;y&quot;:0,&quot;w&quot;:0.7,&quot;h&quot;:1},&quot;radius&quot;:0.02}"');
    expect(html).toContain('window.__hfVisualLayout = layout;');
    expect(html, 'a video layer is graded on its frames, not by a CSS filter').toContain('filter:none');
    expect(supplementalVisualLayers(visuals)).toEqual([expect.objectContaining({ id: 'on', color: { brightness: 1.1 } })]);
  });

  it('routes ordinary video-lane sound through the parent engine with trim and mute semantics', () => {
    const visual: SupplementalVisualMediaClip = {
      clipId: 'detached', trackId: 'visual-track', stackOrder: 2, kind: 'video', source: 'blob:video',
      startSec: 4, endSec: 6, sourceInSec: 1, sourceOutSec: 5, muted: false,
      volumeDb: -6, audioFadeInSec: 1, audioFadeOutSec: 0.5,
    };
    const [spec] = supplementalVisualAudioSpecs([visual]);
    expect(spec).toMatchObject({ id: 'visual-audio:detached', url: 'blob:video', speed: 2 });
    expect(spec!.srcTimeAt(3.99)).toBeNull();
    expect(spec!.srcTimeAt(4.5)).toBe(2);
    expect(spec!.srcTimeAt(6)).toBeNull();
    expect(spec!.gainAt(4)).toBe(0);
    expect(spec!.gainAt(4.5)).toBeCloseTo(0.2506, 4);
    expect(spec!.gainAt(5)).toBeCloseTo(0.5012, 4);
    expect(spec!.gainAt(5.75)).toBeCloseTo(0.2506, 4);
    const [exportSegment] = supplementalVisualAudioMixSegments([visual]);
    expect(exportSegment).toMatchObject({
      clipId: 'detached', sourceInSec: 1, sourceOutSec: 5,
      timelineStart: 4, timelineEnd: 6, gain: expect.closeTo(0.5012, 4),
    });
    expect(exportSegment!.fadeAt?.(0.5)).toBeCloseTo(0.5, 4);
    expect(exportSegment!.fadeAt?.(1.75)).toBeCloseTo(0.5, 4);
    expect(supplementalVisualAudioSpecs([{ ...visual, muted: true }])[0]!.gainAt(4.5)).toBe(0);
    expect(supplementalVisualAudioSpecs([{ ...visual, kind: 'image' }])).toEqual([]);
  });

  it('renders resolved images as timed native layers without video clock metadata', () => {
    const document = emptyEditorDocumentV2({ fps: 24 });
    document.assets.still = { id: 'still', kind: 'image', locator: { remoteUrl: 'https://cdn.test/still.jpg' }, metadata: {} };
    document.timeline.tracks.push({
      id: 'still-track', type: 'visual', role: 'broll', muted: false, hidden: false, locked: false,
      syncLocked: false, stackOrder: 8, clips: [
        { id: 'still-clip', kind: 'media', assetId: 'still', startFrame: 12, durationFrames: 48, enabled: true, sourceInSec: 0, sourceOutSec: 2 },
      ],
    });

    const plan = editorDocumentRenderPlan(document, { resolveAssetUrl: (asset) => asset.locator.remoteUrl });
    const visuals = supplementalVisualMedia(plan);
    expect(visuals).toEqual([{
      clipId: 'still-clip', trackId: 'still-track', stackOrder: 8, kind: 'image', source: 'https://cdn.test/still.jpg',
      startSec: 0.5, endSec: 2.5, sourceInSec: 0, sourceOutSec: 2, muted: false,
    }]);

    const html = assembleHtml(emptyComposition(), undefined, [], visuals);
    expect(html).toContain('<div class="comp hf-native-visual" id="hf-visual-still-clip"');
    expect(html).toContain('<img id="hf-visual-still-clip-media" data-hf-visual-media');
    expect(html).toContain('data-start="0.5" data-duration="2"');
    expect(html).not.toContain('<canvas');
    expect(html).not.toContain('window.__parentClock = true;');
  });

  it('carries an image clip\'s grade to its layer, where the colour node takes it', () => {
    const document = emptyEditorDocumentV2({ fps: 24 });
    document.assets.still = { id: 'still', kind: 'image', locator: { remoteUrl: 'https://cdn.test/still.jpg' }, metadata: {} };
    const filter = { exposure: 0.5, contrast: 1.2, lut: 'builtin:look-warm' };
    document.timeline.tracks.push({
      id: 'still-track', type: 'visual', role: 'broll', muted: false, hidden: false, locked: false,
      syncLocked: false, stackOrder: 8, clips: [
        { id: 'still-clip', kind: 'media', assetId: 'still', startFrame: 0, durationFrames: 48, enabled: true, sourceInSec: 0, sourceOutSec: 2, filter },
      ],
    });
    const visuals = supplementalVisualMedia(editorDocumentRenderPlan(document, { resolveAssetUrl: (asset) => asset.locator.remoteUrl }));
    expect(visuals[0]!.filter).toEqual(filter);
    expect(assembleHtml(emptyComposition(), undefined, [], visuals), 'until the graded picture arrives, the parts CSS can show').toContain('filter:contrast(1.2)');
  });

  it('carries the placement keys of image and video clips alike in seconds, and evaluates them in the preview document', () => {
    const document = emptyEditorDocumentV2({ fps: 24 });
    document.assets.still = { id: 'still', kind: 'image', locator: { remoteUrl: 'https://cdn.test/still.jpg' }, metadata: {} };
    document.assets.cam = { id: 'cam', kind: 'video', locator: { remoteUrl: 'https://cdn.test/cam.mp4' }, metadata: { durationSec: 4 } };
    const push = [{ frame: 0, crop: { x: 0, y: 0, w: 1, h: 1 } }, { frame: 48, crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } }];
    const punch = [{ frame: 12, crop: { x: 0, y: 0, w: 1, h: 1 }, ease: 'out' as const }, { frame: 18, crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 } }];
    document.timeline.tracks.push({
      id: 'broll', type: 'visual', role: 'broll', muted: false, hidden: false, locked: false,
      syncLocked: false, stackOrder: 8, clips: [
        { id: 'still-clip', kind: 'media', assetId: 'still', startFrame: 0, durationFrames: 48, enabled: true, sourceInSec: 0, sourceOutSec: 2, keyframes: { placement: push } },
        { id: 'cam-clip', kind: 'media', assetId: 'cam', startFrame: 48, durationFrames: 48, enabled: true, sourceInSec: 0, sourceOutSec: 2, keyframes: { placement: punch } },
      ],
    });
    const visuals = supplementalVisualMedia(editorDocumentRenderPlan(document, { resolveAssetUrl: (asset) => asset.locator.remoteUrl }));
    expect(visuals.map((visual) => visual.keyframes?.placement?.map((key) => key.atSec))).toEqual([[0, 2], [0.5, 0.75]]);
    expect(visuals[1]!.keyframes!.placement![0]).toMatchObject({ ease: 'out' });
    const html = assembleHtml(emptyComposition(), undefined, [], visuals);
    expect(html).toContain('window.__hfPlacementAt = (function(base, keys, frame)');
    expect(html.match(/window\.__hfPlacementAt\(B,K,tl\.time\(\)\)/g)).toHaveLength(2);
  });
});

describe('overlay video in the preview document', () => {
  it('assembles a source-less canvas sized from the asset instead of a video element', () => {
    const visual = (clipId: string, source: string): SupplementalVisualMediaClip => ({
      clipId, trackId: 'visual-track', stackOrder: 1, kind: 'video', source, startSec: 0, endSec: 2,
      sourceInSec: 0, sourceOutSec: 2, muted: false, sourceWidth: 1080, sourceHeight: 1920,
    });
    const html = assembleHtml(emptyComposition(), undefined, undefined, [
      visual('local', 'blob:http://localhost:3005/abc'),
    ]);
    expect(html).not.toContain('<video');
    expect(html).not.toContain('blob:http://localhost:3005/abc');
    expect(html).toContain('<canvas class="hf-native-canvas" id="hf-visual-local-media" data-hf-visual-media');
    expect(html).toContain('width="1080" height="1920"');
  });
});

describe('a title under a cut-out copy of the talk', () => {
  it('reaches the picture both the preview and the export draw: the cut-out copy over the title', () => {
    let document = emptyEditorDocumentV2({ width: 1280, height: 720, fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [{ id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 20, width: 1280, height: 720, hasAudio: true }] }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'spine', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 300 }] }).document!;
    const title = { id: 'title', kind: 'graphic', startFrame: 30, durationFrames: 60, enabled: true, anchor: { type: 'timeline' }, block: { templateId: 'custom', slots: { innerHtml: '<div>BIG</div>', timelineBody: '' } } } as unknown as TimelineClip;
    document.timeline.tracks.push({ id: 'gfx', type: 'graphics', role: 'graphics', name: 'Graphics', stackOrder: 4, muted: false, hidden: false, locked: false, syncLocked: false, clips: [title] } as unknown as EditorTrack);
    document = runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: 'spine', cutout: true }] }).document!;
    const copyLane = document.timeline.tracks.find((track) => track.clips.some((clip) => clip.id === 'spine-cutout'))!;
    document = runAgentTimelineTool(document, 'move_clips', { items: [{ clipId: 'title', below: copyLane.id }] }).document!;
    const visuals = supplementalVisualMedia(editorDocumentRenderPlan(document, { resolveAssetUrl: () => 'https://cdn.example/cam.mp4' }));
    expect(visuals).toEqual([expect.objectContaining({ clipId: 'spine-cutout', personMatte: true, startSec: 0, endSec: 10, sourceInSec: 0, sourceOutSec: 10, audioMuted: true })]);
    const lane = document.timeline.tracks.find((track) => track.clips.some((clip) => clip.id === 'title'))!;
    expect(lane.stackOrder).toBeLessThan(copyLane.stackOrder);
    const block = { id: 'title', templateId: 'custom', slots: {}, startSec: 1, durationSec: 2, trackIndex: lane.stackOrder } as Block;
    expect(compositionVisualLayerPlan([block], visuals).map((layer) => layer.kind)).toEqual(['html', 'media']);
    expect(supplementalVisualLayers(visuals)).toEqual([expect.objectContaining({ id: 'spine-cutout', personMatte: true })]);
  });
});
