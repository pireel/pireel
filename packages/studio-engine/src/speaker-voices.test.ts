import { describe, expect, it } from 'vitest';
import { emptyEditorDocumentV2 } from '@pireel/studio-engine/editor-document';
import { runAgentTimelineTool } from '@pireel/studio-engine/agent-timeline';
import { speakerVoiceRange, transcriptSpeakers } from '@pireel/studio-engine/speaker-voices';

const talk = [
  { start: 0, end: 4, text: 'a', speaker: '1' }, { start: 4.5, end: 9, text: 'b', speaker: '1' }, { start: 9.2, end: 12, text: 'c', speaker: '2' },
  { start: 12.5, end: 20, text: 'd', speaker: '1' }, { start: 21, end: 30, text: 'e', speaker: '1' }, { start: 30.5, end: 33.25, text: 'f', speaker: '1' }, { start: 40, end: 44, text: 'g', speaker: '2' },
];

describe('speaker voice samples', () => {
  it('gives each speaker the longest stretch of their own speech, when it is long enough to clone from', () => {
    expect(speakerVoiceRange(talk, '1')).toEqual([12.5, 33.25]);
    expect(speakerVoiceRange(talk, '2')).toBeUndefined();
    expect(speakerVoiceRange([{ start: 0, end: 400, text: 'long', speaker: '1' }], '1')).toEqual([0, 300]);
    expect(speakerVoiceRange([{ start: 2, end: 14, text: 'nobody named' }], null)).toEqual([2, 14]);
    expect(transcriptSpeakers(talk)).toEqual([{ speaker: '1', voiceRange: [12.5, 33.25] }, { speaker: '2' }]);
  });

  it('get_transcript tags each row with its speaker when there are several, and names the voice samples', () => {
    let document = emptyEditorDocumentV2({ fps: 30 });
    document = runAgentTimelineTool(document, 'register_media', { assets: [{ id: 'v', kind: 'video', url: 'https://cdn.example/v.mp4', durationSec: 60 }] }).document!;
    document = runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'talk', role: 'primary', assetId: 'v', startFrame: 0, source: [0, 45] }] }).document!;
    document = { ...document, semantics: { ...document.semantics, transcripts: { ...document.semantics.transcripts, v: talk } } };
    const text = (runAgentTimelineTool(document, 'get_transcript', {}).data as { transcript: string }).transcript;
    expect(text).toContain('voice sample (one speaker alone, for manage_voices clone range): 1 [12.5–33.25s]; 2 none of 10 s');
    expect(text).toMatch(/\n {2}2\. \[9\.2–12s\] \(2\) c/);
    const one = { ...document, semantics: { ...document.semantics, transcripts: { v: talk.map((row) => ({ ...row, speaker: '1' })) } } };
    const single = (runAgentTimelineTool(one, 'get_transcript', {}).data as { transcript: string }).transcript;
    expect(single).toContain('for manage_voices clone range): [0–33.25s]');
    expect(single).not.toContain('(1)');
    const rows = (runAgentTimelineTool(document, 'get_transcript', { segmentIndexes: [2] }).data as { transcript: string }).transcript;
    expect(rows).not.toContain('voice sample');
  });
});
