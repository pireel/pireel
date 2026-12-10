import { describe, expect, it } from 'vitest';
import { normalizeCommittedDocument } from '@pireel/studio-engine/document-transaction';
import { compositionToEditorDocument, projectDocumentToComposition } from '@pireel/studio-engine/project-document';
import { emptyComposition } from '@pireel/studio-engine/composition-core';
import { applyCaptionDocumentEdit } from '@pireel/studio-engine/caption-document-edit';
import { audioClipDefaults } from '@pireel/studio-engine/audio-tracks';
import { emptyEditorDocumentV2, parseEditorDocumentV2, projectV2ToLegacyComposition, type NarrativeTimelineClip } from '@pireel/studio-engine/editor-document';
import { fittedPlacement, placementAt } from '@pireel/studio-engine/placement';
import { cutawayLayout } from '@pireel/studio-engine/pip-layout';
import { resizeNarrativeTimelineClip, resizeVisualTimelineClip, runAgentTimelineTool, slipNarrativeTimelineClip } from '@pireel/studio-engine/agent-timeline';
import { transcriptTargets } from '@pireel/studio-engine/agent-timeline-v3';
import { playingTranscript } from '@pireel/studio-engine/editor-document/transcript-address';
import { directorPlanFromDocument, withDirectorPlanInSemantics } from '@pireel/studio-engine/director-plan-artifact';
import { sceneDesignsFromDocument, withSceneDesignsInSemantics } from '@pireel/studio-engine/scene-design';

