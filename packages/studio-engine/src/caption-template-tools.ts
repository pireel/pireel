import { fail, type AgentTimelineOutcome } from '@pireel/studio-engine/agent-timeline';
import { normalizeCaptionTemplate, type CaptionTemplate, type CaptionTemplateProps } from '@pireel/studio-engine/caption-template';

type Input = Record<string, unknown>;

const isRecord = (value: unknown): value is Input => !!value && typeof value === 'object' && !Array.isArray(value);

export function refusedCaptionTemplateFix(input: Input): string {
  const raw = isRecord(input.template) ? input.template : {};
  return `Nothing from this call was saved; the captions are as they were. Call set_captions again with the whole template${typeof raw.css === 'string' ? ' (css included)' : ''} and the listed issues fixed.`;
}

export function captionTemplateCandidate(current: CaptionTemplate | undefined, raw: unknown): { template: CaptionTemplate; fresh: boolean } | AgentTimelineOutcome {
  if (!isRecord(raw)) return fail('invalid_value', { path: 'template', fix: 'Pass template: { id, label, css, source, propsSchema, fonts, layout }.' });
  const id = typeof raw.id === 'string' && raw.id.trim() ? raw.id.trim() : current?.id;
  const revising = !!current && current.id === id;
  if (!revising && typeof raw.source !== 'string') return fail('missing_field', { path: 'template.source', fix: 'A new caption template needs its id and source (and css when it styles classes).' });
  const merged = revising
    ? { ...current, ...Object.fromEntries(Object.entries(raw).filter(([, value]) => value !== undefined)), id }
    : { ...raw, id };
  const checked = normalizeCaptionTemplate(merged);
  if (!checked.template) return fail('invalid_caption_template', { issues: checked.issues, fix: refusedCaptionTemplateFix({ template: raw }) });
  return { template: checked.template, fresh: !revising };
}

export function captionTemplatePropsPatch(template: CaptionTemplate | undefined, stored: CaptionTemplateProps | undefined, raw: unknown): { templateProps: CaptionTemplateProps } | AgentTimelineOutcome {
  if (!template) return fail('no_caption_template', { path: 'templateProps', fix: 'The captions use a preset: set a template first (template, or manage_caption_templates apply).' });
  if (!Array.isArray(raw)) return fail('invalid_value', { path: 'templateProps', fix: 'Pass templateProps: [{ key, value }].' });
  const declared = Object.keys((template.propsSchema?.properties ?? {}) as Input);
  const next: CaptionTemplateProps = { ...(stored ?? {}) };
  for (const [index, row] of raw.entries()) {
    const key = isRecord(row) && typeof row.key === 'string' ? row.key : '';
    const value = isRecord(row) ? row.value : undefined;
    if (!key || !declared.includes(key)) return fail('invalid_value', { path: `templateProps[${index}].key`, value: key, allowed: declared, fix: declared.length ? `Use a prop the template declares: ${declared.join(', ')}.` : 'This template declares no props: add them to its propsSchema first.' });
    if (typeof value !== 'string' && typeof value !== 'number' && typeof value !== 'boolean') return fail('invalid_value', { path: `templateProps[${index}].value`, fix: 'A template prop value is a string, number or boolean.' });
    next[key] = value;
  }
  return { templateProps: next };
}
