// The explorer's tree without a window: which folders it reads and what it makes of the answers, and where what is
// selected and open goes once something was made, renamed, moved or deleted.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { RepositoryChange } from '@apackdev/git';
import { fakePrompts, startFeTestRuntime, stopFeTestRuntime, type FakePrompts } from '@apackdev/sdk/testing';
import type { FileInfo } from '#features/code/be/types.ts';
import { explorerState } from '#features/code/fe/features/explorer/state.ts';
import { startMachine } from '../../_support/asks.ts';

const EXPLORER_REPORTS = ['EXPLORER_FILE_DELETED', 'EXPLORER_FILES_MOVED', 'EXPLORER_BASE_DIRECTORY_SET'] as const;

const startExplorer = () => startMachine(explorerState, { reports: EXPLORER_REPORTS });
let h: ReturnType<typeof startExplorer>;
let prompts: FakePrompts;

beforeEach(() => {
  prompts = fakePrompts();
  startFeTestRuntime({ prompts });
  h = startExplorer();
});
afterEach(() => {
  h.stop();
  stopFeTestRuntime();
});

const data = () => h.read().data;
/** What a system was told by the explorer, in order */
const told = (feature: 'code' | 'sourceControl') => h.tells.flatMap(({ to, event }) => (to === `default-setup/${feature}` ? [event] : []));
/** What the explorer asked the code system, in order */
const asked = () => h.made.map(({ event }) => event);
const connect = (baseDirectory: string | null) => h.send({ type: 'CODE_STARTED', data: { baseDirectory } });
const openFolders = (...folders: string[]) => h.send({ type: 'explorer.SET_OPEN_FOLDERS', folders: ['/work', ...folders] });

/** The files and the folders of a folder, by their names: one that ends in `/` is a folder */
const filesOf = (folder: string, names: string[]): FileInfo[] =>
  names.map((name) => ({
    name: name.replace('/', ''),
    path: `${folder}/${name.replace('/', '')}`,
    type: name.endsWith('/') ? 'directory' : 'file',
  }));
/** The reads that are still waited for, by their folder */
const waitedFor = () => h.asksOf('listFolder').filter(({ stopped, ended }) => !stopped && !ended);
/** Answers all that is waited for, from what is in each folder */
async function read(folders: Record<string, string[]>): Promise<void> {
  for (const ask of waitedFor()) await ask.answer(filesOf(ask.event.path as string, folders[ask.event.path as string] ?? []));
}
/** What the tree knows to be in each folder */
const known = () =>
  Object.fromEntries(Object.entries(data().listings).map(([folder, { files }]) => [folder, files?.map(({ name }) => name)]));

describe('the folder that is open', () => {
  it('is read as the window connects, which is no change of a setting', async () => {
    connect('/work');
    expect(asked()).toEqual([{ type: 'listFolder', path: '/work' }]);
    await read({ '/work': ['src/', 'a.ts'] });
    openFolders('/work/src');
    await read({ '/work/src': ['b.ts'] });

    // Back after it was cut off
    connect('/work');
    expect(known(), 'what there was is there until it is read again').toEqual({ '/work': ['src', 'a.ts'], '/work/src': ['b.ts'] });
    expect(told('code')).toEqual([]);
  });

  it('is told to the backend once the person chooses it, and its tree starts anew', async () => {
    connect('/work');
    await read({ '/work': ['a.ts'] });
    h.send({ type: 'explorer.SELECT_ITEMS', paths: ['/work/a.ts'] });

    h.send({ type: 'explorer.SET_BASE_DIRECTORY', path: '/other' });

    expect(told('code')).toEqual([{ type: 'SET_BASE_DIRECTORY', path: '/other' }]);
    expect(h.reports).toEqual([{ type: 'EXPLORER_BASE_DIRECTORY_SET', path: '/other' }]);
    expect([known(), data().selectedPaths]).toEqual([{}, []]);
    expect(waitedFor().map(({ event }) => event.path)).toEqual(['/other']);
  });

  it('keeps its tree when it is chosen again', async () => {
    connect('/work');
    await read({ '/work': ['a.ts'] });
    h.send({ type: 'explorer.SET_BASE_DIRECTORY', path: '/work' });
    expect(known()).toEqual({ '/work': ['a.ts'] });
    expect(h.reports).toEqual([]);
  });

  it('leaves no tree once there is none', async () => {
    connect('/work');
    await read({ '/work': ['a.ts'] });
    h.reset();
    connect(null);
    expect([data().baseDirectory, known(), asked()]).toEqual(['', {}, []]);
  });
});

