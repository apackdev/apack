// What is done to the files of a linked folder. They are the user's own, and none of this can be undone.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createFile,
  createFolder,
  directoryAt,
  listFiles,
  moveFiles,
  readText,
  renameFile,
  underFreeName,
  whereIs,
  writeText,
} from '#features/pages/disk.ts';
import { userChangesSince } from '#features/code/be/services/user-changes.ts';
import { filesIn, folderOf } from '../../_support/folders.ts';

/** A folder that stands for another disk: what is in it says so, and nothing is renamed into it or out of it */
const other = vi.hoisted(() => {
  // The setup has read the module with the whole pack, over the disk as it is
  vi.resetModules();
  return { disk: undefined as string | undefined, saysSo: true };
});
vi.mock('node:fs/promises', async (importOriginal) => {
  const real = await importOriginal<typeof import('node:fs/promises')>();
  const isThere = (file: unknown) => other.disk !== undefined && String(file).startsWith(other.disk);
  const onItsDisk = (read: typeof real.stat) => async (file: string) => {
    const stats = await read(file);
    if (isThere(file) && other.saysSo) stats.dev = -1;
    return stats;
  };
  return {
    ...real,
    stat: onItsDisk(real.stat),
    lstat: onItsDisk(real.lstat as typeof real.stat),
    async rename(from: string, to: string) {
      if (isThere(from) !== isThere(to)) throw Object.assign(new Error(`EXDEV: cross-device link not permitted`), { code: 'EXDEV' });
      await real.rename(from, to);
    },
  };
});

afterEach(() => {
  other.disk = undefined;
  other.saysSo = true;
});

const refused = (kind: string, words: string) => ({ name: 'DiskError', kind, message: expect.stringContaining(words) });

describe('what is in a folder', () => {
  it('is its folders, then its files, by name, with what opens each', async () => {
    const folder = folderOf({
      'note 10.md': '',
      'note 2.md': '',
      'Plan.TXT': '',
      'photo.png': '',
      '.hidden': '',
      'zoo/deep/a.md': '',
      'art/': '',
    });
    expect((await listFiles(folder)).map(({ name, kind }) => [name, kind])).toEqual([
      ['art', 'folder'],
      ['zoo', 'folder'],
      ['note 2.md', 'markdown'],
      ['note 10.md', 'markdown'],
      ['photo.png', 'other'],
      ['Plan.TXT', 'text'],
    ]);
    expect(await listFiles(folder, 'zoo/deep')).toEqual([
      {
        file: 'zoo/deep/a.md',
        name: 'a.md',
        kind: 'markdown',
        path: path.join(folder, 'zoo', 'deep', 'a.md'),
        size: 0,
        changedAt: expect.any(Number),
      },
    ]);
  });

  it('says how large each file is, and when each was changed', async () => {
    const folder = folderOf({ 'a.md': 'twelve bytes', 'sub/': '' });
    for (const [name, seconds] of [
      ['a.md', 1000],
      ['sub', 2000],
    ] as const) {
      fs.utimesSync(path.join(folder, name), seconds, seconds);
    }
    expect((await listFiles(folder)).map(({ name, size, changedAt }) => [name, size, changedAt])).toEqual([
      ['sub', undefined, 2_000_000],
      ['a.md', 12, 1_000_000],
    ]);
  });

  it.skipIf(process.platform === 'win32')('shows a link as what it leads to, and one that leads nowhere as a file', async () => {
    const folder = folderOf({ 'real/a.md': '' });
    fs.symlinkSync(path.join(folder, 'real'), path.join(folder, 'linked'));
    fs.symlinkSync(path.join(folder, 'missing.md'), path.join(folder, 'lost.md'));
    const listed = await listFiles(folder);
    expect(listed.map(({ name, kind }) => [name, kind])).toEqual([
      ['linked', 'folder'],
      ['real', 'folder'],
      ['lost.md', 'markdown'],
    ]);
    expect(listed.at(-1), 'nothing is known of it').not.toHaveProperty('changedAt');
  });

  it('is refused when the folder is gone', async () => {
    const folder = folderOf();
    await expect(listFiles(folder, 'was here')).rejects.toMatchObject(refused('not-found', '“was here”'));
    await expect(listFiles(path.join(folder, 'moved'))).rejects.toMatchObject(refused('not-found', '“moved”'));
  });

  // A folder nobody may read is not one for the user that owns everything, and Windows has no such mode
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('is refused where it may not be read', async () => {
    const folder = folderOf();
    fs.chmodSync(folder, 0o000);
    await expect(listFiles(folder)).rejects.toMatchObject(refused('no-access', "don't have permission"));
  });

  it('is nothing on another drive, where Windows has several', async () => {
    vi.resetModules();
    vi.doMock('node:path', () => ({ ...path.win32, default: path.win32 }));
    const { isWithin } = await import('#features/pages/disk.ts');
    vi.doUnmock('node:path');
    expect(
      ['C:\\notes', 'c:\\Notes\\in\\a.md', 'C:\\notes\\..a.md', 'C:\\notes 2', 'D:\\notes', 'D:\\'].map((there) =>
        isWithin('C:\\notes', there),
      ),
    ).toEqual([true, true, true, false, false, false]);
  });

  it('is nothing outside it', async () => {
    const folder = folderOf({ 'in/a.md': 'a' });
    for (const outside of ['..', '../other', 'in/../../other', path.resolve(folder, '..')]) {
      expect(() => whereIs(folder, outside)).toThrow('outside the folder');
    }
    expect(whereIs(folder, 'in/../..still inside')).toBe(path.join(folder, '..still inside'));
    await expect(readText(path.join(folder, 'in'), '../in/../../x')).rejects.toMatchObject(refused('invalid', 'outside'));
  });
});

