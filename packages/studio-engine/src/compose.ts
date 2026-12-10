
import { componentContractExample, componentCoordinateContext } from '@pireel/studio-engine/component-authoring-contract';
import { BLOCK_SYSTEM, buildHtmlSystem, retrieveComponentCandidates, retrieveMotionGraphicPatterns, withActiveTheme } from '@pireel/studio-engine/prompts';

interface ChatHint {
  quality?: 'high' | 'standard' | 'cheap';
  provider?: string;
  provider_model_id?: string;
}
interface ChatCapable {
  chat: (i: { system?: string; prompt: string; hint?: ChatHint }) => Promise<{ text: string }>;
}

const HINT: ChatHint = { quality: 'high' };
export type { ChatHint };

export const withTheme = withActiveTheme;

export interface ComposeContext {
  script?: string;
  beats?: Array<{ text: string; start: number; end: number }>;
  neighbors?: string[];
  designDirection?: string;
  backdrop?: string;
  displayFont?: { id: string; family: string; label: string };
}


export interface BlockEdit {
  id: string;
  kind: string;
  innerHtml: string;
  timelineBody: string;
  propsSchema?: string;
  label?: string;
  boxPx?: { w: number; h: number };
  props?: Array<{ key: string; type: string; value: string | number | boolean }>;
  durationSec?: number;
}

export { BLOCK_SYSTEM };

function momentParts(args: { block: BlockEdit; context?: ComposeContext }): string[] {
  const parts: string[] = [];
  if (args.context?.designDirection) parts.push(args.context.designDirection);
  if (args.context?.backdrop) parts.push(`BACKDROP AND PROTECTED ZONES:\n${args.context.backdrop}`);
  if (args.context?.displayFont)
    parts.push(
      `DISPLAY FONT: var(--font-display) is defined on this component's root and resolves to "${args.context.displayFont.family}" (${args.context.displayFont.label}). Set the hero/headline type in var(--font-display); body, labels and numerals keep the theme tokens. Never write a font-family name literally.`,
    );
  if (args.block.durationSec)
    parts.push(
      `This fragment is on screen for about ${args.block.durationSec.toFixed(1)}s. When timed SPOKEN BEATS are supplied below, they own reveal timing. Otherwise, for SEQUENTIAL content (steps / numbered list / pipeline / timeline), reveal the items ONE BY ONE spread ACROSS this whole duration (PPT / presenter rhythm — advance through them over the seconds), and highlight the active item; do NOT reveal them all at time 0. Genuinely single-beat content gets one calm reveal near the start then holds still.`,
    );
  if (args.block.label) parts.push(`This block currently shows: ${args.block.label}`);
  if (args.block.props?.length)
    parts.push(
      `Current EDITABLE PROPERTIES (the user tuned these through the properties schema — keep every key and its type in the schema so the values survive):\n${args.block.props.map((p) => `  ${p.key} (${p.type}) = ${JSON.stringify(p.value)}`).join('\n')}`,
    );
  if (args.context?.neighbors?.length)
    parts.push(
      `OTHER FRAGMENTS in this video, in order («THIS» marks the one you are making). Design for THIS fragment's content first; then, all else equal, avoid looking identical to its neighbors (vary alignment / motion flavor / secondary devices; repeating an archetype is fine when it fits best):\n${args.context.neighbors
        .map((s) => `  ${s}`)
        .join('\n')}`,
    );
  if (args.context?.script)
    parts.push(
      `Spoken script context:\n${args.context.script.slice(0, 2400)}\n\nON-SCREEN TEXT LANGUAGE = the language of this spoken script (NOT the instruction's language, NOT the note's language).`,
    );
  if (args.context?.beats?.length)
    parts.push(
      `SPOKEN BEATS inside this fragment — what the speaker says and WHEN, in LOCAL seconds (0 = this fragment's start):\n${args.context.beats
        .map((x) => `  ${x.start.toFixed(1)}–${x.end.toFixed(1)}s 「${x.text}」`)
        .join('\n')}\nSYNC the reveals to these timestamps: map EVERY independently spoken content item to the beat that first mentions it; keep later content hidden until that beat, then reveal/highlight it EXACTLY at the listed local time. Use these local times directly as GSAP positions — NOT an even auto-spread and NEVER the complete final state at time 0.`,
    );
  return parts;
}

export function buildBlockPrompt(args: { block: BlockEdit; instruction: string; context?: ComposeContext; lang?: string }): string {
  const parts: string[] = [`BLOCK_ID = ${args.block.id} (use for timeline targets; Studio owns CSS isolation)`, `Block kind: ${args.block.kind}`];
  parts.push(componentCoordinateContext(args.block));
  parts.push(componentContractExample(args.block.id));
  parts.push(...momentParts(args));
  parts.push(`Current INNER HTML:\n\`\`\`html\n${args.block.innerHtml}\n\`\`\``);
  parts.push(`Current TIMELINE BODY:\n\`\`\`js\n${args.block.timelineBody}\n\`\`\``);
  if (args.block.propsSchema) parts.push(`Current editable property schema (preserve these keys on an edit):\n\`\`\`json\n${args.block.propsSchema}\n\`\`\``);
  parts.push(`Instruction: ${args.instruction}`);
  parts.push(`Use local CSS selectors and #${args.block.id} for GSAP targets; Studio scopes the stylesheet. Return a complete component once; style warnings are not a request to rewrite it.`);
  const noteLang = args.lang ? `the user's UI language "${args.lang}"` : "the user's conversation language (not the language of this internal design instruction)";
  parts.push(`First reply with ONE short note in ${noteLang} describing the change, THEN the updated INNER HTML (\`\`\`html), THEN the updated TIMELINE BODY (\`\`\`js), THEN — if this component has editable properties — the properties schema (\`\`\`json). Omit the \`\`\`json fence only when the component has no editable properties.`);
  return parts.join('\n\n');
}

