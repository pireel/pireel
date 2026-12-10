
import { type BlockEdit, type ComposeContext, type KitChoice, buildBlockPrompt, buildKitPrompt, parseKitResponse, withTheme } from '@pireel/studio-engine/compose';
import { buildHtmlSystem, buildKitSystem, retrieveComponentCandidates, retrieveMotionGraphicPatterns } from '@pireel/studio-engine/prompts';
import { type ThemeId, getTheme, themeForLlm } from '@pireel/studio-engine/theme';
import { isComponentId } from '@pireel/studio-kit';

export function assembleComposeTheme(
  themeId?: string,
  palette?: Record<string, string>,
  brandGraphics?: string | null,
  visualBaseline?: string,
): string {
  let theme = themeForLlm(getTheme(themeId as ThemeId | undefined), palette);
  const baseline = visualBaseline?.trim();
  const graphics = brandGraphics?.trim();
  if (baseline) {
    theme += `\n\n=== HOST VISUAL CRAFT BASELINE ===\nThis is a neutral quality floor, not a visual identity. Apply its craft when the creator has no brand graphics. When brand graphics follow, keep the quality checks but let the brand win every visible aesthetic decision.\n\n${baseline}`;
  }
  if (graphics) {
    theme += `\n\n=== CREATOR BRAND GRAPHICS ===\nThe user's enabled MG configuration: its theme and feature-specific instructions. Where it conflicts with generic Motion Graphic styling, archetypes or default taste above, THE BRAND WINS; honor its configured colours and type, and adapt content to the current video. The Component engineering contract (sizes in the real box/canvas px given in the request, local CSS selectors, tl local time, no external libraries, chart recipes' mechanics) always holds.\n\n${graphics}`;
  }
  return theme;
}


export interface ComposeBriefInput {
  block: BlockEdit;
  instruction: string;
  context?: ComposeContext;
  theme?: string;
  palette?: Record<string, string>;
  brandGraphics?: string | null;
  visualBaseline?: string;
  lang?: string;
  presetId?: string;
  format?: 'kit' | 'html';
  kitCurrent?: KitChoice | null;
}

export function assembleComposeBrief(input: ComposeBriefInput): {
  system: string;
  prompt: string;
  format: 'kit' | 'html';
  candidateComponents: string[];
  candidatePatterns: string[];
} {
  const format = input.format ?? (input.kitCurrent ? 'kit' : 'html');
  const candidateComponents = retrieveComponentCandidates({
    instruction: input.instruction,
    block: input.block,
    ...(input.context ? { context: input.context } : {}),
    ...(input.kitCurrent ? { current: input.kitCurrent } : {}),
    ...(input.presetId ? { presetId: input.presetId } : {}),
  });
  const candidatePatterns = retrieveMotionGraphicPatterns({
    instruction: input.instruction,
    block: input.block,
    ...(input.context ? { context: input.context } : {}),
  });
  if (format === 'kit') {
    return {
      format,
      candidateComponents,
      candidatePatterns,
      system: buildKitSystem({ componentIds: candidateComponents, ...(input.presetId ? { presetId: input.presetId } : {}) }),
      prompt: buildKitPrompt({
        block: input.block,
        instruction: input.instruction,
        ...(input.context ? { context: input.context } : {}),
        ...(input.lang ? { lang: input.lang } : {}),
        ...(input.kitCurrent ? { current: input.kitCurrent } : {}),
      }),
    };
  }
  return {
    format,
    candidateComponents,
    candidatePatterns,
    system: withTheme(
      buildHtmlSystem({
        componentIds: candidateComponents,
        patternIds: candidatePatterns,
        ...(input.presetId ? { presetId: input.presetId } : {}),
      }),
      assembleComposeTheme(input.theme, input.palette, input.brandGraphics, input.visualBaseline),
    ),
    prompt: buildBlockPrompt({
      block: input.block,
      instruction: input.instruction,
      ...(input.context ? { context: input.context } : {}),
      ...(input.lang ? { lang: input.lang } : {}),
    }),
  };
}


export type ApplyRawOutcome =
  | { kind: 'html' }
  | { kind: 'kit'; component: string; props: Record<string, unknown>; note: string }
  | { kind: 'kit-unknown'; component: string; note: string }
  | { kind: 'custom'; note: string }
  | { kind: 'declined'; note: string };

export function interpretApplyRaw(raw: string): ApplyRawOutcome {
  if (/```html/i.test(raw)) return { kind: 'html' };
  const k = parseKitResponse(raw);
  if (k.choice) {
    return isComponentId(k.choice.component)
      ? { kind: 'kit', component: k.choice.component, props: k.choice.props, note: k.note }
      : { kind: 'kit-unknown', component: k.choice.component, note: k.note };
  }
  if (k.custom) return { kind: 'custom', note: k.note };
  if (k.declined) return { kind: 'declined', note: k.note };
  return { kind: 'html' };
}
