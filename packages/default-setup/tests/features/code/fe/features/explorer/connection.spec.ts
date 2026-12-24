import { afterEach, beforeEach, expect, it } from 'vitest';
import { explorerState } from '#features/code/fe/features/explorer/state.ts';
import { startMachine } from '../../_support/asks.ts';

const EXPLORER_REPORTS = [
  'EXPLORER_FILE_DELETED',
  'EXPLORER_FILES_MOVED',
  'EXPLORER_BASE_DIRECTORY_SET',
  'EXPLORER_QUICK_OPEN_RESULTS',
  'EXPLORER_QUICK_OPEN_ERROR',
] as const;

const startExplorer = () => startMachine(explorerState, { reports: EXPLORER_REPORTS });
let h: ReturnType<typeof startExplorer>;

beforeEach(() => {
  h = startExplorer();
});
afterEach(() => h.stop());

/** What the explorer asked the code system, in order */
const asked = () => h.made.map(({ event }) => event);

it('reads the connected directory without turning restoration into a settings change', () => {
  h.send({ type: 'CODE_STARTED', data: { baseDirectory: '/work' } });
  expect(h.read().data.baseDirectory).toBe('/work');
  expect(asked()).toEqual([{ type: 'listFolder', path: '/work' }]);
  h.send({ type: 'CODE_STARTED', data: { baseDirectory: '/work' } });
  expect(asked()).toEqual([
    { type: 'listFolder', path: '/work' },
    { type: 'listFolder', path: '/work' },
  ]);
  expect(h.tells, 'and nothing is sent that would change a setting').toEqual([]);
});

it('clears the previous tree when reconnecting without a directory', async () => {
  h.send({ type: 'CODE_STARTED', data: { baseDirectory: '/work' } });
  await h.latestAsk('listFolder').answer([{ name: 'file', path: '/work/file', type: 'file' }]);
  expect(h.read().data.rootFiles).toHaveLength(1);
  h.reset();
  h.send({ type: 'CODE_STARTED', data: { baseDirectory: null } });
  expect(h.read().data.rootFiles).toEqual([]);
  expect(h.read().data.baseDirectory).toBe('');
  expect(h.made).toEqual([]);
});

it('still sends an explicit directory selection to the backend', () => {
  h.send({ type: 'explorer.SET_BASE_DIRECTORY', path: '/selected' });
  expect(h.tells).toEqual([{ to: 'default-setup/code', event: { type: 'SET_BASE_DIRECTORY', path: '/selected' } }]);
});

it('keeps the tree of the open folder when that folder is selected again', async () => {
  h.send({ type: 'CODE_STARTED', data: { baseDirectory: '/work' } });
  await h.latestAsk('listFolder').answer([{ name: 'file', path: '/work/file', type: 'file' }]);
  h.send({ type: 'explorer.SET_BASE_DIRECTORY', path: '/work' });
  expect(h.read().data.rootFiles).toHaveLength(1);
});

it('takes each listing asked for at once into its own folder, and holds none of the asks once they end', async () => {
  h.send({ type: 'explorer.EXPAND_DIRECTORY', path: '/work/a' });
  h.send({ type: 'explorer.EXPAND_DIRECTORY', path: '/work/b' });
  expect(Object.keys(h.read().data.loadingDirs)).toEqual(['/work/a', '/work/b']);

  // Answered in the other order than asked
  await h.asksOf('listFolder')[1]!.answer([{ name: 'b', path: '/work/b/b', type: 'file' }]);
  await h.asksOf('listFolder')[0]!.answer([]);

  const { dirContents, loadingDirs } = h.read().data;
  expect(dirContents).toEqual({ '/work/a': [], '/work/b': [{ name: 'b', path: '/work/b/b', type: 'file' }] });
  expect(Object.keys(loadingDirs)).toEqual([]);
  expect(h.read().pending.list, 'an ask that ended is no longer pending').toEqual({});
});

