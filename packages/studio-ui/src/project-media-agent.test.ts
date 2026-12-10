import { afterEach, describe, expect, it, vi } from 'vitest';
import { setStudioProviders, unavailableProviders, type ProjectFolderFile, type ProjectFolderProvider, type ProjectFolderView } from '@pireel/studio-engine/providers';
import { organizeProjectFiles } from './project-media-agent';

const file = (path: string, over: Partial<ProjectFolderFile> = {}): ProjectFolderFile => ({
  path, name: path.split('/').pop()!, folder: path.split('/').slice(0, -1).join('/'), kind: 'video', source: 'link', assetId: 'a1', sig: 's1', inIndex: true, offline: false, size: 1, modifiedAt: 1, ...over,
});

afterEach(() => setStudioProviders(unavailableProviders()));

function folder(files: ProjectFolderFile[]) {
  let view: ProjectFolderView = { folders: [{ path: 'media', count: files.length }], files };
  const provider = {
    view: vi.fn(async () => view),
    rename: vi.fn(async (_id: string, path: string, name: string) => {
      const next = `${path.split('/').slice(0, -1).join('/')}/${name}.mov`;
      view = { ...view, files: view.files.map((item) => (item.path === path ? { ...item, path: next, name: `${name}.mov` } : item)) };
      return { assetId: 'a1', path: next, label: `${name}.mov` };
    }),
    move: vi.fn(async (_id: string, paths: string[], into: string) => {
      view = { ...view, files: view.files.map((item) => (paths.includes(item.path) ? { ...item, path: `${into}/${item.name}`, folder: into } : item)) };
      return view;
    }),
  };
  setStudioProviders({ ...unavailableProviders(), projectFolder: provider as unknown as ProjectFolderProvider });
  return provider;
}

describe('organize_media in a project folder', () => {
  it('renames the file for a label and moves it into the folder of media/ its collection names', async () => {
    const provider = folder([file('media/take.mov')]);
    const relabel = vi.fn();
    const index = [{ assetId: 'a1', contentSig: 's1', sig: 's1', label: 'take.mov', createdAt: 1 }];
    const done = await organizeProjectFiles('p1', [{ assetId: 'doc1', label: 'Interview', collection: 'Talks' }], index, (id) => (id === 'doc1' ? 's1' : undefined), relabel);
    expect(provider.rename).toHaveBeenCalledWith('p1', 'media/take.mov', 'Interview');
    expect(provider.move).toHaveBeenCalledWith('p1', ['media/Interview.mov'], 'media/Talks');
    expect(relabel).toHaveBeenCalledWith(expect.objectContaining({ assetId: 'a1', label: 'Interview.mov' }));
    expect(done).toEqual({ files: [{ assetId: 'doc1', path: 'media/Talks/Interview.mov' }], failed: [] });
  });

  it('leaves a file alone when nothing about it changes, and a render where it is', async () => {
    const provider = folder([file('media/take.mov'), file('renders/cut.mp4', { assetId: 'r1', sig: 'r1', source: 'render' })]);
    await organizeProjectFiles('p1', [{ assetId: 'a1', label: 'take' }, { assetId: 'r1', collection: 'Out' }], [], (id) => id, vi.fn());
    expect(provider.rename).not.toHaveBeenCalled();
    expect(provider.move).not.toHaveBeenCalled();
  });

  it('does nothing outside the desktop app', async () => {
    expect(await organizeProjectFiles('p1', [{ assetId: 'a1', label: 'x' }], [], () => undefined, vi.fn())).toBeNull();
  });
});
