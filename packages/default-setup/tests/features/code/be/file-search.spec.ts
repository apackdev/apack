// What ripgrep finds in a real folder: a text in its files, and the files themselves.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { findFiles, MAX_SEARCH_MATCHES, searchFiles } from '#features/code/be/file-search.ts';
import type { FileSearch, SearchMatch, SearchResult } from '#features/code/be/types.ts';
import { patternOf } from '#features/code/fe/utils/file-paths.ts';

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'search-files-'));
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const at = (...parts: string[]) => path.join(dir, ...parts);
const write = (relative: string, content = '') => {
  fs.mkdirSync(path.dirname(at(relative)), { recursive: true });
  fs.writeFileSync(at(relative), content);
};

/** Nothing here stops a search */
const { signal } = new AbortController();
/** Everything a search says it found, and whether that was all */
const search = async (query: string, more: Partial<FileSearch> = {}) => {
  const results: SearchResult[] = [];
  const { complete } = await searchFiles({ folder: dir, query, ...more }, (result) => results.push(result), signal);
  return { results, complete };
};
/** What a match says was found, taken out of its line */
const found = (match: SearchMatch) => match.ranges.map(({ start, end }) => match.lineText.slice(start, end));
const places = (results: SearchResult[]) => results.flatMap((result) => result.matches).flatMap(found).length;

