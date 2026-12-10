'use client';

import type { ReactNode } from 'react';
import { ArrowLeft, FolderOpen } from 'lucide-react';
import { t } from './i18n';

export interface ProjectBar {
  title: string;
  detail?: string;
  onBack?: () => void;
  onOpenFolder?: () => void;
}

const ICON_BUTTON = 'text-ink-3 hover:bg-panel-2/20 hover:text-ink inline-flex size-8 shrink-0 items-center justify-center rounded-md';

export function ProjectTopBar({ project, backHref, start, center, end }: {
  project?: ProjectBar | null;
  backHref?: string;
  start?: ReactNode;
  center?: ReactNode;
  end?: ReactNode;
}) {
  const back = t('workbench.backToProjects');
  const layout = center ? 'grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center' : 'flex items-center justify-between';
  return <header data-studio-header data-block-selection-keep data-cap-keep className={`bg-canvas h-11 shrink-0 gap-3 rounded-sm px-3 ${layout}`}>
    <div className="flex min-w-0 items-center gap-3">
      {project?.onBack
        ? <button type="button" onClick={project.onBack} aria-label={back} title={back} className={ICON_BUTTON}><ArrowLeft size={16} /></button>
        : backHref ? <a href={backHref} aria-label={back} title={back} className={ICON_BUTTON}><ArrowLeft size={16} /></a> : null}
      {project && <div data-project-title className="flex min-w-0 max-w-[320px] flex-col">
        <h1 className="text-ink truncate text-[13px] font-medium leading-tight">{project.title}</h1>
        {project.detail && <p className="text-ink-3 truncate text-[11px] leading-tight">{project.detail}</p>}
      </div>}
      {start}
    </div>
    {center ? <div data-studio-header-center className="flex items-center justify-center">{center}</div> : null}
    <div className={`flex min-w-0 items-center gap-3 ${center ? 'justify-end' : ''}`}>
      {project?.onOpenFolder && <button type="button" onClick={project.onOpenFolder} className="text-ink-3 hover:bg-panel-2/20 hover:text-ink inline-flex h-8 shrink-0 items-center gap-1.5 rounded-md px-2 text-[12px]">
        <FolderOpen size={14} />{t('workbench.openFolder')}
      </button>}
      {end}
    </div>
  </header>;
}