describe('shared agent timeline atoms', () => {
  it('binds planned native visuals and reassigns them when they move across Director scenes', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document.semantics = withDirectorPlanInSemantics(document.semantics, {
      goal: 'Move from claim to proof.',
      creativeThesis: 'Evidence replaces assertion.',
      rhythmArc: 'Claim holds, proof accelerates, result settles.',
      designSystem: {
        visualConcept: 'Assertion resolving into evidence.',
        composition: 'Speaker field hands off to a full evidence plane.',
        typography: 'One display claim with restrained evidence labels.',
        colorAndMaterial: 'Neutral source color with one proof accent.',
        imagery: 'Preserve real source and evidence pixels.',
        motion: 'Motivated handoff, localized reveal, clean hold.',
        sound: 'Voice first with truthful source sound at proof.',
      },
      scenes: [
        { id: 'claim', label: 'Claim', startFrame: 0, durationFrames: 120, viewerTask: 'understand', narrativeRole: 'explain', sceneFamily: 'speaker-clean', purpose: 'State the idea.', treatmentId: 'source-claim', visualAnchor: 'Speaker', visualTreatment: 'Speaker-led source field.', motionPlan: 'Enter, develop, hold, clear.', soundPlan: 'Voice first.', assetStrategy: 'Use source.', brollDecision: 'none', brollRationale: 'Continuity carries the claim.' },
        { id: 'proof', label: 'Proof', startFrame: 120, durationFrames: 180, viewerTask: 'believe', narrativeRole: 'prove', sceneFamily: 'media-evidence', purpose: 'Show evidence.', treatmentId: 'evidence-plane', visualAnchor: 'Evidence', visualTreatment: 'Dominant source evidence plane.', motionPlan: 'Reveal, inspect, hold, clear.', soundPlan: 'Voice with truthful source sound.', assetStrategy: 'Use evidence source.', brollDecision: 'source', brollRationale: 'The claim must be seen.' },
      ],
    });
    document.semantics.scenes = [
      { id: 'claim', clipIds: [] },
      { id: 'proof', clipIds: [] },
    ];
    document.semantics = withSceneDesignsInSemantics(document.semantics, { scenes: [{
      sceneId: 'claim', designIntent: 'Keep the claim human.', composition: 'Speaker remains the anchor.',
      choreography: 'Establish, emphasize, hold, clear.', continuity: 'Carry cadence into proof.', successCriteria: 'Speaker remains readable.',
    }, {
      sceneId: 'proof', designIntent: 'Make proof inspectable.', composition: 'Evidence remains dominant.',
      choreography: 'Reveal, inspect, hold, clear.', continuity: 'Resolve the claim into evidence.', successCriteria: 'Evidence remains readable.',
    }] });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [{ id: 'evidence', kind: 'image', url: 'https://cdn.example/evidence.png' }],
    }).document!;
    const placed = runAgentTimelineTool(document, 'add_clips', {
      clips: [{ id: 'evidence-clip', assetId: 'evidence', startFrame: 30, durationFrames: 60, sceneId: 'claim' }],
    });
    expect(placed.ok).toBe(true);
    expect(placed.document!.semantics.scenes.find((scene) => scene.id === 'claim')?.clipIds).toContain('evidence-clip');
    expect((placed.data as { clipIds: string[] }).clipIds).toEqual(['evidence-clip']);
    expect(directorPlanFromDocument(placed.document!)).toBeDefined();
    expect(sceneDesignsFromDocument(placed.document!)?.scenes.map((scene) => scene.sceneId)).toEqual(['claim', 'proof']);

    const moved = runAgentTimelineTool(placed.document!, 'move_clips', {
      items: [{ clipId: 'evidence-clip', startFrame: 150 }],
    });
    expect(moved.ok).toBe(true);
    expect(moved.document!.semantics.scenes.find((scene) => scene.id === 'claim')?.clipIds).not.toContain('evidence-clip');
    expect(moved.document!.semantics.scenes.find((scene) => scene.id === 'proof')?.clipIds).toContain('evidence-clip');
  });

  it('registers exact TTS text, places narration audio, and relays audio-only captions', () => {
    const empty = emptyEditorDocumentV2({ fps: 30 });
    const registered = runAgentTimelineTool(empty, 'register_media', {
      assets: [{ id: 'tts-1', kind: 'audio', url: 'https://cdn.example/tts.mp3', durationSec: 4, transcriptText: '第一句。第二句。' }],
    });
    expect(registered.ok).toBe(true);
    const placed = runAgentTimelineTool(registered.document!, 'add_clips', {
      clips: [{ assetId: 'tts-1', role: 'narration', startFrame: 0, durationFrames: 120 }],
    });
    expect(placed.ok).toBe(true);
    const narration = placed.document!.timeline.tracks.find((track) => track.role === 'narration')!;
    expect(narration).toMatchObject({ type: 'audio', clips: [{ kind: 'audio', assetId: 'tts-1', properties: { volumeDb: 4 } }] });
    const projectedNarration = projectV2ToLegacyComposition(placed.document!).audioTracks?.[0];
    expect(projectedNarration).toMatchObject({ role: 'narration' });
    expect(audioClipDefaults(projectedNarration!).fadeInSec).toBe(0);
    expect(audioClipDefaults(projectedNarration!).fadeOutSec).toBe(0);
    const captions = applyCaptionDocumentEdit({
      document: placed.document!, patch: { on: true, preset: 'ln-clean' }, source: { mode: 'track', trackId: narration.id }, mainTranscript: null, clipTranscripts: {},
    });
    expect(captions.ok).toBe(true);
    if (!captions.ok) return;
    expect(captions.document.semantics.managedCaptionSource).toEqual({ mode: 'track', trackId: narration.id });
    expect(captions.document.timeline.tracks.find((track) => track.role === 'managedCaptions')!.clips.length).toBeGreaterThan(0);
  });

  it('keeps a synthesizer\'s measured sentence timing over the script spread, and reads the narration lane by default', () => {
    const registered = runAgentTimelineTool(emptyEditorDocumentV2({ fps: 30 }), 'register_media', {
      assets: [{ id: 'tts-2', kind: 'audio', url: 'https://cdn.example/tts2.mp3', durationSec: 4, transcriptText: '第一句。第二句。',
        transcript: [{ start: 0.2, end: 1.1, text: '第一句。' }, { start: 1.6, end: 3.8, text: '第二句。' }] }],
    });
    expect(registered.document!.semantics.transcripts['tts-2']).toEqual([{ start: 0.2, end: 1.1, text: '第一句。' }, { start: 1.6, end: 3.8, text: '第二句。' }]);
    const placed = runAgentTimelineTool(registered.document!, 'add_clips', { clips: [{ assetId: 'tts-2', role: 'narration', startFrame: 0 }] });
    expect(transcriptTargets(placed.document!, {}).assetIds).toEqual(['tts-2']);
  });

  it('starts narration above source level and caps a new music bed below it', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'voice', kind: 'audio', url: 'https://cdn.example/voice.mp3', durationSec: 5 },
      { id: 'music', kind: 'audio', url: 'https://cdn.example/music.mp3', durationSec: 5 },
    ] }).document!;
    const placed = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'voice-clip', assetId: 'voice', role: 'narration', startFrame: 0 },
      { id: 'music-clip', assetId: 'music', role: 'music', startFrame: 0, volumeDb: -14 },
    ] });
    expect(placed.ok).toBe(true);
    expect(placed.document!.timeline.tracks.find((track) => track.role === 'narration')?.clips[0]).toMatchObject({ properties: { volumeDb: 4 } });
    expect(placed.document!.timeline.tracks.find((track) => track.role === 'music')?.clips[0]).toMatchObject({ properties: { volumeDb: -14 } });
    expect(placed.data).not.toHaveProperty('autoMix');
  });

  it('writes music fades that fit when music is placed, and keeps fades it is given', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'music', kind: 'audio', url: 'https://cdn.example/music.mp3', durationSec: 30 },
      { id: 'voice', kind: 'audio', url: 'https://cdn.example/voice.mp3', durationSec: 12 },
    ] }).document!;
    const placed = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'short', assetId: 'music', role: 'music', startFrame: 0, durationFrames: 30 },
      { id: 'given', assetId: 'music', role: 'music', startFrame: 60, durationFrames: 300, fades: { in: 0 } },
      { id: 'vo', assetId: 'voice', role: 'narration', startFrame: 0, durationFrames: 90 },
    ] });
    expect(placed.ok, JSON.stringify(placed)).toBe(true);
    const clip = (id: string) => placed.document!.timeline.tracks.flatMap((track) => track.clips).find((candidate) => candidate.id === id) as { properties: Record<string, unknown> };
    expect(clip('short').properties).toMatchObject({ fadeInSec: 0.8, fadeOutSec: 0.2 });
    expect(clip('given').properties).toMatchObject({ fadeInSec: 0, fadeOutSec: 1.5 });
    expect(clip('vo').properties).not.toHaveProperty('fadeInSec');
  });

  it('reports the music it ducks under new narration and a clip that runs past the picture', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 10 },
      { id: 'voice', kind: 'audio', url: 'https://cdn.example/voice.mp3', durationSec: 12 },
      { id: 'music', kind: 'audio', url: 'https://cdn.example/music.mp3', durationSec: 30 },
    ] }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'cam-clip', assetId: 'cam', startFrame: 0, durationFrames: 300 },
      { id: 'bed', assetId: 'music', role: 'music', startFrame: 0, durationFrames: 300 },
    ] }).document!;
    expect(document.timeline.tracks.find((track) => track.role === 'music')?.clips[0]).toMatchObject({ properties: { volumeDb: -24, fadeInSec: 0.8, fadeOutSec: 1.5 } });
    document = runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: 'bed', volumeDb: -18 }] }).document!;
    const placed = runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'vo', assetId: 'voice', role: 'narration', startFrame: 0, durationFrames: 360 }] });
    expect(placed.ok, JSON.stringify(placed)).toBe(true);
    expect(placed.data).toMatchObject({ autoMix: [{ clipId: 'bed', fromDb: -18, toDb: -24 }], pastPictureEnd: [{ clipId: 'vo', byFrames: 60 }] });
    expect(placed.summary).toContain('music ducked to -24 dB');
    expect(placed.summary).toContain('runs 60 frames past the last picture clip');
  });

  it('rejects overlapping audible narration on parallel tracks while allowing music underneath', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'voice-a', kind: 'audio', url: 'https://cdn.example/voice-a.mp3', durationSec: 5 },
      { id: 'voice-b', kind: 'audio', url: 'https://cdn.example/voice-b.mp3', durationSec: 5 },
      { id: 'music', kind: 'audio', url: 'https://cdn.example/music.mp3', durationSec: 5 },
    ] }).document!;
    const first = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'voice-a-clip', assetId: 'voice-a', role: 'narration', startFrame: 0 },
      { id: 'music-clip', assetId: 'music', role: 'music', startFrame: 0 },
    ] });
    expect(first.ok).toBe(true);
    const createdTrack = runAgentTimelineTool(first.document!, 'manage_tracks', {
      action: 'create', type: 'audio', role: 'narration', trackId: 'alternate-narration', name: 'Alternate narration',
    });
    const conflicted = runAgentTimelineTool(createdTrack.document!, 'add_clips', { clips: [
      { id: 'voice-b-clip', assetId: 'voice-b', role: 'narration', trackId: 'alternate-narration', startFrame: 30 },
    ] });
    expect(conflicted.ok).toBe(false);
    expect(conflicted.error).toContain('Narration clips cannot overlap in one output');
    expect(conflicted.document).toBeUndefined();
    expect(createdTrack.document!.timeline.tracks.find((track) => track.id === 'alternate-narration')?.clips).toHaveLength(0);
  });

  it('keeps overlapping SFX on separate free audio lanes and reuses a lane after the collision ends', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'sfx-open', kind: 'audio', url: 'https://cdn.example/open.m4a', durationSec: 3 },
      { id: 'sfx-pour', kind: 'audio', url: 'https://cdn.example/pour.m4a', durationSec: 3 },
      { id: 'sfx-settle', kind: 'audio', url: 'https://cdn.example/settle.m4a', durationSec: 1 },
    ] }).document!;

    const placed = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'open', assetId: 'sfx-open', role: 'sfx', startFrame: 0 },
      { id: 'pour', assetId: 'sfx-pour', role: 'sfx', startFrame: 30 },
      { id: 'settle', assetId: 'sfx-settle', role: 'sfx', startFrame: 90 },
    ] });

    expect(placed.ok, JSON.stringify(placed)).toBe(true);
    const tracks = placed.document!.timeline.tracks.filter((track) => track.role === 'sfx');
    expect(tracks).toHaveLength(2);
    expect(tracks.find((track) => track.clips.some((clip) => clip.id === 'open'))?.clips.map((clip) => clip.id)).toEqual(['open', 'settle']);
    expect(tracks.find((track) => track.clips.some((clip) => clip.id === 'pour'))?.clips.map((clip) => clip.id)).toEqual(['pour']);
    expect((placed.data as { overwrittenClipIds?: string[] }).overwrittenClipIds).toBeUndefined();
  });

  it('skips a duplicate title with the same text in an overlapping time window', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    const first = runAgentTimelineTool(document, 'set_texts', { items: [{
      id: 'line-1', text: '普通的人生，依然值得被爱', startFrame: 1500, durationFrames: 120,
      placement: { xPct: 10, yPct: 40, widthPct: 80, heightPct: 16 },
    }] });
    expect(first.ok).toBe(true);
    const second = runAgentTimelineTool(first.document!, 'set_texts', { items: [{
      id: 'line-copy', text: '普通的人生，依然值得被爱', startFrame: 1506, durationFrames: 117,
      placement: { xPct: 8, yPct: 26, widthPct: 84, heightPct: 14 },
    }] });
    expect(second.ok).toBe(true);
    expect((second.data as { skippedDuplicates?: string[] }).skippedDuplicates).toHaveLength(1);
    const titles = second.document!.timeline.tracks.flatMap((track) => track.clips)
      .filter((clip) => clip.kind === 'graphic');
    expect(titles).toHaveLength(1);
    const echo = runAgentTimelineTool(second.document!, 'set_texts', { items: [{
      id: 'line-echo', text: '普通的人生，依然值得被爱', startFrame: 2700, durationFrames: 90,
    }] });
    expect(echo.ok).toBe(true);
    expect((echo.data as { clipIds: string[] }).clipIds).toEqual(['line-echo']);
  });

  it('lengthening a graphic onto the next one moves it to a free lane and leaves the next one whole', () => {
    const document = emptyEditorDocumentV2({ fps: 30 });
    const placed = runAgentTimelineTool(document, 'set_texts', { items: [
      { id: 'g1', text: '标题一', startFrame: 60, durationFrames: 120 },
      { id: 'g2', text: '标题二', startFrame: 180, durationFrames: 60 },
    ] }).document!;
    const where = (doc: typeof placed) => Object.fromEntries(doc.timeline.tracks.flatMap((track) => track.clips.map((clip) => [clip.id, [track.id, clip.startFrame, clip.startFrame + clip.durationFrames]])));
    for (const [tool, input] of [
      ['set_clip_properties', { items: [{ clipId: 'g1', durationFrames: 200 }] }],
      ['set_texts', { items: [{ id: 'g1', durationFrames: 200 }] }],
    ] as const) {
      const out = runAgentTimelineTool(placed, tool, input);
      expect(out.ok, JSON.stringify(out)).toBe(true);
      const after = where(out.document!);
      expect(after.g2, tool).toEqual(where(placed).g2);
      expect(after.g1![1], tool).toBe(60);
      expect(after.g1![2], tool).toBe(260);
      expect(after.g1![0], tool).not.toBe(after.g2![0]);
    }
  });

  it('a graphic given a box by hand stays where it was put', () => {
    const placed = runAgentTimelineTool(emptyEditorDocumentV2({ fps: 30 }), 'set_texts', { items: [{ id: 'g1', text: '标题', startFrame: 0, durationFrames: 60 }] }).document!;
    const out = runAgentTimelineTool(placed, 'set_clip_properties', { items: [{ clipId: 'g1', box: { x: 0.1, y: 0.05, w: 0.8, h: 0.2 } }] });
    expect(out.ok, JSON.stringify(out)).toBe(true);
    const clip = out.document!.timeline.tracks.flatMap((track) => track.clips).find((entry) => entry.id === 'g1') as { block: { box: unknown; autoFit?: false } };
    expect(clip.block.box).toEqual({ x: 0.1, y: 0.05, w: 0.8, h: 0.2 });
    expect(clip.block.autoFit).toBe(false);
  });

  it('creates a requested track once under that id, reuses it, and never overwrites a text already there', () => {
    const document = emptyEditorDocumentV2({ fps: 30 });
    const placed = runAgentTimelineTool(document, 'set_texts', { items: [
      { id: 't1', text: '人生的奥德赛时期', startFrame: 30, durationFrames: 105, trackId: 'track_graphics' },
      { id: 't2', text: '得到过，也失去过', startFrame: 450, durationFrames: 90, trackId: 'track_graphics' },
      { id: 't3', text: '终点不是功成名就', startFrame: 1320, durationFrames: 90, trackId: 'track_graphics' },
      { id: 't4', text: '普通的人生', startFrame: 1380, durationFrames: 240, trackId: 'track_graphics' },
    ] });
    expect(placed.ok, JSON.stringify(placed)).toBe(true);
    const graphics = placed.document!.timeline.tracks.filter((track) => track.type === 'graphics');
    expect(graphics.map((track) => track.id)).toContain('track_graphics');
    const requested = graphics.find((track) => track.id === 'track_graphics')!;
    expect(requested.clips.map((clip) => clip.id)).toEqual(['t1', 't2', 't3']);
    expect(graphics).toHaveLength(2);
    expect(graphics.find((track) => track.id !== 'track_graphics')!.clips.map((clip) => clip.id)).toEqual(['t4']);
    const data = placed.data as { relocatedClipIds?: string[]; note?: string };
    expect(data.relocatedClipIds).toEqual(['t4']);
    expect(data.note).toContain('Nothing was overwritten');
    const later = runAgentTimelineTool(placed.document!, 'set_texts', { items: [
      { id: 't5', text: '依然值得被爱', startFrame: 900, durationFrames: 60, trackId: 'track_graphics' },
    ] });
    expect(later.ok).toBe(true);
    expect(later.document!.timeline.tracks.filter((track) => track.type === 'graphics')).toHaveLength(2);
    expect(later.document!.timeline.tracks.find((track) => track.id === 'track_graphics')!.clips.map((clip) => clip.id)).toEqual(['t1', 't2', 't5', 't3']);
  });

  it('keeps overlay text out of the caption band and off concurrent titles', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = { ...document, appearance: { ...document.appearance, captionStyle: { on: true, preset: 'ln-clean', yPct: 84 } } };
    const first = runAgentTimelineTool(document, 'set_texts', { items: [{
      id: 'title-low', text: 'bottom line', startFrame: 300, durationFrames: 150,
      placement: { xPct: 10, yPct: 66, widthPct: 70, heightPct: 20 },
    }] });
    expect(first.ok).toBe(true);
    const lowBox = first.document!.timeline.tracks.flatMap((track) => track.clips)
      .find((clip) => clip.id === 'title-low')!;
    const lowRect = (lowBox as { block: { box: { y: number; h: number } } }).block.box;
    expect(lowRect.y + lowRect.h).toBeLessThanOrEqual(0.84 - 0.14);

    const second = runAgentTimelineTool(first.document!, 'set_texts', { items: [{
      id: 'title-peer', text: 'concurrent', startFrame: 360, durationFrames: 150,
      placement: { xPct: 10, yPct: Math.round(lowRect.y * 100), widthPct: 70, heightPct: 16 },
    }] });
    expect(second.ok).toBe(true);
    const peerRect = (second.document!.timeline.tracks.flatMap((track) => track.clips)
      .find((clip) => clip.id === 'title-peer') as { block: { box: { y: number; h: number } } }).block.box;
    expect(peerRect.y + peerRect.h).toBeLessThanOrEqual(lowRect.y);

    const later = runAgentTimelineTool(second.document!, 'set_texts', { items: [{
      id: 'title-later', text: 'different moment', startFrame: 900, durationFrames: 120,
      placement: { xPct: 10, yPct: Math.round(lowRect.y * 100), widthPct: 70, heightPct: 16 },
    }] });
    expect(later.ok).toBe(true);
    const laterRect = (later.document!.timeline.tracks.flatMap((track) => track.clips)
      .find((clip) => clip.id === 'title-later') as { block: { box: { y: number } } }).block.box;
    expect(Math.round(laterRect.y * 100)).toBe(Math.round(lowRect.y * 100));
  });

  it('appends unanchored batch clips sequentially instead of stacking them at the track head', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'voice', kind: 'audio', url: 'https://cdn.example/voice.mp3', durationSec: 12 },
      { id: 'vid-a', kind: 'video', url: 'https://cdn.example/a.mp4', durationSec: 20 },
      { id: 'vid-b', kind: 'video', url: 'https://cdn.example/b.mp4', durationSec: 20 },
      { id: 'vid-c', kind: 'video', url: 'https://cdn.example/c.mp4', durationSec: 20 },
    ] }).document!;
    const placed = runAgentTimelineTool(document, 'add_clips', { clips: [
      { assetId: 'voice', role: 'narration', startFrame: 0, durationFrames: 360 },
      { id: 'shot-a', assetId: 'vid-a', role: 'primary', mute: true, source: [1, 4] },
      { id: 'shot-b', assetId: 'vid-b', role: 'primary', mute: true, source: [0, 5] },
      { id: 'shot-c', assetId: 'vid-c', role: 'primary', mute: true, source: [2, 6] },
    ] });
    expect(placed.ok, JSON.stringify(placed)).toBe(true);
    const primary = placed.document!.timeline.tracks.find((track) => track.role === 'primaryNarrative')!;
    expect(primary.clips.map((clip) => clip.id)).toEqual(['shot-a', 'shot-b', 'shot-c']);
    expect(primary.clips.map((clip) => clip.startFrame)).toEqual([0, 90, 240]);
    expect(primary.clips.reduce((sum, clip) => sum + clip.durationFrames, 0)).toBe(360);
  });

  it('inherits probed dimensions when an alias registers the same local source', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [{
      id: 'library-video', kind: 'video', localSig: 'same.mp4:1:1', durationSec: 8, width: 960, height: 1280,
    }] }).document!;
    const alias = runAgentTimelineTool(document, 'register_media', { assets: [{
      id: 'v1', kind: 'video', localSig: 'same.mp4:1:1', durationSec: 4,
    }] });
    expect(alias.document!.assets.v1.metadata).toMatchObject({ durationSec: 4, width: 960, height: 1280 });
  });

  it('gives agent-created title text an editable safe-area box', () => {
    const added = runAgentTimelineTool(emptyEditorDocumentV2({ fps: 30 }), 'set_texts', {
      items: [{ id: 'title-1', text: '重点信息', startFrame: 0, durationFrames: 60 }],
    });
    expect(added.ok).toBe(true);
    expect(added.document!.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === 'title-1')).toMatchObject({
      kind: 'graphic',
      block: { box: { x: 0.1, y: 0.34, w: 0.8, h: 0.32 }, slots: { preset: 'clean' } },
    });
  });

  it('persists native display-text preset, animation, style and planned placement', () => {
    const added = runAgentTimelineTool(emptyEditorDocumentV2({ fps: 30, width: 1080, height: 1920 }), 'set_texts', {
      items: [{
        id: 'hook', text: '仍然相信理想', startFrame: 30, durationFrames: 75,
        preset: 'editorial', animation: 'wordReveal', color: '#F7F1E8', accentColor: '#D8A84E',
        fontSize: 84, fontWeight: 650, fontFamily: 'serif', align: 'left',
        placement: { xPct: 10, yPct: 18, widthPct: 76, heightPct: 22 },
      }],
    });
    expect(added.ok).toBe(true);
    const clip = added.document!.timeline.tracks.flatMap((track) => track.clips).find((candidate) => candidate.id === 'hook');
    expect(clip).toMatchObject({
      kind: 'graphic',
      block: {
        box: { x: 0.1, y: 0.18, w: 0.76, h: 0.22 },
        slots: {
          preset: 'editorial', animation: 'wordReveal', color: '#F7F1E8', accentColor: '#D8A84E',
          fontSize: 84, fontWeight: 650, fontFamily: 'serif', align: 'left',
        },
      },
    });
  });

  it('reuses one graphics lane for sequential display text and allocates another only for overlap', () => {
    const added = runAgentTimelineTool(emptyEditorDocumentV2({ fps: 30 }), 'set_texts', {
      items: [
        { id: 'a', text: 'A', startFrame: 0, durationFrames: 30 },
        { id: 'b', text: 'B', startFrame: 30, durationFrames: 30 },
        { id: 'overlap', text: 'C', startFrame: 45, durationFrames: 30 },
      ],
    });
    expect(added.ok).toBe(true);
    const graphics = added.document!.timeline.tracks.filter((track) => track.type === 'graphics');
    expect(graphics).toHaveLength(2);
    expect(graphics.find((track) => track.stackOrder === 2)?.clips.map((clip) => clip.id)).toEqual(['a', 'b']);
    expect(graphics.find((track) => track.stackOrder === 3)?.clips.map((clip) => clip.id)).toEqual(['overlap']);
  });

  it('uses a generated speech estimate as the initial asset and clip duration', () => {
    const empty = emptyEditorDocumentV2({ fps: 30 });
    const registered = runAgentTimelineTool(empty, 'register_media', {
      assets: [{
        id: 'tts-estimated', kind: 'audio', url: 'https://cdn.example/tts.mp3',
        estimatedDurationSec: 46.1, transcriptText: '这是已经确定的配音文稿。',
      }],
    });
    expect(registered.document!.assets['tts-estimated']!.metadata.durationSec).toBe(46.1);
    const placed = runAgentTimelineTool(registered.document!, 'add_clips', {
      clips: [{ assetId: 'tts-estimated', role: 'narration', startFrame: 0 }],
    });
    const narration = placed.document!.timeline.tracks.find((track) => track.role === 'narration')!;
    expect(narration.clips[0]!.durationFrames).toBe(1_383);
    expect(narration.clips[0]).toMatchObject({ sourceInSec: 0, sourceOutSec: 46.1 });
  });

  it('mutes B-roll footage by default and stores an explicit mute:false as the shot-scoped audio setting', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [
        { id: 'local:quiet', kind: 'video', localSig: 'quiet.mp4:100:1', durationSec: 5 },
        { id: 'local:loud', kind: 'video', localSig: 'loud.mp4:200:2', durationSec: 5 },
      ],
    }).document!;
    const placed = runAgentTimelineTool(document, 'add_clips', {
      clips: [
        { id: 'quiet-clip', role: 'broll', assetId: 'local:quiet', startFrame: 30, mute: true },
        { id: 'loud-clip', role: 'broll', assetId: 'local:loud', startFrame: 240, mute: false },
        { id: 'default-clip', role: 'broll', assetId: 'local:loud', startFrame: 600 },
      ],
    });
    expect(placed.ok).toBe(true);
    const broll = placed.document!.timeline.tracks.find((track) => track.role === 'broll')!;
    const quiet = broll.clips.find((clip) => clip.id === 'quiet-clip') as { video?: { audioMuted?: boolean } };
    const loud = broll.clips.find((clip) => clip.id === 'loud-clip') as { video?: { audioMuted?: boolean } };
    const silent = broll.clips.find((clip) => clip.id === 'default-clip') as { video?: { audioMuted?: boolean } };
    expect(quiet.video?.audioMuted).toBe(true);
    expect(loud.video?.audioMuted).toBe(false);
    expect(silent.video?.audioMuted).toBe(true);
  });

  it('keeps an overwrite destination track alive when a later clip fully replaces its contents', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [
        { id: 'local:first', kind: 'video', localSig: 'first.mp4:100:1', durationSec: 5 },
        { id: 'local:second', kind: 'video', localSig: 'second.mp4:200:2', durationSec: 5 },
      ],
    }).document!;

    const first = runAgentTimelineTool(document, 'add_clips', {
      clips: [{ id: 'first-clip', role: 'broll', assetId: 'local:first', startFrame: 261 }],
    });
    const targetTrackId = first.document!.timeline.tracks.find((track) => track.role === 'broll')!.id;
    const placed = runAgentTimelineTool(first.document!, 'add_clips', {
      clips: [{ id: 'second-clip', role: 'broll', assetId: 'local:second', trackId: targetTrackId, startFrame: 261 }],
    });

    expect(placed.ok).toBe(true);
    const broll = placed.document!.timeline.tracks.find((track) => track.role === 'broll');
    expect(broll).toBeDefined();
    expect(broll!.clips).toHaveLength(1);
    expect(broll!.clips[0]).toMatchObject({ id: 'second-clip', assetId: 'local:second' });
    expect(placed.data).toMatchObject({
      clipIds: ['second-clip'],
      overwrittenClipIds: ['first-clip'],
    });
  });

  it('places an assembled video sequence as peer sources on the ordered narrative lane', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [
        { id: 'hook', kind: 'video', url: 'https://cdn.example/hook.mp4', durationSec: 3 },
        { id: 'proof', kind: 'video', url: 'https://cdn.example/proof.mp4', durationSec: 5 },
      ],
    }).document!;

    const placed = runAgentTimelineTool(document, 'add_clips', {
      clips: [
        { id: 'hook-clip', role: 'primary', assetId: 'hook', startFrame: 0, durationFrames: 90 },
        { id: 'proof-clip', role: 'primary', assetId: 'proof', startFrame: 90, durationFrames: 150 },
      ],
    });

    expect(placed.ok).toBe(true);
    const primary = placed.document!.timeline.tracks.find((track) => track.role === 'primaryNarrative')!;
    expect(primary.clips).toMatchObject([
      { id: 'hook-clip', kind: 'narrative', assetId: 'hook', startFrame: 0, durationFrames: 90 },
      { id: 'proof-clip', kind: 'narrative', assetId: 'proof', startFrame: 90, durationFrames: 150 },
    ]);
    expect(placed.document!.semantics).not.toHaveProperty('primaryNarrativeAssetId');
    expect(placed.document!.timeline.tracks.filter((track) => track.role === 'broll')).toHaveLength(0);
    const projected = projectV2ToLegacyComposition(placed.document!);
    expect(projected.video).toBeNull();
    expect(projected.shots).toMatchObject([
      { id: 'hook-clip', src: 'https://cdn.example/hook.mp4' },
      { id: 'proof-clip', src: 'https://cdn.example/proof.mp4' },
    ]);
    const oldHierarchicalRow = {
      ...placed.document!,
      semantics: { ...placed.document!.semantics, primaryNarrativeAssetId: 'hook' },
    };
    expect(parseEditorDocumentV2(oldHierarchicalRow)!.semantics).not.toHaveProperty('primaryNarrativeAssetId');
    expect(projectV2ToLegacyComposition(oldHierarchicalRow)).toMatchObject({
      video: null,
      shots: [
        { id: 'hook-clip', src: 'https://cdn.example/hook.mp4' },
        { id: 'proof-clip', src: 'https://cdn.example/proof.mp4' },
      ],
    });

    const continued = runAgentTimelineTool(placed.document!, 'add_clips', {
      clips: [{ id: 'hook-return', role: 'primary', assetId: 'hook', startFrame: 240, durationFrames: 60 }],
    });
    expect(continued.ok).toBe(true);
    expect(continued.document!.semantics).not.toHaveProperty('primaryNarrativeAssetId');
  });

  it('rejects a non-video asset on the primary narrative lane', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [{ id: 'still', kind: 'image', url: 'https://cdn.example/still.png' }],
    }).document!;
    const placed = runAgentTimelineTool(document, 'add_clips', {
      clips: [{ role: 'primary', assetId: 'still', startFrame: 0, durationFrames: 90 }],
    });
    expect(placed).toMatchObject({ ok: false, error: expect.stringContaining('primary narrative lane accepts video') });
  });

  it('places a muted B-roll batch that mixes pictures and videos, and names the clip whose sound settings are out of range', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [
        { id: 'clip-a', kind: 'video', url: 'https://cdn.example/a.mp4', durationSec: 30 },
        { id: 'page', kind: 'image', url: 'https://cdn.example/page.png' },
        { id: 'clip-b', kind: 'video', url: 'https://cdn.example/b.mp4', durationSec: 30 },
      ],
    }).document!;
    const placed = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'b1', assetId: 'clip-a', role: 'broll', startFrame: 0, durationFrames: 60, mute: true },
      { id: 'b2', assetId: 'page', role: 'broll', startFrame: 60, durationFrames: 60, mute: true },
      { id: 'b3', assetId: 'clip-b', role: 'broll', startFrame: 120, durationFrames: 60, mute: true },
    ] });
    expect(placed.ok).toBe(true);
    const clips = placed.document!.timeline.tracks.flatMap((track) => track.clips);
    expect(clips.map((clip) => clip.id)).toEqual(['b1', 'b2', 'b3']);
    expect(clips.find((clip) => clip.id === 'b2')).not.toHaveProperty('video');
    expect(clips.find((clip) => clip.id === 'b3')).toMatchObject({ video: { audioMuted: true } });

    const loud = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'fine', assetId: 'clip-a', role: 'broll', startFrame: 0, durationFrames: 60 },
      { id: 'long-fade', assetId: 'clip-b', role: 'broll', startFrame: 60, durationFrames: 60, fades: { in: 400 } },
    ] });
    expect(loud).toMatchObject({ ok: false, error: 'clips[1] (long-fade): Clip volume must be within -60..20 dB and audio fades within 0..10 s.' });
  });

  it('keeps the speaker in a corner window under B-roll laid over the talk, unless the row asks for the picture full frame', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [
        { id: 'talk', kind: 'video', url: 'https://cdn.example/talk.mp4', durationSec: 20, width: 1920, height: 1080 },
        { id: 'page', kind: 'image', url: 'https://cdn.example/page.png', width: 1920, height: 1080 },
        { id: 'street', kind: 'video', url: 'https://cdn.example/street.mp4', durationSec: 10, width: 1920, height: 1080 },
      ],
    }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'talk-a', assetId: 'talk', role: 'primary', startFrame: 0, source: [0, 4] },
      { id: 'talk-b', assetId: 'talk', role: 'primary', startFrame: 120, source: [5, 9] },
    ] }).document!;
    const placed = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'across', assetId: 'page', role: 'broll', startFrame: 90, durationFrames: 60 },
      { id: 'full', assetId: 'street', role: 'broll', startFrame: 180, durationFrames: 30, mute: true, pip: { layout: 'none' } },
      { id: 'side', assetId: 'street', role: 'broll', startFrame: 210, durationFrames: 30, mute: true, pip: { layout: 'split' } },
    ] });
    expect(placed.ok).toBe(true);
    expect(placed.data).toMatchObject({ layouts: [{ clipId: 'across', layout: 'presenter' }, { clipId: 'side', layout: 'split' }] });
    expect(placed.data).not.toHaveProperty('rowClipIds');
    const spine = placed.document!.timeline.tracks.find((track) => track.id === placed.document!.semantics.primaryNarrativeTrackId)!.clips;
    const windowed = spine.filter((clip) => clip.kind === 'narrative' && clip.box);
    expect(windowed.map((clip) => [clip.startFrame, clip.durationFrames])).toEqual([[90, 30], [120, 30], [210, 30]]);
    expect(['across', 'full', 'side'].map((id) => cutawayLayout(placed.document!, id)?.layout ?? null)).toEqual(['presenter', null, 'split']);
    expect(spine.find((clip) => clip.startFrame <= 180 && clip.startFrame + clip.durationFrames > 180)).not.toHaveProperty('box');
    const spineOrder = placed.document!.timeline.tracks.find((track) => track.id === placed.document!.semantics.primaryNarrativeTrackId)!.stackOrder;
    const laneOf = (doc: typeof document, clipId: string) => doc.timeline.tracks.find((track) => track.clips.some((clip) => clip.id === clipId))!;
    expect(laneOf(placed.document!, 'across').stackOrder).toBeLessThan(spineOrder);
    for (const id of ['full', 'side']) expect(laneOf(placed.document!, id).stackOrder).toBeGreaterThan(spineOrder);
    const later = runAgentTimelineTool(placed.document!, 'add_clips', { clips: [{ id: 'later', assetId: 'street', role: 'broll', startFrame: 100, durationFrames: 20, mute: true, pip: { layout: 'none' } }] });
    expect(later.ok, JSON.stringify(later)).toBe(true);
    expect(laneOf(later.document!, 'later').stackOrder).toBeGreaterThan(spineOrder);

    const both = runAgentTimelineTool(document, 'add_clips', { clips: [{ assetId: 'page', role: 'broll', startFrame: 0, durationFrames: 30, box: { x: 0, y: 0, w: .5, h: .5 }, pip: { layout: 'inset' } }] });
    expect(both).toMatchObject({ ok: false, error: 'conflicting_fields' });
    const boxed = runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'card', assetId: 'page', role: 'broll', startFrame: 0, durationFrames: 30, box: { x: .6, y: .1, w: .3, h: .3 } }] });
    expect(boxed.data).not.toHaveProperty('layouts');
  });

  it('uses five seconds as an editable default when video duration is unknown', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [{ id: 'unknown-video', kind: 'video', url: 'https://cdn.example/unknown.mp4' }],
    }).document!;

    const placed = runAgentTimelineTool(document, 'add_clips', {
      clips: [{ assetId: 'unknown-video', startFrame: 900 }],
    });

    expect(placed.ok).toBe(true);
    expect(placed.document!.timeline.tracks.find((track) => track.role === 'broll')?.clips[0]).toMatchObject({
      durationFrames: 150,
      sourceInSec: 0,
      sourceOutSec: 5,
    });
  });

  it('preserves overlapping visuals on parallel lanes and reports exact placement ranges', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [
        { id: 'background', kind: 'video', url: 'https://cdn.example/background.mp4', durationSec: 30 },
        { id: 'evidence', kind: 'image', url: 'https://cdn.example/evidence.png' },
      ],
    }).document!;
    const background = runAgentTimelineTool(document, 'add_clips', {
      clips: [{ id: 'background-clip', assetId: 'background', startFrame: 0 }],
    });
    const evidence = runAgentTimelineTool(background.document!, 'add_clips', {
      clips: [{ id: 'evidence-clip', assetId: 'evidence', startFrame: 15, durationFrames: 270 }],
    });

    expect(evidence.ok).toBe(true);
    const broll = evidence.document!.timeline.tracks.filter((track) => track.role === 'broll');
    expect(broll).toHaveLength(2);
    expect(broll.flatMap((track) => track.clips).find((clip) => clip.id === 'background-clip')).toMatchObject({
      startFrame: 0,
      durationFrames: 900,
    });
    expect(evidence.data).toMatchObject({
      clipIds: ['evidence-clip'],
      placements: [{
        clipId: 'evidence-clip',
        startSec: 0.5,
        endSec: 9.5,
        durationSec: 9,
      }],
    });
    expect(evidence.data).not.toHaveProperty('overwrittenClipIds');
  });

  it('refuses a full-frame B-roll video over another full-frame B-roll video and names the conflict', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [
        { id: 'news', kind: 'video', url: 'https://cdn.example/news.mp4', durationSec: 30 },
        { id: 'peach', kind: 'video', url: 'https://cdn.example/peach.mp4', durationSec: 30 },
        { id: 'logo', kind: 'image', url: 'https://cdn.example/logo.png' },
      ],
    }).document!;
    const first = runAgentTimelineTool(document, 'add_clips', {
      clips: [{ id: 'news-clip', assetId: 'news', startFrame: 144, source: [9.6, 12.1] }],
    });
    expect(first.ok).toBe(true);

    const again = runAgentTimelineTool(first.document!, 'add_clips', {
      clips: [{ assetId: 'news', startFrame: 144, source: [9.6, 12.1] }],
    });
    expect(again.ok).toBe(false);
    expect(again.error).toContain('news-clip');
    expect(again.error).toContain("trackId: 'track_broll'");
    expect(again.data).toMatchObject({ reason: 'broll_overlap', overlaps: [{ clipId: 'news-clip', trackId: 'track_broll', frames: [144, 219] }] });
    expect(again.document).toBeUndefined();

    const selfOverlap = runAgentTimelineTool(first.document!, 'add_clips', {
      clips: [
        { assetId: 'peach', startFrame: 795, source: [2, 4.7] },
        { assetId: 'news', startFrame: 843, source: [1.5, 3.5] },
      ],
    });
    expect(selfOverlap.ok).toBe(false);
    expect(selfOverlap.error).toContain('clip_peach');

    const boxed = runAgentTimelineTool(first.document!, 'add_clips', {
      clips: [
        { assetId: 'peach', startFrame: 150, durationFrames: 60, box: { x: 0.6, y: 0.6, w: 0.35, h: 0.35 } },
        { assetId: 'logo', startFrame: 150, durationFrames: 60 },
      ],
    });
    expect(boxed.ok).toBe(true);
    expect(boxed.document!.timeline.tracks.filter((track) => track.role === 'broll')).toHaveLength(3);
    expect(boxed.document!.timeline.tracks[1]!.clips.map((clip) => clip.id)).toEqual(['news-clip']);

    const overwrite = runAgentTimelineTool(first.document!, 'add_clips', {
      clips: [{ assetId: 'peach', trackId: 'track_broll', startFrame: 144, source: [2, 4.5] }],
    });
    expect(overwrite.ok).toBe(true);
    expect(overwrite.data).toMatchObject({ overwrittenClipIds: ['news-clip'] });
  });

  it('uses the real source duration for contiguous repeated video coverage', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [{ id: 'loop-source', kind: 'video', url: 'https://cdn.example/loop.mp4', durationSec: 30 }],
    }).document!;

    const placed = runAgentTimelineTool(document, 'add_clips', {
      clips: [0, 900, 1_800, 2_700, 3_600].map((startFrame) => ({ assetId: 'loop-source', startFrame })),
    });

    expect(placed.ok).toBe(true);
    const broll = placed.document!.timeline.tracks.filter((track) => track.role === 'broll');
    expect(broll).toHaveLength(1);
    expect(broll[0]!.clips.map((clip) => [clip.startFrame, clip.durationFrames])).toEqual([
      [0, 900], [900, 900], [1_800, 900], [2_700, 900], [3_600, 900],
    ]);
    expect((placed.data as { placements: Array<{ startSec: number; endSec: number }> }).placements
      .map(({ startSec, endSec }) => [startSec, endSec])).toEqual([
        [0, 30], [30, 60], [60, 90], [90, 120], [120, 150],
      ]);
  });

  it('trims and extends visual clips from either edge without changing video speed', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [
        { id: 'video', kind: 'video', url: 'https://cdn.example/video.mp4', durationSec: 30 },
        { id: 'image', kind: 'image', url: 'https://cdn.example/image.png' },
      ],
    }).document!;
    document = runAgentTimelineTool(document, 'add_clips', {
      clips: [
        { id: 'video-clip', assetId: 'video', startFrame: 0, durationFrames: 150, source: [0, 5] },
        { id: 'image-clip', assetId: 'image', startFrame: 1200, durationFrames: 150 },
      ],
    }).document!;

    const extended = resizeVisualTimelineClip(document, 'video-clip', 'right', 12);
    expect(extended.ok).toBe(true);
    expect(extended.document!.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === 'video-clip')).toMatchObject({
      startFrame: 0,
      durationFrames: 360,
      sourceInSec: 0,
      sourceOutSec: 12,
    });
    const trimmed = resizeVisualTimelineClip(extended.document!, 'video-clip', 'left', 2);
    expect(trimmed.document!.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === 'video-clip')).toMatchObject({
      startFrame: 60,
      durationFrames: 300,
      sourceInSec: 2,
      sourceOutSec: 12,
    });
    const image = resizeVisualTimelineClip(trimmed.document!, 'image-clip', 'right', 52);
    expect(image.document!.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === 'image-clip')).toMatchObject({
      startFrame: 1_200,
      durationFrames: 360,
      sourceInSec: 0,
      sourceOutSec: 5,
    });
  });

  it('extends a primary clip by rippling later clips and clears the changed cut transition', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [
        { id: 'first-video', kind: 'video', url: 'https://cdn.example/first.mp4', durationSec: 20 },
        { id: 'second-video', kind: 'video', url: 'https://cdn.example/second.mp4', durationSec: 20 },
      ],
    }).document!;
    document = runAgentTimelineTool(document, 'add_clips', {
      clips: [
        { id: 'first', role: 'primary', assetId: 'first-video', startFrame: 0, durationFrames: 150 },
        { id: 'second', role: 'primary', assetId: 'second-video', startFrame: 150, durationFrames: 150 },
      ],
    }).document!;
    const primary = document.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId)!;
    primary.clips = primary.clips.map((clip) => clip.id === 'second' && clip.kind === 'narrative'
      ? { ...clip, properties: { ...clip.properties, transIn: { prevId: 'first', effect: 'fade', durationSec: 1 } } }
      : clip);

    const extendedTail = resizeNarrativeTimelineClip(document, 'first', 'right', 6);
    expect(extendedTail.ok).toBe(true);
    expect(extendedTail.document!.timeline.tracks.find((track) => track.id === primary.id)?.clips).toMatchObject([
      { id: 'first', startFrame: 0, durationFrames: 180, sourceInSec: 0, sourceOutSec: 6 },
      { id: 'second', startFrame: 180, durationFrames: 150, properties: {} },
    ]);
    expect((extendedTail.document!.timeline.tracks.find((track) => track.id === primary.id)?.clips[1] as { properties: object }).properties)
      .not.toHaveProperty('transIn');

    const trimmedHead = resizeNarrativeTimelineClip(extendedTail.document!, 'second', 'left', 7);
    expect(trimmedHead.document!.timeline.tracks.find((track) => track.id === primary.id)?.clips[1]).toMatchObject({
      id: 'second', startFrame: 210, durationFrames: 120, sourceInSec: 1, sourceOutSec: 5,
    });
  });

  it('restores a packed primary clip from its trimmed source head and ripples later clips', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [
        { id: 'first-video', kind: 'video', url: 'https://cdn.example/first.mp4', durationSec: 20 },
        { id: 'middle-video', kind: 'video', url: 'https://cdn.example/middle.mp4', durationSec: 20 },
        { id: 'last-video', kind: 'video', url: 'https://cdn.example/last.mp4', durationSec: 20 },
      ],
    }).document!;
    document = runAgentTimelineTool(document, 'add_clips', {
      clips: [
        { id: 'first', role: 'primary', assetId: 'first-video', startFrame: 0, durationFrames: 150, source: [5, 10] },
        { id: 'middle', role: 'primary', assetId: 'middle-video', startFrame: 150, durationFrames: 150, source: [5, 10] },
        { id: 'last', role: 'primary', assetId: 'last-video', startFrame: 300, durationFrames: 150 },
      ],
    }).document!;

    const extendedHead = resizeNarrativeTimelineClip(document, 'middle', 'left', 4);

    expect(extendedHead.ok).toBe(true);
    expect(extendedHead.document!.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId)?.clips).toMatchObject([
      { id: 'first', startFrame: 0, durationFrames: 150 },
      { id: 'middle', startFrame: 150, durationFrames: 180, sourceInSec: 4, sourceOutSec: 10 },
      { id: 'last', startFrame: 330, durationFrames: 150 },
    ]);

    const firstAtZero = resizeNarrativeTimelineClip(document, 'first', 'left', -1);
    expect(firstAtZero.ok).toBe(true);
    expect(firstAtZero.document!.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId)?.clips).toMatchObject([
      { id: 'first', startFrame: 0, durationFrames: 180, sourceInSec: 4, sourceOutSec: 10 },
      { id: 'middle', startFrame: 180, durationFrames: 150 },
      { id: 'last', startFrame: 330, durationFrames: 150 },
    ]);
  });

  it('slips a primary clip source window without touching timeline geometry, clamped to the asset', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [{ id: 'src-video', kind: 'video', url: 'https://cdn.example/src.mp4', durationSec: 20 }],
    }).document!;
    document = runAgentTimelineTool(document, 'add_clips', {
      clips: [
        { id: 'held', role: 'primary', assetId: 'src-video', startFrame: 0, durationFrames: 120, source: [5, 9] },
        { id: 'after', role: 'primary', assetId: 'src-video', startFrame: 120, durationFrames: 60, source: [12, 14] },
      ],
    }).document!;

    const slid = slipNarrativeTimelineClip(document, 'held', 3);
    expect(slid.ok).toBe(true);
    expect(slid.document!.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId)?.clips).toMatchObject([
      { id: 'held', startFrame: 0, durationFrames: 120, sourceInSec: 8, sourceOutSec: 12 },
      { id: 'after', startFrame: 120, durationFrames: 60, sourceInSec: 12, sourceOutSec: 14 },
    ]);

    const tail = slipNarrativeTimelineClip(slid.document!, 'held', 50);
    expect(tail.document!.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === 'held')).toMatchObject({
      sourceInSec: 16, sourceOutSec: 20, startFrame: 0, durationFrames: 120,
    });
    const head = slipNarrativeTimelineClip(tail.document!, 'held', -999);
    expect(head.document!.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === 'held')).toMatchObject({
      sourceInSec: 0, sourceOutSec: 4, startFrame: 0, durationFrames: 120,
    });
    const still = slipNarrativeTimelineClip(head.document!, 'held', 0);
    expect(still.ok).toBe(true);
    expect(still.document).toBe(head.document);
  });

  it('links and moves typed clips through one shared command path', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [
        { id: 'visual', kind: 'image', url: 'https://cdn.example/image.png' },
        { id: 'voice', kind: 'audio', url: 'https://cdn.example/voice.mp3', durationSec: 3 },
      ],
    }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'visual-clip', assetId: 'visual', startFrame: 0, durationFrames: 90 },
      { id: 'voice-clip', assetId: 'voice', role: 'narration', startFrame: 0, durationFrames: 90 },
    ] }).document!;
    document = runAgentTimelineTool(document, 'manage_clip_links', { action: 'link', clipIds: ['visual-clip', 'voice-clip'] }).document!;
    const moved = runAgentTimelineTool(document, 'move_clips', { items: [{ clipId: 'visual-clip', startFrame: 60 }] });
    expect(moved.ok).toBe(true);
    expect(['visual-clip', 'voice-clip'].map((id) => {
      const clip = moved.document!.timeline.tracks.flatMap((track) => track.clips).find((candidate) => candidate.id === id)!;
      return clip.startFrame;
    })).toEqual([60, 60]);
  });

  it('persists composable media boxes and clip-local keyframes', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [{ id: 'image', kind: 'image', url: 'https://cdn.example/image.png' }],
    }).document!;
    document = runAgentTimelineTool(document, 'add_clips', {
      clips: [{ id: 'image-clip', assetId: 'image', startFrame: 0, durationFrames: 120, box: { x: 0, y: 0, w: 0.5, h: 1 }, opacity: 0.5 }],
    }).document!;
    const animated = runAgentTimelineTool(document, 'set_keyframes', {
      clipId: 'image-clip', property: 'placement', keyframes: [
        { atSec: 0, box: { x: 0, y: 0, w: 0.5, h: 1 } },
        { atSec: 2, box: { x: 0.5, y: 0, w: 0.5, h: 1 } },
      ],
    });
    expect(animated.ok).toBe(true);
    const clip = animated.document!.timeline.tracks.flatMap((track) => track.clips).find((candidate) => candidate.id === 'image-clip');
    expect(clip).toMatchObject({
      kind: 'media', box: { x: 0, y: 0, w: 0.5, h: 1 }, opacity: 0.5,
      keyframes: { placement: [{ frame: 0, box: { x: 0, y: 0, w: 0.5, h: 1 } }, { frame: 60, box: { x: 0.5, y: 0, w: 0.5, h: 1 } }] },
    });
  });

  it('exposes primary-video canvas placement through the shared live/offline/MCP atom', () => {
    const document = emptyEditorDocumentV2({ fps: 30 });
    document.assets.main = { id: 'main', kind: 'video', locator: { remoteUrl: 'https://cdn.example/main.mp4' }, metadata: { durationSec: 3 } };
    document.timeline.tracks[0]!.clips = [{
      id: 'shot', kind: 'narrative', assetId: 'main', startFrame: 0, durationFrames: 90,
      sourceInSec: 0, sourceOutSec: 3, crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 }, properties: {}, enabled: true,
    }];
    const placed = runAgentTimelineTool(document, 'set_clip_properties', {
      items: [{ clipId: 'shot', box: { x: 0.15, y: 0.1, w: 0.7, h: 0.7 } }],
    });
    expect(placed.ok).toBe(true);
    expect(placed.document!.timeline.tracks[0]!.clips[0]).toMatchObject({
      kind: 'narrative', box: { x: 0.15, y: 0.1, w: 0.7, h: 0.7 },
      crop: { x: 0.1, y: 0.1, w: 0.8, h: 0.8 },
    });
  });

  it('retrims placed video by source clock, preserves playback speed, and ripples later primary clips', () => {
    const document = emptyEditorDocumentV2({ fps: 30 });
    document.assets.main = { id: 'main', kind: 'video', locator: { remoteUrl: 'https://cdn.example/main.mp4' }, metadata: { durationSec: 10 } };
    document.timeline.tracks[0]!.clips = [
      { id: 'shot-1', kind: 'narrative', assetId: 'main', startFrame: 0, durationFrames: 150, sourceInSec: 0, sourceOutSec: 5, properties: {}, enabled: true },
      { id: 'shot-2', kind: 'narrative', assetId: 'main', startFrame: 150, durationFrames: 150, sourceInSec: 5, sourceOutSec: 10, properties: {}, enabled: true },
    ];

    const retrimmed = runAgentTimelineTool(document, 'set_clip_properties', {
      items: [{ clipId: 'shot-1', source: [1, 4] }],
    });
    expect(retrimmed.ok).toBe(true);
    expect(retrimmed.document!.timeline.tracks[0]!.clips).toMatchObject([
      { id: 'shot-1', startFrame: 0, durationFrames: 90, sourceInSec: 1, sourceOutSec: 4 },
      { id: 'shot-2', startFrame: 90, durationFrames: 150, sourceInSec: 5, sourceOutSec: 10 },
    ]);
    expect(runAgentTimelineTool(retrimmed.document!, 'set_clip_properties', {
      items: [{ clipId: 'shot-1', source: [1, 12] }],
    })).toMatchObject({ ok: false, error: expect.stringContaining('inside the asset duration') });
  });

  it('retimes video picture and source audio together while keeping source ranges fixed', () => {
    const document = emptyEditorDocumentV2({ fps: 30 });
    document.assets.main = { id: 'main', kind: 'video', locator: { remoteUrl: 'https://cdn.example/main.mp4' }, metadata: { durationSec: 6, hasAudio: true } };
    document.timeline.tracks[0]!.clips = [
      {
        id: 'shot-1', kind: 'narrative', assetId: 'main', startFrame: 0, durationFrames: 120,
        sourceInSec: 0, sourceOutSec: 4, properties: {}, enabled: true,
      },
      {
        id: 'shot-2', kind: 'narrative', assetId: 'main', startFrame: 120, durationFrames: 60,
        sourceInSec: 4, sourceOutSec: 6, properties: {}, enabled: true,
      },
    ];

    const retimed = runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: 'shot-1', speed: 2 }] });

    expect(retimed.ok).toBe(true);
    expect(retimed.document!.timeline.tracks[0]!.clips).toMatchObject([
      { id: 'shot-1', startFrame: 0, durationFrames: 60, sourceInSec: 0, sourceOutSec: 4 },
      { id: 'shot-2', startFrame: 60, durationFrames: 60, sourceInSec: 4, sourceOutSec: 6 },
    ]);
    expect(runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: 'shot-1', speed: 4.1 }] }).ok).toBe(false);
  });

  it('places primary footage at natural speed with a full-frame cover anchor', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [{ id: 'portrait', kind: 'video', url: 'https://cdn.example/portrait.mp4', durationSec: 12, width: 1080, height: 1920 }],
    }).document!;

    const placed = runAgentTimelineTool(document, 'add_clips', { clips: [{
      id: 'hero', role: 'primary', assetId: 'portrait', startFrame: 0,
      durationFrames: 96, source: [2, 5.2], anchorY: 0.62,
    }] });

    expect(placed.ok).toBe(true);
    expect(placed.document!.timeline.tracks[0]!.clips[0]).toMatchObject({
      id: 'hero', durationFrames: 96, sourceInSec: 2, sourceOutSec: 5.2,
      crop: fittedPlacement({ width: 1080, height: 1920 }, { width: 1920, height: 1080 }, { fit: 'cover', anchorY: 0.62 }).crop,
      properties: {},
    });
    const crop = (placed.document!.timeline.tracks[0]!.clips[0] as NarrativeTimelineClip).crop!;
    expect(crop.w).toBe(1);
    expect(crop.y + crop.h / 2).toBeCloseTo(0.62, 3);
    expect(placed.document!.timeline.tracks[0]!.clips[0]).not.toHaveProperty('box');
    const hero = placed.document!.timeline.tracks[0]!.clips[0]! as { sourceInSec: number; sourceOutSec: number; durationFrames: number };
    expect((hero.sourceOutSec - hero.sourceInSec) / (hero.durationFrames / 30)).toBeCloseTo(1, 8);
  });

  it('rejects primary duration fill disguised as an initial speed or mismatched source range', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', {
      assets: [{ id: 'portrait', kind: 'video', url: 'https://cdn.example/portrait.mp4', durationSec: 12 }],
    }).document!;

    expect(runAgentTimelineTool(document, 'add_clips', { clips: [{
      role: 'primary', assetId: 'portrait', durationFrames: 120, source: [2, 5], speed: 0.75,
    }] })).toMatchObject({ ok: false, error: expect.stringContaining('natural speed') });
    expect(runAgentTimelineTool(document, 'add_clips', { clips: [{
      role: 'primary', assetId: 'portrait', durationFrames: 210, source: [2, 5],
    }] })).toMatchObject({ ok: false, error: expect.stringContaining('must match') });
  });

  it('removes a cross-track linked batch only once', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'image', kind: 'image', url: 'https://cdn.example/image.png' },
      { id: 'audio', kind: 'audio', url: 'https://cdn.example/audio.mp3', durationSec: 2 },
    ] }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'image-clip', assetId: 'image', durationFrames: 60, linkGroupId: 'pair' },
      { id: 'audio-clip', assetId: 'audio', durationFrames: 60, linkGroupId: 'pair' },
    ] }).document!;
    const removed = runAgentTimelineTool(document, 'remove_clips', { clipIds: ['image-clip', 'audio-clip'] });
    expect(removed.ok).toBe(true);
    expect(removed.document!.timeline.tracks.flatMap((track) => track.clips)).toEqual([]);
  });

  it('skips clip ids that are already gone and removes the rest, naming the misses', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'a', kind: 'video', url: 'https://cdn.example/a.mp4', durationSec: 5 },
      { id: 'b', kind: 'video', url: 'https://cdn.example/b.mp4', durationSec: 5 },
    ] }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'a-clip', assetId: 'a', role: 'broll', startFrame: 0, durationFrames: 60 },
      { id: 'b-clip', assetId: 'b', role: 'broll', startFrame: 90, durationFrames: 60 },
    ] }).document!;
    document = runAgentTimelineTool(document, 'remove_clips', { clipIds: ['a-clip'] }).document!;

    const removed = runAgentTimelineTool(document, 'remove_clips', { clipIds: ['a-clip', 'b-clip'] });
    expect(removed.ok).toBe(true);
    expect(removed.data).toEqual({ removedClipIds: ['b-clip'], missingClipIds: ['a-clip'] });
    expect(removed.summary).toContain('already gone: a-clip');
    expect(removed.document!.timeline.tracks.flatMap((track) => track.clips)).toEqual([]);

    const nothingLeft = runAgentTimelineTool(removed.document!, 'remove_clips', { clipIds: ['a-clip', 'b-clip'] });
    expect(nothingLeft.ok).toBe(false);
    expect(nothingLeft.error).toContain('clip not found');
  });

  it('removes the entire primary picture when asked — remove is an honest primitive', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'picture', kind: 'video', url: 'https://cdn.example/picture.mp4', durationSec: 5 },
      { id: 'voice', kind: 'audio', url: 'https://cdn.example/voice.mp3', durationSec: 5 },
    ] }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'picture-clip', assetId: 'picture', role: 'primary', durationFrames: 150 },
      { id: 'voice-clip', assetId: 'voice', role: 'narration', durationFrames: 150 },
    ] }).document!;

    const removed = runAgentTimelineTool(document, 'remove_clips', {
      clipIds: ['picture-clip'],
      includeLinked: false,
    });
    expect(removed.ok).toBe(true);
    expect(removed.document!.timeline.tracks.find((track) => track.role === 'primaryNarrative')?.clips).toEqual([]);
    expect(removed.document!.timeline.tracks.find((track) => track.role === 'narration')?.clips).toHaveLength(1);
  });

  it('aligns explicit matching markers and links the synced clips', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'camera', kind: 'video', url: 'https://cdn.example/camera.mp4', durationSec: 8 },
      { id: 'mic', kind: 'audio', url: 'https://cdn.example/mic.wav', durationSec: 8 },
    ] }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'camera-clip', assetId: 'camera', startFrame: 30, durationFrames: 240 },
      { id: 'mic-clip', assetId: 'mic', startFrame: 0, durationFrames: 240 },
    ] }).document!;
    const synced = runAgentTimelineTool(document, 'manage_clip_links', {
      action: 'sync', referenceClipId: 'camera-clip', referenceMarkerSec: 2,
      targets: [{ clipId: 'mic-clip', markerSec: 3 }],
    });
    expect(synced.ok).toBe(true);
    const clips = synced.document!.timeline.tracks.flatMap((track) => track.clips);
    expect(clips.find((clip) => clip.id === 'camera-clip')).toMatchObject({ startFrame: 30 });
    expect(clips.find((clip) => clip.id === 'mic-clip')).toMatchObject({ startFrame: 0 });
    expect(clips.find((clip) => clip.id === 'camera-clip')!.linkGroupId).toBe(clips.find((clip) => clip.id === 'mic-clip')!.linkGroupId);
    expect(synced.data).toMatchObject({ moves: [
      { clipId: 'camera-clip', fromFrame: 30, toFrame: 30, byFrames: 0 },
      { clipId: 'mic-clip', fromFrame: 0, toFrame: 0, byFrames: 0 },
    ] });
  });

  it('sync reports the frames each target actually moved by', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'camera', kind: 'video', url: 'https://cdn.example/camera.mp4', durationSec: 40 },
      { id: 'hit', kind: 'audio', url: 'https://cdn.example/hit.wav', durationSec: 2 },
    ] }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'camera-clip', assetId: 'camera', startFrame: 0, durationFrames: 1200 },
      { id: 'hit-clip', assetId: 'hit', startFrame: 690, durationFrames: 60 },
    ] }).document!;
    const synced = runAgentTimelineTool(document, 'manage_clip_links', {
      action: 'sync', referenceClipId: 'camera-clip', referenceMarkerSec: 24,
      targets: [{ clipId: 'hit-clip', markerSec: 0.5 }],
    });
    expect(synced.ok).toBe(true);
    expect(synced.data).toMatchObject({ moves: [
      { clipId: 'camera-clip', fromFrame: 0, toFrame: 0, byFrames: 0 },
      { clipId: 'hit-clip', fromFrame: 690, toFrame: 705, byFrames: 15 },
    ] });
    expect(synced.data).not.toHaveProperty('shiftedFrames');
  });

  it('maps a declared source BPM grid through a trimmed/retimed audio clip', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'music', kind: 'audio', url: 'https://cdn.example/music.wav', durationSec: 20, bpm: 120, beatOffsetSec: 0 },
    ] }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'music-clip', assetId: 'music', role: 'music', startFrame: 90, durationFrames: 120, source: [2, 10], speed: 2 },
    ] }).document!;
    const grid = runAgentTimelineTool(document, 'get_beat_grid', { clipId: 'music-clip', startSec: 3, endSec: 4, subdivision: 1 });
    expect(grid.ok).toBe(true);
    expect((grid.data as { beats: Array<{ sourceSec: number; timelineSec: number; timelineFrame: number }> }).beats.slice(0, 3)).toEqual([
      { index: 4, sourceSec: 2, timelineSec: 3, timelineFrame: 90 },
      { index: 5, sourceSec: 2.5, timelineSec: 3.25, timelineFrame: 98 },
      { index: 6, sourceSec: 3, timelineSec: 3.5, timelineFrame: 105 },
    ]);
  });

  it('uses beats detected from the sound when the asset has no BPM, marking downbeats', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'song', kind: 'audio', url: 'https://cdn.example/song.wav', durationSec: 20 },
    ] }).document!;
    const detectedBeats = { durationSec: 20, analysedSec: 20, bpm: 120, beatsPerBar: 4, beats: [0.5, 1, 1.5, 2, 2.5, 3, 3.6, 4.2], downbeats: [0.5, 2.5], tempo: [] };
    const grid = runAgentTimelineTool(document, 'get_beat_grid', { assetId: 'song', detectedBeats });
    expect(grid.ok).toBe(true);
    const data = grid.data as { source: string; bpm: number; beatsPerBar: number; beats: Array<{ sourceSec: number; downbeat?: boolean; beatInBar?: number }>; note: string };
    expect(data).toMatchObject({ source: 'detected', bpm: 120, beatsPerBar: 4 });
    expect(data.note).toMatch(/detected from its sound/);
    expect(data.beats.slice(0, 5)).toEqual([
      { index: 0, sourceSec: 0.5, downbeat: true, beatInBar: 1 },
      { index: 1, sourceSec: 1, beatInBar: 2 },
      { index: 2, sourceSec: 1.5, beatInBar: 3 },
      { index: 3, sourceSec: 2, beatInBar: 4 },
      { index: 4, sourceSec: 2.5, downbeat: true, beatInBar: 1 },
    ]);
    const eighths = runAgentTimelineTool(document, 'get_beat_grid', { assetId: 'song', detectedBeats, subdivision: 2, startSec: 3, endSec: 4 });
    expect((eighths.data as { beats: Array<{ sourceSec: number }> }).beats.map((beat) => beat.sourceSec)).toEqual([3, 3.3, 3.6, 3.9]);
    const downs = runAgentTimelineTool(document, 'get_beat_grid', { assetId: 'song', detectedBeats, downbeatsOnly: true });
    expect((downs.data as { beats: Array<{ sourceSec: number }> }).beats.map((beat) => beat.sourceSec)).toEqual([0.5, 2.5]);
    const fixed = runAgentTimelineTool(document, 'get_beat_grid', { assetId: 'song', detectedBeats, bpm: 60, endSec: 2 });
    expect(fixed.data).toMatchObject({ source: 'bpm', bpm: 60 });
    const none = runAgentTimelineTool(document, 'get_beat_grid', { assetId: 'song' });
    expect(none.ok).toBe(false);
    expect(none.ok ? '' : none.error).toMatch(/no BPM set/);
  });
});

