import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { FileSystemRepository } from '#features/code/be/services/filesystem.ts';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'search-files-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('searchFiles', () => {
  it('finds every match when ripgrep answers with more than one read holds', async () => {
    // About a megabyte of answer, in lines of several kilobytes: far more than a pipe hands over at once, so
    // lines are cut wherever a read ends. The text is two bytes a character, so a character is cut there too
    const FILES = 300;
    const text = `needle ${'é'.repeat(1500)}`;
    for (let index = 0; index < FILES; index++) fs.writeFileSync(path.join(dir, `file-${index}.txt`), `${text}\n`);

    const streamed: string[] = [];
    const results = await new FileSystemRepository(dir).searchFiles({ query: 'needle', path: dir }, undefined, (result) =>
      streamed.push(result.path),
    );

    expect(results).toHaveLength(FILES);
    expect(new Set(streamed).size).toBe(FILES);
    expect(results.filter((result) => result.matches.length !== 1 || result.matches[0].lineText !== text)).toEqual([]);
  });

  it('finds a line that is not UTF-8, with what cannot be read of it replaced', async () => {
    fs.writeFileSync(path.join(dir, 'latin1.txt'), Buffer.from('caf\xe9 needle\n', 'latin1'));
    fs.writeFileSync(path.join(dir, 'plain.txt'), 'needle\n');

    const results = await new FileSystemRepository(dir).searchFiles({ query: 'needle', path: dir });

    expect(results.map((result) => [path.basename(result.path), result.matches[0].lineText]).sort()).toEqual([
      ['latin1.txt', 'caf\ufffd needle'],
      ['plain.txt', 'needle'],
    ]);
  });

  it('rejects, and leaves nothing unhandled, when what is told of each match throws', async () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'needle\n');

    const search = new FileSystemRepository(dir).searchFiles({ query: 'needle', path: dir }, () => {
      throw new Error('the window has gone');
    });

    await expect(search).rejects.toThrow('the window has gone');
  });

  it('looks for text that begins with a dash', async () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'run it with --flag\n');

    const results = await new FileSystemRepository(dir).searchFiles({ query: '--flag', path: dir });

    expect(results.map((result) => result.matches[0].lineText)).toEqual(['run it with --flag']);
  });
});