describe('the text of a file', () => {
  it('is what a page shows, and is written back into the file as it is', async () => {
    const folder = folderOf({ 'a.md': '\uFEFF---\r\ntitle: A # mine\r\n---\r\n\r\none\r\ntwo\r\n\r\n', 'b.txt': 'one\n\n', 'c.md': '' });
    expect(await readText(folder, 'a.md')).toEqual({ head: '\uFEFF---\ntitle: A # mine\n---\n\n', text: 'one\ntwo' });
    await writeText(folder, 'a.md', 'text', 'one\ntwo\nthree', 'one\ntwo');
    expect(filesIn(folder)['a.md']).toBe('\uFEFF---\r\ntitle: A # mine\r\n---\r\n\r\none\r\ntwo\r\nthree\r\n\r\n');
    await writeText(folder, 'a.md', 'head', '---\ntitle: B\n---\n', '\uFEFF---\ntitle: A # mine\n---\n\n');
    expect(filesIn(folder)['a.md']).toBe('---\r\ntitle: B\r\n---\r\none\r\ntwo\r\nthree\r\n\r\n');

    expect(await readText(folder, 'b.txt'), 'every line of it, when it is plain text').toEqual({ head: '', text: 'one\n\n' });
    await writeText(folder, 'b.txt', 'text', 'one', 'one\n\n');
    expect(filesIn(folder)['b.txt']).toBe('one');

    await writeText(folder, 'c.md', 'text', 'new', '');
    expect(filesIn(folder)['c.md'], 'a new one ends its last line').toBe('new\n');
    await writeText(folder, 'c.md', 'text', '', 'new');
    expect(filesIn(folder)['c.md']).toBe('');
  });

  it('is not written over what something else wrote there since, nor into a file that is gone', async () => {
    const folder = folderOf({ 'a.md': '---\na: 1\n---\none\n' });
    fs.writeFileSync(path.join(folder, 'a.md'), '---\na: 1\n---\ntheirs\n');
    const write = (part: 'head' | 'text', next: string, base: string) => writeText(folder, 'a.md', part, next, base);
    await expect(write('text', 'mine', 'one')).rejects.toMatchObject(refused('changed', '“a.md”'));
    expect(filesIn(folder)).toEqual({ 'a.md': '---\na: 1\n---\ntheirs\n' });
    await write('head', '---\na: 2\n---\n', '---\na: 1\n---\n');
    expect(filesIn(folder), 'which is about the part that was typed in').toEqual({ 'a.md': '---\na: 2\n---\ntheirs\n' });

    fs.rmSync(path.join(folder, 'a.md'));
    await expect(write('text', 'mine', 'theirs')).rejects.toMatchObject(refused('not-found', '“a.md”'));
    expect(filesIn(folder)).toEqual({});
  });

  it('is read and written in the order it was asked for, and one of two saves over the same text is refused', async () => {
    const folder = folderOf({ 'a.md': 'one\n' });
    const save = (text: string, base: string) => writeText(folder, 'a.md', 'text', text, base);
    const [before, , after, refusal] = await Promise.all([
      readText(folder, 'a.md'),
      save('two', 'one'),
      readText(folder, 'a.md'),
      save('three', 'one').catch((error: unknown) => error),
    ]);
    expect([before.text, after.text]).toEqual(['one', 'two']);
    expect(refusal).toMatchObject({ kind: 'changed', text: 'two' });
    expect(filesIn(folder)).toEqual({ 'a.md': 'two\n' });
  });

  it('is never written to where its file was before it was renamed', async () => {
    const outcomes = new Set<string>();
    for (let round = 0; round < 25; round++) {
      const folder = folderOf({ 'a.md': 'one\n' });
      const [saved] = await Promise.allSettled([writeText(folder, 'a.md', 'text', 'two', 'one'), renameFile(folder, 'a.md', 'b.md')]);
      outcomes.add(saved.status);
      expect(filesIn(folder)).toEqual({ 'b.md': saved.status === 'fulfilled' ? 'two\n' : 'one\n' });
    }
    expect(outcomes).toContain('fulfilled');
  });

  it('is as short as it was made', async () => {
    const folder = folderOf({ 'a.md': `${'long '.repeat(50)}\n` });
    const { text } = await readText(folder, 'a.md');
    await writeText(folder, 'a.md', 'text', 'é', text);
    expect(filesIn(folder)).toEqual({ 'a.md': 'é\n' });
  });

  it('may be saved again and again as it is typed, line ends at its end included', async () => {
    for (const [file, typed] of Object.entries({ 'a.md': ['a', 'a\n', 'a\n\nb', 'a\n\n'], 'a.txt': ['a', 'a\n', 'a\n\nb', 'a\n\n', ''] })) {
      const folder = folderOf({ [file]: '' });
      let base = '';
      for (const text of typed) {
        await writeText(folder, file, 'text', text, base);
        base = text;
      }
      expect(filesIn(folder)).toEqual({ [file]: file === 'a.md' ? 'a\n' : '' });
    }
  });

  it('is not read out of bytes that could not be written back', async () => {
    const folder = folderOf({
      'latin.txt': Uint8Array.from([0x63, 0x61, 0x66, 0xe9]),
      'zeros.txt': 'a\0b',
      'long.md': 'x'.repeat(1024 * 1024 + 1),
    });
    for (const file of ['latin.txt', 'zeros.txt', 'long.md']) {
      await expect(readText(folder, file)).rejects.toMatchObject({ kind: 'not-text' });
    }
    await expect(readText(folder, 'deleted.md')).rejects.toMatchObject(refused('not-found', '“deleted.md”'));
  });
});

