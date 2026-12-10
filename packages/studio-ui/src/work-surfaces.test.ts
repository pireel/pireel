// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  TIMELINE_SURFACE,
  isWorkSurfaceWrite,
  onWorkSurfaceAttention,
  onWorkSurfaceRequest,
  provideWorkSurfaces,
  rememberWorkSurface,
  rememberedWorkSurface,
  requestWorkSurface,
  setWorkSurfaceAttention,
  trackWorkSurfaceWrite,
  workSurfaceAttention,
  workSurfaceFile,
  workSurfaceTitle,
  type WorkSurfaceKind,
} from './work-surfaces';

const kind = (id: string): WorkSurfaceKind => ({ id, label: () => id, opens: () => false, Icon: () => null, View: () => null });

afterEach(() => {
  localStorage.clear();
  provideWorkSurfaces([]);
});

describe('which workspace a project shows', () => {
  it('is the timeline until another one is chosen, and is kept per project', () => {
    provideWorkSurfaces([kind('documents')]);
    expect(rememberedWorkSurface('p1')).toBe(TIMELINE_SURFACE);
    rememberWorkSurface('p1', 'documents');
    expect(localStorage.getItem('pireel-workspace:p1')).toBe('documents');
    expect(rememberedWorkSurface('p1')).toBe('documents');
    expect(rememberedWorkSurface('p2')).toBe(TIMELINE_SURFACE);
    rememberWorkSurface('p1', TIMELINE_SURFACE);
    expect(localStorage.getItem('pireel-workspace:p1')).toBeNull();
  });

  it('falls back to the timeline for a workspace this app does not have', () => {
    provideWorkSurfaces([kind('documents')]);
    rememberWorkSurface('p1', 'board');
    expect(rememberedWorkSurface('p1')).toBe(TIMELINE_SURFACE);
    provideWorkSurfaces([]);
    rememberWorkSurface('p2', 'documents');
    expect(rememberedWorkSurface('p2')).toBe(TIMELINE_SURFACE);
  });

  it('forgets the tabs an earlier version kept', () => {
    localStorage.setItem('pireel-work-surfaces:p1', JSON.stringify({ open: [{ kind: 'document', path: 'docs/a.md' }], active: 'docs/a.md' }));
    expect(rememberedWorkSurface('p1')).toBe(TIMELINE_SURFACE);
    expect(localStorage.getItem('pireel-work-surfaces:p1')).toBeNull();
  });
});

describe('a workspace asking for attention', () => {
  it('is kept per project and workspace, and tells listeners only when it changes', () => {
    let heard = 0;
    const stop = onWorkSurfaceAttention(() => { heard += 1; });
    setWorkSurfaceAttention('p1', 'documents', true);
    setWorkSurfaceAttention('p1', 'documents', true);
    expect(workSurfaceAttention('p1', 'documents')).toBe(true);
    expect(workSurfaceAttention('p2', 'documents')).toBe(false);
    expect(workSurfaceAttention('p1', 'board')).toBe(false);
    setWorkSurfaceAttention('p1', 'documents', false);
    stop();
    setWorkSurfaceAttention('p1', 'documents', true);
    expect(heard).toBe(2);
    setWorkSurfaceAttention('p1', 'documents', false);
  });
});

describe('the work surface helpers', () => {
  it('names a surface by its file without the extension, and knows a document by its name', () => {
    expect(workSurfaceTitle('docs/Talk script.md')).toBe('Talk script');
    expect(workSurfaceTitle('docs/.md')).toBe('.md');
    expect(workSurfaceFile('docs/notes.txt')).toEqual({ path: 'docs/notes.txt', name: 'notes.txt', kind: 'doc' });
    expect(workSurfaceFile('docs/Shoot.table')).toEqual({ path: 'docs/Shoot.table', name: 'Shoot.table', kind: 'doc' });
    expect(workSurfaceFile('media/a.mov').kind).toBe('file');
    expect(workSurfaceFile('media/a.mov', 'video').kind).toBe('video');
  });

  it('passes requests to whoever listens, until they stop', () => {
    const heard: string[] = [];
    const stop = onWorkSurfaceRequest((request) => heard.push(request.path));
    requestWorkSurface({ projectId: 'p1', path: 'docs/a.md', activate: true });
    stop();
    requestWorkSurface({ projectId: 'p1', path: 'docs/b.md', activate: true });
    expect(heard).toEqual(['docs/a.md']);
  });

  it('tells a version the document view wrote from one written elsewhere, waiting for a write still on its way', async () => {
    let finish: (version: string | null) => void = () => {};
    trackWorkSurfaceWrite('p1', 'docs/a.md', new Promise((resolve) => { finish = resolve; }));
    const asked = isWorkSurfaceWrite('p1', 'docs/a.md', 'v2');
    finish('v2');
    expect(await asked).toBe(true);
    expect(await isWorkSurfaceWrite('p1', 'docs/a.md', 'v3')).toBe(false);
    expect(await isWorkSurfaceWrite('p1', 'docs/other.md', 'v2')).toBe(false);
    trackWorkSurfaceWrite('p1', 'docs/a.md', Promise.resolve(null));
    expect(await isWorkSurfaceWrite('p1', 'docs/a.md', 'v2')).toBe(true);
  });
});