describe('asset-id typo suggestion', () => {
  it('names the nearest registered id when a retyped asset id misses', () => {
    const document = emptyEditorDocumentV2({ fps: 30 });
    document.assets['local_7be336cc-bbaf-485c-b32a-f2929b2903c9'] = {
      id: 'local_7be336cc-bbaf-485c-b32a-f2929b2903c9', kind: 'video',
      locator: { localSig: 'sig-1' }, metadata: { durationSec: 90 },
    };
    const outcome = runAgentTimelineTool(document, 'add_clips', {
      clips: [{ role: 'primary', assetId: 'local:local_76be336cc-bbaf-485c-b32a-f2929b2903c9', source: [0, 2] }],
    });
    expect(outcome.ok).toBe(false);
    expect((outcome as { error?: string }).error).toContain('Closest registered id: local_7be336cc-bbaf-485c-b32a-f2929b2903c9');
  });

  it('suggests via unique long prefix when the uuid tail was dropped beyond edit distance', () => {
    const document = emptyEditorDocumentV2({ fps: 30 });
    document.assets['local_ef703761-8603-4562-af25-9973fdaae590'] = {
      id: 'local_ef703761-8603-4562-af25-9973fdaae590', kind: 'video',
      locator: { localSig: 'sig-a' }, metadata: { durationSec: 90 },
    };
    document.assets['local_efe8f32e-27b2-4f14-af6a-c4a430df240e'] = {
      id: 'local_efe8f32e-27b2-4f14-af6a-c4a430df240e', kind: 'video',
      locator: { localSig: 'sig-b' }, metadata: { durationSec: 90 },
    };
    const outcome = runAgentTimelineTool(document, 'add_clips', {
      clips: [{ role: 'primary', assetId: 'local:local_ef703761-8603-4562-25', source: [0, 2] }],
    });
    expect(outcome.ok).toBe(false);
    expect((outcome as { error?: string }).error).toContain('Closest registered id: local_ef703761-8603-4562-af25-9973fdaae590');
  });
});

