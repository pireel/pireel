// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setStudioProviders, unavailableProviders, type ProjectFolderFile, type ProjectFolderProvider, type ProjectFolderView } from '@pireel/studio-engine/providers';
import type { LocalAssetIndexEntry } from '@pireel/studio-engine/project-types';
import { setStudioLocale } from '@pireel/studio-ui/i18n';

vi.mock('./local-media', () => ({
  resolveAssetPreview: async (entry: { contentSig: string; label: string }) => ({ file: new File([entry.contentSig], entry.label, { type: 'video/mp4' }), url: null }),
}));
vi.mock('./video-poster', () => ({ extractVideoPoster: async () => null }));
vi.mock('./media', () => ({ audioCoverUrl: async () => null }));
const pictures = vi.hoisted(() => {
  const idle = { done: 0, total: 0 };
  let now = idle;
  const watchers = new Set<() => void>();
  return {
    progress: {
      get: () => now,
      set: (next: { done: number; total: number }) => { now = next.total > next.done ? next : idle; for (const watcher of watchers) watcher(); },
      subscribe: (watcher: () => void) => (watchers.add(watcher), () => void watchers.delete(watcher)),
    },
  };
});
vi.mock('./frame-search', () => ({
  libraryPictureKey: (sig: string) => `lib:${sig}`,
  indexProgress: pictures.progress,
  pictureMoments: vi.fn(async (_query: string, sources: { id: string }[]) => (sources.some((source) => source.id === 'media/B-roll/beach.mov') ? [{ id: 'media/B-roll/beach.mov', at: 4, from: 3, to: 7, score: 0.2 }] : [])),
}));
const imports = vi.hoisted(() => ({ run: vi.fn(async () => ({ imported: [], rejected: [] })) }));
vi.mock('./local-import-session', () => ({ runLocalImportSession: imports.run, localAssetIndexEntry: vi.fn(), localAssetKindOf: (file: File) => (/^(video|image|audio)\//.exec(file.type)?.[1] ?? null) }));
const toasts = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), info: vi.fn() }));
vi.mock('@pireel/ui/toast', () => ({ toast: toasts }));
const confirmed = vi.fn(async (_options: { title: string; description?: string }) => true);
vi.mock('@pireel/ui/confirm', () => ({ confirm: (options: { title: string; description?: string }) => confirmed(options) }));

const { ProjectMediaPanel, useProjectFolder, usedSigsOf } = await import('./project-media-panel');

const fileOf = (path: string, over: Partial<ProjectFolderFile> = {}): ProjectFolderFile => {
  const name = path.split('/').pop()!;
  return { path, name, folder: path.split('/').slice(0, -1).join('/'), kind: 'video', source: 'link', assetId: `id-${name}`, sig: `sig-${name.split('.')[0]}`, inIndex: true, offline: false, size: 10, modifiedAt: 1, ...over };
};
const entry = (file: ProjectFolderFile): LocalAssetIndexEntry => ({ assetId: file.assetId!, contentSig: file.sig!, sig: file.sig!, label: file.name, kind: 'video', createdAt: 1 });

const start: ProjectFolderView = {
  folders: [
    { path: 'media', count: 5 },
    { path: 'media/B-roll', count: 1 },
    { path: 'generated', count: 1 },
    { path: 'renders', count: 1 },
  ],
  files: [
    fileOf('media/interview.mov'),
    fileOf('media/gone.mov', { offline: true }),
    fileOf('media/B-roll/beach.mov', { source: 'file' }),
    fileOf('generated/voice.wav', { kind: 'audio', source: 'generated' }),
    fileOf('renders/cut.mp4', { source: 'render' }),
    fileOf('media/brief.pdf', { kind: 'file', source: 'link', assetId: null, sig: null, inIndex: false }),
    fileOf('media/notes.txt', { kind: 'file', source: 'file', assetId: null, sig: null, inIndex: false }),
  ],
};

let host: HTMLDivElement;
let root: Root;
let view: ProjectFolderView;
let poke: () => void;
let provider: { [K in keyof ProjectFolderProvider]: ReturnType<typeof vi.fn> };

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  URL.createObjectURL = vi.fn(() => `blob:${Math.random()}`);
  URL.revokeObjectURL = vi.fn();
  localStorage.clear();
  setStudioLocale('en');
  view = structuredClone(start);
  poke = () => {};
  provider = {
    view: vi.fn(async () => structuredClone(view)),
    watch: vi.fn((_id: string, onChange: () => void) => ((poke = onChange), () => {})),
    createFolder: vi.fn(async () => undefined),
    renameFolder: vi.fn(async () => undefined),
    removeFolder: vi.fn(async () => []),
    place: vi.fn(async () => undefined),
    rename: vi.fn(async (_id: string, path: string, name: string) => ({ assetId: view.files.find((file) => file.path === path)!.assetId, path: `media/${name}.mov`, label: `${name}.mov` })),
    move: vi.fn(async () => view),
    remove: vi.fn(async (_id: string, paths: string[]) => {
      const removed = view.files.filter((file) => paths.includes(file.path)).map((file) => file.assetId!);
      view = { ...view, files: view.files.filter((file) => !paths.includes(file.path)) };
      return { view, removed };
    }),
    trash: vi.fn(async (_id: string, paths: string[]) => {
      const removed = view.files.filter((file) => paths.includes(file.path)).map((file) => file.assetId!);
      view = { ...view, files: view.files.filter((file) => !paths.includes(file.path)) };
      return { view, removed };
    }),
    relink: vi.fn(async () => 'relinked'),
    search: vi.fn(async (_id: string, query: string) => (query === 'shipped' ? [{ path: 'media/interview.mov', at: 62, to: 66, text: 'we shipped it' }] : [])),
    reveal: vi.fn(async () => true),
    open: vi.fn(async () => true),
    add: vi.fn(async () => ({ view, added: [] })),
  };
  setStudioProviders({ ...unavailableProviders(), frameSearch: true, projectFolder: provider as unknown as ProjectFolderProvider });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.body.innerHTML = '';
  setStudioProviders(unavailableProviders());
  vi.unstubAllGlobals();
  confirmed.mockClear();
  inserted.mockClear();
  dragged.mockClear();
  pictures.progress.set({ done: 0, total: 0 });
});