describe('what is in a folder', () => {
  it('is read as the folder is opened, each into its own whatever is answered first', async () => {
    connect('/work');
    await read({ '/work': ['a/', 'b/'] });
    openFolders('/work/a', '/work/b');
    const [a, b] = waitedFor();
    await b!.answer(filesOf('/work/b', ['in-b.ts']));
    await a!.answer([]);
    expect(known()).toEqual({ '/work': ['a', 'b'], '/work/a': [], '/work/b': ['in-b.ts'] });

    // Closed and opened again: what there was at once, and then what is there now
    openFolders('/work/a');
    openFolders('/work/a', '/work/b');
    expect(waitedFor().map(({ event }) => event.path)).toEqual(['/work/b']);
    expect(known()['/work/b']).toEqual(['in-b.ts']);
  });

  it('is read again for every open folder, for what other programs have changed', async () => {
    connect('/work');
    await read({ '/work': ['src/', 'other/', 'a.ts'] });
    openFolders('/work/src');
    await read({ '/work/src': ['deep/', 'b.ts'] });
    openFolders('/work/src', '/work/src/deep');
    await read({ '/work/src/deep': ['c.ts'] });
    h.send({ type: 'explorer.SELECT_ITEMS', paths: ['/work/a.ts', '/work/src/deep/c.ts'] });
    const before = data().listings;

    h.send({ type: 'explorer.REFRESH_TREE' });
    await read({ '/work': ['src/', 'other/', 'a.ts'], '/work/src': ['deep/', 'b.ts'], '/work/src/deep': ['c.ts'] });
    expect(data().listings, 'nothing has changed, and so nothing is drawn again').toBe(before);

    // A folder is gone, and with it what was open and selected in it; a file came
    h.send({ type: 'explorer.REFRESH_TREE' });
    await waitedFor()[0]!.answer(filesOf('/work', ['other/', 'src/', 'a.ts', 'new.ts']));
    await waitedFor()[0]!.answer(filesOf('/work/src', ['b.ts']));
    expect(known()).toEqual({ '/work': ['other', 'src', 'a.ts', 'new.ts'], '/work/src': ['b.ts'] });
    expect(data().openFolders).toEqual(['/work', '/work/src']);
    expect(data().selectedPaths).toEqual(['/work/a.ts']);
    expect(data().listings['/work']!.files![2], 'what is as it was is the same one').toBe(before['/work']!.files![2]);
  });

  it('is another once a file is a folder', async () => {
    connect('/work');
    await read({ '/work': ['build'] });
    h.send({ type: 'explorer.REFRESH_TREE' });
    await read({ '/work': ['build/'] });
    expect(data().listings['/work']!.files).toEqual(filesOf('/work', ['build/']));
  });

  it('says why it cannot be read, beside what was there, until it can be again', async () => {
    connect('/work');
    await waitedFor()[0]!.refuse('Permission denied', { kind: 'file', code: 'PERMISSION_DENIED', path: '/work' });
    expect(data().listings).toEqual({ '/work': { problem: 'Permission denied' } });

    h.send({ type: 'explorer.REFRESH_TREE' });
    await read({ '/work': ['a.ts'] });
    expect(data().listings).toEqual({ '/work': { files: filesOf('/work', ['a.ts']) } });

    h.send({ type: 'explorer.REFRESH_TREE' });
    await waitedFor()[0]!.refuse('Folder not found', { kind: 'file', code: 'NOT_FOUND', path: '/work' });
    expect(data().listings).toEqual({ '/work': { files: filesOf('/work', ['a.ts']), problem: 'Folder not found' } });
    h.send({ type: 'explorer.REFRESH_TREE' });
    await read({ '/work': ['a.ts'] });
    expect(data().listings['/work']!.problem, 'the same files again, and no problem').toBeUndefined();
  });

  it('stays as it is while the window is cut off, which reads it again once it is back', async () => {
    connect('/work');
    await waitedFor()[0]!.refuse('The code system is not running', { kind: 'unavailable' });
    expect(data().listings, 'nothing is known of it yet').toEqual({ '/work': { problem: 'The code system is not running' } });

    connect('/work');
    await read({ '/work': ['a.ts'] });
    h.send({ type: 'explorer.REFRESH_TREE' });
    await waitedFor()[0]!.refuse('The code system is not running', { kind: 'unavailable' });
    expect(data().listings).toEqual({ '/work': { files: filesOf('/work', ['a.ts']) } });
  });
});

