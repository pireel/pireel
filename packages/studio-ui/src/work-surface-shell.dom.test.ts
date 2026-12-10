// @vitest-environment jsdom
import { act, createElement, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setStudioLocale } from './i18n';
import { provideWorkSurfaces, requestWorkSurface, setWorkSurfaceAttention, showWorkSurface, type WorkspaceViewProps } from './work-surfaces';
import { WorkSurfaceTabs, WorkSurfaceViews, useWorkSurfaceShell } from './work-surface-shell';

let host: HTMLDivElement;
let root: Root;
const seen: { active: boolean; request: WorkspaceViewProps['request'] }[] = [];

function Notes({ active, request }: WorkspaceViewProps) {
  const [text, setText] = useState('');
  seen.push({ active, request });
  return createElement('textarea', { 'data-notes': '', 'data-active': String(active), 'data-request': request ? `${request.path}#${request.nonce}` : '', value: text, onChange: (event: { target: { value: string } }) => setText(event.target.value) });
}

function Page({ projectId = 'p1' }: { projectId?: string }) {
  const shell = useWorkSurfaceShell(projectId);
  return createElement('div', null,
    createElement(WorkSurfaceTabs, { shell }),
    createElement('div', { 'data-timeline-area': '', hidden: shell.away }),
    createElement(WorkSurfaceViews, { shell }));
}

const register = () => provideWorkSurfaces([{ id: 'documents', label: () => 'Scripts', opens: (file) => file.kind === 'doc', Icon: () => null, View: Notes }]);
const render = (projectId = 'p1') => act(async () => root.render(createElement(Page, { projectId })));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setStudioLocale('en');
  seen.length = 0;
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  localStorage.clear();
  setWorkSurfaceAttention('p1', 'documents', false);
  provideWorkSurfaces([]);
  vi.unstubAllGlobals();
});

const tabs = () => [...host.querySelectorAll('[role=tab]')].map((node) => [node.getAttribute('data-workspace'), node.textContent, node.getAttribute('aria-selected')]);
const tab = (id: string) => host.querySelector<HTMLElement>(`[data-workspace="${id}"]`);
const view = () => host.querySelector<HTMLElement>('[data-work-surface-view="documents"]');
const timeline = () => host.querySelector<HTMLElement>('[data-timeline-area]')!;
const notes = () => host.querySelector<HTMLTextAreaElement>('[data-notes]')!;
const ask = (path: string, activate = true, projectId = 'p1') => act(async () => requestWorkSurface({ projectId, path, activate }));
const click = (node: HTMLElement | null) => act(async () => node!.click());

describe('the workspace tabs', () => {
  it('show nothing and leave the timeline alone when no other workspace exists', async () => {
    await render();
    expect(host.querySelector('[role=tablist]')).toBeNull();
    expect(host.querySelector('[data-work-surface-view]')).toBeNull();
    expect(timeline().hidden).toBe(false);
  });

  it('list the workspaces placed before the timeline, then the timeline, then the rest, with the timeline chosen', async () => {
    provideWorkSurfaces([
      { id: 'board', label: () => 'Board', opens: () => false, Icon: () => null, View: () => null },
      { id: 'documents', label: () => 'Write', before: true, opens: (file) => file.kind === 'doc', Icon: () => null, View: Notes },
    ]);
    await render();
    expect(host.querySelector('[role=tablist]')).toBeTruthy();
    expect(tabs()).toEqual([['documents', 'Write', 'false'], ['timeline', 'Edit', 'true'], ['board', 'Board', 'false']]);
    expect(view()!.hidden).toBe(true);
    expect(notes().getAttribute('data-active')).toBe('false');
  });

  it('mark a workspace still in beta on its tab, and only that one', async () => {
    provideWorkSurfaces([{ id: 'documents', label: () => 'Write', beta: true, opens: (file) => file.kind === 'doc', Icon: () => null, View: Notes }]);
    await render();
    expect(host.querySelector('[data-workspace=documents] [data-workspace-beta]')?.textContent).toBe('Beta');
    expect(host.querySelector('[data-workspace=timeline] [data-workspace-beta]')).toBeNull();
  });

  it('list the timeline first when no workspace asks to come before it', async () => {
    register();
    await render();
    expect(tabs()).toEqual([['timeline', 'Edit', 'true'], ['documents', 'Scripts', 'false']]);
  });

  it('switch workspaces, keeping every view mounted with what was typed', async () => {
    register();
    await render();
    await click(tab('documents'));
    expect(tabs().map(([id, , selected]) => [id, selected])).toEqual([['timeline', 'false'], ['documents', 'true']]);
    expect(timeline().hidden).toBe(true);
    expect(view()!.hidden).toBe(false);
    expect(notes().getAttribute('data-active')).toBe('true');
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(notes(), 'draft');
      notes().dispatchEvent(new Event('input', { bubbles: true }));
    });
    await click(tab('timeline'));
    expect(timeline().hidden).toBe(false);
    expect(view()!.hidden).toBe(true);
    await click(tab('documents'));
    expect(notes().value).toBe('draft');
  });

  it('open the workspace a request for this project names, handing it the path anew each time', async () => {
    register();
    await render();
    await ask('docs/Script.md', true, 'other');
    await ask('media/a.mov');
    await ask('docs/Script.md', false);
    expect(tab('timeline')!.getAttribute('aria-selected')).toBe('true');
    expect(notes().getAttribute('data-request')).toBe('');
    await ask('docs/Script.md');
    expect(tab('documents')!.getAttribute('aria-selected')).toBe('true');
    const first = notes().getAttribute('data-request')!;
    expect(first).toMatch(/^docs\/Script\.md#\d+$/);
    await click(tab('timeline'));
    await ask('docs/Script.md');
    expect(tab('documents')!.getAttribute('aria-selected')).toBe('true');
    const second = notes().getAttribute('data-request')!;
    expect(second).toMatch(/^docs\/Script\.md#\d+$/);
    expect(second).not.toBe(first);
  });

  it('show a workspace another part of the app names for this project, even one no file opens in', async () => {
    register();
    await render();
    await act(async () => showWorkSurface('other', 'documents'));
    await act(async () => showWorkSurface('p1', 'missing'));
    expect(tab('timeline')!.getAttribute('aria-selected')).toBe('true');
    await act(async () => showWorkSurface('p1', 'documents'));
    expect(tab('documents')!.getAttribute('aria-selected')).toBe('true');
    expect(notes().getAttribute('data-request')).toBe('');
  });

  it('come back on the workspace the project was left on', async () => {
    register();
    await render();
    await click(tab('documents'));
    await act(async () => root.unmount());
    root = createRoot(host);
    await render();
    expect(tab('documents')!.getAttribute('aria-selected')).toBe('true');
    await render('p2');
    expect(tab('timeline')!.getAttribute('aria-selected')).toBe('true');
  });

  it('put a dot on a workspace that asks for attention', async () => {
    register();
    await render();
    expect(host.querySelector('[data-workspace-attention]')).toBeNull();
    await act(async () => setWorkSurfaceAttention('p1', 'documents', true));
    expect(host.querySelector('[data-workspace="documents"] [data-workspace-attention]')).toBeTruthy();
    await act(async () => setWorkSurfaceAttention('p1', 'documents', false));
    expect(host.querySelector('[data-workspace-attention]')).toBeNull();
  });
});