describe('remove_clips and swap_clip_media (v3)', () => {
  const project = () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'v', kind: 'video', url: 'https://cdn.example/v.mp4', durationSec: 30 },
      { id: 'v2', kind: 'video', url: 'https://cdn.example/v2.mp4', durationSec: 30 },
      { id: 'voice', kind: 'audio', url: 'https://cdn.example/voice.mp3', durationSec: 10 },
    ] }).document!;
    const placed = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 's1', role: 'primary', assetId: 'v', startFrame: 0, source: [0, 2] },
      { id: 's2', role: 'primary', assetId: 'v', startFrame: 60, source: [2, 4] },
      { id: 's3', role: 'primary', assetId: 'v', startFrame: 120, source: [4, 6] },
      { id: 'n1', role: 'narration', assetId: 'voice', startFrame: 0, source: [0, 6] },
    ] });
    expect(placed.ok, JSON.stringify(placed)).toBe(true);
    return placed.document!;
  };
  const spine = (document: ReturnType<typeof project>) => document.timeline.tracks
    .find((track) => track.id === document.semantics.primaryNarrativeTrackId)!.clips
    .map((clip) => [clip.id, clip.startFrame, clip.startFrame + clip.durationFrames]);

  it('removing a spine clip closes the spine and leaves speech where it was', () => {
    const document = project();
    const out = runAgentTimelineTool(document, 'remove_clips', { clipIds: ['s2'] });
    expect(out.ok, JSON.stringify(out)).toBe(true);
    expect(spine(out.document!)).toEqual([['s1', 0, 60], ['s3', 60, 120]]);
    const narration = out.document!.timeline.tracks.find((track) => track.role === 'narration')!.clips[0] as { startFrame: number; durationFrames: number; sourceInSec: number; sourceOutSec: number };
    expect([narration.startFrame, narration.durationFrames, narration.sourceInSec, narration.sourceOutSec]).toEqual([0, 180, 0, 6]);
    expect(out.summary).not.toContain('rippled');
  });

  it('moving a spine clip reorders the spine and closes up behind it', () => {
    const document = project();
    const later = runAgentTimelineTool(document, 'move_clips', { items: [{ clipId: 's1', startFrame: 130 }] });
    expect(later.ok, JSON.stringify(later)).toBe(true);
    expect(spine(later.document!)).toEqual([['s2', 0, 60], ['s3', 60, 120], ['s1', 120, 180]]);
    const before = runAgentTimelineTool(document, 'move_clips', { items: [{ clipId: 's3', startFrame: 60 }] });
    expect(spine(before.document!)).toEqual([['s1', 0, 60], ['s3', 60, 120], ['s2', 120, 180]]);
    const narration = before.document!.timeline.tracks.find((track) => track.role === 'narration')!.clips[0]!;
    expect(narration.startFrame).toBe(0);
  });

  it('an unrippled speed change on the spine keeps the slot and plays less source', () => {
    const document = project();
    const out = runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: 's2', speed: 0.5, ripple: false }] });
    expect(out.ok, JSON.stringify(out)).toBe(true);
    expect(spine(out.document!)).toEqual([['s1', 0, 60], ['s2', 60, 120], ['s3', 120, 180]]);
    const slowed = out.document!.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId)!.clips.find((clip) => clip.id === 's2') as { sourceInSec: number; sourceOutSec: number };
    expect([slowed.sourceInSec, slowed.sourceOutSec]).toEqual([2, 3]);
    const rippled = runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: 's2', speed: 0.5 }] });
    expect(spine(rippled.document!)).toEqual([['s1', 0, 60], ['s2', 60, 180], ['s3', 180, 240]]);
  });

  it('script captions over a voice-over follow the narration, not the picture', () => {
    let document = project();
    document = { ...document, semantics: { ...document.semantics, transcripts: { ...document.semantics.transcripts, voice: [
      { start: 0, end: 2, text: '第一句话说完了' },
      { start: 3, end: 6, text: '第二句话要长一些才说完' },
    ] } } };
    document = runAgentTimelineTool(document, 'swap_clip_media', { clipId: 's3', assetId: 'v' }).document!;
    const out = runAgentTimelineTool(document, 'set_captions', { on: true, script: '第一句话说完了\n第二句话\n要长一些才说完' });
    expect(out.ok, JSON.stringify(out)).toBe(true);
    const doc = out.document!;
    expect(doc.semantics.managedCaptionSource).toEqual({ mode: 'track', trackId: doc.timeline.tracks.find((track) => track.role === 'narration')!.id });
    const rows = doc.semantics.transcripts.voice!;
    expect(rows.map((row) => row.text)).toEqual(['第一句话说完了', '第二句话', '要长一些才说完']);
    expect(rows[0]).toMatchObject({ start: 0, end: 2 });
    expect(rows[1]!.start).toBe(3);
    expect(rows[2]!.end).toBe(6);
    const cues = doc.timeline.tracks.find((track) => track.id === doc.semantics.managedCaptionTrackId)!.clips;
    expect(cues.map((cue) => cue.startFrame)).toEqual([0, 90, 123]);
  });

  it('a words window in frames finds the words playing there, after cuts and reordering', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [{ id: 'v', kind: 'video', url: 'https://cdn.example/v.mp4', durationSec: 30 }] }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'late', role: 'primary', assetId: 'v', startFrame: 0, source: [10, 12] },
      { id: 'early', role: 'primary', assetId: 'v', startFrame: 60, source: [0, 2] },
    ] }).document!;
    document = { ...document, semantics: { ...document.semantics, transcripts: { ...document.semantics.transcripts, v: [
      { start: 0, end: 1.5, text: 'alpha beta', words: [{ text: 'alpha', start: 0.2, end: 0.6 }, { text: 'beta', start: 0.8, end: 1.2 }] },
      { start: 2.5, end: 3, text: 'gone', words: [{ text: 'gone', start: 2.5, end: 2.9 }] },
      { start: 10.2, end: 11, text: 'gamma', words: [{ text: 'gamma', start: 10.3, end: 10.8 }] },
    ] } } };
    const read = (input: Record<string, unknown>) => {
      const out = runAgentTimelineTool(document, 'get_transcript', { granularity: 'words', ...input });
      expect(out.ok, JSON.stringify(out)).toBe(true);
      return (out.data as { words: Array<{ text: string; startFrame: number }> }).words;
    };
    expect(read({ fromFrame: 60, toFrame: 120 }).map((word) => word.text)).toEqual(['alpha', 'beta']);
    expect(read({ fromFrame: 0, toFrame: 60 }).map((word) => word.text)).toEqual(['gamma']);
    expect(read({ fromFrame: 0, toFrame: 120 }).map((word) => [word.text, word.startFrame])).toEqual([['gamma', 9], ['alpha', 66], ['beta', 84]]);

    const whole = runAgentTimelineTool(document, 'get_transcript', {});
    expect(whole.summary).toBe('Read 3 transcript segments');
    const some = runAgentTimelineTool(document, 'get_transcript', { granularity: 'segments', segmentIndexes: [2, 0] });
    expect(some.summary).toBe('Read 2 of 3 transcript segments');
    const text = (some.data as { transcript: string }).transcript;
    expect(text).toContain('2 of 3 rows');
    expect(text).toMatch(/\n {2}0\. .*alpha beta/);
    expect(text).toMatch(/\n {2}2\. .*gamma/);
    expect(text).not.toContain('gone');
    expect(text.length).toBeLessThan((whole.data as { transcript: string }).transcript.length);
    const library = { ...document, timeline: { ...document.timeline, tracks: document.timeline.tracks.map((track) => ({ ...track, clips: [] })) } } as typeof document;
    const listed = (runAgentTimelineTool(library, 'get_transcript', { assetId: 'v', segmentIndexes: [1] }).data as { transcript: string }).transcript;
    expect(listed).toContain('gone');
    expect(listed).not.toContain('alpha');
    expect(runAgentTimelineTool(document, 'get_transcript', { segmentIndexes: [9] })).toMatchObject({ ok: false, error: 'invalid_value', data: { path: 'segmentIndexes' } });
  });

  it('the playing transcript holds only what the timeline still plays, by stored row', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [{ id: 'v', kind: 'video', url: 'https://cdn.example/v.mp4', durationSec: 30 }] }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'b', role: 'primary', assetId: 'v', startFrame: 0, source: [3, 6] },
      { id: 'c', role: 'primary', assetId: 'v', startFrame: 90, source: [7, 8.1] },
    ] }).document!;
    const w = (text: string, start: number, end: number) => ({ text, start, end });
    document = { ...document, semantics: { ...document.semantics, transcripts: { ...document.semantics.transcripts, v: [
      { start: 0, end: 2, text: '正确的做法呢', words: [w('正确的', 0, 1), w('做法呢', 1, 2)] },
      { start: 3, end: 5, text: '正确的做法呢', words: [w('正确的', 3, 4), w('做法呢', 4, 5)] },
      { start: 7, end: 9.5, text: '先选段再清理', words: [w('先', 7, 7.5), w('选段', 7.5, 8), w('再清理', 8.2, 9.5)] },
    ] } } };
    const { segments, rows } = playingTranscript(document, 'v');
    expect(rows).toEqual([1, 2]);
    expect(segments.map((segment) => [segment.text, segment.start, segment.end])).toEqual([['正确的做法呢', 3, 5], ['先选段', 7, 8]]);
  });

  it('a new in-point on the spine moves time at the clip head, and graphics follow there', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [{ id: 'v', kind: 'video', url: 'https://cdn.example/v.mp4', durationSec: 60 }] }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 's1', role: 'primary', assetId: 'v', startFrame: 0, source: [5, 15] },
      { id: 's2', role: 'primary', assetId: 'v', startFrame: 300, source: [20, 30] },
    ] }).document!;
    document = runAgentTimelineTool(document, 'set_texts', { items: [
      { id: 'head', text: '开头', startFrame: 30, durationFrames: 90 },
      { id: 'inside', text: '中间', startFrame: 150, durationFrames: 60 },
      { id: 'after', text: '后面', startFrame: 400, durationFrames: 60 },
    ] }).document!;
    const at = (doc: typeof document) => Object.fromEntries(doc.timeline.tracks.flatMap((track) => track.clips.map((clip) => [clip.id, [clip.startFrame, clip.startFrame + clip.durationFrames]])));
    const trimmed = runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: 's1', source: [7, 15] }] });
    expect(trimmed.ok, JSON.stringify(trimmed)).toBe(true);
    expect(at(trimmed.document!)).toMatchObject({ s1: [0, 240], s2: [240, 540], head: [0, 60], inside: [90, 150], after: [340, 400] });
    const opened = runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: 's1', source: [4, 15] }] });
    expect(opened.ok, JSON.stringify(opened)).toBe(true);
    expect(at(opened.document!)).toMatchObject({ s1: [0, 330], s2: [330, 630], head: [60, 150], inside: [180, 240], after: [430, 490] });
    const tail = runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: 's1', source: [5, 13] }] });
    expect(at(tail.document!)).toMatchObject({ s1: [0, 240], head: [30, 120], inside: [150, 210], after: [340, 400] });
  });

  it('splitting a clip mid push-in leaves each piece its own part of the move', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [{ id: 'v', kind: 'video', url: 'https://cdn.example/v.mp4', durationSec: 60 }] }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 's1', role: 'primary', assetId: 'v', startFrame: 0, source: [0, 10] }] }).document!;
    document = runAgentTimelineTool(document, 'set_clip_framing', { items: [{ clipId: 's1', zoom: { preset: 'slow-push', atFrame: 30, durationFrames: 240 } }] }).document!;
    const split = runAgentTimelineTool(document, 'split_clips', { items: [{ clipId: 's1', atFrame: 150 }] });
    expect(split.ok, JSON.stringify(split)).toBe(true);
    const whole = document.timeline.tracks[0]!.clips[0] as NarrativeTimelineClip;
    const [left, right] = split.document!.timeline.tracks[0]!.clips as NarrativeTimelineClip[];
    expect(left!.keyframes!.placement!.map((key) => key.frame)).toEqual([30, 150]);
    expect(right!.keyframes!.placement!.map((key) => key.frame)).toEqual([0, 120]);
    const same = (part: NarrativeTimelineClip, local: number, frame: number) => {
      const shown = placementAt(part, local).crop!;
      const original = placementAt(whole, frame).crop!;
      for (const key of ['x', 'y', 'w', 'h'] as const) expect(shown[key]).toBeCloseTo(original[key], 3);
    };
    for (const frame of [0, 60, 149]) same(left!, frame, frame);
    for (const frame of [150, 200, 260, 299]) same(right!, frame - 150, frame);
  });

  it('script captions say when their position was moved into the safe area', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'set_canvas', { width: 1080, height: 1920 }).document ?? document;
    document = runAgentTimelineTool(document, 'register_media', { assets: [{ id: 'v', kind: 'video', url: 'https://cdn.example/v.mp4', durationSec: 20, hasAudio: true }] }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 's1', role: 'primary', assetId: 'v', startFrame: 0, source: [0, 10] }] }).document!;
    const out = runAgentTimelineTool(document, 'set_captions', { on: true, script: '第一句\n第二句', yPct: 80 });
    expect(out.ok, JSON.stringify(out)).toBe(true);
    expect(out.summary).toContain('placed at');
    expect((out.data as { yPct?: number }).yPct).toBeLessThan(80);
  });

  it('a sound shorter than 0.2 s plays whole and stays editable', () => {
    let document = project();
    document = runAgentTimelineTool(document, 'register_media', { assets: [{ id: 'tick', kind: 'audio', url: 'https://cdn.example/tick.mp3', durationSec: 0.093 }] }).document!;
    const placed = runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 't1', role: 'sfx', assetId: 'tick', startFrame: 30 }] });
    expect(placed.ok, JSON.stringify(placed)).toBe(true);
    const clip = placed.document!.timeline.tracks.flatMap((track) => track.clips).find((entry) => entry.id === 't1') as { sourceInSec: number; sourceOutSec: number };
    expect(clip.sourceOutSec).toBeLessThanOrEqual(0.093);
    const louder = runAgentTimelineTool(placed.document!, 'set_clip_properties', { items: [{ clipId: 't1', volumeDb: -6 }, { clipId: 'n1', volumeDb: 2 }] });
    expect(louder.ok, JSON.stringify(louder)).toBe(true);
  });

  it('swap_clip_media keeps the slot and refuses unknown or incompatible assets', () => {
    const document = project();
    const swapped = runAgentTimelineTool(document, 'swap_clip_media', { clipId: 's2', assetId: 'v2' });
    expect(swapped.ok, JSON.stringify(swapped)).toBe(true);
    const clip = spine(swapped.document!).find(([id]) => id === 's2');
    expect(clip).toEqual(['s2', 60, 120]);
    const after = swapped.document!.timeline.tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId)!.clips.find((c) => c.id === 's2') as { assetId: string; sourceInSec: number; sourceOutSec: number };
    expect([after.assetId, after.sourceInSec, after.sourceOutSec]).toEqual(['v2', 2, 4]);
    expect(swapped.data).toMatchObject({ clipId: 's2', assetId: 'v2', frames: [60, 120], source: [2, 4] });

    expect(runAgentTimelineTool(document, 'swap_clip_media', { clipId: 's2', assetId: 'nope' })).toMatchObject({ ok: false, error: 'unknown_id', data: { path: 'assetId' } });
    expect(runAgentTimelineTool(document, 'swap_clip_media', { clipId: 's2', assetId: 'voice' }).ok).toBe(false);
    expect(runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: 's2', assetId: 'v2' }] })).toMatchObject({ ok: false, error: 'unknown_field' });
  });
});