const comp = { width: 1920, height: 1080, theme: 'general', video: null, blocks: [], shots: [{ src: 'blob:x', srcSig: 'sig-interview' }] } as never;
const wait = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

const inserted = vi.fn();
const dragged = vi.fn();

function Harness({ onChange, index, ready = true }: { onChange: (entries: LocalAssetIndexEntry[]) => void; index: LocalAssetIndexEntry[]; ready?: boolean }) {
  const folder = useProjectFolder('p1');
  return createElement(ProjectMediaPanel, {
    comp,
    projectId: 'p1',
    folder,
    localAssetIndex: index,
    localAssetIndexSyncReady: ready,
    onLocalAssetIndexChange: onChange,
    onInsert: () => {},
    onInsertClip: inserted,
    onDragAsset: dragged,
    elsewhere: [{ id: 'cloud', label: 'Other projects', render: () => createElement('div', { 'data-testid': 'cloud' }, 'from other projects') }],
  });
}

let remount: (ready: boolean) => Promise<void> = async () => {};

async function mount(ready = true) {
  const changed = vi.fn();
  const index = start.files.filter((file) => file.assetId).map((file) => ({ ...entry(file), ...(file.name === 'interview.mov' ? { w: 1920, h: 1080, durationSec: 75 } : {}) }));
  remount = (next) => act(async () => root.render(createElement(Harness, { onChange: changed, index, ready: next })));
  await remount(ready);
  await wait();
  return changed;
}

