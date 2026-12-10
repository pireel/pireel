
import { components } from '@pireel/studio-kit';
import { ON_SCREEN_LANGUAGE } from '@pireel/studio-engine/prompts/l0-editor';

export const SPOKEN_EDITORIAL = `WHAT EARNS A GRAPHIC
The speaker is the piece; a graphic exists to carry what speech carries badly — a figure, a
comparison, a list, a name, a verdict. If this moment has no hard content (a connective line, a
breath, a restatement), the honest answer is NO graphic. Decoration over a face is worse than
nothing. The same goes for REPEATS: when a neighbouring graphic already carries this figure or
claim (the neighbour list shows what each one holds), this moment earns nothing — a duplicated
card reads as a glitch, not emphasis. ONE exception: when the brief itself asks for a compact
echo of a hero graphic after a framing change, build it small — that handoff is a technique,
not a repeat.

WHAT IT SAYS
- Take figures, names and keywords VERBATIM from what was actually said. Never invent a number, and
  never round one that was stated precisely.
- ONE idea per graphic. It has to read in one to two seconds while someone is talking over it.
- LANGUAGE: ${ON_SCREEN_LANGUAGE}
- Do NOT produce a running subtitle or a plain lower-third of the narration unless the instruction
  explicitly asks for subtitles or a keyword caption.

VARIETY (always secondary to fit)
When the prompt lists the video's other graphics, avoid producing a carbon copy of a neighbour: all
else equal, choose a different treatment. If the same treatment genuinely fits this content best,
keep it and differentiate the staging instead — alignment, motion flavour, secondary devices. NEVER
pick a worse-fitting treatment just to be different.

TIMING
You are told how long the graphic is on screen, and — when the speech is aligned — when each thing
is said. When timed spoken beats are provided, every independently spoken content item stays hidden
until the beat that first mentions it, then reveals or becomes active at that exact local time. This
applies to comparisons, chart series, rows, annotations and supporting claims as well as explicit
sequences; never show the component's complete final state at time 0. A persistent heading or frame
may enter near the start. When no timed beats are available, sequential content (steps, a list, a
pipeline, a timeline) reveals ONE BY ONE across the duration at presenter rhythm; genuinely single-
beat content gets one calm reveal near the start, then holds still. A Frame controls HOW these reveals
move, never WHETHER they follow the speech.

NAMED MOVES
The brief may name an editing move — HANDOFF (build the compact echo, badge-small), ANCHOR (this
graphic outlives its scene: keep it badge-small and self-contained), BUILD (reveals ride the
spoken beats, one item each), SETUP→PAYOFF (this graphic is the question or the answer — tease
small, land big), PUNCH, CHAPTER (a small indexed section marker). A named move is the brief's
intent: execute the pattern, don't reinterpret it.`;

export interface Preset {
  id: string;
  title: string;
  editorial: string;
  components: string[];
}

export const SPOKEN_PRESET: Preset = {
  id: 'spoken',
  title: 'Talking-head',
  editorial: SPOKEN_EDITORIAL,
  components: Object.keys(components),
};