describe('manage_tracks create (agent-created lanes)', () => {
  it('returns the new track id and the empty lane survives the commit normalizer', () => {
    const document = emptyEditorDocumentV2({ fps: 30 });
    const created = runAgentTimelineTool(document, 'manage_tracks', { action: 'create', type: 'audio', role: 'narration', name: '临时旁白轨' });
    expect(created.ok).toBe(true);
    const trackId = (created.data as { trackId: string }).trackId;
    expect(trackId).toMatch(/^track_audio/);
    const committed = normalizeCommittedDocument(created.document!);
    expect(committed.timeline.tracks.find((track) => track.id === trackId)).toMatchObject({ type: 'audio', role: 'narration', clips: [] });
    const removed = runAgentTimelineTool(committed, 'manage_tracks', { action: 'remove', trackId });
    expect(removed.ok).toBe(true);
    expect((removed.data as { trackId: string }).trackId).toBe(trackId);
    expect(removed.document!.timeline.tracks.some((track) => track.id === trackId)).toBe(false);
  });
});

describe('add_clips duplicate (graphics lane selection)', () => {
  it('copies a graphic onto a graphics lane even when a B-roll lane shares the stack order', () => {
    const composition = {
      ...emptyComposition(),
      video: { url: 'blob:main', durationSec: 20 },
      shots: [{ id: 'main', srcStart: 0, srcEnd: 20 }],
      blocks: [{ id: 'card', templateId: 'custom', slots: { innerHtml: '<div>1</div>', timelineBody: '' }, startSec: 1, durationSec: 3, trackIndex: 2 }],
    };
    let document = compositionToEditorDocument({ projectId: 'dup', composition, videoSig: 'sig' }).document;
    const graphicsOrder = document.timeline.tracks.find((track) => track.clips.some((clip) => clip.id === 'card'))!.stackOrder;
    const broll = runAgentTimelineTool(document, 'manage_tracks', { action: 'create', type: 'visual', role: 'broll', trackId: 'track_broll', stackOrder: graphicsOrder });
    expect(broll.ok).toBe(true);
    document = broll.document!;
    const copied = runAgentTimelineTool(document, 'add_clips', { duplicate: [{ clipId: 'card', startFrame: 300 }] });
    expect(copied.ok, JSON.stringify(copied)).toBe(true);
    const owner = copied.document!.timeline.tracks.find((track) => track.clips.some((clip) => clip.kind === 'graphic' && clip.startFrame === 300));
    expect(owner?.type).toBe('graphics');
    expect(projectDocumentToComposition(copied.document!).blocks).toHaveLength(2);
  });
});