const names = () => [...host.querySelectorAll('[data-media-file]')].map((node) => node.getAttribute('data-media-file'));
const folderTiles = () => [...host.querySelectorAll('[data-media-folder]')].map((node) => [node.getAttribute('data-media-folder'), node.textContent]);
const crumbs = () => [...host.querySelectorAll('[data-media-crumb]')].map((node) => node.textContent);
const count = () => host.querySelector('[data-media-count]')?.textContent ?? null;
const drag = (type: string, target: Element, files: File[] = []) => act(async () => {
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'dataTransfer', { value: { effectAllowed: 'none', types: files.length ? ['Files'] : [], files } });
  target.dispatchEvent(event);
});
const click = (element: Element | null | undefined) => act(async () => { (element as HTMLElement).click(); });
const press = (element: Element) => act(async () => { element.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' })); });
const menuItem = (text: string) => [...document.querySelectorAll('[role=menuitem]')].find((item) => item.textContent?.trim() === text) as HTMLElement | undefined;
const fromMore = async (text: string) => {
  await press(host.querySelector('[data-media-toolbar] [aria-label="More"]')!);
  await click(menuItem(text));
};
const optionsOf = async (path: string) => press(host.querySelector(`[data-media-file="${path}"] [aria-label="File options"]`)!);
const type = async (input: HTMLInputElement, value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
});

describe('the media panel of a project folder', () => {
  it('is one library: folders and files side by side in one grid, with where you are and how much is there above it', async () => {
    await mount();
    expect(crumbs()).toEqual(['Files']);
    expect(count()).toBe('7 items');
    expect(folderTiles()).toEqual([['media/B-roll', '1B-roll'], ['generated', '1Generated'], ['renders', '1Exports']]);
    expect(names()).toEqual(['media/gone.mov', 'media/interview.mov', 'media/brief.pdf', 'media/notes.txt']);
    expect(host.querySelector('[data-media-empty]')).toBeNull();
  });

  it('opens a folder in place, shows the way back, and treats what the app made and exported as folders too', async () => {
    await mount();
    await click(host.querySelector('[data-media-folder="media/B-roll"]'));
    expect(names()).toEqual(['media/B-roll/beach.mov']);
    expect(crumbs()).toEqual(['Files', 'B-roll']);
    expect(count()).toBe('1 item');
    expect(host.querySelector('[data-media-drop]')!.getAttribute('data-media-drop')).toBe('media/B-roll');
    await click(host.querySelector('[data-media-home]'));
    expect(crumbs()).toEqual(['Files']);
    await click(host.querySelector('[data-media-folder="generated"]'));
    expect(names()).toEqual(['generated/voice.wav']);
    expect(crumbs()).toEqual(['Files', 'Generated']);
    expect(host.querySelector('[data-media-drop]')!.getAttribute('data-media-drop')).toBe('media');
  });

  it('moves a file into a folder dropped on it, and offers what can be done with a folder on the folder itself', async () => {
    await mount();
    const card = host.querySelector('[data-media-file="media/interview.mov"] button')!;
    const tile = host.querySelector('[data-media-folder-tile="media/B-roll"]')!;
    await drag('dragstart', card);
    await drag('dragover', tile);
    expect(tile.className).toContain('ring-accent');
    await drag('drop', tile);
    expect(provider.move).toHaveBeenCalledWith('p1', ['media/interview.mov'], 'media/B-roll');
    provider.move.mockClear();
    await drag('dragstart', card);
    await drag('drop', host.querySelector('[data-media-folder-tile="generated"]')!);
    expect(provider.move).not.toHaveBeenCalled();
    await drag('dragend', card);

    await press(tile.querySelector('[aria-label="Folder actions"]')!);
    expect([...document.querySelectorAll('[role=menuitem]')].map((item) => item.textContent?.trim())).toEqual(['Open', 'Rename folder', 'Show in Finder', 'Delete folder']);
    await click(menuItem('Rename folder'));
    await type(document.querySelector('[role=dialog] input') as HTMLInputElement, 'Cutaways');
    await click(document.querySelector('[role=dialog] button[type=submit]'));
    expect(provider.renameFolder).toHaveBeenCalledWith('p1', 'B-roll', 'Cutaways');
    expect(crumbs()).toEqual(['Files']);
    await wait();
    await press(host.querySelector('[data-media-folder-tile="generated"] [aria-label="Folder actions"]')!);
    expect([...document.querySelectorAll('[role=menuitem]')].map((item) => item.textContent?.trim())).toEqual(['Open', 'Show in Finder']);
  });

  it('shows everything flat when asked, newest first, and keeps showing it that way', async () => {
    await mount();
    await fromMore('Show everything flat');
    expect(crumbs()).toEqual(['All files']);
    expect(count()).toBe('7 items');
    expect(folderTiles()).toEqual([]);
    expect(names()).toEqual(['media/B-roll/beach.mov', 'media/brief.pdf', 'renders/cut.mp4', 'media/gone.mov', 'media/interview.mov', 'media/notes.txt', 'generated/voice.wav']);
    await act(async () => root.unmount());
    root = createRoot(host);
    await mount();
    expect(crumbs()).toEqual(['All files']);
    await fromMore('Show by folder');
    expect(crumbs()).toEqual(['Files']);
    expect(folderTiles().length).toBe(3);
  });

  it('shows a docs folder by its own name, its documents as plain files that open, rename, move and go to the Trash', async () => {
    view = {
      folders: [...start.folders, { path: 'docs', count: 1 }],
      files: [...start.files, fileOf('docs/Script.md', { kind: 'doc', source: null, assetId: null, sig: null, inIndex: false })],
    };
    await mount();
    expect(folderTiles()).toEqual([['media/B-roll', '1B-roll'], ['generated', '1Generated'], ['renders', '1Exports'], ['docs', '1docs']]);
    await click(host.querySelector('[data-media-folder="docs"]'));
    expect(crumbs()).toEqual(['Files', 'docs']);
    expect(names()).toEqual(['docs/Script.md']);
    expect(host.querySelector('[data-media-file="docs/Script.md"] [data-plain-file]')?.textContent).toBe('MD');
    await optionsOf('docs/Script.md');
    const options = [...document.querySelectorAll('[role=menu] [role=menuitem]')].map((item) => item.textContent?.trim());
    expect(options).toEqual(expect.arrayContaining(['Rename', 'Move to', 'Move to Trash']));
    expect(options).not.toContain('Remove from project');
  });

  it('marks what the timeline already uses, and in the list says how long, how large and how heavy a file is', async () => {
    await mount();
    expect(host.querySelector('[data-media-file="media/interview.mov"] [data-media-used]')?.textContent).toBe('In use');
    expect(host.querySelector('[data-media-file="media/gone.mov"] [data-media-used]')).toBeNull();
    expect(host.querySelector('[data-media-file="media/brief.pdf"] [data-plain-file]')?.textContent).toBe('PDF');
    await fromMore('List view');
    expect(host.querySelector('[data-media-file="media/interview.mov"] [data-media-detail]')?.textContent).toBe('1:15 · 1920×1080 · 10 B');
    expect(host.querySelector('[data-media-file="media/gone.mov"] [data-media-detail]')?.textContent).toBe('Original missing');
    expect(host.querySelector('[data-media-file="media/interview.mov"] [data-media-used]')).not.toBeNull();
  });

  it('shows an empty project as one place to drop files', async () => {
    view = { folders: [{ path: 'media', count: 0 }], files: [] };
    await mount();
    expect(host.querySelector('[data-media-empty]')?.textContent).toBe('Drop files here');
    expect(crumbs()).toEqual([]);
    expect(host.querySelector('[data-media-toolbar] [aria-label="New folder"]')).not.toBeNull();
  });

  it('shows files added in Finder as soon as the folder changes, and takes them into the project', async () => {
    const changed = await mount();
    const dropped = fileOf('media/street.mov', { source: 'file', assetId: 'local_drop1', sig: 'sig-street' });
    view = { ...view, files: [...view.files, dropped], added: [entry(dropped)] };
    await act(async () => poke());
    await wait();
    expect(names()).toContain('media/street.mov');
    expect(changed.mock.lastCall![0].map((item: LocalAssetIndexEntry) => item.assetId)).toContain('local_drop1');
    view = { ...view, files: view.files.filter((file) => file.path !== 'media/street.mov'), added: undefined, removed: ['local_drop1'] };
    await act(async () => poke());
    await wait();
    expect(names()).not.toContain('media/street.mov');
    expect(changed.mock.lastCall![0].map((item: LocalAssetIndexEntry) => item.assetId)).not.toContain('local_drop1');
  });

  it('takes files found in the folder even when the answer that named them was overtaken by a later one', async () => {
    const changed = await mount();
    const dropped = fileOf('media/street.mov', { source: 'file', assetId: 'local_drop1', sig: 'sig-street' });
    const listed = { ...view, files: [...view.files, dropped] };
    let late: (value: ProjectFolderView) => void = () => {};
    provider.view.mockImplementationOnce(() => new Promise<ProjectFolderView>((resolve) => { late = resolve; }));
    provider.view.mockImplementationOnce(async () => structuredClone(listed));
    await act(async () => poke());
    await act(async () => poke());
    await wait();
    expect(names()).toContain('media/street.mov');
    expect(changed).not.toHaveBeenCalled();
    await act(async () => late({ ...structuredClone(listed), added: [entry(dropped)] }));
    await wait();
    expect(changed.mock.lastCall![0].map((item: LocalAssetIndexEntry) => item.assetId)).toContain('local_drop1');
  });

  it('keeps what was found until the project is ready to take it', async () => {
    const changed = await mount(false);
    const dropped = fileOf('media/street.mov', { source: 'file', assetId: 'local_drop1', sig: 'sig-street' });
    view = { ...view, files: [...view.files, dropped], added: [entry(dropped)] };
    await act(async () => poke());
    await wait();
    view = { ...view, added: undefined };
    await act(async () => poke());
    await wait();
    expect(changed).not.toHaveBeenCalled();
    await remount(true);
    await wait();
    expect(changed.mock.lastCall![0].map((item: LocalAssetIndexEntry) => item.assetId)).toContain('local_drop1');
    changed.mockClear();
    await act(async () => poke());
    await wait();
    expect(changed).not.toHaveBeenCalled();
  });

  it('renames the file itself, and the project takes the new name', async () => {
    const changed = await mount();
    await optionsOf('media/interview.mov');
    await click(menuItem('Rename'));
    await type(document.querySelector('[role=dialog] input') as HTMLInputElement, 'Talk');
    await click(document.querySelector('[role=dialog] button[type=submit]'));
    expect(provider.rename).toHaveBeenCalledWith('p1', 'media/interview.mov', 'Talk');
    expect(changed.mock.lastCall![0].find((item: LocalAssetIndexEntry) => item.assetId === 'id-interview.mov').label).toBe('Talk.mov');
  });

  it('removes from the project saying what happens to the file, and moves a file of the project to the Trash only when asked', async () => {
    const changed = await mount();
    await optionsOf('media/interview.mov');
    await click(menuItem('Remove from project'));
    expect(confirmed.mock.lastCall![0]).toMatchObject({ title: 'Remove “interview.mov” from the project?', description: 'The original file on your computer is not touched.' });
    expect(provider.remove).toHaveBeenCalledWith('p1', ['media/interview.mov'], ['sig-interview']);
    expect(names()).not.toContain('media/interview.mov');
    expect(changed.mock.lastCall![0].map((item: LocalAssetIndexEntry) => item.assetId)).not.toContain('id-interview.mov');

    await click(host.querySelector('[data-media-folder="generated"]'));
    await optionsOf('generated/voice.wav');
    expect(menuItem('Move to Trash')).toBeDefined();
    await click(menuItem('Remove from project'));
    expect(confirmed.mock.lastCall![0].description).toBe('The file moves to the Trash.');

    await click(host.querySelector('[data-media-home]'));
    await click(host.querySelector('[data-media-folder="renders"]'));
    await optionsOf('renders/cut.mp4');
    await click(menuItem('Move to Trash'));
    expect(confirmed.mock.lastCall![0]).toMatchObject({ title: 'Move “cut.mp4” to the Trash?' });
    expect(provider.trash).toHaveBeenCalledWith('p1', ['renders/cut.mp4']);
  });

  it('never offers to put a linked original in the Trash', async () => {
    await mount();
    await optionsOf('media/interview.mov');
    expect(menuItem('Move to Trash')).toBeUndefined();
    expect(menuItem('Show in Finder')).toBeDefined();
    await click(menuItem('Show in Finder'));
    expect(provider.reveal).toHaveBeenCalledWith('p1', 'media/interview.mov');
  });

  it('marks a missing original offline and relinks it', async () => {
    await mount();
    const card = host.querySelector('[data-media-file="media/gone.mov"]')!;
    expect(card.textContent).toContain('Original missing');
    await click(card.querySelector('button'));
    expect(provider.relink).toHaveBeenCalledWith('p1', 'media/gone.mov');
  });

  it('finds files by name across folders; filters by type and by use', async () => {
    await mount();
    const search = host.querySelector('input[type=search]') as HTMLInputElement;
    await type(search, 'voice');
    await wait();
    expect(names()).toEqual(['generated/voice.wav']);
    await type(search, '');
    await wait();
    await press(host.querySelector('[aria-label="Filter files"]')!);
    await click([...document.querySelectorAll('[role=menuitemradio]')].find((item) => item.textContent?.trim() === 'Not used'));
    expect(names()).toEqual(['media/B-roll/beach.mov', 'renders/cut.mp4', 'media/gone.mov', 'generated/voice.wav']);
  });

  it('opens the app\'s own picker for Import where there is one: media picked there is imported as before, folders are already in the project', async () => {
    const clip = new File(['v'], 'take.mp4', { type: 'video/mp4' });
    const pick = vi.fn(async () => ({ files: [clip], linked: 0 }) as { files: File[]; linked: number } | null);
    (provider as unknown as { pick: typeof pick }).pick = pick;
    await mount();
    const input = host.querySelector('input[data-media-import]') as HTMLInputElement;
    const opened = vi.spyOn(input, 'click');
    await click(host.querySelector('[data-media-toolbar] [aria-label="Import"]'));
    await wait();
    expect(pick).toHaveBeenCalledWith('p1', 'media', false);
    expect(opened).not.toHaveBeenCalled();
    expect(imports.run).toHaveBeenLastCalledWith([{ type: 'browser', file: clip }], 'p1');

    await click(host.querySelector('[data-media-folder="media/B-roll"]'));
    pick.mockResolvedValueOnce({ files: [], linked: 3 });
    const seen = provider.view.mock.calls.length;
    const imported = imports.run.mock.calls.length;
    await click(host.querySelector('[data-media-toolbar] [aria-label="Import"]'));
    await wait();
    expect(pick).toHaveBeenLastCalledWith('p1', 'media/B-roll', false);
    expect(imports.run.mock.calls.length).toBe(imported);
    expect(provider.view.mock.calls.length).toBeGreaterThan(seen);

    pick.mockResolvedValueOnce(null);
    const again = provider.view.mock.calls.length;
    await click(host.querySelector('[data-media-toolbar] [aria-label="Import"]'));
    await wait();
    expect(provider.view.mock.calls.length).toBe(again);
  });

  it('finds the moments inside a video: by what is in the picture and by what was said, each opening and going on the timeline as just that piece', async () => {
    await mount();
    const search = host.querySelector('input[type=search]') as HTMLInputElement;
    await type(search, 'shipped');
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 300)); });
    expect(provider.search).toHaveBeenLastCalledWith('p1', 'shipped');
    expect([...host.querySelectorAll('[data-media-results]')].map((node) => node.getAttribute('data-media-results'))).toEqual(['spoken', 'moments']);
    expect(names()).toEqual([]);

    const moment = host.querySelector('[data-media-moment="media/B-roll/beach.mov"]')!;
    expect(moment.textContent).toBe('0:03–0:07beach.mov');
    expect(moment.querySelector('video')?.getAttribute('src')).toMatch(/^blob:.+#t=4$/);
    await act(async () => {
      const event = new Event('dragstart', { bubbles: true });
      Object.defineProperty(event, 'dataTransfer', { value: { effectAllowed: 'none' } });
      moment.querySelector('button')!.dispatchEvent(event);
    });
    expect(dragged).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'video', sig: 'sig-beach', range: [3, 7] }));
    await click(moment.querySelector('[aria-label="Insert"]'));
    expect(inserted).toHaveBeenLastCalledWith(expect.objectContaining({ type: 'video', sig: 'sig-beach', range: [3, 7] }));

    const line = host.querySelector('[data-media-spoken="media/interview.mov"]')!;
    expect(line.textContent).toBe('we shipped itinterview.mov · 1:02');
    await click(line.querySelector('[aria-label="Insert"]'));
    expect(inserted).toHaveBeenLastCalledWith(expect.objectContaining({ sig: 'sig-interview', range: [62, 66] }));
    await click(line.querySelector('button'));
    expect(document.querySelector('video[src$="#t=62"]')).not.toBeNull();
  });

  it('says when pictures are still being analysed, and offers search by picture where it has yet to be downloaded', async () => {
    const start = vi.fn();
    let status: 'missing' | 'downloading' | 'ready' = 'missing';
    let received = 0;
    const listeners = new Set<() => void>();
    setStudioProviders({
      ...unavailableProviders(), projectFolder: provider as unknown as ProjectFolderProvider,
      frameSearchModel: { state: () => ({ status, bytes: 557_000_000, received }), start, subscribe: (listener) => (listeners.add(listener), () => void listeners.delete(listener)) },
    });
    await mount();
    const line = () => host.querySelector('[data-media-status]')?.textContent?.trim() ?? null;
    expect(line()).toBe('Turn on search by picture (557 MB download)');
    await click(host.querySelector('[data-picture-search]'));
    expect(start).toHaveBeenCalledTimes(1);
    status = 'downloading';
    received = 139_250_000;
    await act(async () => { for (const listener of listeners) listener(); });
    expect(line()).toBe('Downloading search by picture 25%');
    status = 'ready';
    await act(async () => { for (const listener of listeners) listener(); });
    expect(line()).toBeNull();
    await act(async () => pictures.progress.set({ done: 1, total: 4 }));
    expect(line()).toBe('Analysing pictures 2/4');
    await act(async () => pictures.progress.set({ done: 4, total: 4 }));
    expect(line()).toBeNull();
  });

  it('where the system cannot pick files and folders in one window, offers the folder picker on hovering Import', async () => {
    const pick = vi.fn(async () => ({ files: [], linked: 2 }) as { files: File[]; linked: number } | null);
    Object.assign(provider, { pick, foldersApart: true });
    await mount();
    const button = host.querySelector('[data-media-toolbar] [aria-label="Import"]')!;
    await act(async () => { button.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' })); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 150)); });
    expect([...document.querySelectorAll('[role=menuitem]')].map((item) => item.textContent?.trim())).toEqual(['Import files', 'Import folder']);
    await click(menuItem('Import folder'));
    await wait();
    expect(pick).toHaveBeenLastCalledWith('p1', 'media', true);
    await click(button);
    await wait();
    expect(pick).toHaveBeenLastCalledWith('p1', 'media', false);
  });

  it('falls back to the page\'s own picker when the app cannot open its own, without an error; and says what failed when an import does fail', async () => {
    const pick = vi.fn(async () => { throw new Error("No handler registered for 'desktop:projects:pick-files'"); });
    (provider as unknown as { pick: typeof pick }).pick = pick;
    const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await mount();
    const input = host.querySelector('input[data-media-import]') as HTMLInputElement;
    const opened = vi.spyOn(input, 'click').mockImplementation(() => {});
    await click(host.querySelector('[data-media-toolbar] [aria-label="Import"]'));
    await wait();
    expect(pick).toHaveBeenCalledTimes(1);
    expect(opened).toHaveBeenCalledTimes(1);
    expect(document.body.textContent).not.toContain('Try again');

    provider.add.mockRejectedValueOnce(new Error('disk full'));
    Object.defineProperty(input, 'files', { configurable: true, value: [new File(['%PDF'], 'deck.pdf', { type: 'application/pdf' })] });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    await wait();
    expect(toasts.error).toHaveBeenLastCalledWith('Import failed. Try again.');
    warned.mockRestore();
  });

  it('keeps people and official assets as tabs beside the project', async () => {
    await mount();
    expect([...host.querySelectorAll('[role=tab]')].map((item) => [item.textContent, item.getAttribute('aria-selected')])).toEqual([['Project', 'true'], ['Other projects', 'false']]);
    await click(host.querySelector('[data-media-elsewhere="cloud"]'));
    expect(host.querySelector('[data-testid=cloud]')?.textContent).toBe('from other projects');
    expect(host.querySelector('input[type=search]')).toBeNull();
    await click(host.querySelector('[data-media-project]'));
    expect(host.querySelector('[data-testid=cloud]')).toBeNull();
    expect(names()).toContain('media/interview.mov');
  });

  it('makes a folder among the files, or inside the open one', async () => {
    await mount();
    await click(host.querySelector('[data-media-toolbar] [aria-label="New folder"]'));
    await type(document.querySelector('[role=dialog] input') as HTMLInputElement, 'Day 1');
    await click(document.querySelector('[role=dialog] button[type=submit]'));
    expect(provider.createFolder).toHaveBeenCalledWith('p1', 'Day 1');
    await wait();
    await click(host.querySelector('[data-media-folder="media/B-roll"]'));
    await click(host.querySelector('[data-media-toolbar] [aria-label="New folder"]'));
    await type(document.querySelector('[role=dialog] input') as HTMLInputElement, 'Night');
    await click(document.querySelector('[role=dialog] button[type=submit]'));
    expect(provider.createFolder).toHaveBeenLastCalledWith('p1', 'B-roll/Night');
  });

  it('keeps search and the actions on one row: import, new folder and filter beside the search, the rest under More', async () => {
    await mount();
    const bar = () => [...host.querySelectorAll('[data-media-toolbar] button')].map((item) => item.getAttribute('aria-label'));
    expect(bar()).toEqual(['Import', 'New folder', 'Filter files', 'More']);
    await press(host.querySelector('[data-media-toolbar] [aria-label="More"]')!);
    expect([...document.querySelectorAll('[role=menuitem]')].map((item) => item.textContent?.trim())).toEqual(['List view', 'Show everything flat', 'Show in Finder']);
    await click(menuItem('Show in Finder'));
    expect(provider.reveal).toHaveBeenCalledWith('p1', 'media');

    await click(host.querySelector('[data-media-folder="media/B-roll"]'));
    await press(host.querySelector('[data-media-toolbar] [aria-label="More"]')!);
    expect([...document.querySelectorAll('[role=menuitem]')].map((item) => item.textContent?.trim())).toEqual(['List view', 'Show everything flat', 'Show in Finder', 'Rename folder', 'Delete folder']);
    await click(menuItem('Show in Finder'));
    expect(provider.reveal).toHaveBeenLastCalledWith('p1', 'media/B-roll');
    await fromMore('Delete folder');
    expect(provider.removeFolder).toHaveBeenCalledWith('p1', 'B-roll');
    expect(crumbs()).toEqual(['Files']);
  });

  it('keeps the actions beside the search while it is in use', async () => {
    await mount();
    const bar = () => [...host.querySelectorAll('[data-media-toolbar] button')].map((item) => item.getAttribute('aria-label'));
    const search = host.querySelector('input[type=search]') as HTMLInputElement;
    await act(async () => search.focus());
    expect(bar()).toEqual(['Import', 'New folder', 'Filter files', 'More']);
    await type(search, 'voice');
    await wait();
    expect(bar()).toEqual(['Import', 'New folder', 'Filter files', 'More']);
    await press(host.querySelector('[data-media-toolbar] [aria-label="More"]')!);
    expect([...document.querySelectorAll('[role=menuitem]')].map((item) => item.textContent?.trim())).toEqual(['List view', 'Show everything flat', 'Show in Finder']);
  });
});

