'use client';

import { Blocks } from 'lucide-react';
import { ElementTile, type LibraryItem } from '@pireel/studio-ui/asset-card';
import { studioLocale, t } from '@pireel/studio-ui/i18n';
import { useStudioShell } from '@pireel/studio-ui/shell-context';
import { ELEMENT_TEMPLATES } from '@pireel/studio-ui/gen-templates/element';
import { artDirectedTemplateElement } from '@pireel/studio-ui/gen-templates/element-presets';
import { localizedTemplatePrompt, type GenTemplate } from '@pireel/studio-ui/gen-templates/types';

function templateItem(template: GenTemplate, thumbSrc?: string | null): LibraryItem | null {
  const prompt = localizedTemplatePrompt(template, studioLocale());
  const label = template.title ? t(template.title) : prompt;
  const element = artDirectedTemplateElement(template, label);
  if (!element) return null;
  return {
    id: `template:${template.id}`,
    kind: 'element',
    origin: 'preset',
    category: template.category,
    ...(thumbSrc ? { thumbSrc } : {}),
    label,
    element,
    prompt,
    createdAt: 0,
    deletable: false,
  };
}

function TemplateVisual({ item }: { item: LibraryItem | null }) {
  return item ? (
    <ElementTile item={item} />
  ) : (
    <div className="bg-panel-2 relative aspect-video w-full">
      <Blocks size={24} className="text-ink-4 absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2" />
    </div>
  );
}

export function ElementTemplatePreview({ id }: { id: string }) {
  const shell = useStudioShell();
  const template = ELEMENT_TEMPLATES.find((candidate) => candidate.id === id);
  const thumbSrc = template ? shell.curatedAssets?.componentThumbnail?.('template', template.id) : null;
  return <TemplateVisual item={template ? templateItem(template, thumbSrc) : null} />;
}