describe('set_clip_properties on the story spine', () => {
  it('names the field a spine clip does not take instead of a generic refusal', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [{ id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 10 }] }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'cam-clip', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 300 }] }).document!;
    const refused = runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: 'cam-clip', opacity: 1, fades: { in: 12, out: 18 } }] });
    expect(refused).toMatchObject({ ok: false, error: 'unknown_field', data: { path: 'items[0].opacity' } });
    const ok = runAgentTimelineTool(document, 'set_clip_properties', { items: [{ clipId: 'cam-clip', fades: { in: 12, out: 18 } }] });
    expect(ok.ok, JSON.stringify(ok)).toBe(true);
  });
});

describe('add_clips fades', () => {
  it('stores the audio fades of spine and B-roll video clips and reads them back in frames', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 10 },
      { id: 'city', kind: 'video', url: 'https://cdn.example/city.mp4', durationSec: 10 },
      { id: 'still', kind: 'image', url: 'https://cdn.example/still.png' },
    ] }).document!;
    const placed = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'cam-clip', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 300, fades: { in: 8, out: 8 } },
      { id: 'city-clip', assetId: 'city', role: 'broll', startFrame: 150, durationFrames: 60, mute: true, fades: { in: 8, out: 8 } },
    ] });
    expect(placed.ok).toBe(true);
    const spine = placed.document!.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === 'cam-clip') as { properties: Record<string, unknown> };
    expect(spine.properties).toMatchObject({ audioFadeInSec: 8 / 30, audioFadeOutSec: 8 / 30 });
    const broll = placed.document!.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === 'city-clip') as { video?: Record<string, unknown> };
    expect(broll.video).toMatchObject({ audioMuted: true, audioFadeInSec: 8 / 30, audioFadeOutSec: 8 / 30 });
    const refused = runAgentTimelineTool(placed.document!, 'add_clips', { clips: [
      { id: 'still-clip', assetId: 'still', role: 'broll', startFrame: 0, durationFrames: 60, fades: { in: 8, out: 8 } },
    ] });
    expect(refused.ok).toBe(false);
    expect(refused.error).toContain('image');
  });

  it('keeps a frame-addressed fade at its frame count across the seconds round trip', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 10 },
      { id: 'music', kind: 'audio', url: 'https://cdn.example/music.mp3', durationSec: 30 },
    ] }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'cam-clip', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 300 },
      { id: 'bed', assetId: 'music', role: 'music', startFrame: 0, durationFrames: 300 },
    ] }).document!;
    document = runAgentTimelineTool(document, 'set_clip_properties', { items: [
      { clipId: 'cam-clip', fades: { in: 8, out: 8 } },
      { clipId: 'bed', fades: { in: 8, out: 7 } },
    ] }).document!;
    const clips = document.timeline.tracks.flatMap((track) => track.clips);
    const cam = clips.find((clip) => clip.id === 'cam-clip') as unknown as { properties: Record<string, number> };
    const bed = clips.find((clip) => clip.id === 'bed') as unknown as { properties: Record<string, number> };
    expect(Math.round(cam.properties.audioFadeInSec! * 30)).toBe(8);
    expect(Math.round(cam.properties.audioFadeOutSec! * 30)).toBe(8);
    expect(Math.round(bed.properties.fadeInSec! * 30)).toBe(8);
    expect(Math.round(bed.properties.fadeOutSec! * 30)).toBe(7);
  });
});