describe('what is done to a file', () => {
  /** A tree with a folder open in it, and what is in both selected */
  beforeEach(async () => {
    connect('/work');
    await read({ '/work': ['lib/', 'src/', 'a.ts'] });
    openFolders('/work/src');
    await read({ '/work/src': ['b.ts'] });
    h.send({ type: 'explorer.SELECT_ITEMS', paths: ['/work/a.ts', '/work/src/b.ts'] });
    h.reset();
  });

  it('is said when it fails, by what was to be done to what', async () => {
    const refused = { kind: 'file', code: 'PERMISSION_DENIED' };
    h.send({ type: 'explorer.CREATE_FOLDER', folder: '/work/src' });
    await h.latestAsk('createFolder').refuse('Permission denied', refused);
    h.send({ type: 'explorer.RENAME_FILE', oldPath: '/work/a.ts', newPath: '/work/c.ts' });
    await h.latestAsk('renameFile').refuse('A file is there already', refused);
    h.send({ type: 'explorer.MOVE_ITEMS', sourcePaths: ['/work/a.ts', '/work/src/b.ts'], targetDir: '/work/lib' });
    await h.latestAsk('moveFiles').refuse('Permission denied', refused);
    h.send({ type: 'explorer.COPY_FILES', sourcePaths: ['/elsewhere/d.ts'], targetDir: '/work' });
    await h.latestAsk('copyFiles').refuse('No space is left', refused);
    h.send({ type: 'explorer.DELETE_FILE', path: '/work/src' });
    await h.latestAsk('deleteFile').refuse('Permission denied', refused);

    expect(prompts.notices.map(({ kind, title, text }) => [kind, title, text])).toEqual([
      ['error', "Couldn't create a folder in “src”", 'Permission denied'],
      ['error', "Couldn't rename “a.ts”", 'A file is there already'],
      ['error', "Couldn't move 2 items", 'Permission denied'],
      ['error', "Couldn't copy “d.ts”", 'No space is left'],
      ['error', "Couldn't delete “src”", 'Permission denied'],
    ]);
    expect(h.reports, 'no tab follows what was not done').toEqual([]);
    expect(data().selectedPaths).toEqual(['/work/a.ts', '/work/src/b.ts']);
    expect(
      waitedFor().map(({ event }) => event.path),
      'some of what was in it may be gone',
    ).toEqual(['/work', '/work/src']);
    expect(known()).toEqual({ '/work': ['lib', 'src', 'a.ts'], '/work/src': ['b.ts'] });
  });

  it('takes it out of the tree with all that was in it, and tells the surface, once it is deleted', async () => {
    h.send({ type: 'explorer.DELETE_FILE', path: '/work/src' });
    expect(known()['/work'], 'it is there until it is gone').toContain('src');
    await h.latestAsk('deleteFile').answer(undefined);

    expect(h.reports).toEqual([{ type: 'EXPLORER_FILE_DELETED', path: '/work/src' }]);
    expect(known()).toEqual({ '/work': ['lib', 'a.ts'] });
    expect([data().openFolders, data().selectedPaths]).toEqual([['/work'], ['/work/a.ts']]);
  });

  it('has what is open and selected in a folder follow its new name', async () => {
    h.send({ type: 'explorer.EDIT_NAME', path: '/work/src' });
    h.send({ type: 'explorer.RENAME_FILE', oldPath: '/work/src', newPath: '/work/app' });
    expect(h.latestAsk('renameFile').event).toEqual({ type: 'renameFile', path: '/work/src', to: '/work/app' });
    await h.latestAsk('renameFile').answer(undefined);

    expect(h.reports).toEqual([{ type: 'EXPLORER_FILES_MOVED', moved: [{ from: '/work/src', to: '/work/app' }] }]);
    expect(known()).toEqual({ '/work': ['lib', 'app', 'a.ts'], '/work/app': ['b.ts'] });
    expect(data()).toMatchObject({
      openFolders: ['/work', '/work/app'],
      selectedPaths: ['/work/a.ts', '/work/app/b.ts'],
      renamingPath: '/work/app',
    });
    // Its place among the others is the backend's to say
    await read({ '/work': ['app/', 'lib/', 'a.ts'], '/work/app': ['b.ts'] });
    expect(known()['/work']).toEqual(['app', 'lib', 'a.ts']);
  });

  it('has several moved at once leave their folders, and the folder they are in read again', async () => {
    openFolders('/work/src', '/work/lib');
    await read({ '/work/src': ['b.ts'], '/work/lib': ['c.ts'] });
    h.send({ type: 'explorer.MOVE_ITEMS', sourcePaths: ['/work/a.ts', '/work/src'], targetDir: '/work/lib' });
    expect(h.latestAsk('moveFiles').event).toEqual({ type: 'moveFiles', paths: ['/work/a.ts', '/work/src'], folder: '/work/lib' });
    const moved = [
      { from: '/work/a.ts', to: '/work/lib/a.ts' },
      { from: '/work/src', to: '/work/lib/src' },
    ];
    await h.latestAsk('moveFiles').answer(moved);

    expect(h.reports).toEqual([{ type: 'EXPLORER_FILES_MOVED', moved }]);
    expect(known()).toEqual({ '/work': ['lib'], '/work/lib': ['c.ts'], '/work/lib/src': ['b.ts'] });
    expect([data().openFolders, data().selectedPaths]).toEqual([['/work', '/work/lib/src', '/work/lib'], []]);
    await read({ '/work': ['lib/'], '/work/lib': ['src/', 'a.ts', 'c.ts'], '/work/lib/src': ['b.ts'] });
    expect(known()['/work/lib']).toEqual(['src', 'a.ts', 'c.ts']);
  });

  it('shows a folder that was made, wherever it is, and has its name be typed', async () => {
    h.send({ type: 'explorer.CREATE_FOLDER', folder: '/work/lib/deep' });
    expect(h.latestAsk('createFolder').event).toEqual({ type: 'createFolder', folder: '/work/lib/deep', name: 'New folder' });
    await h.latestAsk('createFolder').answer('/work/lib/deep/New folder (2)');

    const path = '/work/lib/deep/New folder (2)';
    expect(data()).toMatchObject({ selectedPaths: [path], renamingPath: path, revealPath: path });
    expect(data().openFolders).toEqual(['/work', '/work/src', '/work/lib/deep', '/work/lib']);
    expect(waitedFor().map(({ event }) => event.path)).toEqual(expect.arrayContaining(['/work', '/work/lib', '/work/lib/deep']));
  });

  it('says nothing of a folder that was made in one that is no longer open', async () => {
    h.send({ type: 'explorer.CREATE_FOLDER', folder: '/work' });
    const made = h.latestAsk('createFolder');
    h.send({ type: 'explorer.SET_BASE_DIRECTORY', path: '/other' });
    await made.answer('/work/New folder');
    expect(data()).toMatchObject({ openFolders: ['/other'], selectedPaths: [], renamingPath: null, revealPath: null });
  });

  it('has the folders read again where only some of it was copied, or deleted', async () => {
    h.send({ type: 'explorer.COPY_FILES', sourcePaths: ['/elsewhere/c.ts', '/elsewhere/d.ts'], targetDir: '/work' });
    await h.latestAsk('copyFiles').refuse('Permission denied', { kind: 'file' });
    await read({ '/work': ['lib/', 'src/', 'a.ts', 'c.ts'], '/work/src': ['b.ts'] });
    expect(known()['/work']).toEqual(['lib', 'src', 'a.ts', 'c.ts']);

    h.send({ type: 'explorer.DELETE_FILE', path: '/work/src' });
    await h.latestAsk('deleteFile').refuse('Permission denied', { kind: 'file' });
    await read({ '/work': ['lib/', 'src/', 'a.ts', 'c.ts'] });
    expect(known()['/work/src']).toEqual([]);
  });
});

