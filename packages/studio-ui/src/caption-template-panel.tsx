'use client';

import { useEffect, useState } from 'react';
import { Button } from '@pireel/ui/button';
import { confirm } from '@pireel/ui/confirm';
import { SimpleSelect } from '@pireel/ui/simple-select';
import { toast } from '@pireel/ui/toast';
import { captionTemplateProps, type CaptionTemplate, type CaptionTemplateProps } from '@pireel/studio-engine/caption-template';
import { studioProviders, type SavedCaptionTemplate } from '@pireel/studio-engine/providers';
import { PropsForm, type PropsSchema } from './kit-props-panel';
import { t } from './i18n';

export function CaptionTemplateSection({ template, stored, onApply, onProps }: {
  template: CaptionTemplate | undefined;
  stored: CaptionTemplateProps | undefined;
  onApply: (template: CaptionTemplate, props: CaptionTemplateProps) => void;
  onProps: (props: CaptionTemplateProps) => void;
}) {
  const library = studioProviders().captionTemplates;
  const [saved, setSaved] = useState<SavedCaptionTemplate[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!library) return;
    let live = true;
    library.list().then((rows) => { if (live) setSaved(rows); }).catch(() => {});
    return () => { live = false; };
  }, [library]);
  if (!template && !saved.length) return null;
  const options = [
    ...(template && !saved.some((entry) => entry.id === template.id) ? [{ value: template.id, label: template.label }] : []),
    ...saved.map((entry) => ({ value: entry.id, label: entry.label })),
  ];
  const inLibrary = !!template && saved.some((entry) => entry.id === template.id);
  const props = captionTemplateProps(template, stored);
  const schema = (template?.propsSchema ?? {}) as PropsSchema;
  const pick = (id: string) => {
    const entry = saved.find((row) => row.id === id);
    if (entry) onApply({ ...entry.template, label: entry.label }, entry.props);
  };
  const save = async () => {
    if (!library || !template) return;
    setBusy(true);
    try {
      const entry = await library.save({ id: template.id, label: template.label, template, props });
      setSaved((rows) => [entry, ...rows.filter((row) => row.id !== entry.id)]);
      toast.success(t('captions.templateSaved'));
    } catch {
      toast.error(t('captions.templateSaveFailed'));
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    if (!library || !template) return;
    if (!(await confirm({ title: t('captions.templateDeleteTitle'), description: t('captions.templateDeleteBody'), confirmLabel: t('captions.templateDelete'), tone: 'danger' }))) return;
    setBusy(true);
    try {
      await library.remove(template.id);
      setSaved((rows) => rows.filter((row) => row.id !== template.id));
    } catch {
      toast.error(t('captions.templateDeleteFailed'));
    } finally {
      setBusy(false);
    }
  };
  return <section data-caption-template className="space-y-3">
    <h3 className="text-ink-3 mb-2 text-[11px] font-medium">{t('captions.templateGroup')}</h3>
    <SimpleSelect value={template?.id ?? null} options={options} placeholder={t('captions.templatePick')} ariaLabel={t('captions.templateGroup')} onValueChange={pick} disabled={busy} className="w-full" />
    {template && schema.properties && Object.keys(schema.properties).length > 0 && <PropsForm schema={schema} values={props} onChange={(next) => onProps(next as CaptionTemplateProps)} resetMode="default" />}
    {template && library && <div className="flex gap-2">
      <Button size="sm" variant="outline" disabled={busy} onClick={() => void save()}>{t(inLibrary ? 'captions.templateUpdate' : 'captions.templateSave')}</Button>
      {inLibrary && <Button size="sm" variant="ghost" disabled={busy} onClick={() => void remove()}>{t('captions.templateDelete')}</Button>}
    </div>}
  </section>;
}
