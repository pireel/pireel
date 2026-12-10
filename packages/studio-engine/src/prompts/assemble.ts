
import { BLOCK_HTML_BODY } from '@pireel/studio-engine/prompts/block-system';
import { FRAGMENT_CONTRACT } from '@pireel/studio-engine/prompts/fragment-contract';
import { L1_PROPS_SPEC } from '@pireel/studio-engine/prompts/l1-props-spec';
import { catalogSection, componentNormsSection } from '@pireel/studio-engine/prompts/l4-catalog';
import { MOTION_GRAPHIC_CAPABILITY_MAP, motionGraphicPatternSection } from '@pireel/studio-engine/prompts/motion-graphic-patterns';
import { getPreset } from '@pireel/studio-engine/prompts/presets';

interface ComponentSystemOptions {
  presetId?: string;
  componentIds?: string[];
  patternIds?: string[];
}

function componentIdsFor(options?: ComponentSystemOptions): string[] {
  return options?.componentIds ?? getPreset(options?.presetId).components;
}

const KIT_OUTPUT = `OUTPUT
After the note line, ONE \`\`\`json fence, holding exactly one of:
{"component": "<id>", "props": { … }}   — a registered Motion Graphic Component carries this moment. Only keys
                                          listed for that Component are kept; anything else is dropped.
{"custom": true}                        — the moment DESERVES a Motion Graphic but no preset carries it
                                          (a diagram, a bespoke layout, something the user described
                                          that fits no schema). A free-form designer takes over.
null                                    — the moment deserves NO Motion Graphic at all.
Prefer a registered Motion Graphic Component whenever one fits; custom is an escape, not a style choice.`;

const HTML_OUTPUT = `OUTPUT
After the note line, in THIS order:
- one \`\`\`html block = the full INNER HTML,
- then one \`\`\`js block = the full TIMELINE BODY,
- then one \`\`\`json block = the EDITABLE PROPERTIES schema (the JSON-Schema properties object). Omit this \`\`\`json block only when the component genuinely has no editable properties.`;

export function buildKitSystem(opts?: ComponentSystemOptions): string {
  const preset = getPreset(opts?.presetId);
  return [FRAGMENT_CONTRACT, L1_PROPS_SPEC, catalogSection(componentIdsFor(opts)), preset.editorial, KIT_OUTPUT].join('\n\n');
}

export function buildHtmlSystem(opts?: ComponentSystemOptions): string {
  const preset = getPreset(opts?.presetId);
  return [
    FRAGMENT_CONTRACT,
    BLOCK_HTML_BODY,
    MOTION_GRAPHIC_CAPABILITY_MAP,
    componentNormsSection(componentIdsFor(opts)),
    motionGraphicPatternSection(opts?.patternIds ?? []),
    preset.editorial,
    HTML_OUTPUT,
  ].join('\n\n');
}

export const BLOCK_SYSTEM = buildHtmlSystem({ componentIds: [] });
