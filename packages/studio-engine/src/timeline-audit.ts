import type { EditorDocumentV2 } from './editor-document/types';
import { isFullBox, placementAtKeys, type ClipPlacement, type PlacementKey } from './placement';

export type TimelineFindingCode =
  | 'spine-repeat' | 'spine-fragment' | 'self-overlay' | 'same-recording-cutaway'
  | 'graphic-duplicate' | 'caption-overlap' | 'look-unstyled' | 'broll-reuse' | 'blank-flash' | 'bare-window' | 'framing-flash' | 'speech-gap';

export interface TimelineFinding {
  code: TimelineFindingCode;
  severity: 'error' | 'warning';
  startFrame: number;
  endFrame: number;
  clipIds: string[];
  message: string;
}

const REPEAT_MIN_SEC = 0.3;
const FRAGMENT_MAX_SEC = 0.5;
const SAME_PICTURE_SEC = 0.5;
export const COLD_OPEN_MAX_SEC = 8;
const REUSE_WINDOW_SEC = 60;
const FLASH_MAX_FRAMES = 3;
const SPEECH_GAP_SEC = 1.2;
const FRAMING_FLASH_SEC = 0.3;

type Clip = EditorDocumentV2['timeline']['tracks'][number]['clips'][number];
type SourceClip = Clip & { assetId: string; sourceInSec: number; sourceOutSec: number };
const hasSource = (clip: Clip): clip is SourceClip => 'assetId' in clip && typeof (clip as { sourceInSec?: unknown }).sourceInSec === 'number' && typeof (clip as { sourceOutSec?: unknown }).sourceOutSec === 'number';
const end = (clip: Clip) => clip.startFrame + clip.durationFrames;
const clock = (frame: number, fps: number) => { const seconds = frame / fps; return `${Math.floor(seconds / 60)}:${(seconds % 60).toFixed(1).padStart(4, '0')}`; };

type Box = { x: number; y: number; w: number; h: number };
const FULL: Box = { x: 0, y: 0, w: 1, h: 1 };
const screenBox = (clip: Clip): Box => (clip.kind === 'graphic' ? clip.block.box : 'box' in clip ? clip.box : undefined) ?? FULL;
const boxesMeet = (a: Box, b: Box) => Math.min(a.x + a.w, b.x + b.w) > Math.max(a.x, b.x) && Math.min(a.y + a.h, b.y + b.h) > Math.max(a.y, b.y);

function graphicIdentity(clip: Clip): string | null {
  if (clip.kind !== 'graphic') return null;
  const block = clip.block as { templateId?: string; slots?: Record<string, unknown> };
  const slots = block.slots ?? {};
  const said = slots.props ?? slots.texts ?? slots.innerHtml ?? slots;
  return `${block.templateId ?? ''}\u0000${JSON.stringify(said)}`;
}

