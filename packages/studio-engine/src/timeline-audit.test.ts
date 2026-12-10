import { describe, expect, it } from 'vitest';
import { emptyEditorDocumentV2, type EditorDocumentV2 } from './editor-document';
import { auditTimeline, introducedFindings } from './timeline-audit';

type Track = EditorDocumentV2['timeline']['tracks'][number];
const narrative = (id: string, startFrame: number, durationFrames: number, sourceInSec: number, sourceOutSec: number) => ({ id, kind: 'narrative', assetId: 'talk', startFrame, durationFrames, enabled: true, sourceInSec, sourceOutSec, properties: {} });
const media = (id: string, assetId: string, startFrame: number, durationFrames: number, sourceInSec: number) => ({ id, kind: 'media', assetId, startFrame, durationFrames, enabled: true, sourceInSec, sourceOutSec: sourceInSec + durationFrames / 30 });
const graphic = (id: string, startFrame: number, durationFrames: number, title: string, templateId = 'look:chapter-label') => ({ id, kind: 'graphic', startFrame, durationFrames, enabled: true, anchor: { type: 'timeline' }, block: { templateId, slots: { props: { title } } } });
const lane = (id: string, type: Track['type'], clips: unknown[], extra: Partial<Track> = {}) => ({ id, type, muted: false, hidden: false, locked: false, syncLocked: true, stackOrder: 1, clips, ...extra }) as Track;

function clean(): EditorDocumentV2 {
  const document = emptyEditorDocumentV2({ fps: 30 });
  document.semantics.transcripts.talk = Array.from({ length: 50 }, (_, at) => ({ start: at, end: at + 1, text: `w${at}`, words: [{ text: `w${at}`, start: at + 0.1, end: at + 0.9 }] })) as never;
  document.timeline.tracks[0]!.clips = [narrative('a', 0, 300, 0, 10), narrative('b', 300, 600, 10.5, 30.5)] as never;
  document.timeline.tracks.push(
    lane('broll', 'visual', [media('stock', 'factory', 90, 90, 4)], { role: 'broll' }),
    lane('graphics', 'graphics', [graphic('t1', 0, 240, 'One'), graphic('t2', 300, 240, 'Two')]),
  );
  return document;
}
const spine = (document: EditorDocumentV2) => document.timeline.tracks[0]!;
const codes = (document: EditorDocumentV2) => auditTimeline(document).map((finding) => finding.code);

