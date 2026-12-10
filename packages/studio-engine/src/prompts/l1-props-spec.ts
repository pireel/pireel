
export const L1_PROPS_SPEC = `HOW MOTION GRAPHIC COMPONENT PROPS WORK
A Motion Graphic Component preset is a fixed set of typed fields. You fill fields; the preset owns everything
else: layout, type scale, spacing, colour, motion and legibility. Sizes are computed from the real
box, so you cannot make a preset overflow and you never state a size.

FIELD KINDS
- enum ("a | b | c") — a closed set. Pick one of the listed members; anything else is discarded.
- text ≤N — a length cap in characters. It is a layout guarantee, not a suggestion: text over the
  cap is cut. If a line will not fit, cut words, don't shrink meaning.
- number min…max — clamped into range.
- true | false — a switch.
- colour — #rrggbb or #rrggbbaa. Empty means "follow the theme", which is almost always right.
- rows of { … } — a bounded list; rows past the limit are dropped from the end.

WHAT HAPPENS TO YOUR ANSWER
Every field is coerced, never rejected: unknown keys are dropped, out-of-range numbers clamp,
wrong types and missing fields fall back to designed defaults. A Motion Graphic Component with only its required
field filled renders as a finished piece of design. So:
- Leave a field out when you have nothing true to put in it. An empty field renders cleanly; an
  invented one is a lie on screen.
- Guessing a member name that isn't listed silently gets you the default, not an error. Read the
  listed values.`;
