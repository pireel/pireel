import type { EditMode } from '@pireel/studio-engine/edit-mode';
import { openingFrameIssues, type MontageFrameSignal, type OpeningIssue, type OpeningRule } from '@pireel/studio-engine/montage-plan';

export const HOOK_KINDS = ['cold-open', 'teaser', 'result-first', 'lead-shot'] as const;
export type HookKind = (typeof HOOK_KINDS)[number];

export interface HookContext {
  mode: EditMode;
  narrationLocked: boolean;
  sourceSoundLeads: boolean;
  pictureSaysScript?: boolean;
}

export interface HookChoice {
  kind: HookKind;
  opening: OpeningRule;
  addsTime: boolean;
  repeats: boolean;
  textHook: boolean;
  confirmFirst: boolean;
}

export function chooseHook(context: HookContext): HookChoice {
  const { mode, narrationLocked, sourceSoundLeads } = context;
  const opening: OpeningRule = mode === 'showcase' || mode === 'talking' ? 'face' : 'subject';
  const textHook = mode !== 'talking' && !context.pictureSaysScript;
  const pick = (kind: HookKind): HookChoice => {
    const copies = kind !== 'lead-shot';
    const addsTime = kind === 'cold-open' || kind === 'teaser' || (kind === 'result-first' && !narrationLocked);
    return { kind, opening, addsTime, repeats: copies, textHook, confirmFirst: kind === 'cold-open' && mode === 'talking' };
  };
  if (narrationLocked) return pick(mode === 'product' || mode === 'process' ? 'result-first' : 'lead-shot');
  if (mode === 'talking' || (mode === 'timeline' && sourceSoundLeads)) return pick('cold-open');
  if (mode === 'beat' || mode === 'timeline') return pick('teaser');
  if (mode === 'product' || mode === 'process') return pick('result-first');
  return pick('lead-shot');
}

export function openingCheck(first: MontageFrameSignal | undefined, rule: OpeningRule): OpeningIssue[] {
  return first ? openingFrameIssues(first, rule) : ['no-subject'];
}
