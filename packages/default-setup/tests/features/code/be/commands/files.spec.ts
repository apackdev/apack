// What is asked about files, over a real folder: a file named as git names it is found from the top of its checkout,
// which is above the open folder when that is a folder inside one, and a move of several files is one that happens or not.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { resetTestData, startApp } from '@apackdev/tools/testing/harness';
import { userChangesSince } from '#features/code/be/services/user-changes.ts';
import { answered, refused } from '../../../../_support/asks.ts';

const dirs: string[] = [];
let app: Awaited<ReturnType<typeof startApp>> | undefined;
beforeEach(async () => {
  app = await startApp({ systems: [] });
});
afterEach(async () => {
  await app?.stop();
  app = undefined;
  resetTestData();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const ask = (name: string, args?: object) => app!.ask('code', name, args);

function temporaryDirectory(): string {
  const directory = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'explorer-')));
  dirs.push(directory);
  return directory;
}

describe('a file named as git names it', () => {
  /** A checkout with a file in a folder inside it, `packages/app/a.txt` */
  async function checkout() {
    const top = temporaryDirectory();
    await execFileWhileWorking('git', ['init', '--quiet', top]);
    const inside = path.join(top, 'packages', 'app');
    fs.mkdirSync(inside, { recursive: true });
    const file = path.join(inside, 'a.txt');
    fs.writeFileSync(file, 'one\n');
    return { top, inside, file };
  }

  it('is written where it is, with a folder inside the checkout open', async () => {
    const { inside, file } = await checkout();

    const written = await answered(ask('writeFile', { path: 'packages/app/a.txt', content: 'two\n', checkoutOf: inside }));

    expect(written).toBe(file);
    expect(fs.readFileSync(file, 'utf-8')).toBe('two\n');
    expect(fs.readdirSync(inside)).toEqual(['a.txt']);
  });

  const placeOf = (named: string, checkoutOf: string) => answered(ask('resolvePath', { path: named, checkoutOf }));

  it('is found with a folder inside the checkout open or the whole of it, one that is no longer there included', async () => {
    const { top, inside, file } = await checkout();

    for (const checkoutOf of [inside, top]) {
      expect(await placeOf('packages/app/a.txt', checkoutOf)).toBe(file);
      expect(await placeOf('deleted/b.txt', checkoutOf)).toBe(path.join(top, 'deleted', 'b.txt'));
    }
  });

  it('is found through a link to a folder inside the checkout', async () => {
    const { inside, file } = await checkout();
    const link = path.join(temporaryDirectory(), 'linked');
    fs.symlinkSync(inside, link, 'dir');

    expect(await placeOf('packages/app/a.txt', link)).toBe(file);
  });

  it('is refused where there is no checkout to look in', async () => {
    const directory = temporaryDirectory();

    expect(await refused(ask('writeFile', { path: 'a.txt', content: '', checkoutOf: directory }))).toMatchObject({
      kind: 'file',
      code: 'INVALID_PATH',
      message: expect.stringContaining(directory),
    });
    expect(fs.readdirSync(directory)).toEqual([]);
  });
});

it('does not make a file git named again where it is no longer', async () => {
  const top = temporaryDirectory();
  await execFileWhileWorking('git', ['init', '--quiet', top]);

  const refusal = await refused(ask('writeFile', { path: 'moved/a.txt', content: 'typed', checkoutOf: top }));

  expect(refusal).toMatchObject({ kind: 'file', code: 'NOT_FOUND' });
  expect(fs.readdirSync(top)).toEqual(['.git']);
});

it('moves a folder and what is in it once, when both were picked', async () => {
  const directory = temporaryDirectory();
  const at = (...parts: string[]) => path.join(directory, ...parts);
  for (const folder of ['picked', 'into']) fs.mkdirSync(at(folder));
  fs.writeFileSync(at('picked', 'a.txt'), 'a');

  const moved = await answered(ask('moveFiles', { paths: [at('picked'), at('picked', 'a.txt')], folder: at('into') }));

  expect(moved).toEqual([{ from: at('picked'), to: at('into', 'picked') }]);
  expect(fs.readFileSync(at('into', 'picked', 'a.txt'), 'utf-8')).toBe('a');
});

it('moves none of several files when one of them would land on a file that is there', async () => {
  const directory = temporaryDirectory();
  const at = (...parts: string[]) => path.join(directory, ...parts);
  fs.mkdirSync(at('into'));
  for (const file of ['free.txt', 'taken.txt', 'into/taken.txt']) fs.writeFileSync(at(file), file);

  const refusal = await refused(ask('moveFiles', { paths: [at('free.txt'), at('taken.txt')], folder: at('into') }));

  expect(refusal).toMatchObject({ kind: 'file', message: expect.stringContaining(at('into', 'taken.txt')) });
  expect(fs.readdirSync(directory).sort()).toEqual(['free.txt', 'into', 'taken.txt']);
  expect(fs.readFileSync(at('into', 'taken.txt'), 'utf-8')).toBe('into/taken.txt');
});

