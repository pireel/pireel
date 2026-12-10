
import type { KitChoice } from '@pireel/studio-engine/compose';
import { componentPropsCarry } from '@pireel/studio-engine/component-props';

export class GeneratedBlockValidationError extends Error {
  readonly issues: string[];

  constructor(message: string, issues: string[]) {
    super(message);
    this.name = 'GeneratedBlockValidationError';
    this.issues = issues;
  }
}

export interface ComposeMode {
  kit?: boolean;
  current?: KitChoice | null;
}

export function newBlockComposeMode(opts: { brandGraphics: boolean }): ComposeMode | undefined {
  return opts.brandGraphics ? undefined : { kit: true };
}

export interface ComposedBlock {
  innerHtml: string;
  timelineBody: string;
  propsSchema: string;
  note: string;
  kit?: KitChoice;
  declined?: boolean;
}

export function composedBlockFields(r: ComposedBlock, authoredDurationSec?: number, carry?: { props?: unknown }): { templateId: string; slots: Record<string, unknown> } {
  return r.kit
    ? { templateId: `kit:${r.kit.component}`, slots: { props: r.kit.props } }
    : {
        templateId: 'custom',
        slots: {
          innerHtml: r.innerHtml,
          timelineBody: r.timelineBody,
          ...(r.propsSchema ? { propsSchema: r.propsSchema } : {}),
          ...(typeof authoredDurationSec === 'number' && Number.isFinite(authoredDurationSec) && authoredDurationSec > 0
            ? { authoredDurationSec }
            : {}),
          ...componentPropsCarry(r.propsSchema, carry?.props),
        },
      };
}

export function kitChoiceOf(b: { templateId: string; slots?: Record<string, unknown> }): KitChoice | null {
  if (!b.templateId.startsWith('kit:')) return null;
  const props = b.slots?.props;
  return { component: b.templateId.slice(4), props: typeof props === 'object' && props !== null ? (props as Record<string, unknown>) : {} };
}