describe('a new file', () => {
  it('has its name and text, and is never made over another', async () => {
    const folder = folderOf({ 'plan.md': 'mine', 'in/': '' });
    expect(await createFile(folder, 'in', ' new.md ', 'text')).toBe('in/new.md');
    await expect(createFile(folder, '', 'plan.md', 'theirs')).rejects.toMatchObject(refused('taken', '“plan.md”'));
    await expect(createFolder(folder, '', 'plan.md')).rejects.toMatchObject(refused('taken', '“plan.md”'));
    expect(await createFolder(folder, 'in', 'deeper')).toBe('in/deeper');
    expect(filesIn(folder)).toEqual({ 'in/new.md': 'text', 'plan.md': 'mine' });
  });

  it('that nobody named takes the first name that is free', async () => {
    const folder = folderOf({ 'Untitled.md': 'one', 'Untitled 2.md': 'two' });
    const untitled = () => underFreeName('Untitled.md', (name) => createFile(folder, '', name));
    expect([await untitled(), await untitled()]).toEqual(['Untitled 3.md', 'Untitled 4.md']);
    expect(filesIn(folder)).toMatchObject({ 'Untitled.md': 'one', 'Untitled 2.md': 'two' });
  });

  it('is one name, not a way to somewhere else', async () => {
    const folder = folderOf({ 'a.md': 'a' });
    for (const name of ['', '  ', '.', '..', '../b.md', 'in/b.md', 'in\\b.md']) {
      await expect(createFile(folder, '', name)).rejects.toMatchObject({ kind: 'invalid' });
      await expect(renameFile(folder, 'a.md', name)).rejects.toMatchObject({ kind: 'invalid' });
    }
    expect(filesIn(folder)).toEqual({ 'a.md': 'a' });
  });
});