describe('what other programs change', () => {
  const reading = () => waitedFor().map(({ event }) => event.path);
  const readAll = () => read({ '/work': ['src/', 'a.ts'] });
  const changed = (what: Partial<RepositoryChange>) => {
    const { status = false, diffs = false, ...rest } = what;
    const none = { history: false, stashes: false, worktrees: false, refs: false };
    h.send({ type: 'repository.CHANGED', changed: { ...none, status, diffs, ...rest } });
    return reading();
  };
  beforeEach(async () => {
    connect('/work');
    await readAll();
    openFolders('/work/src');
    await readAll();
  });

  it('is read for as long as the tree is on the screen, and as it is again', async () => {
    expect(changed({ status: true })).toEqual([]);
    h.send({ type: 'explorer.SHOWN' });
    expect(reading()).toEqual(['/work', '/work/src']);
    await readAll();
    expect(changed({ status: true })).toEqual(['/work', '/work/src']);
    await readAll();
    h.send({ type: 'explorer.HIDDEN' });
    expect(changed({ status: true })).toEqual([]);
  });

  it('is read where files may have come or gone, which git doesn’t say of a folder it has nothing of', async () => {
    h.send({ type: 'explorer.SHOWN' });
    await readAll();
    expect(changed({ history: true, refs: true })).toEqual([]);
    expect(changed({ diffs: true, files: ['a.ts'] })).toEqual([]);
    expect(changed({ diffs: true, files: ['a.ts', 'src/'] })).toEqual(['/work', '/work/src']);
    await readAll();
    expect(changed({ diffs: true }), 'of more files than it names').toEqual(['/work', '/work/src']);
  });

  it('is asked after with each read of the folder, for source control looks no further for nobody', async () => {
    expect(told('sourceControl')).toEqual([{ type: 'STATUS_ASKED', directory: '/work' }]);
    h.send({ type: 'explorer.SHOWN' });
    await readAll();
    changed({ status: true });
    await readAll();
    expect(told('sourceControl')).toHaveLength(3);
  });
});