describe('people in the footage', () => {
  type Seen = { id: string; name?: string; seconds: number; face: string | null; assets: number; appearances: { assetId: string; ranges: { from: number; to: number }[] }[] };
  const cast = (people: Seen[], scanned = 4) => ({ people, scanned, total: 4, scanning: null });
  const host2 = (name?: string): Seen => ({ id: 'p1', ...(name ? { name } : {}), seconds: 30, face: 'data:image/jpeg;base64,AA', assets: 1, appearances: [{ assetId: 'id-interview.mov', ranges: [{ from: 2, to: 10 }, { from: 10.5, to: 20 }, { from: 40, to: 52 }] }] });
  const guest: Seen = { id: 'p2', name: 'Lin', seconds: 8, face: null, assets: 1, appearances: [{ assetId: 'id-beach.mov', ranges: [{ from: 1, to: 9 }] }] };
  const withPeople = (first: ReturnType<typeof cast>, after = first) => {
    let now = first;
    const people = {
      list: vi.fn(async () => now),
      scan: vi.fn(async () => (now = after)),
      name: vi.fn(async (_project: string, id: string, name: string | null) => {
        const same = name ? now.people.find((one) => one.id !== id && one.name?.toLowerCase() === name.toLowerCase()) : undefined;
        now = same
          ? { ...now, people: now.people.filter((one) => one.id !== id) }
          : { ...now, people: now.people.map((one) => (one.id === id ? { ...one, name: name ?? undefined } : one)) };
        return true;
      }),
      forget: vi.fn(async () => { now = cast([], 0); return true; }),
    };
    setStudioProviders({ ...unavailableProviders(), frameSearch: true, projectFolder: provider as unknown as ProjectFolderProvider, people });
    return people;
  };
  const strip = () => [...host.querySelectorAll('[data-media-people] [data-media-person]')].map((node) => [node.getAttribute('data-media-person'), node.textContent]);

  it('are found without being asked, and shown as a row above the files', async () => {
    const people = withPeople(cast([], 0), cast([host2(), guest]));
    await mount();
    await wait();
    expect(people.scan).toHaveBeenCalledTimes(1);
    expect(strip()).toEqual([['p1', 'Person 1'], ['p2', 'Lin']]);
    expect(host.querySelector('[role=tab][data-media-elsewhere="people"]')).toBeNull();
  });

  it('are grouped once for the files of a project, and not again while the files stay the same', async () => {
    const people = withPeople(cast([host2()]));
    await mount();
    await wait();
    expect(people.scan).toHaveBeenCalledTimes(1);
    expect(strip()).toEqual([['p1', 'Person 1']]);
    await remount(true);
    await wait();
    expect(people.scan).toHaveBeenCalledTimes(1);
  });

  it('wait for the picture analysis to finish first', async () => {
    const people = withPeople(cast([], 0), cast([host2()]));
    pictures.progress.set({ done: 0, total: 2 });
    await mount();
    await wait();
    expect(people.scan).not.toHaveBeenCalled();
    await act(async () => pictures.progress.set({ done: 2, total: 2 }));
    await wait();
    expect(people.scan).toHaveBeenCalledTimes(1);
  });

  it('open on the pieces a person is in, each one ready to go on the timeline as that piece', async () => {
    withPeople(cast([host2('Mei'), guest]));
    await mount();
    await wait();
    await click(host.querySelector('[data-media-person="p1"]'));
    const pieces = [...host.querySelectorAll('[data-media-results="person"] [data-media-moment]')];
    expect(pieces.map((node) => node.getAttribute('data-media-moment'))).toEqual(['media/interview.mov', 'media/interview.mov']);
    expect(pieces.map((node) => node.textContent)).toEqual(['0:02–0:20interview.mov', '0:40–0:52interview.mov']);
    expect(count()).toBe('2 pieces');
    expect(host.querySelector('[data-media-crumbs]')).toBeNull();
    await click(pieces[1]!.querySelector('[aria-label="Insert"]'));
    expect(inserted).toHaveBeenLastCalledWith(expect.objectContaining({ range: [40, 52], localAssetId: 'id-interview.mov' }));
    await click(host.querySelector('[data-media-person-bar] [aria-label="Back"]'));
    expect(host.querySelector('[data-media-person-bar]')).toBeNull();
    expect(crumbs()).toEqual(['Files']);
  });

  it('take a name where they are shown, and are found by it in search', async () => {
    const people = withPeople(cast([host2(), guest]));
    await mount();
    await wait();
    await click(host.querySelector('[data-media-person="p1"]'));
    const name = host.querySelector('[data-media-person-bar] input') as HTMLInputElement;
    await act(async () => name.focus());
    await type(name, 'Mei');
    await act(async () => name.blur());
    await wait();
    expect(people.name).toHaveBeenCalledWith('p1', 'p1', 'Mei');
    await type(host.querySelector('input[type=search]') as HTMLInputElement, 'mei');
    await wait();
    expect(host.querySelector('[data-media-person-bar]')).toBeNull();
    const hit = host.querySelector('[data-media-results="people"] [data-media-person="p1"]')!;
    expect(hit.textContent).toBe('Mei');
    await click(hit);
    expect((host.querySelector('input[type=search]') as HTMLInputElement).value).toBe('');
    expect(host.querySelector('[data-media-person-bar]')!.getAttribute('data-media-person-bar')).toBe('p1');
  });

  it('stay out of the way when the app is older than this page and does not say where they are', async () => {
    withPeople(cast([{ ...host2('Mei'), appearances: undefined as never }]));
    await mount();
    await wait();
    expect(host.querySelector('[data-media-people]')).toBeNull();
    expect(names().length).toBeGreaterThan(0);
  });

  it('become one person when two are given the same name', async () => {
    const people = withPeople(cast([host2(), guest]));
    await mount();
    await wait();
    await click(host.querySelector('[data-media-person="p1"]'));
    const name = host.querySelector('[data-media-person-bar] input') as HTMLInputElement;
    expect(name.placeholder).toBe('Person 1');
    expect(host.querySelector('[data-media-person-bar] [aria-label="Person actions"]')).toBeNull();
    await act(async () => name.focus());
    await type(name, 'lin');
    await act(async () => name.blur());
    await wait();
    expect(people.name).toHaveBeenCalledWith('p1', 'p1', 'lin');
    expect(host.querySelector('[data-media-person-bar]')!.getAttribute('data-media-person-bar')).toBe('p2');
    await click(host.querySelector('[data-media-person-bar] [aria-label="Back"]'));
    expect(strip()).toEqual([['p2', 'Lin']]);
  });
});