it('moves none of several when one is the folder they are moved into, or holds it', async () => {
  const directory = temporaryDirectory();
  const at = (...parts: string[]) => path.join(directory, ...parts);
  fs.mkdirSync(at('folder', 'inner'), { recursive: true });
  fs.writeFileSync(at('a.txt'), 'a');

  for (const folder of [at('folder'), at('folder', 'inner')]) {
    await refused(ask('moveFiles', { paths: [at('a.txt'), at('folder')], folder }));
    expect(fs.existsSync(at('a.txt'))).toBe(true);
  }
});

it('moves none of several files when two of them have one name', async () => {
  const directory = temporaryDirectory();
  const at = (...parts: string[]) => path.join(directory, ...parts);
  for (const folder of ['one', 'two', 'into']) fs.mkdirSync(at(folder));
  for (const file of ['one/a.txt', 'two/a.txt']) fs.writeFileSync(at(file), file);

  await refused(ask('moveFiles', { paths: [at('one', 'a.txt'), at('two', 'a.txt')], folder: at('into') }));

  expect(fs.readdirSync(at('into'))).toEqual([]);
  expect(fs.existsSync(at('one', 'a.txt')) && fs.existsSync(at('two', 'a.txt'))).toBe(true);
});

it('notes each file the user changes, wherever it was and is, for a turn of an agent running beside them', async () => {
  const directory = temporaryDirectory();
  const at = (...parts: string[]) => path.join(directory, ...parts);
  fs.mkdirSync(at('into'));
  for (const file of ['written', 'renamed', 'moved', 'copied', 'deleted', 'read']) fs.writeFileSync(at(file), file);
  /** What of this folder the user is noted to have changed, whenever that was */
  const noted = () =>
    userChangesSince(0)
      .filter((file) => file.startsWith(directory))
      .map((file) => path.relative(directory, file))
      .sort();

  await answered(ask('readFile', { path: at('read') }));
  await refused(ask('moveFiles', { paths: [at('gone')], folder: at('into') }));
  expect(noted()).toEqual([]);

  await answered(ask('writeFile', { path: at('written'), content: 'mine' }));
  await answered(ask('renameFile', { path: at('renamed'), to: at('named') }));
  await answered(ask('moveFiles', { paths: [at('moved')], folder: at('into') }));
  await answered(ask('copyFiles', { paths: [at('copied')], folder: at('into') }));
  await answered(ask('deleteFile', { path: at('deleted') }));
  await answered(ask('createFolder', { folder: directory, name: 'created' }));

  expect(noted()).toEqual(['created', 'deleted', 'into/copied', 'into/moved', 'moved', 'named', 'renamed', 'written']);
});

it('refuses a path that does not say where it starts', async () => {
  for (const path of ['a.txt', './a.txt', '']) {
    expect(await refused(ask('readFile', { path }))).toMatchObject({ kind: 'file', code: 'INVALID_PATH', path });
  }
});

it('refuses one among others or as the place to put a file, and has done nothing then', async () => {
  const directory = temporaryDirectory();
  const file = path.join(directory, 'a.txt');
  const folder = path.join(directory, 'into');
  fs.writeFileSync(file, '');
  fs.mkdirSync(folder);

  for (const [name, args] of [
    ['renameFile', { path: file, to: 'b.txt' }],
    ['moveFiles', { paths: [file, 'b.txt'], folder }],
    ['copyFiles', { paths: [file, 'b.txt'], folder }],
  ] as const) {
    expect(await refused(ask(name, args)), name).toMatchObject({ kind: 'file', code: 'INVALID_PATH', path: 'b.txt' });
  }
  expect(fs.readdirSync(directory).sort()).toEqual(['a.txt', 'into']);
  expect(fs.readdirSync(folder)).toEqual([]);
});

it('copies a file under a name that is free: its own, or that with a number', async () => {
  const directory = temporaryDirectory();
  const at = (...parts: string[]) => path.join(directory, ...parts);
  fs.mkdirSync(at('into'));
  for (const file of ['a.b.txt', 'into/a.b (1).txt']) fs.writeFileSync(at(file), file);

  for (const _copy of ['its own name', 'the first number is taken']) {
    await answered(ask('copyFiles', { paths: [at('a.b.txt')], folder: at('into') }));
  }

  expect(fs.readdirSync(at('into')).sort()).toEqual(['a.b (1).txt', 'a.b (2).txt', 'a.b.txt']);
  expect(fs.readFileSync(at('into', 'a.b (1).txt'), 'utf-8')).toBe('into/a.b (1).txt');
});

