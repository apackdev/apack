// What is done to files on a real disk: a rename or a move that would write over a file is refused, a folder with a
// broken link in it is still listed, and a file is read as what it is.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { listFolder, moveFiles, readFile, renameFile, writeFile } from '#features/code/be/files.ts';

let dir: string;
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'files-')));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const at = (...parts: string[]) => path.join(dir, ...parts);
const write = (relative: string, content: string | Buffer) => {
  fs.mkdirSync(path.dirname(at(relative)), { recursive: true });
  fs.writeFileSync(at(relative), content);
};
const read = (relative: string) => fs.readFileSync(at(relative), 'utf-8');
/** Moves files into a folder, and answers where each was and is, in the order they were moved */
const move = async (files: string[], folder: string) => {
  const moved: [string, string][] = [];
  await moveFiles(files, folder, (from, to) => void moved.push([from, to]));
  return moved;
};

describe('a rename or a move onto a name that is taken', () => {
  it('refuses the rename, naming the file, and leaves both as they were', async () => {
    write('a.txt', 'a');
    write('b.txt', 'b');

    await expect(renameFile(at('a.txt'), at('b.txt'))).rejects.toThrow(at('b.txt'));

    expect([read('a.txt'), read('b.txt')]).toEqual(['a', 'b']);
  });

  it('refuses the move, naming the file, and leaves both as they were', async () => {
    write('a.txt', 'a');
    write('into/a.txt', 'already here');

    await expect(move([at('a.txt')], at('into'))).rejects.toThrow(at('into', 'a.txt'));

    expect([read('a.txt'), read('into/a.txt')]).toEqual(['a', 'already here']);
  });

  it('refuses a link that leads nowhere as it does a file: the name is taken', async () => {
    write('a.txt', 'a');
    fs.symlinkSync(at('gone'), at('b.txt'));

    await expect(renameFile(at('a.txt'), at('b.txt'))).rejects.toThrow(at('b.txt'));

    expect(read('a.txt')).toBe('a');
  });

  // On a disk that tells names apart by case the new name is free, so this holds on either kind
  it('renames a file to its own name in another case', async () => {
    write('readme.md', 'read me');

    await renameFile(at('readme.md'), at('README.md'));

    expect(fs.readdirSync(dir)).toEqual(['README.md']);
    expect(read('README.md')).toBe('read me');
  });

  it('does not take two names of one file for one name', async () => {
    write('a.txt', 'a');
    fs.linkSync(at('a.txt'), at('b.txt'));

    await expect(renameFile(at('a.txt'), at('b.txt'))).rejects.toThrow(at('b.txt'));

    expect(fs.readdirSync(dir).sort()).toEqual(['a.txt', 'b.txt']);
  });

  it('renames and moves onto a free name', async () => {
    write('a.txt', 'a');

    await renameFile(at('a.txt'), at('b.txt'));
    expect(await move([at('b.txt')], at('into'))).toEqual([[at('b.txt'), at('into', 'b.txt')]]);

    expect(read('into/b.txt')).toBe('a');
  });
});

it('lists a folder with a link that leads nowhere, the link among its files and its folders first', async () => {
  write('a.txt', 'a');
  write('z/inside.txt', 'z');
  fs.symlinkSync(at('gone'), at('broken'));

  expect(await listFolder(dir)).toEqual([
    { name: 'z', path: at('z'), type: 'directory' },
    { name: 'a.txt', path: at('a.txt'), type: 'file' },
    { name: 'broken', path: at('broken'), type: 'file' },
  ]);
});

it('lists nothing of what git keeps of a repository: its folder, or in a worktree the file that names it', async () => {
  for (const name of ['.gitignore', '.git/HEAD', 'worktree/.git', 'worktree/a.txt']) write(name, '');

  expect((await listFolder(dir)).map(({ name }) => name)).toEqual(['worktree', '.gitignore']);
  expect((await listFolder(at('worktree'))).map(({ name }) => name)).toEqual(['a.txt']);
});

it('reads text as text, an image as a URL, and says of a video or another binary file only that it is one', async () => {
  const bytes = Buffer.from([0x89, 0x50, 0x00, 0xff]);
  // A window draws no TIFF
  for (const name of ['picture.PNG', 'film.mp4', 'program', 'scan.tiff']) write(name, bytes);
  write('notes.txt', 'naïve\n');

  expect(await readFile(at('notes.txt'))).toEqual({ kind: 'text', content: 'naïve\n', size: 7, version: expect.any(String) });
  expect(await readFile(at('picture.PNG'))).toMatchObject({
    kind: 'image',
    content: `data:image/png;base64,${bytes.toString('base64')}`,
  });
  expect(await readFile(at('film.mp4'))).toMatchObject({ kind: 'video', content: '' });
  for (const name of ['program', 'scan.tiff']) expect(await readFile(at(name))).toMatchObject({ kind: 'binary', content: '' });
});

it('says why a file is not read', async () => {
  // Nothing is written of it, so it takes no room
  write('large.txt', '');
  fs.truncateSync(at('large.txt'), 10 * 1024 * 1024 + 1);

  await expect(readFile(at('large.txt'))).rejects.toMatchObject({
    code: 'FILE_TOO_LARGE',
    message: "Files larger than 10 MB can't be opened here",
    path: at('large.txt'),
  });
  await expect(readFile(dir)).rejects.toMatchObject({ code: 'IO_ERROR', message: 'This is a folder, not a file' });
});

describe('the bytes of a text', () => {
  it('reads one that is not UTF-8 as far as it can be read, and says so', async () => {
    write('old.txt', Buffer.from('caf\xe9\n', 'latin1'));
    // This one holds the character that stands for what could not be read of the other
    write('new.txt', 'caf\uFFFD\n');

    expect(await readFile(at('old.txt'))).toMatchObject({ kind: 'other-encoding', content: 'caf\uFFFD\n' });
    expect(await readFile(at('new.txt'))).toMatchObject({ kind: 'text', content: 'caf\uFFFD\n' });
  });

  it('keeps the byte order mark a file begins with, which is no part of its text, and gives no other file one', async () => {
    write('marked.txt', '\uFEFFone\n');
    write('plain.txt', 'one\n');
    write('empty.txt', '');
    expect(await readFile(at('marked.txt'))).toMatchObject({ content: 'one\n' });

    for (const name of ['marked.txt', 'plain.txt', 'empty.txt', 'new.txt']) await writeFile(at(name), 'two\n');

    expect(['marked.txt', 'plain.txt', 'empty.txt', 'new.txt'].map(read)).toEqual(['\uFEFFtwo\n', 'two\n', 'two\n', 'two\n']);
  });
});
