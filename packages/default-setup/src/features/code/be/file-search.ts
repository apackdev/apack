// What ripgrep finds among the files of a folder: the lines that hold a text, and the files themselves. It leaves out what
// a repository ignores, and runs nothing a repository names.
import { execFile, spawn } from 'node:child_process';
import { access } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { rgPath } from '@vscode/ripgrep';
import type { FileSearch, SearchMatch, SearchResult } from './types.ts';
import { decodeNdjson } from './utils/ndjson.ts';

/** A value of ripgrep's JSON: its text, or where that is not UTF-8 its bytes */
interface RipgrepValue {
  text?: string;
  bytes?: string;
}

/** A line that matched, and where in its bytes */
interface RipgrepMatch {
  path: RipgrepValue;
  lines: RipgrepValue;
  line_number: number;
  submatches: Array<{ start: number; end: number }>;
}

/** What `rg --json` writes a line of: a line that matched, among what it says of files and of itself */
type RipgrepMessage = { type: 'match'; data: RipgrepMatch } | { type: 'begin' | 'context' | 'end' | 'summary' };

const bytesOf = (value: RipgrepValue): Buffer =>
  value.text === undefined ? Buffer.from(value.bytes ?? '', 'base64') : Buffer.from(value.text);

/** A value's text, with what cannot be read of its bytes replaced */
const textOf = (value: RipgrepValue): string => value.text ?? bytesOf(value).toString();

/** The most places one search finds: past it a list no longer helps anyone, and ripgrep is stopped */
export const MAX_SEARCH_MATCHES = 10_000;

/** How much of a line is kept, and how much of that may stand before the first match: a list shows a line as one row */
const MAX_LINE_TEXT = 500;
const LINE_TEXT_BEFORE_MATCH = 100;

/** A line ripgrep found, its offsets into the line's bytes made offsets into its text */
function searchMatch({ lines, line_number, submatches }: RipgrepMatch): SearchMatch {
  const bytes = bytesOf(lines);
  let byte = 0;
  let character = 0;
  /** The offset in the text of a place in the bytes no earlier than the one last asked about */
  const textOffset = (at: number): number => {
    character += bytes.toString('utf8', byte, at).length;
    byte = at;
    return character;
  };
  const places = submatches.map(({ start, end }) => ({ start: textOffset(start), end: textOffset(end) }));

  const text = textOf(lines).trimEnd();
  const first = places[0]?.start ?? 0;
  const from = text.length > MAX_LINE_TEXT ? Math.max(0, first - LINE_TEXT_BEFORE_MATCH) : 0;
  const lineText = text.slice(from, from + MAX_LINE_TEXT);
  return {
    line: line_number,
    column: first + 1,
    lineText,
    ranges: places
      .map(({ start, end }) => ({ start: start - from, end: Math.min(end - from, lineText.length) }))
      .filter(({ start }) => start <= lineText.length),
  };
}

/**
 * Patterns parted by commas as ripgrep's globs: a comma that is escaped or in braces is a pattern's own. One that names a
 * folder stands for what is in it
 */
