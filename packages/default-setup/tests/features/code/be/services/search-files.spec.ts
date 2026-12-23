import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { FileSystemRepository, MAX_SEARCH_MATCHES } from '#features/code/be/services/filesystem.ts';
import type { SearchMatch, SearchResult } from '#features/code/be/types.ts';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'search-files-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const search = (query: string) => new FileSystemRepository(dir).searchFiles({ query, path: dir });
/** What a match says was found, taken out of its line */
const found = (match: SearchMatch) => match.ranges.map(({ start, end }) => match.lineText.slice(start, end));
const places = (results: SearchResult[]) => results.flatMap((result) => result.matches).flatMap(found).length;

describe('searchFiles', () => {
  it('finds every match when ripgrep answers with more than one read holds', async () => {
    // Over half a megabyte of answer, in lines of several kilobytes: far more than a pipe hands over at once, so
    // lines are cut wherever a read ends. The text is two bytes a character, so a character is cut there too
    const FILES = 300;
    const text = `needle ${'é'.repeat(450)}`;
    for (let index = 0; index < FILES; index++) fs.writeFileSync(path.join(dir, `file-${index}.txt`), `${text}\n`);

    const streamed: string[] = [];
    const { results, complete } = await new FileSystemRepository(dir).searchFiles({ query: 'needle', path: dir }, undefined, (result) =>
      streamed.push(result.path),
    );

    expect(complete).toBe(true);
    expect(results).toHaveLength(FILES);
    expect(new Set(streamed).size).toBe(FILES);
    expect(results.filter((result) => result.matches.length !== 1 || result.matches[0].lineText !== text)).toEqual([]);
  });

  it('finds a line that is not UTF-8, with what cannot be read of it replaced', async () => {
    fs.writeFileSync(path.join(dir, 'latin1.txt'), Buffer.from('caf\xe9 needle\n', 'latin1'));
    fs.writeFileSync(path.join(dir, 'plain.txt'), 'needle\n');

    const { results } = await search('needle');

    expect(results.map((result) => [path.basename(result.path), result.matches[0].lineText]).sort()).toEqual([
      ['latin1.txt', 'caf\ufffd needle'],
      ['plain.txt', 'needle'],
    ]);
    expect(results.map((result) => found(result.matches[0]))).toEqual([['needle'], ['needle']]);
  });

  it('says where each place in a line is by its characters, whatever they take in bytes', async () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'plain\n„naïve“ needle → needle 🎯 needle\n');

    const [{ matches }] = (await search('needle')).results;

    expect(matches).toHaveLength(1);
    expect(found(matches[0])).toEqual(['needle', 'needle', 'needle']);
    expect(matches[0]).toMatchObject({ line: 2, column: '„naïve“ '.length + 1 });
  });

  it('keeps of a long line the part around its first match, and where that is in the whole of it', async () => {
    fs.writeFileSync(path.join(dir, 'bundle.js'), `${'x'.repeat(50_000)}needle${'y'.repeat(50_000)}needle\n`);

    const [{ matches }] = (await search('needle')).results;

    expect(found(matches[0])).toEqual(['needle']);
    expect(matches[0].column).toBe(50_001);
    expect(matches[0].lineText.length).toBeLessThan(1_000);
  });

  it('stops once it has found the most one search may, and says there may be more', async () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'needle\n'.repeat(MAX_SEARCH_MATCHES - 1));
    expect(await search('needle')).toMatchObject({ complete: true });

    fs.writeFileSync(path.join(dir, 'b.txt'), 'needle\n'.repeat(MAX_SEARCH_MATCHES));
    const { results, complete } = await search('needle');
    expect(complete).toBe(false);
    expect(places(results)).toBe(MAX_SEARCH_MATCHES);
  });

  // A file nobody may read is not one for the user that owns everything, and Windows has no such mode
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('passes over a file it may not read', async () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'needle\n');
    fs.writeFileSync(path.join(dir, 'closed.txt'), 'needle\n', { mode: 0o000 });

    const { results, complete } = await search('needle');

    expect(results.map((result) => path.basename(result.path))).toEqual(['a.txt']);
    expect(complete).toBe(true);
  });

  it('says what is wrong with an expression', async () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'needle\n');

    await expect(new FileSystemRepository(dir).searchFiles({ query: '(needle', path: dir, useRegex: true })).rejects.toThrow(
      'unclosed group',
    );
  });

  it('rejects, and leaves nothing unhandled, when what is told of each match throws', async () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'needle\n');

    const searching = new FileSystemRepository(dir).searchFiles({ query: 'needle', path: dir }, () => {
      throw new Error('the window has gone');
    });

    await expect(searching).rejects.toThrow('the window has gone');
  });

  it('looks for text that begins with a dash', async () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'run it with --flag\n');

    const { results } = await search('--flag');

    expect(results.map((result) => result.matches[0].lineText)).toEqual(['run it with --flag']);
  });
});