describe('speech edits reach narration placed as audio', () => {
  const narrated = () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [
      { id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 10 },
      { id: 'voice', kind: 'audio', url: 'https://cdn.example/voice.mp3', durationSec: 4 },
    ] }).document!;
    document.semantics.transcripts.voice = [
      { start: 0, end: 2, text: '第一句。', words: [{ text: '第一句', start: 0.2, end: 1.6 }, { text: '。', start: 1.6, end: 1.8 }] },
      { start: 2, end: 4, text: '第二句。', words: [{ text: '第二句', start: 2.2, end: 3.6 }, { text: '。', start: 3.6, end: 3.8 }] },
    ];
    document = runAgentTimelineTool(document, 'add_clips', { clips: [
      { id: 'cam-clip', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 300 },
      { id: 'vo', assetId: 'voice', role: 'narration', startFrame: 30, durationFrames: 120 },
    ] }).document!;
    return document;
  };

  it('remove_words cuts a narration-lane passage by its own transcript and ripples the spine', () => {
    const document = narrated();
    const cut = runAgentTimelineTool(document, 'remove_words', { assetId: 'voice', ranges: [[2, 4]] });
    expect(cut.ok, cut.error).toBe(true);
    const clips = cut.document!.timeline.tracks.flatMap((track) => track.clips);
    const narration = clips.filter((clip) => 'assetId' in clip && clip.assetId === 'voice');
    expect(narration.reduce((frames, clip) => frames + clip.durationFrames, 0)).toBe(60);
    expect(clips.filter((clip) => 'assetId' in clip && clip.assetId === 'cam').reduce((frames, clip) => frames + clip.durationFrames, 0)).toBe(240);
  });

  it('set_captions corrections and translations address the bound narration source without a spine clip id', () => {
    let document = narrated();
    const narrationTrack = document.timeline.tracks.find((track) => track.role === 'narration')!;
    const on = runAgentTimelineTool(document, 'set_captions', { on: true, preset: 'ln-clean', source: { trackId: narrationTrack.id } });
    expect(on.ok, on.error).toBe(true);
    document = on.document!;
    const corrected = runAgentTimelineTool(document, 'set_captions', { corrections: [{ index: 0, text: '第壹句。' }] });
    expect(corrected.ok, corrected.error).toBe(true);
    expect(corrected.document!.semantics.transcripts.voice![0]!.captionText ?? corrected.document!.semantics.transcripts.voice![0]!.cueTexts).toBeTruthy();
    const byClip = runAgentTimelineTool(document, 'set_captions', { clipId: 'vo', corrections: [{ index: 1, text: '第贰句。' }] });
    expect(byClip.ok, byClip.error).toBe(true);
    const translated = runAgentTimelineTool(document, 'set_captions', { translations: { lang: 'English', items: [{ index: 0, text: 'First.' }] } });
    expect(translated.ok, translated.error).toBe(true);
    expect(translated.document!.semantics.transcripts.voice![0]!.sub).toBe('First.');
    const graphic = runAgentTimelineTool(document, 'set_captions', { clipId: 'no-such-clip', corrections: [{ index: 0, text: 'x' }] });
    expect(graphic.ok).toBe(false);
    expect(graphic.error).toBe('unknown_id');
  });
});