export function auditTimeline(document: EditorDocumentV2): TimelineFinding[] {
  const fps = document.canvas.fps;
  const findings: TimelineFinding[] = [];
  const tracks = document.timeline.tracks;
  const spineTrack = tracks.find((track) => track.id === document.semantics.primaryNarrativeTrackId);
  const spine = (spineTrack?.clips ?? []).filter((clip): clip is SourceClip => clip.enabled !== false && hasSource(clip)).sort((a, b) => a.startFrame - b.startFrame);

  const spokenIn = (assetId: string, from: number, to: number): string => {
    const segments = (document.semantics.transcripts?.[assetId] ?? []) as Array<{ start: number; end: number; text: string; words?: Array<{ text: string; start: number; end: number }> }>;
    let text = '';
    for (const segment of segments) {
      if (segment.end <= from || segment.start >= to) continue;
      for (const word of segment.words?.length ? segment.words : [segment]) if (word.end > from + 0.02 && word.start < to - 0.02) text += word.text;
    }
    return text.trim();
  };
  for (let a = 0; a < spine.length; a += 1) for (let b = a + 1; b < spine.length; b += 1) {
    if (spine[a]!.assetId !== spine[b]!.assetId) continue;
    const from = Math.max(spine[a]!.sourceInSec, spine[b]!.sourceInSec);
    const to = Math.min(spine[a]!.sourceOutSec, spine[b]!.sourceOutSec);
    if (to - from < REPEAT_MIN_SEC) continue;
    const said = spokenIn(spine[a]!.assetId, from, to);
    if (!said) continue;
    const coldOpen = spine[a]!.startFrame === 0 && spine[a]!.durationFrames / fps <= COLD_OPEN_MAX_SEC;
    findings.push({
      code: 'spine-repeat', severity: coldOpen ? 'warning' : 'error', startFrame: spine[b]!.startFrame, endFrame: end(spine[b]!), clipIds: [spine[a]!.id, spine[b]!.id],
      message: `"${said.length > 28 ? `${said.slice(0, 28)}…` : said}" (source ${from.toFixed(1)}–${to.toFixed(1)} s) is spoken at ${clock(spine[a]!.startFrame, fps)} and again at ${clock(spine[b]!.startFrame, fps)}`,
    });
  }
  for (const clip of spine) {
    if (clip.durationFrames / fps >= FRAGMENT_MAX_SEC) continue;
    findings.push({ code: 'spine-fragment', severity: 'warning', startFrame: clip.startFrame, endFrame: end(clip), clipIds: [clip.id], message: `a ${(clip.durationFrames / fps).toFixed(2)} s sliver of speech at ${clock(clip.startFrame, fps)}` });
  }

  const spoken: Array<[number, number]> = [];
  for (const piece of spine) {
    const segments = (document.semantics.transcripts?.[piece.assetId] ?? []) as Array<{ start: number; end: number; words?: Array<{ start: number; end: number }> }>;
    const rate = (piece.durationFrames / fps) / Math.max(1 / fps, piece.sourceOutSec - piece.sourceInSec);
    for (const segment of segments) {
      if (segment.end <= piece.sourceInSec || segment.start >= piece.sourceOutSec) continue;
      for (const word of segment.words?.length ? segment.words : [segment]) {
        if (word.end <= piece.sourceInSec || word.start >= piece.sourceOutSec) continue;
        spoken.push([piece.startFrame + (Math.max(word.start, piece.sourceInSec) - piece.sourceInSec) * rate * fps, piece.startFrame + (Math.min(word.end, piece.sourceOutSec) - piece.sourceInSec) * rate * fps]);
      }
    }
  }
  if (spoken.length) {
    spoken.sort((a, b) => a[0] - b[0]);
    let heard = spoken[0]![1];
    for (const [from, to] of spoken.slice(1)) {
      if ((from - heard) / fps >= SPEECH_GAP_SEC) {
        const at = Math.round(heard);
        findings.push({ code: 'speech-gap', severity: 'warning', startFrame: at, endFrame: Math.round(from), clipIds: spine.filter((piece) => piece.startFrame < from && end(piece) > heard).map((piece) => piece.id).slice(0, 10), message: `${((from - heard) / fps).toFixed(1)} s with no one speaking from ${clock(at, fps)}` });
      }
      heard = Math.max(heard, to);
    }
  }

  const mediaLanes = tracks.filter((track) => track.type === 'visual' && track.id !== spineTrack?.id && !track.hidden);
  const media = mediaLanes.flatMap((track) => track.clips.filter((clip): clip is SourceClip => clip.enabled !== false && clip.kind === 'media' && hasSource(clip)));
  for (const clip of media) {
    const under = spine.find((candidate) => candidate.assetId === clip.assetId && candidate.startFrame < end(clip) && end(candidate) > clip.startFrame);
    if (!under) continue;
    const at = Math.max(clip.startFrame, under.startFrame);
    const spineSource = under.sourceInSec + ((at - under.startFrame) / fps) * ((under.sourceOutSec - under.sourceInSec) / Math.max(1 / fps, under.durationFrames / fps));
    const clipSource = clip.sourceInSec + (at - clip.startFrame) / fps;
    const same = Math.abs(spineSource - clipSource) <= SAME_PICTURE_SEC;
    findings.push(same
      ? { code: 'self-overlay', severity: 'error', startFrame: clip.startFrame, endFrame: end(clip), clipIds: [clip.id, under.id], message: `the recording is laid over itself at ${clock(clip.startFrame, fps)}: the clip on the media lane shows the moment the story spine is already playing` }
      : { code: 'same-recording-cutaway', severity: 'warning', startFrame: clip.startFrame, endFrame: end(clip), clipIds: [clip.id, under.id], message: `a cutaway at ${clock(clip.startFrame, fps)} shows another moment of the recording that is speaking under it` });
  }

  const cutaways = media.filter((clip) => !spine.some((candidate) => candidate.assetId === clip.assetId)).sort((a, b) => a.startFrame - b.startFrame);
  for (let a = 0; a < cutaways.length; a += 1) for (let b = a + 1; b < cutaways.length; b += 1) {
    if (cutaways[a]!.assetId !== cutaways[b]!.assetId || (cutaways[b]!.startFrame - end(cutaways[a]!)) / fps > REUSE_WINDOW_SEC) continue;
    if (Math.min(cutaways[a]!.sourceOutSec, cutaways[b]!.sourceOutSec) - Math.max(cutaways[a]!.sourceInSec, cutaways[b]!.sourceInSec) <= 0) continue;
    findings.push({ code: 'broll-reuse', severity: 'warning', startFrame: cutaways[b]!.startFrame, endFrame: end(cutaways[b]!), clipIds: [cutaways[a]!.id, cutaways[b]!.id], message: `the same footage is used at ${clock(cutaways[a]!.startFrame, fps)} and again at ${clock(cutaways[b]!.startFrame, fps)}` });
  }

  const graphics = tracks.filter((track) => track.type === 'graphics' && !track.hidden).flatMap((track) => track.clips.filter((clip) => clip.enabled !== false && clip.kind === 'graphic')).sort((a, b) => a.startFrame - b.startFrame);
  for (let a = 0; a < graphics.length; a += 1) for (let b = a + 1; b < graphics.length && graphics[b]!.startFrame < end(graphics[a]!); b += 1) {
    if (Math.min(end(graphics[a]!), end(graphics[b]!)) - graphics[b]!.startFrame < 3) continue;
    if (graphicIdentity(graphics[a]!) !== graphicIdentity(graphics[b]!)) continue;
    findings.push({ code: 'graphic-duplicate', severity: 'error', startFrame: graphics[b]!.startFrame, endFrame: Math.min(end(graphics[a]!), end(graphics[b]!)), clipIds: [graphics[a]!.id, graphics[b]!.id], message: `the same graphic is on screen twice at ${clock(graphics[b]!.startFrame, fps)}` });
  }

  for (const track of tracks) {
    if (track.hidden || (track.type !== 'visual' && track.type !== 'graphics')) continue;
    const pieces = track.clips.filter((clip) => clip.enabled !== false && clip.kind !== 'caption' && clip.kind !== 'audio').sort((a, b) => a.startFrame - b.startFrame);
    let last: Clip | undefined;
    for (const clip of pieces) {
      const gap = last ? clip.startFrame - end(last) : 0;
      if (last && gap >= 1 && gap <= FLASH_MAX_FRAMES && boxesMeet(screenBox(last), screenBox(clip))) {
        findings.push({ code: 'blank-flash', severity: 'error', startFrame: end(last), endFrame: clip.startFrame, clipIds: [last.id, clip.id], message: `a blank flash of ${gap} frame${gap === 1 ? '' : 's'} at ${clock(end(last), fps)} between ${last.id} and ${clip.id}: make them meet or leave a real pause` });
      }
      if (!last || end(clip) >= end(last)) last = clip;
    }
  }

  if (spineTrack) {
    const others = tracks.filter((track) => !track.hidden && track.id !== spineTrack.id && (track.type === 'visual' || track.type === 'graphics'))
      .flatMap((track) => track.clips.filter((clip) => clip.enabled !== false && (clip.kind === 'media' || clip.kind === 'graphic')));
    const grid = Array.from({ length: 64 }, (_, index) => ({ x: ((index % 8) + 0.5) / 8, y: (Math.floor(index / 8) + 0.5) / 8 }));
    const inside = (box: Box, point: { x: number; y: number }) => point.x >= box.x && point.x <= box.x + box.w && point.y >= box.y && point.y <= box.y + box.h;
    const bare: Array<{ from: number; to: number; ids: string[] }> = [];
    for (const piece of spine) {
      const box = (piece as { box?: Box }).box;
      if (isFullBox(box)) continue;
      const outside = grid.filter((point) => !inside(box!, point));
      const near = others.filter((clip) => clip.startFrame < end(piece) && end(clip) > piece.startFrame);
      const cuts = [...new Set([piece.startFrame, end(piece), ...near.flatMap((clip) => [clip.startFrame, end(clip)])])].filter((frame) => frame >= piece.startFrame && frame <= end(piece)).sort((a, b) => a - b);
      for (let index = 1; index < cuts.length; index += 1) {
        const [from, to] = [cuts[index - 1]!, cuts[index]!];
        const showing = near.filter((clip) => clip.startFrame <= from && end(clip) >= to).map(screenBox);
        if (outside.every((point) => showing.some((shown) => inside(shown, point)))) continue;
        const run = bare[bare.length - 1];
        if (run && run.to === from) { run.to = to; if (!run.ids.includes(piece.id)) run.ids.push(piece.id); } else bare.push({ from, to, ids: [piece.id] });
      }
    }
    for (const run of bare) {
      findings.push({ code: 'bare-window', severity: 'error', startFrame: run.from, endFrame: run.to, clipIds: run.ids.slice(0, 20), message: `the frame around the talk is empty from ${clock(run.from, fps)} to ${clock(run.to, fps)}: the talk is boxed and nothing fills the rest; put a picture on a lane under the talk, crop the recording (set_clip_framing crop) instead of boxing it, or give it the full frame again` });
    }
  }

  const framingRuns: Array<{ from: number; to: number; sig: string; ids: string[] }> = [];
  const framingSig = (at: ClipPlacement): string => {
    const box = isFullBox(at.box) ? FULL : at.box!;
    const crop = at.crop && !isFullBox(at.crop) ? at.crop : FULL;
    return `${box.x.toFixed(3)},${box.y.toFixed(3)},${box.w.toFixed(3)},${box.h.toFixed(3)},${crop.x.toFixed(3)},${crop.y.toFixed(3)},${crop.w.toFixed(3)},${crop.h.toFixed(3)}`;
  };
  const pushFramingRun = (from: number, to: number, sig: string, clipId: string) => {
    const run = framingRuns[framingRuns.length - 1];
    if (run && run.to === from && run.sig === sig) {
      run.to = to;
      if (!run.ids.includes(clipId)) run.ids.push(clipId);
    } else {
      framingRuns.push({ from, to, sig, ids: [clipId] });
    }
  };
  for (const piece of spine) {
    const pieceEnd = end(piece);
    if (pieceEnd <= piece.startFrame) continue;
    const held = piece as SourceClip & { box?: Box; crop?: Box; keyframes?: { placement?: PlacementKey[] } };
    const base: ClipPlacement = { ...(held.box ? { box: held.box } : {}), ...(held.crop ? { crop: held.crop } : {}) };
    const keys = held.keyframes?.placement?.length ? [...held.keyframes.placement].sort((a, b) => a.frame - b.frame) : null;
    if (!keys) {
      pushFramingRun(piece.startFrame, pieceEnd, framingSig(base), piece.id);
      continue;
    }
    for (let frame = piece.startFrame; frame < pieceEnd; frame += 1) {
      pushFramingRun(frame, frame + 1, framingSig(placementAtKeys(base, keys, frame - piece.startFrame)), piece.id);
    }
  }
  const flashFrames = Math.max(2, Math.round(FRAMING_FLASH_SEC * fps));
  for (let index = 1; index + 1 < framingRuns.length; index += 1) {
    const [before, run, after] = [framingRuns[index - 1]!, framingRuns[index]!, framingRuns[index + 1]!];
    if (run.to - run.from >= flashFrames || before.to !== run.from || run.to !== after.from) continue;
    if (before.to - before.from < flashFrames || after.to - after.from < flashFrames) continue;
    const frames = run.to - run.from;
    findings.push({ code: 'framing-flash', severity: 'error', startFrame: run.from, endFrame: run.to, clipIds: [...new Set([...before.ids.slice(-1), ...run.ids, ...after.ids.slice(0, 1)])], message: `the speaker's framing jumps for ${frames} frame${frames === 1 ? '' : 's'} at ${clock(run.from, fps)} (${run.ids.join(', ')}) between two other framings: give that piece the framing of its neighbour, or move the change to meet the other one` });
  }

  const captionTrack = tracks.find((track) => track.id === document.semantics.managedCaptionTrackId);
  const captions = (captionTrack && !captionTrack.hidden ? captionTrack.clips : []).filter((clip) => clip.enabled !== false).sort((a, b) => a.startFrame - b.startFrame);
  const overlapping = captions.filter((clip, index) => captions[index + 1] && end(clip) > captions[index + 1]!.startFrame);
  if (overlapping.length) {
    findings.push({ code: 'caption-overlap', severity: 'warning', startFrame: overlapping[0]!.startFrame, endFrame: end(overlapping[0]!), clipIds: overlapping.slice(0, 20).map((clip) => clip.id), message: `${overlapping.length} caption${overlapping.length === 1 ? '' : 's'} still show when the next one starts (first at ${clock(overlapping[0]!.startFrame, fps)})` });
  }

  const look = document.appearance.look as { css?: string; pieces?: Record<string, { source?: string }> } | undefined;
  if (look?.pieces) {
    const styled = new Set<string>();
    for (const selector of (look.css ?? '').replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)) {
      if (!selector[1]!.trim().startsWith('@')) for (const name of selector[1]!.matchAll(/\.(-?[_a-zA-Z][\w-]*)/g)) styled.add(name[1]!);
    }
    for (const [pieceId, piece] of Object.entries(look.pieces)) {
      const names = new Set<string>();
      for (const attribute of (piece.source ?? '').matchAll(/class=\\?["']([^"'\\]*)/g)) for (const name of attribute[1]!.split(/\s+/)) if (/^-?[_a-zA-Z][\w-]*$/.test(name)) names.add(name);
      const missing = [...names].filter((name) => !styled.has(name));
      if (names.size < 2 || missing.length * 2 <= names.size) continue;
      const instances = graphics.filter((clip) => (clip as { block: { templateId?: string } }).block.templateId === `look:${pieceId}`);
      if (!instances.length) continue;
      findings.push({ code: 'look-unstyled', severity: 'error', startFrame: instances[0]!.startFrame, endFrame: end(instances[0]!), clipIds: instances.slice(0, 20).map((clip) => clip.id), message: `${instances.length} "${pieceId}" graphic${instances.length === 1 ? '' : 's'} render as bare text: the look's stylesheet has no rule for ${missing.map((name) => `.${name}`).join(', ')}` });
    }
  }
  return findings.sort((a, b) => a.startFrame - b.startFrame);
}

export function introducedFindings(before: EditorDocumentV2, after: EditorDocumentV2, codes?: readonly TimelineFindingCode[]): TimelineFinding[] {
  const key = (finding: TimelineFinding) => `${finding.code}\u0000${[...finding.clipIds].sort().join(',')}`;
  const had = new Set(auditTimeline(before).map(key));
  return auditTimeline(after).filter((finding) => (!codes || codes.includes(finding.code)) && !had.has(key(finding)));
}
