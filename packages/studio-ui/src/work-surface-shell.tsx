'use client';

import { Suspense, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentType, type MutableRefObject } from 'react';
import { Film } from 'lucide-react';
import {
  TIMELINE_SURFACE,
  isWorkSurface,
  onWorkSurfaceAttention,
  onWorkSurfaceRequest,
  onWorkSurfaceShow,
  rememberWorkSurface,
  rememberedWorkSurface,
  workSurfaceAttention,
  workSurfaceFile,
  workSurfaceKindFor,
  workSurfaces,
  type WorkSurfaceKind,
  type WorkSurfaceOpenRequest,
} from './work-surfaces';
import { t } from './i18n';
import { WorkSurfaceTimelineContext, type WorkSurfaceTimeline } from './work-surface-timeline';

export interface WorkSurfaceShell {
  projectId: string;
  kinds: readonly WorkSurfaceKind[];
  active: string;
  away: boolean;
  awayRef: MutableRefObject<boolean>;
  activate(id: string): void;
  requests: Readonly<Record<string, WorkSurfaceOpenRequest>>;
}

interface ShellState { projectId: string; active: string; requests: Record<string, WorkSurfaceOpenRequest> }

let nonce = 0;

const startState = (projectId: string): ShellState => ({ projectId, active: rememberedWorkSurface(projectId), requests: {} });

export function useWorkSurfaceShell(projectId: string): WorkSurfaceShell {
  const kinds = workSurfaces();
  const [stored, setState] = useState(() => startState(projectId));
  const state = stored.projectId === projectId ? stored : startState(projectId);
  if (state !== stored) setState(state);
  const active = isWorkSurface(state.active) ? state.active : TIMELINE_SURFACE;
  useEffect(() => rememberWorkSurface(projectId, active), [projectId, active]);
  useEffect(() => onWorkSurfaceRequest((request) => {
    if (request.projectId !== projectId || !request.activate) return;
    const kind = workSurfaceKindFor(workSurfaceFile(request.path, request.kind));
    if (!kind) return;
    const asked = { path: request.path, nonce: ++nonce };
    setState((current) => current.projectId !== projectId ? current : { ...current, active: kind.id, requests: { ...current.requests, [kind.id]: asked } });
  }), [projectId]);
  const activate = useCallback((id: string) => {
    if (!isWorkSurface(id)) return;
    setState((current) => current.projectId !== projectId || current.active === id ? current : { ...current, active: id });
  }, [projectId]);
  useEffect(() => onWorkSurfaceShow((asked, id) => {
    if (asked === projectId) activate(id);
  }), [projectId, activate]);
  const away = active !== TIMELINE_SURFACE;
  const awayRef = useRef(away);
  awayRef.current = away;
  return useMemo(() => ({ projectId, kinds, active, away, awayRef, activate, requests: state.requests }), [projectId, kinds, active, away, activate, state.requests]);
}

export function useWorkSurfaceAttention(projectId: string, kindId: string): boolean {
  return useSyncExternalStore(onWorkSurfaceAttention, () => workSurfaceAttention(projectId, kindId), () => false);
}

function WorkspaceTab({ projectId, id, label, beta = false, Icon, selected, onSelect, dropOpens = false }: {
  projectId: string;
  id: string;
  label: string;
  beta?: boolean;
  Icon: ComponentType<{ size?: number; className?: string }>;
  selected: boolean;
  onSelect(id: string): void;
  dropOpens?: boolean;
}) {
  const attention = useWorkSurfaceAttention(projectId, id);
  return (
    <button
      type="button"
      role="tab"
      aria-selected={selected}
      data-workspace={id}
      onClick={() => onSelect(id)}
      onDragOver={dropOpens ? () => { if (!selected) onSelect(id); } : undefined}
      className={`relative inline-flex h-6 shrink-0 items-center gap-1.5 rounded-sm px-2.5 text-[12.5px] transition ${selected ? 'bg-panel dark:bg-panel-2 text-ink font-medium shadow-xs' : 'text-ink-3 hover:text-ink'}`}
    >
      <Icon size={13} className="shrink-0" />
      {label}
      {beta ? <span data-workspace-beta className="border-line text-ink-3 rounded-[3px] border px-1 text-[9.5px] font-medium leading-[13px]">{t('workbench.workspaceBeta')}</span> : null}
      {attention ? <span data-workspace-attention className="bg-accent absolute right-1 top-1 size-1.5 rounded-full" /> : null}
    </button>
  );
}

export function WorkSurfaceTabs({ shell, dragging = false }: { shell: WorkSurfaceShell; dragging?: boolean }) {
  if (!shell.kinds.length) return null;
  const tab = (kind: WorkSurfaceKind) => (
    <WorkspaceTab key={kind.id} projectId={shell.projectId} id={kind.id} label={kind.label()} beta={kind.beta} Icon={kind.Icon} selected={shell.active === kind.id} onSelect={shell.activate} />
  );
  return (
    <div role="tablist" data-workspaces className="border-line bg-bg flex h-7 shrink-0 items-center gap-0.5 rounded-md border p-0.5">
      {shell.kinds.filter((kind) => kind.before).map(tab)}
      <WorkspaceTab projectId={shell.projectId} id={TIMELINE_SURFACE} label={t('workbench.workspaceTimeline')} Icon={Film} selected={shell.active === TIMELINE_SURFACE} onSelect={shell.activate} dropOpens={dragging} />
      {shell.kinds.filter((kind) => !kind.before).map(tab)}
    </div>
  );
}

export function WorkSurfaceViews({ shell, timeline = null }: { shell: WorkSurfaceShell; timeline?: WorkSurfaceTimeline | null }) {
  return (
    <WorkSurfaceTimelineContext.Provider value={timeline}>
      {shell.kinds.map((kind) => {
        const active = shell.active === kind.id;
        const View = kind.View;
        return (
          <div key={kind.id} data-work-surface-view={kind.id} hidden={!active} className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
            <Suspense fallback={null}>
              <View projectId={shell.projectId} active={active} request={shell.requests[kind.id] ?? null} />
            </Suspense>
          </div>
        );
      })}
    </WorkSurfaceTimelineContext.Provider>
  );
}