describe('set_captions size changes', () => {
  it('breaks shown captions into lines again when the size changes', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [{ id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 10 }] }).document!;
    const text = '今天我们来聊一聊怎么把一条视频的字幕做得更加好看而且更容易读';
    document.semantics.transcripts.cam = [{ start: 0, end: 7, text, words: [...text].map((char, index) => ({ text: char, start: index * .2, end: index * .2 + .2 })) }];
    document = runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'cam-clip', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 300 }] }).document!;
    const on = runAgentTimelineTool(document, 'set_captions', { on: true, preset: 'ln-clean' });
    expect(on.ok, on.error).toBe(true);
    const cues = (doc: typeof document) => doc.semantics.transcripts.cam![0]!.cueLayout!.length;
    const small = runAgentTimelineTool(on.document!, 'set_captions', { scale: .5 });
    expect(small.ok, small.error).toBe(true);
    expect(cues(small.document!)).toBeLessThan(cues(on.document!));
  });
});

describe('add_clips duplicate', () => {
  it('starts the copy unlinked from the original link group', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    const placed = runAgentTimelineTool(document, 'set_texts', { items: [{ text: 'Title', startFrame: 0, durationFrames: 60 }] });
    expect(placed.ok, placed.error).toBe(true);
    document = placed.document!;
    const titleId = document.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.kind === 'graphic')!.id;
    const linked = runAgentTimelineTool(document, 'manage_clip_links', { action: 'link', clipIds: [titleId] });
    document = linked.ok ? linked.document! : (() => {
      const tracks = document.timeline.tracks.map((track) => ({ ...track, clips: track.clips.map((clip) => (clip.id === titleId ? { ...clip, linkGroupId: 'grp-1' } : clip)) }));
      return { ...document, timeline: { ...document.timeline, tracks } };
    })();
    const copy = runAgentTimelineTool(document, 'add_clips', { duplicate: [{ clipId: titleId, startFrame: 90 }] });
    expect(copy.ok, copy.error).toBe(true);
    const newId = (copy.data as { duplicatedClipIds: string[] }).duplicatedClipIds[0]!;
    const clone = copy.document!.timeline.tracks.flatMap((track) => track.clips).find((clip) => clip.id === newId)!;
    expect(clone.linkGroupId).toBeUndefined();
  });
});

