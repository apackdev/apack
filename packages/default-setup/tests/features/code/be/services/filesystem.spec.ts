// What the explorer's file operations do on a real disk: a file's bytes are read as text and written as they were, a
// rename or a move that would write over a file is refused, a folder with a broken link in it is still listed, and quick
// open runs nothing a repository names.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { resetTestData } from '@apackdev/testing/harness';
import { settingsOf } from '#generated/settings.ts';
import { FileSystemRepository } from '#features/code/be/services/filesystem.ts';

let dir: string;
let files: FileSystemRepository;
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'filesystem-')));
  files = new FileSystemRepository(dir);
});
afterEach(() => {
  resetTestData();
  fs.rmSync(dir, { recursive: true, force: true });
});

const at = (...parts: string[]) => path.join(dir, ...parts);
const write = (relative: string, content: string) => {
  fs.mkdirSync(path.dirname(at(relative)), { recursive: true });
  fs.writeFileSync(at(relative), content);
};
const read = (relative: string) => fs.readFileSync(at(relative), 'utf-8');

it('reads an image as the URL a window draws it from, and one that no window draws as the binary file it is', async () => {
  fs.writeFileSync(at('a.png'), Buffer.from([0x89, 0x50, 0x4e, 0x47]));
  fs.writeFileSync(at('a.tiff'), Buffer.from('II*\0'));

  expect(await files.readFile(at('a.png'))).toMatchObject({ content: 'data:image/png;base64,iVBORw==', encoding: 'base64' });
  expect(await files.readFile(at('a.tiff'))).toMatchObject({ content: '', isBinary: true });
});

describe('the bytes of a text', () => {
  it('reads one that is not UTF-8 as far as it can be read, and says so', async () => {
    fs.writeFileSync(at('old.txt'), Buffer.from('caf\xe9\n', 'latin1'));
    // This one holds the character that stands for what could not be read of the other
    write('new.txt', 'caf\uFFFD\n');

    expect(await files.readFile(at('old.txt'))).toMatchObject({ content: 'caf\uFFFD\n', isOtherEncoding: true });
    const known = await files.readFile(at('new.txt'));
    expect(known).toMatchObject({ content: 'caf\uFFFD\n' });
    expect(known).not.toHaveProperty('isOtherEncoding');
  });

  it('keeps the byte order mark a file begins with, which is no part of its text, and gives no other file one', async () => {
    write('marked.txt', '\uFEFFone\n');
    write('plain.txt', 'one\n');
    write('empty.txt', '');
    expect(await files.readFile(at('marked.txt'))).toMatchObject({ content: 'one\n' });

    for (const name of ['marked.txt', 'plain.txt', 'empty.txt', 'new.txt']) await files.writeFile(at(name), 'two\n');

    expect(['marked.txt', 'plain.txt', 'empty.txt', 'new.txt'].map(read)).toEqual(['\uFEFFtwo\n', 'two\n', 'two\n', 'two\n']);
  });
});

describe('a rename or a move onto a name that is taken', () => {
  it('refuses the rename, naming the file, and leaves both as they were', async () => {
    write('a.txt', 'a');
    write('b.txt', 'b');

    await expect(files.renameFile(at('a.txt'), at('b.txt'))).rejects.toThrow(at('b.txt'));

    expect([read('a.txt'), read('b.txt')]).toEqual(['a', 'b']);
  });

  it('refuses the move, naming the file, and leaves both as they were', async () => {
    write('a.txt', 'a');
    write('into/a.txt', 'already here');

    await expect(files.moveFile(at('a.txt'), at('into'))).rejects.toThrow(at('into', 'a.txt'));

    expect([read('a.txt'), read('into/a.txt')]).toEqual(['a', 'already here']);
  });

  it('refuses a link that leads nowhere as it does a file: the name is taken', async () => {
    write('a.txt', 'a');
    fs.symlinkSync(at('gone'), at('b.txt'));

    await expect(files.renameFile(at('a.txt'), at('b.txt'))).rejects.toThrow(at('b.txt'));

    expect(read('a.txt')).toBe('a');
  });

  // On a disk that tells names apart by case the new name is free, so this holds on either kind
  it('renames a file to its own name in another case', async () => {
    write('readme.md', 'read me');

    await files.renameFile(at('readme.md'), at('README.md'));

    expect(fs.readdirSync(dir)).toEqual(['README.md']);
    expect(read('README.md')).toBe('read me');
  });

  it('does not take two names of one file for one name', async () => {
    write('a.txt', 'a');
    fs.linkSync(at('a.txt'), at('b.txt'));

    await expect(files.renameFile(at('a.txt'), at('b.txt'))).rejects.toThrow(at('b.txt'));

    expect(fs.readdirSync(dir).sort()).toEqual(['a.txt', 'b.txt']);
  });

  it('renames and moves onto a free name', async () => {
    write('a.txt', 'a');

    await files.renameFile(at('a.txt'), at('b.txt'));
    expect(await files.moveFile(at('b.txt'), at('into'))).toBe(at('into', 'b.txt'));

    expect(read('into/b.txt')).toBe('a');
  });
});

describe('listDirectory', () => {
  it('lists a folder with a link that leads nowhere, the link among its files', async () => {
    write('a.txt', 'a');
    fs.symlinkSync(at('gone'), at('broken'));

    const { files: listed } = await files.listDirectory(dir);

    expect(listed.map(({ name, type }) => ({ name, type }))).toEqual([
      { name: 'a.txt', type: 'file' },
      { name: 'broken', type: 'file' },
    ]);
  });
});

describe('getAllFiles', () => {
  const git = (...args: string[]) =>
    execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: dir });
  const listed = async () => (await files.getAllFiles(dir)).map((file) => file.relativePath).sort();

  it('names a file git would quote as it is on disk', async () => {
    await git('init', '--quiet');
    write('.gitignore', 'ignored.txt\n');
    write('ignored.txt', '');
    write('naïve "quoted".txt', '');

    // Compared as one spelling: a disk may keep the letter and its mark apart
    expect((await listed()).map((name) => name.normalize('NFC'))).toEqual(['.gitignore', 'naïve "quoted".txt']);
  });

  /** Has the repository name a file monitor, which says it ran by making a file outside it */
  async function nameAProgram() {
    const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'filesystem-program-')));
    const program = path.join(outside, 'monitor.sh');
    const ran = path.join(outside, 'ran');
    fs.writeFileSync(program, `#!/bin/sh\necho ran >> '${ran}'\nexit 0\n`);
    fs.chmodSync(program, 0o755);
    await git('config', 'core.fsmonitor', program);
    return { ran: () => fs.existsSync(ran), remove: () => fs.rmSync(outside, { recursive: true, force: true }) };
  }

  it('lists the files of a repository nobody trusts without running what it names', async () => {
    await git('init', '--quiet');
    write('a.txt', '');
    await git('add', '.');
    const program = await nameAProgram();
    try {
      expect(await listed()).toEqual(['a.txt']);
      expect(program.ran()).toBe(false);
    } finally {
      program.remove();
    }
  });

  it('asks git, which knows what is ignored, once the repository is trusted', async () => {
    await git('init', '--quiet');
    write('.gitignore', 'ignored.txt\n');
    write('ignored.txt', '');
    const program = await nameAProgram();
    settingsOf('code').set({ path: ['trustedRepositories'], value: [at('.git')] });
    try {
      expect(await listed()).toEqual(['.gitignore']);
    } finally {
      program.remove();
    }
  });
});