describe('a file that is not media', () => {
  it('is listed by name with a plain icon, opens with its own app, and cannot go on the timeline', async () => {
    await mount();
    const card = host.querySelector('[data-media-file="media/brief.pdf"]')!;
    expect(card.querySelector('[data-plain-file]')).not.toBeNull();
    expect(card.textContent).toContain('brief.pdf');
    expect(card.querySelector('[aria-label="Insert"]')).toBeNull();
    await drag('dragstart', card.querySelector('button')!);
    expect(dragged).not.toHaveBeenCalled();
    await drag('dragend', card.querySelector('button')!);
    await click(card.querySelector('button'));
    expect(provider.open).toHaveBeenCalledWith('p1', 'media/brief.pdf');
    expect(provider.relink).not.toHaveBeenCalled();
  });

  it('is renamed, moved, and removed by the rule of where it lies: a link leaves the project, a file put in the folder goes only to the Trash', async () => {
    await mount();
    await optionsOf('media/brief.pdf');
    expect(menuItem('Open')).toBeDefined();
    expect(menuItem('Rename')).toBeDefined();
    expect(menuItem('Show in Finder')).toBeDefined();
    expect(menuItem('Move to Trash')).toBeUndefined();
    await click(menuItem('Remove from project'));
    expect(confirmed.mock.lastCall![0].description).toBe('The original file on your computer is not touched.');
    expect(provider.remove).toHaveBeenCalledWith('p1', ['media/brief.pdf'], ['sig-interview']);

    await optionsOf('media/notes.txt');
    expect(menuItem('Remove from project')).toBeUndefined();
    await click(menuItem('Move to Trash'));
    expect(provider.trash).toHaveBeenCalledWith('p1', ['media/notes.txt']);
  });

  it('dropped in the panel goes into the folder; media dropped with it is imported as before', async () => {
    await mount();
    const pdf = new File(['%PDF'], 'deck.pdf', { type: 'application/pdf' });
    const clip = new File(['v'], 'take.mp4', { type: 'video/mp4' });
    const input = host.querySelector('input[data-media-import]') as HTMLInputElement;
    expect(input.getAttribute('accept')).toBeNull();
    Object.defineProperty(input, 'files', { configurable: true, value: [pdf, clip] });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    await wait();
    expect(provider.add).toHaveBeenCalledWith('p1', [pdf], 'media');
    expect(imports.run).toHaveBeenCalledWith([{ type: 'browser', file: clip }], 'p1');
  });
});

