// What the search across everything finds in Code: the files of the folder it is over, over a real one.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { SearchHit } from '@apackdev/sdk/define';
import { resetTestData, startApp } from '@apackdev/testing/harness';
import { create, query } from '#generated/ears.ts';
import { REMEMBERED } from '#features/code/be/recent-files.ts';
import { answered } from '../../../_support/asks.ts';

let folder: string;
let app: Awaited<ReturnType<typeof startApp>>;
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  folder = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'find-files-')));
  app = await startApp({ systems: ['code', 'sourceControl'] });
});
afterEach(async () => {
  vi.useRealTimers();
  await app.stop();
  resetTestData();
  fs.rmSync(folder, { recursive: true, force: true });
});

const at = (file: string) => path.join(folder, ...file.split('/'));
function write(...files: string[]) {
  for (const file of files) {
    fs.mkdirSync(path.dirname(at(file)), { recursive: true });
    fs.writeFileSync(at(file), '');
  }
}
async function openFolder(of = folder) {
  app.send('code', { type: 'SET_BASE_DIRECTORY', path: of });
  await app.settle();
}
const search = async (text: string, limit = 10) => (await answered(app.ask('code', 'search', { text, limit }))) as SearchHit[];
const names = async (text: string, limit?: number) => (await search(text, limit)).map(({ title }) => title);
/** Opens a file a second after the one before */
function opened(file: string) {
  vi.setSystemTime(Date.now() + 1000);
  return answered(app.ask('code', 'fileOpened', { path: at(file) }));
}

it('finds a file of the open folder by its name and its folder, and opens it where it is', async () => {
  write('src/window/frame.ts', 'src/window/frame.spec.ts', 'README.md');
  await openFolder();

  expect((await search('window frame'))[0]).toEqual({
    id: at('src/window/frame.ts'),
    title: 'frame.ts',
    titleMarks: [[0, 5]],
    detail: 'src/window',
    detailMarks: [[4, 10]],
    open: { type: 'explorer.OPEN_FILE', path: at('src/window/frame.ts') },
  });
  expect(await search('readme')).toEqual([
    {
      id: at('README.md'),
      title: 'README.md',
      titleMarks: [[0, 6]],
      open: { type: 'explorer.OPEN_FILE', path: at('README.md') },
    },
  ]);
  expect(await names('frame', 1)).toEqual(['frame.ts']);
});

it('finds nothing without a folder, and nothing of the one that was left', async () => {
  write('one/here.ts', 'two/there.ts');
  expect(await names('here')).toEqual([]);

  await openFolder(at('one'));
  expect(await names('here')).toEqual(['here.ts']);
  await openFolder(at('two'));
  expect(await names('here')).toEqual(['there.ts']);
});

it('has the files opened last first, before anything is typed and among equals', async () => {
  write('a/page.ts', 'b/page.ts', 'c/page.ts', 'c/other.ts');
  await openFolder();
  await opened('b/page.ts');
  await opened('c/page.ts');
  await opened('b/page.ts');

  const places = async (text: string) => (await search(text)).map(({ id }) => path.relative(folder, id));
  expect((await places('')).slice(0, 2)).toEqual([path.join('b', 'page.ts'), path.join('c', 'page.ts')]);
  expect(await places('')).toHaveLength(4);
  expect(await places('page')).toEqual(['b', 'c', 'a'].map((name) => path.join(name, 'page.ts')));
});

it('leaves out one that was opened and is gone, and one of another folder', async () => {
  write('in/kept.ts', 'in/gone.ts', 'out/kept.ts');
  await openFolder(at('in'));
  for (const file of ['in/kept.ts', 'in/gone.ts', 'out/kept.ts']) await opened(file);
  fs.unlinkSync(at('in/gone.ts'));

  expect((await search('')).map(({ id }) => id)).toEqual([at('in/kept.ts')]);
});

it('remembers each file once, and forgets those opened longest ago', async () => {
  for (let index = 0; index < REMEMBERED; index++) create('RecentFile', { path: `/before/${index}`, openedAt: index });
  await opened('one.ts');
  await opened('one.ts');

  const remembered = query('RecentFile').pick(['path']);
  expect(remembered).toHaveLength(REMEMBERED);
  expect(remembered.filter((row) => row.path === at('one.ts'))).toHaveLength(1);
  expect(remembered.some((row) => row.path === '/before/0')).toBe(false);
  expect(remembered.some((row) => row.path === '/before/1')).toBe(true);
});