const globs = (patterns = '', not: '' | '!' = ''): string[] =>
  (patterns.match(/(?:\\.|\{[^}]*\}|[^,])+/g) ?? [])
    .map((pattern) => pattern.trim())
    .filter(Boolean)
    .flatMap((pattern) => ['--glob', `${not}${pattern.includes('/') && !pattern.includes('*') ? `${pattern}/**` : pattern}`]);

/** A search that can't be made */
export class SearchError extends Error {}

/** Why it can't, from what ripgrep says: of an expression or a pattern, which it is and what is wrong with it */
function reasonOf(said: string, { query }: FileSearch): string {
  const [, inExpression] = /^error: (.+)$/m.exec(said) ?? [];
  if (inExpression) return `"${query}" isn't a valid regular expression: ${inExpression}`;
  const [, pattern, inPattern] = /^rg: error parsing glob '!?(.*?)': (.+)$/m.exec(said) ?? [];
  if (inPattern) return `"${pattern}" isn't a valid file pattern: ${inPattern}`;
  // After an empty line it says which of its options would help
  return said.replace(/^rg: /, '').split('\n\n')[0].trim();
}

/**
 * Finds the lines of a folder's files that hold a text, handing over each file with its lines once it has been read, in
 * the order of their paths. `complete` says whether that was all of them: a search ends at `MAX_SEARCH_MATCHES`. It ends
 * too when `signal` aborts, and rejects with why once ripgrep has gone.
 */
export async function searchFiles(
  search: FileSearch,
  found: (file: SearchResult) => void,
  signal: AbortSignal,
): Promise<{ complete: boolean }> {
  const ripgrep = spawn(
    rgPath,
    [
      '--json',
      // A file it may not read is passed over in silence, so what it does say of an error is about the search itself
      '--no-messages',
      // In one order, which takes one thread for all: a file comes after every one that has come, and a search that ends
      // before it has read all of them has found the same each time
      '--sort',
      'path',
      ...(search.useRegex ? [] : ['--fixed-strings']),
      ...(search.caseSensitive ? [] : ['--ignore-case']),
      ...(search.wholeWord ? ['--word-regexp'] : []),
      ...globs(search.includePattern),
      ...globs(search.excludePattern, '!'),
      // Named as the pattern, so text that begins with a dash is not read as an option
      '--regexp',
      search.query,
      './',
    ],
    // A pattern that names a folder is read from where ripgrep runs, by the folder's own path there: one opened through a
    // link has another, so the files are searched, and named, from inside it
    { cwd: search.folder, signal },
  );
  const gone = new Promise<number | null>((resolve, reject) => {
    ripgrep.on('close', resolve);
    // An abort is told as an error too, and the end that follows it is what says ripgrep is gone
    ripgrep.on('error', (error: NodeJS.ErrnoException) => {
      if (!signal.aborted) reject(error.code === 'ENOENT' ? new SearchError('Folder not found') : error);
    });
  });
  let said = '';
  ripgrep.stderr.on('data', (data) => {
    said += String(data);
  });

  /** Reads until ripgrep has said all, or as much as is taken of it, and answers whether it was all */
  const read = async (): Promise<boolean> => {
    let file: SearchResult | undefined;
    let count = 0;
    let isComplete = true;
    for await (const line of decodeNdjson(ripgrep.stdout)) {
      // Every line ripgrep writes is JSON: one that is not was too long to be read, and ended the reading
      const message = line.ok ? (line.value as RipgrepMessage) : undefined;
      if (message && message.type !== 'match') continue;
      if (!message || count >= MAX_SEARCH_MATCHES) {
        isComplete = false;
        break;
      }
      const path = resolve(search.folder, textOf(message.data.path));
      if (file?.path !== path) {
        if (file) found(file);
        file = { path, matches: [] };
      }
      file.matches.push(searchMatch(message.data));
      count += message.data.submatches.length;
    }
    if (file) found(file);
    if (!isComplete) ripgrep.kill();
    return isComplete;
  };
  const reading = read();
  // What it failed with is answered when ripgrep has gone, which is later, and never where the search was stopped
  reading.catch(() => {});

  const code = await gone;
  signal.throwIfAborted();
  const complete = await reading;
  // 0 is matches found, 1 none, and 2 an error, which was only a file it could not read when it says nothing of it
  if (complete && code !== 0 && code !== 1 && !(code === 2 && !said))
    throw new SearchError(said ? reasonOf(said, search) : `The search ended unexpectedly (${code})`);
  return { complete };
}

/** What is left out of a folder in no repository, where nothing says what is written there and what is made */
const NOT_WRITTEN = 'node_modules, .next, dist, build, coverage, .turbo, .cache, .vscode, .idea, *.log, *.lock';

async function isInRepository(folder: string): Promise<boolean> {
  const isTop = await access(join(folder, '.git')).then(
    () => true,
    () => false,
  );
  return isTop || (dirname(folder) !== folder && isInRepository(dirname(folder)));
}

/** Every file of a folder and of the folders in it, by its whole path */
export async function findFiles(folder: string, signal: AbortSignal): Promise<string[]> {
  const leftOut = ['--glob', '!.git', ...((await isInRepository(folder)) ? [] : globs(NOT_WRITTEN, '!'))];
  const args = ['--files', '--null', '--hidden', '--no-messages', ...leftOut, folder];
  const { stdout } = await promisify(execFile)(rgPath, args, { signal, maxBuffer: 128 * 1024 * 1024 }).catch(
    // It ends with 1 where there is no file, and with 2 where it could not read one of them: what it found is there
    (error: { code?: unknown; stdout?: string }) => {
      if (error.code === 1 || error.code === 2) return { stdout: error.stdout ?? '' };
      throw error;
    },
  );
  return stdout.split('\0').filter(Boolean);
}