export function parseBlockResponse(
  text: string,
  fb: { innerHtml: string; timelineBody: string; propsSchema?: string },
): { innerHtml: string; timelineBody: string; propsSchema: string; note: string } {
  const htmlBlocks = [...text.matchAll(/```html\s*([\s\S]*?)```/gi)];
  const jsBlocks = [...text.matchAll(/```(?:js|javascript)\b\s*([\s\S]*?)```/gi)];
  const jsonBlocks = [...text.matchAll(/```json\s*([\s\S]*?)```/gi)];
  const longest = (blocks: RegExpMatchArray[]): RegExpMatchArray | null =>
    blocks.reduce<RegExpMatchArray | null>((best, m) => ((m[1]?.trim().length ?? 0) > (best?.[1]?.trim().length ?? 0) ? m : best), null);
  const html = longest(htmlBlocks);
  const js = longest(jsBlocks);
  const json = longest(jsonBlocks);
  let note = text;
  for (const m of [...htmlBlocks, ...jsBlocks, ...jsonBlocks]) note = note.replace(m[0], '');
  note = note.trim() || 'Updated the block';
  return {
    innerHtml: html?.[1]?.trim() || fb.innerHtml,
    timelineBody: js?.[1]?.trim() || fb.timelineBody,
    propsSchema: json?.[1]?.trim() || fb.propsSchema || '',
    note,
  };
}


export interface KitChoice {
  component: string;
  props: Record<string, unknown>;
}

export function buildKitPrompt(args: {
  block: BlockEdit;
  instruction: string;
  context?: ComposeContext;
  lang?: string;
  current?: KitChoice | null;
}): string {
  const parts: string[] = [];
  if (args.block.boxPx)
    parts.push(
      `The box for this graphic is ${args.block.boxPx.w}×${args.block.boxPx.h}px (${args.block.boxPx.w >= args.block.boxPx.h * 1.2 ? 'wide' : args.block.boxPx.h >= args.block.boxPx.w * 1.2 ? 'tall' : 'roughly square'}). Sizes are computed for you — pick the staging that suits this shape.`,
    );
  parts.push(...momentParts(args));
  if (args.current)
    parts.push(`This graphic currently is:\n\`\`\`json\n${JSON.stringify(args.current, null, 2)}\n\`\`\`\nKeep everything the instruction does not mention.`);
  parts.push(`Instruction: ${args.instruction}`);
  const noteLang = args.lang ? `the user's UI language "${args.lang}"` : "the user's conversation language (not the language of this internal design instruction)";
  parts.push(`Reply with ONE short note in ${noteLang}, then one \`\`\`json fence holding {"component":…,"props":{…}} — or null.`);
  return parts.join('\n\n');
}

export function parseKitResponse(text: string): { choice: KitChoice | null; note: string; declined: boolean; custom: boolean } {
  const fence = /```(?:json)?\s*([\s\S]*?)```/i.exec(text);
  const note = (fence ? text.replace(fence[0], '') : text).trim() || 'Chose a component';
  const raw = fence?.[1]?.trim() ?? text.trim();
  const none = { choice: null, note, declined: false, custom: false };
  if (/^null$/i.test(raw)) return { ...none, declined: true };
  if (!raw) return none;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return none;
  }
  if (typeof parsed !== 'object' || parsed === null) return none;
  const o = parsed as Record<string, unknown>;
  if (o.custom === true) return { ...none, custom: true };
  if (typeof o.component !== 'string' || !o.component) return none;
  const props = typeof o.props === 'object' && o.props !== null ? (o.props as Record<string, unknown>) : {};
  return { choice: { component: o.component, props }, note, declined: false, custom: false };
}

export async function composeBlock(
  models: ChatCapable,
  args: { block: BlockEdit; instruction: string; context?: ComposeContext; hint?: ChatHint; theme?: string; lang?: string; presetId?: string },
): Promise<{ innerHtml: string; timelineBody: string; note: string }> {
  const candidateComponents = retrieveComponentCandidates({
    instruction: args.instruction,
    block: args.block,
    ...(args.context ? { context: args.context } : {}),
    ...(args.presetId ? { presetId: args.presetId } : {}),
  });
  const candidatePatterns = retrieveMotionGraphicPatterns({
    instruction: args.instruction,
    block: args.block,
    ...(args.context ? { context: args.context } : {}),
  });
  const system = buildHtmlSystem({
    componentIds: candidateComponents,
    patternIds: candidatePatterns,
    ...(args.presetId ? { presetId: args.presetId } : {}),
  });
  const r = await models.chat({ system: withTheme(system, args.theme), prompt: buildBlockPrompt(args), hint: args.hint ?? HINT });
  return parseBlockResponse(r.text, { innerHtml: args.block.innerHtml, timelineBody: args.block.timelineBody, propsSchema: args.block.propsSchema });
}