describe('a panel that starts at the top of the project folder', () => {
  const fromTop = (): ProjectFolderView => ({
    root: '',
    folders: [{ path: '', count: 4 }, { path: 'Notes', count: 1 }, { path: 'Notes/Old', count: 1 }, { path: 'renders', count: 1 }],
    files: [
      fileOf('talk.mov', { source: 'file' }),
      fileOf('brief.pdf', { kind: 'file', source: 'file', assetId: null, sig: null, inIndex: false }),
      fileOf('Notes/outline.txt', { kind: 'file', source: 'file', assetId: null, sig: null, inIndex: false }),
      fileOf('Notes/Old/draft.txt', { kind: 'file', source: 'file', assetId: null, sig: null, inIndex: false }),
      fileOf('renders/cut.mp4', { source: 'render' }),
    ],
  });

  it('shows the folder from its top, takes files there, and makes and moves folders from there', async () => {
    view = fromTop();
    await mount();
    expect(crumbs()).toEqual(['Files']);
    expect(folderTiles()).toEqual([['Notes', '1Notes'], ['renders', '1Exports']]);
    expect(names()).toEqual(['talk.mov', 'brief.pdf']);
    expect(host.querySelector('[data-media-drop]')!.getAttribute('data-media-drop')).toBe('');

    const pdf = new File(['%PDF'], 'deck.pdf', { type: 'application/pdf' });
    const input = host.querySelector('input[data-media-import]') as HTMLInputElement;
    Object.defineProperty(input, 'files', { configurable: true, value: [pdf] });
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })); });
    await wait();
    expect(provider.add).toHaveBeenCalledWith('p1', [pdf], '');

    await click(host.querySelector('[data-media-toolbar] [aria-label="New folder"]'));
    await type(document.querySelector('[role=dialog] input') as HTMLInputElement, 'Day 1');
    await click(document.querySelector('[role=dialog] button[type=submit]'));
    expect(provider.createFolder).toHaveBeenCalledWith('p1', 'Day 1');
    await wait();

    await click(host.querySelector('[data-media-folder="Notes"]'));
    expect(names()).toEqual(['Notes/outline.txt']);
    expect(folderTiles()).toEqual([['Notes/Old', '1Old']]);
    expect(crumbs()).toEqual(['Files', 'Notes']);
    await click(host.querySelector('[data-media-folder="Notes/Old"]'));
    expect(crumbs()).toEqual(['Files', 'Notes', 'Old']);
    await click(host.querySelector('[data-media-crumb="Notes"]'));
    expect(crumbs()).toEqual(['Files', 'Notes']);
    await press(host.querySelector('[data-media-toolbar] [aria-label="More"]')!);
    expect(menuItem('Rename folder')).toBeDefined();
    await act(async () => { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); });
    await optionsOf('Notes/outline.txt');
    await act(async () => { menuItem('Move to')!.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse' })); menuItem('Move to')!.click(); });
    await wait();
    const targets = [...document.querySelectorAll('[role=menu] [role=menuitem]')].map((item) => item.textContent?.trim());
    expect(targets).toEqual(expect.arrayContaining(['Files', 'Notes/Old']));
    expect(targets).not.toContain('renders');
  });
});