it('stops showing a folder as loading when its listing is refused, whether or not the refusal names it', async () => {
  h.send({ type: 'explorer.EXPAND_DIRECTORY', path: '/work/a' });
  h.send({ type: 'explorer.EXPAND_DIRECTORY', path: '/work/b' });
  await h.asksOf('listFolder')[0]!.refuse('Permission denied', { kind: 'file', code: 'PERMISSION_DENIED', path: '/work/a' });
  expect(Object.keys(h.read().data.loadingDirs)).toEqual(['/work/b']);
  await h.asksOf('listFolder')[1]!.refuse('The code system is not running', { kind: 'unavailable' });
  expect(Object.keys(h.read().data.loadingDirs)).toEqual([]);
});

it('says why what was asked last was not done, until something else is', async () => {
  h.send({ type: 'explorer.CREATE_DIRECTORY', path: '/work/new' });
  await h.latestAsk('createFolder').refuse('Permission denied', { kind: 'file', code: 'PERMISSION_DENIED', path: '/work/new' });
  expect(h.read().data.error).toBe('Permission denied');

  h.send({ type: 'explorer.EXPAND_DIRECTORY', path: '/work/a' });
  await h.latestAsk('listFolder').answer([]);
  expect(h.read().data.error).toBeNull();
});

it('tells the surface what is gone and what is somewhere else, so that its tabs follow', async () => {
  h.send({ type: 'explorer.DELETE_FILE', path: '/work/a.ts' });
  await h.latestAsk('deleteFile').answer(undefined);
  expect(h.reportsOf('EXPLORER_FILE_DELETED')).toEqual([{ type: 'EXPLORER_FILE_DELETED', path: '/work/a.ts' }]);

  h.send({ type: 'explorer.RENAME_FILE', oldPath: '/work/b.ts', newPath: '/work/c.ts' });
  await h.latestAsk('renameFile').answer(undefined);
  h.send({ type: 'explorer.MOVE_ITEMS', sourcePaths: ['/work/c.ts', '/work/d'], targetDir: '/work/src' });
  const moved = [
    { from: '/work/c.ts', to: '/work/src/c.ts' },
    { from: '/work/d', to: '/work/src/d' },
  ];
  await h.latestAsk('moveFiles').answer(moved);
  expect(h.reportsOf('EXPLORER_FILES_MOVED')).toEqual([
    { type: 'EXPLORER_FILES_MOVED', moved: [{ from: '/work/b.ts', to: '/work/c.ts' }] },
    { type: 'EXPLORER_FILES_MOVED', moved },
  ]);
});

it('lists every file for quick open in a state of its own, where a newer listing replaces the one under way', async () => {
  h.send({ type: 'explorer.QUICK_OPEN_SEARCH', baseDirectory: '/work' });
  expect(h.read().at).toBe('findingFiles');
  h.send({ type: 'explorer.QUICK_OPEN_SEARCH', baseDirectory: '/other' });
  expect(h.asksOf('findFiles')[0]!.stopped, 'the first is no longer waited for').toBe(true);

  await h.asksOf('findFiles')[1]!.answer(['/other/deep/x.ts', '/other/y']);
  expect(h.asksOf('findFiles')[1]!.event).toEqual({ type: 'findFiles', folder: '/other' });
  expect(h.reportsOf('EXPLORER_QUICK_OPEN_RESULTS').at(-1)).toEqual({
    type: 'EXPLORER_QUICK_OPEN_RESULTS',
    results: [
      { path: '/other/deep/x.ts', relativePath: 'deep/x.ts', name: 'x.ts' },
      { path: '/other/y', relativePath: 'y', name: 'y' },
    ],
  });
  expect(h.read().at).toBe('idle');
});

it('shows a file in the tree with its folders open, and one outside the folder, or shown with none open, nowhere in it', () => {
  const shown = (path: string) => {
    h.send({ type: 'explorer.REVEAL_IN_TREE', path });
    const { selectedPaths, expandedDirs } = h.read().data;
    return { selectedPaths, expanded: Object.keys(expandedDirs) };
  };
  expect(shown('/work/deep/er/a.ts')).toEqual({ selectedPaths: [], expanded: [] });

  h.send({ type: 'CODE_STARTED', data: { baseDirectory: '/work' } });
  const expanded = ['/work/deep/er', '/work/deep', '/work'];
  expect(shown('/work/deep/er/a.ts')).toEqual({ selectedPaths: ['/work/deep/er/a.ts'], expanded });
  expect(shown('/workshop/a.ts')).toEqual({ selectedPaths: [], expanded });
});
