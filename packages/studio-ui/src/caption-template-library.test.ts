import { describe, expect, it } from 'vitest';
import { runAgentTimelineTool } from '@pireel/studio-engine/agent-timeline';
import { emptyEditorDocumentV2, type EditorDocumentV2 } from '@pireel/studio-engine/editor-document';
import type { CaptionTemplateLibrary, SavedCaptionTemplate } from '@pireel/studio-engine/providers';
import { manageCaptionTemplates } from './caption-template-library';

const TEMPLATE = {
  id: 'pop-box',
  label: 'Pop box',
  css: '.cap { color: var(--ink); }',
  source: 'function (props, ctx) { return { html: \'<div class="cap">\' + ctx.text + \'</div>\' }; }',
  propsSchema: { type: 'object', properties: { ink: { type: 'string', format: 'color', default: '#ffffff' } } },
};

function memoryLibrary(): CaptionTemplateLibrary & { rows: SavedCaptionTemplate[] } {
  const rows: SavedCaptionTemplate[] = [];
  return {
    rows,
    list: async () => rows.map((row) => ({ ...row })),
    save: async (entry) => {
      const saved = { ...entry, updatedAt: rows.length + 1 };
      const index = rows.findIndex((row) => row.id === entry.id);
      if (index >= 0) rows[index] = saved;
      else rows.unshift(saved);
      return saved;
    },
    remove: async (id) => { const index = rows.findIndex((row) => row.id === id); if (index >= 0) rows.splice(index, 1); },
  };
}

function project(): EditorDocumentV2 {
  let document = emptyEditorDocumentV2({ width: 1080, height: 1920, fps: 30 });
  document = runAgentTimelineTool(document, 'register_media', { assets: [{ id: 'cam', kind: 'video', url: 'https://cdn.example/cam.mp4', durationSec: 5 }] }).document!;
  document.semantics.transcripts.cam = [{ start: 0, end: 2, text: '你好世界', words: [{ text: '你好', start: 0, end: 0.8 }, { text: '世界', start: 1, end: 1.8 }] }];
  return runAgentTimelineTool(document, 'add_clips', { clips: [{ id: 'cam-clip', assetId: 'cam', role: 'primary', startFrame: 0, durationFrames: 150 }] }).document!;
}

function deps(library: CaptionTemplateLibrary | undefined, start: EditorDocumentV2) {
  let current = start;
  return {
    current: () => current,
    tool: {
      library,
      document: () => current,
      apply: (input: Record<string, unknown>) => {
        const out = runAgentTimelineTool(current, 'set_captions', input);
        if (out.ok && out.document) current = out.document;
        return { ok: out.ok, ...(out.summary ? { summary: out.summary } : {}), ...(out.error ? { error: out.error } : {}), ...(out.data !== undefined ? { data: out.data } : {}) };
      },
    },
  };
}

describe('manage_caption_templates', () => {
  it('saves a project template with its tweaks and applies it to another project', async () => {
    const library = memoryLibrary();
    const first = deps(library, project());
    expect((await manageCaptionTemplates({ action: 'save' }, first.tool)).error).toBe('no_caption_template');
    first.tool.apply({ on: true, template: TEMPLATE });
    first.tool.apply({ templateProps: [{ key: 'ink', value: '#ff3366' }] });
    const saved = await manageCaptionTemplates({ action: 'save', label: '粉色弹框' }, first.tool);
    expect(saved).toMatchObject({ ok: true, data: { saved: { id: 'pop-box', label: '粉色弹框' } } });
    expect(library.rows[0]).toMatchObject({ props: { ink: '#ff3366' }, template: { label: '粉色弹框', source: TEMPLATE.source } });

    const other = deps(library, project());
    const listed = await manageCaptionTemplates({ action: 'list' }, other.tool);
    expect(listed.data).toEqual({ templates: [{ id: 'pop-box', label: '粉色弹框', layout: 'anchor', props: { ink: '#ff3366' } }] });
    const applied = await manageCaptionTemplates({ action: 'apply', id: 'pop-box' }, other.tool);
    expect(applied.ok, applied.error).toBe(true);
    expect(other.current().appearance.captionStyle).toMatchObject({ on: true, template: { id: 'pop-box', label: '粉色弹框' }, templateProps: { ink: '#ff3366' } });
    expect((await manageCaptionTemplates({ action: 'list' }, other.tool)).data).toMatchObject({ current: { id: 'pop-box', props: { ink: '#ff3366' } } });

    expect((await manageCaptionTemplates({ action: 'apply', id: 'nope' }, other.tool)).error).toBe('unknown_id');
    expect((await manageCaptionTemplates({ action: 'delete', id: 'pop-box' }, other.tool)).ok).toBe(true);
    expect(library.rows).toEqual([]);
    expect(other.current().appearance.captionStyle?.template?.id).toBe('pop-box');
  });

  it('says what is missing without the library or an id', async () => {
    const none = deps(undefined, project());
    expect((await manageCaptionTemplates({ action: 'list' }, none.tool)).error).toMatch(/signed in/);
    const some = deps(memoryLibrary(), project());
    expect((await manageCaptionTemplates({ action: 'apply' }, some.tool)).error).toBe('missing_field');
    expect((await manageCaptionTemplates({ action: 'rename' }, some.tool)).error).toBe('invalid_value');
  });
});