describe('what the timeline uses', () => {
  it('is every media signature the edit names', () => {
    expect([...usedSigsOf({ shots: [{ srcSig: 'a' }], assets: { x: { locator: { localSig: 'b' } } }, videoSig: 'c', other: { contentSig: '' } })].sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('documents in the panel', () => {
  const docs = { requested: [] as string[] };
  let stopListening = () => {};

  beforeEach(async () => {
    const surfaces = await import('./work-surfaces');
    surfaces.provideWorkSurfaces([{ id: 'documents', label: () => 'Scripts', opens: (file) => file.kind === 'doc', Icon: () => null, View: () => null }]);
    docs.requested = [];
    stopListening = surfaces.onWorkSurfaceRequest((request) => docs.requested.push(request.path));
    view.files.push(fileOf('media/script.md', { kind: 'doc', source: 'file', assetId: null, sig: null, inIndex: false }));
    const documents = { list: vi.fn(async () => []), read: vi.fn(async () => null), write: vi.fn(), create: vi.fn(async () => ({ path: 'docs/Untitled.md' })), rename: vi.fn(), remove: vi.fn(), review: vi.fn(), setReview: vi.fn(), versions: vi.fn(), version: vi.fn(), watch: vi.fn(() => () => {}) };
    setStudioProviders({ ...unavailableProviders(), frameSearch: true, projectFolder: provider as unknown as ProjectFolderProvider, documents: documents as never });
  });
  afterEach(async () => {
    stopListening();
    (await import('./work-surfaces')).provideWorkSurfaces([]);
  });

  it('opens a document file in its own app like any other file, and offers no new document', async () => {
    await mount();
    expect(host.querySelector('[data-media-new-document]')).toBeNull();
    await click(host.querySelector('[data-media-file="media/script.md"] button'));
    await wait();
    expect(provider.open).toHaveBeenCalledWith('p1', 'media/script.md');
    expect(docs.requested).toEqual([]);
  });
});