it('copies a folder with all that is in it, its links as they are written, beside one that has its name', async () => {
  const directory = temporaryDirectory();
  const at = (...parts: string[]) => path.join(directory, ...parts);
  fs.mkdirSync(at('from', 'lib.old', 'deep', 'empty'), { recursive: true });
  fs.writeFileSync(at('from', 'lib.old', 'deep', 'a.txt'), 'a');
  fs.symlinkSync(path.join('deep', 'a.txt'), at('from', 'lib.old', 'link.txt'));
  fs.mkdirSync(at('into', 'lib.old'), { recursive: true });

  const copy = (folder: string) => answered(ask('copyFiles', { paths: [at('from', 'lib.old')], folder }));
  await copy(at('into'));
  await copy(at('from'));

  for (const copied of [at('into', 'lib.old (2)'), at('from', 'lib.old (2)')]) {
    expect(fs.readdirSync(copied, { recursive: true }).sort(), copied).toEqual(
      ['deep', path.join('deep', 'a.txt'), path.join('deep', 'empty'), 'link.txt'].sort(),
    );
    expect(fs.readlinkSync(path.join(copied, 'link.txt'))).toBe(path.join('deep', 'a.txt'));
  }
  expect(fs.readdirSync(at('into', 'lib.old')), 'the one that was there').toEqual([]);

  fs.symlinkSync(at('from', 'lib.old'), at('shortcut'), 'dir');
  await answered(ask('copyFiles', { paths: [at('shortcut')], folder: at('into') }));
  expect(fs.lstatSync(at('into', 'shortcut')).isDirectory(), 'what a link to a folder leads to').toBe(true);
  expect(fs.readdirSync(at('into', 'shortcut')).sort()).toEqual(['deep', 'link.txt']);
});

it('copies no folder into itself or one inside it, also by the way of a link, and has made nothing then', async () => {
  const directory = temporaryDirectory();
  const at = (...parts: string[]) => path.join(directory, ...parts);
  fs.mkdirSync(at('lib', 'deep'), { recursive: true });
  fs.symlinkSync(at('lib', 'deep'), at('way-in'), 'dir');

  for (const folder of [at('lib'), at('lib', 'deep'), at('way-in')]) {
    expect(await refused(ask('copyFiles', { paths: [at('lib')], folder })), folder).toMatchObject({
      kind: 'file',
      message: "A folder can't be copied into itself or a folder inside it",
    });
  }
  expect(fs.readdirSync(at('lib'), { recursive: true })).toEqual(['deep']);
});

it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('leaves nothing of a folder that could not all be copied', async () => {
  const directory = temporaryDirectory();
  const at = (...parts: string[]) => path.join(directory, ...parts);
  fs.mkdirSync(at('lib'));
  fs.mkdirSync(at('into'));
  fs.writeFileSync(at('lib', 'a.txt'), 'a');
  fs.writeFileSync(at('lib', 'locked.txt'), 'locked', { mode: 0o000 });

  expect(await refused(ask('copyFiles', { paths: [at('lib')], folder: at('into') }))).toMatchObject({
    kind: 'file',
    code: 'PERMISSION_DENIED',
    path: at('lib'),
  });
  expect(fs.readdirSync(at('into'))).toEqual([]);
});

it('makes a folder under a name that is free, which it answers, and never takes one that is there for the new one', async () => {
  const directory = temporaryDirectory();
  fs.mkdirSync(path.join(directory, 'New folder'));
  fs.writeFileSync(path.join(directory, 'New folder (2)'), 'a file');

  const make = (folder: string) => ask('createFolder', { folder, name: 'New folder' });
  expect(await answered(make(directory))).toBe(path.join(directory, 'New folder (3)'));
  expect(await answered(make(path.join(directory, 'New folder')))).toBe(path.join(directory, 'New folder', 'New folder'));
  expect(await refused(make(path.join(directory, 'gone')))).toMatchObject({ kind: 'file', code: 'NOT_FOUND' });
  expect(await refused(make('gone'))).toMatchObject({ kind: 'file', code: 'INVALID_PATH', path: 'gone' });
  expect(fs.readdirSync(directory).sort()).toEqual(['New folder', 'New folder (2)', 'New folder (3)']);
});

it('deletes a link to a folder, and leaves what is in the folder', async () => {
  const directory = temporaryDirectory();
  const at = (...parts: string[]) => path.join(directory, ...parts);
  fs.mkdirSync(at('folder'));
  fs.writeFileSync(at('folder', 'a.txt'), 'a');
  fs.symlinkSync(at('folder'), at('link'), 'dir');

  await answered(ask('deleteFile', { path: at('link') }));
  expect(fs.readdirSync(directory)).toEqual(['folder']);
  expect(fs.readdirSync(at('folder'))).toEqual(['a.txt']);

  await answered(ask('deleteFile', { path: at('folder') }));
  expect(fs.readdirSync(directory)).toEqual([]);
});