describe('a search', () => {
  it('finds every match when ripgrep answers with more than one read holds', async () => {
    // Over half a megabyte of answer, in lines of several kilobytes: far more than a pipe hands over at once, so
    // lines are cut wherever a read ends. The text is two bytes a character, so a character is cut there too
    const FILES = 300;
    const text = `needle ${'é'.repeat(450)}`;
    for (let index = 0; index < FILES; index++) fs.writeFileSync(path.join(dir, `file-${index}.txt`), `${text}\n`);

    const { results, complete } = await search('needle');

    expect(complete).toBe(true);
    expect(new Set(results.map((result) => result.path)).size).toBe(FILES);
    expect(results).toHaveLength(FILES);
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

  it('hands over the files in the order of their paths', async () => {
    const paths = ['src/one', 'src/two', 'tests'].flatMap((folder) =>
      Array.from({ length: 40 }, (_, index) => `${folder}/${String(index).padStart(2, '0')}.txt`),
    );
    for (const file of paths.toReversed()) write(file, 'needle\n');

    const { results } = await search('needle');

    expect(results.map((result) => path.relative(dir, result.path).replaceAll(path.sep, '/'))).toEqual(paths);
  });

  it('finds the same each time where it stops before it has read every file', async () => {
    const names = Array.from({ length: 30 }, (_, index) => `${String(index).padStart(2, '0')}.txt`);
    for (const name of names) write(name, 'needle\n'.repeat(MAX_SEARCH_MATCHES / 10));

    const { results, complete } = await search('needle');

    expect(complete).toBe(false);
    expect(results.map((result) => path.basename(result.path))).toEqual(names.slice(0, 10));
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

  it('says which expression or pattern can not be used, and why', async () => {
    const reasonOf = (query: string, more: Partial<FileSearch>) =>
      search(query, more).then(
        () => 'was made',
        (error: Error) => error.message,
      );

    expect(await reasonOf('(needle', { useRegex: true })).toBe('"(needle" isn\'t a valid regular expression: unclosed group');
    expect(await reasonOf('(?=needle)', { useRegex: true, wholeWord: true }), 'and no option of a program').toBe(
      '"(?=needle)" isn\'t a valid regular expression: look-around, including look-ahead and look-behind, is not supported',
    );
    expect(await reasonOf('needle', { includePattern: '*.ts, [a' })).toMatch(/^"\[a" isn't a valid file pattern: unclosed character class/);
    expect(await reasonOf('needle', { excludePattern: '[a' })).toMatch(/^"\[a" isn't a valid file pattern: unclosed character class/);
    expect(await reasonOf('a\nb', { useRegex: true })).toMatch(/^the literal .* is not allowed in a regex$/);
  });

  it('rejects, and leaves nothing unhandled, when what is told of each match throws', async () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'needle\n');

    const gone = () => {
      throw new Error('the window has gone');
    };

    await expect(searchFiles({ folder: dir, query: 'needle' }, gone, signal)).rejects.toThrow('the window has gone');
  });

  it('looks for text that begins with a dash', async () => {
    fs.writeFileSync(path.join(dir, 'a.txt'), 'run it with --flag\n');

    const { results } = await search('--flag');

    expect(results.map((result) => result.matches[0].lineText)).toEqual(['run it with --flag']);
  });

  it('looks in the files a pattern names from the folder, and in none it leaves out', async () => {
    for (const file of ['src/a.ts', 'src/deep/b.ts', 'src/deep/c.md', 'other/src/d.ts', 'e.ts']) write(file, 'needle\n');
    const found = async (more: Partial<FileSearch>) =>
      (await search('needle', more)).results.map((result) => path.relative(dir, result.path)).sort();

    expect(await found({ includePattern: 'src/deep' })).toEqual(['src/deep/b.ts', 'src/deep/c.md']);
    expect(await found({ includePattern: 'src/*.{ts,md}, *.md' })).toEqual(['src/a.ts', 'src/deep/c.md']);
    expect(await found({ includePattern: 'src/**, *.ts', excludePattern: 'src/deep, e.ts' })).toEqual(['other/src/d.ts', 'src/a.ts']);
  });

  // Some of these a pattern reads as signs of its own, and the last three no folder of Windows is named with
  const NAMES = ['src', '[id]', '{x}', 'a,b', '(group)', '!drafts', '#archive', ' lead', 'q?z', 'st*r', 'back\\slash'];
  it.each(process.platform === 'win32' ? NAMES.slice(0, -3) : NAMES)('looks in a folder named "%s" and in no other', async (name) => {
    for (const folder of [name, 'other', 'i', 'x', 'a', 'b', 'drafts', 'archive', 'lead', 'qxz', 'stair'])
      write(`${folder}/a.txt`, 'needle\n');

    const { results } = await search('needle', { includePattern: patternOf(at(name), dir) });

    expect(results.map((result) => path.relative(dir, result.path))).toEqual([path.join(name, 'a.txt')]);
  });

  it('says so where the folder is gone', async () => {
    await expect(search('needle', { folder: at('gone') })).rejects.toThrow('Folder not found');
  });
});

describe('every file of a folder', () => {
  const git = (...args: string[]) =>
    execFileWhileWorking('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { cwd: dir });
  const found = async (folder = dir) => (await findFiles(folder, signal)).map((file) => path.relative(folder, file)).sort();

  it('is each by the name it has on disk, but for what the repository ignores', async () => {
    await git('init', '--quiet');
    write('.gitignore', 'ignored.txt\nmade/\n');
    for (const file of ['ignored.txt', 'made/a.js', 'src/a.ts', '.github/b.yml', 'naïve "quoted".txt']) write(file);

    const files = ['.github/b.yml', '.gitignore', 'naïve "quoted".txt', 'src/a.ts'];
    // Compared as one spelling: a disk may keep the letter and its mark apart
    expect((await found()).map((name) => name.normalize('NFC'))).toEqual(files);
    // The same of a folder inside the repository, which ignores what the whole of it does
    write('src/made/b.js');
    expect(await found(at('src'))).toEqual(['a.ts']);
  });

  it('is told without what is usually made rather than written, where no repository says what is', async () => {
    for (const file of ['a.ts', 'node_modules/x/index.js', 'src/dist/b.js', 'src/c.ts', 'run.log', 'yarn.lock']) write(file);

    expect(await found()).toEqual(['a.ts', 'src/c.ts']);
  });

  it('is none where there is none', async () => {
    expect(await found()).toEqual([]);
  });

  // A file monitor is a program git runs whenever it reads which files changed
  it('is found without running a program the repository names', async () => {
    await git('init', '--quiet');
    write('a.txt');
    const outside = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'search-files-program-')));
    try {
      const program = path.join(outside, 'monitor.sh');
      fs.writeFileSync(program, `#!/bin/sh\necho ran >> '${path.join(outside, 'ran')}'\nexit 0\n`, { mode: 0o755 });
      await git('config', 'core.fsmonitor', program);

      expect(await found()).toEqual(['a.txt']);
      expect(fs.readdirSync(outside)).toEqual(['monitor.sh']);
    } finally {
      fs.rmSync(outside, { recursive: true, force: true });
    }
  });
});
