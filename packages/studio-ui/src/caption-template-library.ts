import { captionTemplateProps, captionTemplateView, type CaptionTemplate, type CaptionTemplateProps } from '@pireel/studio-engine/caption-template';
import type { EditorDocumentV2 } from '@pireel/studio-engine/editor-document';
import type { CaptionTemplateLibrary } from '@pireel/studio-engine/providers';

export interface CaptionTemplateToolResult {
  ok: boolean;
  summary?: string;
  error?: string;
  data?: unknown;
}

export interface CaptionTemplateToolDeps {
  library: CaptionTemplateLibrary | undefined;
  document: () => EditorDocumentV2;
  apply: (input: { template: CaptionTemplate; templateProps?: Array<{ key: string; value: string | number | boolean }> }) => CaptionTemplateToolResult;
}

const ACTIONS = ['list', 'save', 'apply', 'delete'] as const;

export function savedPropsRows(template: CaptionTemplate, props: CaptionTemplateProps): Array<{ key: string; value: string | number | boolean }> {
  const declared = Object.keys((template.propsSchema?.properties ?? {}) as Record<string, unknown>);
  return Object.entries(props).filter(([key]) => declared.includes(key)).map(([key, value]) => ({ key, value }));
}

export async function manageCaptionTemplates(input: Record<string, unknown>, deps: CaptionTemplateToolDeps): Promise<CaptionTemplateToolResult> {
  const action = typeof input.action === 'string' ? input.action : '';
  if (!(ACTIONS as readonly string[]).includes(action)) return { ok: false, error: 'invalid_value', data: { path: 'action', value: input.action, allowed: ACTIONS } };
  const library = deps.library;
  if (!library) return { ok: false, error: 'The caption template library needs the creator signed in to Pireel; the templates of this project still work.' };
  const id = typeof input.id === 'string' ? input.id.trim() : '';
  const style = deps.document().appearance.captionStyle;
  if (action === 'list') {
    const saved = await library.list();
    const current = captionTemplateView(style);
    return {
      ok: true,
      summary: `${saved.length} saved caption template${saved.length === 1 ? '' : 's'}`,
      data: { templates: saved.map((entry) => ({ id: entry.id, label: entry.label, layout: entry.template.layout ?? 'anchor', props: entry.props })), ...(current ? { current } : {}) },
    };
  }
  if (action === 'save') {
    const template = style?.template;
    if (!template) return { ok: false, error: 'no_caption_template', data: { fix: 'This project\'s captions use a preset: write a template with set_captions template first.' } };
    const label = typeof input.label === 'string' && input.label.trim() ? input.label.trim().slice(0, 40) : template.label;
    const saved = await library.save({ id: template.id, label, template: { ...template, label }, props: captionTemplateProps(template, style?.templateProps) });
    return { ok: true, summary: `Saved caption template ${saved.label}`, data: { saved: { id: saved.id, label: saved.label } } };
  }
  if (!id) return { ok: false, error: 'missing_field', data: { path: 'id', fix: 'Pass the id of a saved template from manage_caption_templates list.' } };
  if (action === 'delete') {
    await library.remove(id);
    return { ok: true, summary: `Removed caption template ${id} from the library`, data: { removed: id } };
  }
  const saved = (await library.list()).find((entry) => entry.id === id);
  if (!saved) return { ok: false, error: 'unknown_id', data: { path: 'id', value: id, fix: 'Read the saved ids with manage_caption_templates list.' } };
  const template = { ...saved.template, label: saved.label };
  const rows = savedPropsRows(template, saved.props);
  return deps.apply({ template, ...(rows.length ? { templateProps: rows } : {}) });
}
