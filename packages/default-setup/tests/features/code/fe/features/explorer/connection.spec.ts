import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { explorerState } from '#features/code/fe/features/explorer/state.ts';
import { startMachine } from '../../_support/asks.ts';

const EXPLORER_REPORTS = [
  'EXPLORER_LOADING',
  'EXPLORER_LISTED',
  'EXPLORER_FILE_READ',
  'EXPLORER_FILE_CHANGED',
  'EXPLORER_FILE_SAVED',
  'EXPLORER_FILE_DELETED',
  'EXPLORER_FILE_SAVE_FAILED',
  'EXPLORER_FILES_MOVED',
  'EXPLORER_ERROR',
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

it('shows why a file ask was not done, and drops the tab of a file that has gone', async () => {
  h.send({ type: 'explorer.OPEN_FILE', path: '/work/locked' });
  await h.latestAsk('readFile').refuse('Permission denied', { kind: 'file', code: 'PERMISSION_DENIED', path: '/work/locked' });
  expect(h.reportsOf('EXPLORER_ERROR').at(-1)).toEqual({ type: 'EXPLORER_ERROR', message: 'Permission denied' });

  h.send({ type: 'explorer.OPEN_FILE', path: '/work/gone' });
  await h.asksOf('readFile')[1]!.refuse('No such file', { kind: 'file', code: 'NOT_FOUND', path: '/work/gone' });
  expect(h.reportsOf('EXPLORER_ERROR').at(-1)).toEqual({ type: 'EXPLORER_ERROR', message: 'No such file', notFoundPath: '/work/gone' });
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

it('shows an opened file in the tree with its folders open, and one outside the folder, or opened with none, nowhere in it', async () => {
  const opened = async (path: string) => {
    h.send({ type: 'explorer.OPEN_FILE', path });
    await h.latestAsk('readFile').answer({ path, content: '', size: 0, version: '1' });
    const { selectedPaths, expandedDirs } = h.read().data;
    return { selectedPaths, expanded: Object.keys(expandedDirs) };
  };
  expect(await opened('/work/deep/er/a.ts')).toEqual({ selectedPaths: [], expanded: [] });

  h.send({ type: 'CODE_STARTED', data: { baseDirectory: '/work' } });
  const expanded = ['/work/deep/er', '/work/deep', '/work'];
  expect(await opened('/work/deep/er/a.ts')).toEqual({ selectedPaths: ['/work/deep/er/a.ts'], expanded });
  expect(await opened('/workshop/a.ts')).toEqual({ selectedPaths: [], expanded });
});

describe('an open file', () => {
  const FILE = '/work/a.ts';
  const file = (version: string, content = version) => ({ path: FILE, kind: 'text', content, size: content.length, version });
  /** The versions of it that are waited on to be another, one wait for each */
  const waits = () => h.asksOf('waitForChange').flatMap(({ stopped, ended, event }) => (stopped || ended ? [] : [event.version]));
  const open = async () => {
    h.send({ type: 'explorer.OPEN_FILE', path: FILE });
    await h.latestAsk('readFile').answer(file('one'));
  };

  it('is read again when another version of it is on disk, and waited for from there', async () => {
    await open();
    expect(waits()).toEqual(['one']);

    await h.latestAsk('waitForChange').answer('two');
    expect(h.reportsOf('EXPLORER_FILE_CHANGED')).toEqual([{ type: 'EXPLORER_FILE_CHANGED', path: FILE }]);
    await h.latestAsk('readFile').answer(file('two'));

    expect(h.reportsOf('EXPLORER_FILE_READ').at(-1)).toMatchObject({ reason: 'refresh', file: { content: 'two' } });
    expect(waits()).toEqual(['two']);
  });

  it('is waited for from the version that could not be read, and not read again for it', async () => {
    await open();
    await h.latestAsk('waitForChange').answer('too large');
    await h.latestAsk('readFile').refuse('File too large (max 10MB)', { kind: 'file', code: 'FILE_TOO_LARGE', path: FILE });

    expect(waits()).toEqual(['too large']);
    expect(h.asksOf('readFile')).toHaveLength(2);
  });

  it('is waited for again by a window that is connected again, and no longer once it is closed', async () => {
    await open();
    await h.latestAsk('waitForChange').refuse('The connection ended', { kind: 'disconnected' });
    expect(waits()).toEqual([]);

    h.send({ type: 'CODE_STARTED', data: { baseDirectory: '/work' } });
    expect(waits()).toEqual(['one']);

    h.send({ type: 'explorer.CLOSE_FILE', path: FILE });
    expect(waits()).toEqual([]);
    h.send({ type: 'CODE_STARTED', data: { baseDirectory: '/work' } });
    expect(waits()).toEqual([]);
    expect(h.asksOf('readFile'), 'nothing was read for any of it').toHaveLength(1);
  });
});