describe('a file that is to be shown', () => {
  const show = (path: string) => h.send({ type: 'explorer.REVEAL_IN_TREE', path });

  it('is selected, with the folders it is in open', async () => {
    connect('/work');
    await read({ '/work': ['deep/'] });
    show('/work/deep/er/a.ts');
    expect(data()).toMatchObject({ selectedPaths: ['/work/deep/er/a.ts'], revealPath: '/work/deep/er/a.ts' });
    expect(data().openFolders.toSorted()).toEqual(['/work', '/work/deep', '/work/deep/er']);

    h.send({ type: 'explorer.CLEAR_REVEAL' });
    expect(data()).toMatchObject({ selectedPaths: ['/work/deep/er/a.ts'], revealPath: null });
  });

  it('is read for, where it was made since its folder was read', async () => {
    connect('/work');
    await read({ '/work': ['src/', 'a.ts'] });
    show('/work/a.ts');
    expect(waitedFor(), 'it is known').toEqual([]);
    show('/work/new/b.ts');
    expect(waitedFor().map(({ event }) => event.path)).toEqual(['/work', '/work/new']);
  });

  it('is nowhere in the tree when it is in another folder, or none is open', () => {
    const shown = (path: string) => {
      show(path);
      return [data().selectedPaths, data().openFolders, data().revealPath];
    };
    expect(shown('/work/a.ts')).toEqual([[], [], null]);
    connect('/work');
    show('/work/a.ts');
    expect(shown('/workshop/a.ts')).toEqual([[], ['/work'], null]);
    expect(shown('/work'), 'nor is the open folder itself').toEqual([[], ['/work'], null]);
  });

  it('is no longer looked for once the person selects something', () => {
    connect('/work');
    show('/work/a.ts');
    h.send({ type: 'explorer.SELECT_ITEMS', paths: ['/work/b.ts'] });
    expect(data()).toMatchObject({ selectedPaths: ['/work/b.ts'], revealPath: null });
  });
});