describe('auditTimeline', () => {
  it('finds nothing in a clean edit', () => {
    expect(auditTimeline(clean())).toEqual([]);
  });

  it('names speech that plays twice on the story spine, and a sliver between cuts', () => {
    const document = clean();
    spine(document).clips = [narrative('a', 0, 226, 0, 7.53), narrative('copy', 226, 250, 11.9, 20.23), narrative('sliver', 476, 10, 15.87, 16.2), narrative('rest', 486, 900, 19.4, 49.4)] as never;
    const findings = auditTimeline(document);
    expect(findings.filter((finding) => finding.code === 'spine-repeat').map((finding) => finding.clipIds)).toEqual([['copy', 'sliver'], ['copy', 'rest']]);
    expect(findings.find((finding) => finding.code === 'spine-repeat')!.message).toBe('"w15w16" (source 15.9–16.2 s) is spoken at 0:07.5 and again at 0:15.9');
    expect(findings.filter((finding) => finding.code === 'spine-fragment').map((finding) => finding.clipIds)).toEqual([['sliver']]);
    expect(findings.every((finding) => finding.code !== 'spine-repeat' || finding.severity === 'error')).toBe(true);
  });

  it('lets footage without words be shown again', () => {
    const document = clean();
    document.semantics.transcripts.talk = [] as never;
    spine(document).clips = [narrative('a', 0, 300, 0, 10), narrative('again', 300, 150, 2, 7)] as never;
    expect(codes(document)).toEqual([]);
  });

  it('does not call two clips that meet at a cut a repeat', () => {
    const document = clean();
    spine(document).clips = [narrative('a', 0, 300, 0, 10.1), narrative('b', 300, 600, 10, 30)] as never;
    expect(codes(document)).toEqual([]);
  });

  it('tells the recording laid over itself from a cutaway to another moment of it', () => {
    const document = clean();
    const broll = document.timeline.tracks.find((track) => track.id === 'broll')!;
    broll.clips = [media('same', 'talk', 60, 90, 2), media('other', 'talk', 400, 90, 25)] as never;
    const findings = auditTimeline(document);
    expect(findings.map((finding) => [finding.code, finding.severity, finding.clipIds])).toEqual([
      ['self-overlay', 'error', ['same', 'a']],
      ['same-recording-cutaway', 'warning', ['other', 'b']],
    ]);
    broll.hidden = true;
    expect(codes(document)).toEqual([]);
  });

  it('names the same graphic on screen twice, not two different ones that overlap', () => {
    const document = clean();
    document.timeline.tracks.push(lane('graphics-2', 'graphics', [graphic('t1-again', 0, 240, 'One'), graphic('other', 300, 240, 'Something else')]));
    expect(auditTimeline(document).map((finding) => [finding.code, finding.clipIds])).toEqual([['graphic-duplicate', ['t1', 't1-again']]]);
  });

  it('names footage used again within a minute, captions that overlap, and graphics the look does not style', () => {
    const document = clean();
    document.timeline.tracks.find((track) => track.id === 'broll')!.clips = [media('first', 'factory', 90, 90, 4), media('again', 'factory', 600, 90, 5), media('later', 'factory', 9000, 90, 4)] as never;
    document.timeline.tracks.push(lane('captions', 'caption', [
      { id: 'c1', kind: 'caption', startFrame: 0, durationFrames: 22, enabled: true, managed: true, anchor: { type: 'timeline' }, block: { templateId: 'caption', slots: {} } },
      { id: 'c2', kind: 'caption', startFrame: 21, durationFrames: 30, enabled: true, managed: true, anchor: { type: 'timeline' }, block: { templateId: 'caption', slots: {} } },
    ]));
    document.semantics.managedCaptionTrackId = 'captions';
    document.appearance.look = { id: 'look-1', css: '.lk{color:#fff}', pieces: { 'chapter-label': { label: 'Chapter', source: 'function (props) { return { html: `<div class="lk ch"><span class="mk"></span><span class="tt">${props.title}</span></div>` }; }' } } } as never;
    expect(auditTimeline(document).map((finding) => [finding.code, finding.severity, finding.clipIds])).toEqual([
      ['caption-overlap', 'warning', ['c1']],
      ['look-unstyled', 'error', ['t1', 't2']],
      ['broll-reuse', 'warning', ['first', 'again']],
    ]);
  });

  it('points at stretches of more than a second where no one speaks', () => {
    const document = clean();
    document.semantics.transcripts.talk = [
      { start: 0, end: 4, text: 'one', words: [{ text: 'one', start: 0.2, end: 3.9 }] },
      { start: 6, end: 9, text: 'two', words: [{ text: 'two', start: 6.2, end: 8.5 }] },
      { start: 10.5, end: 30, text: 'three', words: [{ text: 'three', start: 10.6, end: 29.8 }] },
    ] as never;
    const gaps = auditTimeline(document).filter((finding) => finding.code === 'speech-gap');
    expect(gaps.map((finding) => [finding.severity, finding.message])).toEqual([['warning', '2.3 s with no one speaking from 0:03.9'], ['warning', '1.6 s with no one speaking from 0:08.5']]);
  });

  it('names the stretches where the talk is boxed and nothing fills the rest of the frame', () => {
    const boxed = (pictures: unknown[], extra: unknown[] = []) => {
      const document = clean();
      document.timeline.tracks.find((track) => track.id === 'graphics')!.clips = [];
      spine(document).clips = [{ ...narrative('a', 0, 300, 0, 10), box: { x: 0, y: 0, w: 0.5, h: 1 } }, narrative('b', 300, 600, 10.5, 30.5)] as never;
      document.timeline.tracks.find((track) => track.id === 'broll')!.clips = pictures as never;
      document.timeline.tracks.push(...(extra as Track[]));
      return auditTimeline(document).filter((finding) => finding.code === 'bare-window');
    };
    expect(boxed([media('stock', 'factory', 90, 90, 4)]).map((finding) => [finding.severity, finding.startFrame, finding.endFrame, finding.clipIds])).toEqual([['error', 0, 90, ['a']], ['error', 180, 300, ['a']]]);
    expect(boxed([media('stock', 'factory', 90, 90, 4)])[0]!.message).toBe('the frame around the talk is empty from 0:00.0 to 0:03.0: the talk is boxed and nothing fills the rest; put a picture on a lane under the talk, crop the recording (set_clip_framing crop) instead of boxing it, or give it the full frame again');
    expect(boxed([{ ...media('beside', 'factory', 0, 300, 0), box: { x: 0.5, y: 0, w: 0.5, h: 1 } }])).toEqual([]);
    expect(boxed([], [lane('under', 'visual', [media('ground', 'city', 0, 300, 0)], { role: 'broll', stackOrder: -1 })])).toEqual([]);
    expect(boxed([{ ...media('corner', 'factory', 0, 300, 0), box: { x: 0.7, y: 0.7, w: 0.2, h: 0.2 } }]).map((finding) => [finding.startFrame, finding.endFrame])).toEqual([[0, 300]]);
  });

  it('names a blank flash of a few frames between pieces that cover the same place', () => {
    const flashes = (document: EditorDocumentV2) => auditTimeline(document).filter((finding) => finding.code === 'blank-flash');
    const withGraphics = (clips: unknown[]) => { const document = clean(); document.timeline.tracks.find((track) => track.id === 'graphics')!.clips = clips as never; return document; };
    const oneFrame = flashes(withGraphics([graphic('open', 0, 96, 'Open'), graphic('next', 97, 60, 'Next')]));
    expect(oneFrame.map((finding) => [finding.severity, finding.clipIds, finding.message])).toEqual([['error', ['open', 'next'], 'a blank flash of 1 frame at 0:03.2 between open and next: make them meet or leave a real pause']]);
    expect(flashes(withGraphics([graphic('open', 0, 96, 'Open'), graphic('next', 96, 60, 'Next')]))).toEqual([]);
    expect(flashes(withGraphics([graphic('open', 0, 96, 'Open'), graphic('next', 100, 60, 'Next')]))).toEqual([]);
    const corner = (id: string, startFrame: number, x: number, y: number) => ({ ...graphic(id, startFrame, 60, id), block: { templateId: 'look:chapter-label', slots: { props: { title: id } }, box: { x, y, w: 0.3, h: 0.2 } } });
    expect(flashes(withGraphics([corner('top-left', 0, 0.05, 0.05), corner('bottom-right', 62, 0.65, 0.75)]))).toEqual([]);
    expect(flashes(withGraphics([corner('top-left', 0, 0.05, 0.05), corner('top-left-again', 62, 0.1, 0.1)])).map((finding) => finding.message)).toEqual(['a blank flash of 2 frames at 0:02.0 between top-left and top-left-again: make them meet or leave a real pause']);
    const document = clean();
    document.timeline.tracks.find((track) => track.id === 'broll')!.clips = [media('first', 'factory', 69, 27, 4), media('second', 'city', 97, 40, 0)] as never;
    expect(flashes(document).map((finding) => finding.clipIds)).toEqual([['first', 'second']]);
  });

  it('names a framing of the speaker that holds only a moment between two others', () => {
    const framing = (clips: unknown[]) => {
      const document = clean();
      document.timeline.tracks.find((track) => track.id === 'graphics')!.clips = [];
      spine(document).clips = clips as never;
      return auditTimeline(document).filter((finding) => finding.code === 'framing-flash');
    };
    const punched = { x: 0.04, y: 0.04, w: 0.92, h: 0.92 };
    const corner = { x: 0.7, y: 0.06, w: 0.25, h: 0.25 };
    const found = framing([{ ...narrative('a', 0, 150, 0, 5), crop: punched }, narrative('b', 150, 8, 5, 5.267), { ...narrative('c', 158, 100, 5.267, 8.6), box: corner }]);
    expect(found.map((finding) => [finding.severity, finding.startFrame, finding.endFrame, finding.clipIds])).toEqual([['error', 150, 158, ['a', 'b', 'c']]]);
    expect(found[0]!.message).toBe("the speaker's framing jumps for 8 frames at 0:05.0 (b) between two other framings: give that piece the framing of its neighbour, or move the change to meet the other one");
    expect(framing([{ ...narrative('a', 0, 150, 0, 5), crop: punched }, narrative('b', 150, 9, 5, 5.3), { ...narrative('c', 159, 100, 5.3, 8.633), box: corner }])).toEqual([]);
    expect(framing([{ ...narrative('a', 0, 150, 0, 5), keyframes: { placement: [{ frame: 100, crop: { x: 0, y: 0, w: 1, h: 1 } }, { frame: 130, crop: punched }] } }, { ...narrative('c', 150, 100, 5, 8.333), crop: punched }])).toEqual([]);
  });

  it('reports only what an edit introduced', () => {
    const before = clean();
    spine(before).clips = [narrative('a', 0, 300, 0, 10), narrative('old-repeat', 300, 150, 5, 10), narrative('b', 450, 600, 10.5, 30.5)] as never;
    const after = structuredClone(before);
    after.timeline.tracks.find((track) => track.id === 'broll')!.clips = [media('same', 'talk', 60, 90, 2)] as never;
    expect(introducedFindings(before, after).map((finding) => finding.code)).toEqual(['self-overlay']);
    expect(introducedFindings(before, after, ['spine-repeat'])).toEqual([]);
  });
});