describe('another name or place', () => {
  /** Moves files of `from` into a folder of `to` */
  const move = (from: string, files: string[], to: string, into = '') =>
    moveFiles(
      files.map((file) => ({ folder: from, file })),
      { folder: to, file: into },
    );

  it('is refused where something has the name, which stays as it is', async () => {
    const folder = folderOf({ 'a.md': 'a', 'b.md': 'b' });
    await expect(renameFile(folder, 'a.md', 'b.md')).rejects.toMatchObject(refused('taken', '“b.md”'));
    expect(filesIn(folder)).toEqual({ 'a.md': 'a', 'b.md': 'b' });

    expect(await renameFile(folder, 'a.md', 'A.md'), 'its own, written otherwise').toBe('A.md');
    expect(await renameFile(folder, 'b.md', 'c.md')).toBe('c.md');
    expect(filesIn(folder)).toEqual({ 'A.md': 'a', 'c.md': 'b' });
    await expect(renameFile(folder, 'b.md', 'd.md')).rejects.toMatchObject(refused('not-found', '“b.md”'));
  });

  it('is not for the folder itself, which would go from where the user keeps it', async () => {
    const [folder, other] = [folderOf({ 'a.md': 'a' }), folderOf()];
    for (const itself of ['', '.', 'in/..']) {
      await expect(renameFile(folder, itself, 'other')).rejects.toMatchObject(refused('invalid', 'the folder itself'));
      await expect(move(folder, [itself], other)).rejects.toMatchObject(refused('invalid', 'the folder itself'));
    }
    expect([filesIn(folder), filesIn(other)]).toEqual([{ 'a.md': 'a' }, {}]);
  });

  it('moves several, or none of them where one has nowhere to go', async () => {
    const files = { 'a.md': 'a', 'b.md': 'b', 'into/b.md': 'kept', 'one/c.md': '1', 'two/C.md': '2' };
    const folder = folderOf(files);
    await expect(move(folder, ['a.md', 'b.md'], folder, 'into')).rejects.toMatchObject(refused('taken', '“b.md”'));
    await expect(move(folder, ['one/c.md', 'two/C.md'], folder, 'into'), 'of one name').rejects.toMatchObject(refused('taken', '“C.md”'));
    await expect(move(folder, ['a.md', 'one'], folder, 'one')).rejects.toMatchObject(refused('invalid', 'into itself'));
    await expect(move(folder, ['a.md', 'gone.md'], folder, 'into')).rejects.toMatchObject(refused('not-found', '“gone.md”'));
    await expect(move(folder, ['a.md'], folder, 'nowhere')).rejects.toMatchObject(refused('not-found', '“nowhere”'));
    expect(filesIn(folder)).toEqual(files);

    await move(folder, ['a.md', 'one', 'into/b.md'], folder, 'into');
    expect(filesIn(folder)).toEqual({ 'b.md': 'b', 'into/a.md': 'a', 'into/b.md': 'kept', 'into/one/c.md': '1', 'two/C.md': '2' });
  });

  it('may be in another folder on the same disk', async () => {
    const [from, to] = [folderOf({ 'a.md': 'a' }), folderOf()];
    await move(from, ['a.md'], to);
    expect([filesIn(from), filesIn(to)]).toEqual([{}, { 'a.md': 'a' }]);
  });

  it('is refused on another disk, before any of them has moved', async () => {
    const [here, there] = [folderOf({ 'a.md': 'a', 'in/': '' }), folderOf({ 'b.md': 'b' })];
    other.disk = there;
    const files = [
      { folder: here, file: 'a.md' },
      { folder: there, file: 'b.md' },
    ];
    await expect(moveFiles(files, { folder: here, file: 'in' })).rejects.toMatchObject(
      refused('invalid', "“b.md” can't be moved to another disk"),
    );
    await expect(move(here, ['a.md'], there)).rejects.toMatchObject(refused('invalid', "“a.md” can't be moved to another disk"));

    // One disk may be mounted in two places, between which nothing is renamed either
    other.saysSo = false;
    await expect(move(here, ['a.md'], there)).rejects.toMatchObject(refused('invalid', "“a.md” can't be moved to another disk"));
    expect([filesIn(here), filesIn(there)]).toEqual([{ 'a.md': 'a' }, { 'b.md': 'b' }]);
  });
});

it('finds the folder a person typed, their own by its short name', async () => {
  const folder = folderOf({ 'a.md': 'a' });
  expect(await directoryAt(` ${folder} `)).toBe(folder);
  expect(await directoryAt('~')).toBe(os.homedir());
  await expect(directoryAt('  ')).rejects.toMatchObject({ kind: 'invalid' });
  await expect(directoryAt(path.join(folder, 'a.md'))).rejects.toMatchObject(refused('invalid', "isn't a folder"));
  await expect(directoryAt(path.join(folder, 'gone'))).rejects.toMatchObject(
    refused('not-found', `The folder “${path.join(folder, 'gone')}” doesn't exist`),
  );
});

it('says of each file it wrote or moved that the user did it', async () => {
  const folder = folderOf({ 'a.md': 'a', 'b.md': 'b', 'in/': '' });
  const start = Date.now();
  await writeText(folder, 'a.md', 'text', 'typed', 'a');
  await createFile(folder, '', 'new.md');
  await renameFile(folder, 'b.md', 'c.md');
  await moveFiles([{ folder, file: 'c.md' }], { folder, file: 'in' });
  const changed = userChangesSince(start).filter((file) => file.startsWith(folder));
  expect(changed.map((file) => path.relative(folder, file).split(path.sep).join('/')).toSorted()).toEqual([
    'a.md',
    'b.md',
    'c.md',
    'in/c.md',
    'new.md',
  ]);
});
