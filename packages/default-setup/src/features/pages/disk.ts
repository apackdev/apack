// The files of a folder on disk that stands among the pages. They are the user's own and nothing done to them here can
// be undone, so a name that is taken is refused and what has it stays as it is, and a file that changed since it was
// read is not written over. A file goes by its path in the folder, with `/` between names whatever the disk writes.
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { noteUserChange } from '#features/code/be/services/user-changes.ts';
import { isNameTaken, looseSpelling } from '#features/code/be/utils/taken-name.ts';
import { splitFrontMatter } from './codec.ts';

export type DiskProblem = 'not-found' | 'taken' | 'changed' | 'no-access' | 'not-text' | 'invalid';

/** Why something wasn't done to a file, in words for the user */
export class DiskError extends Error {
  readonly kind: DiskProblem;
  /** What a file that changed holds now */
  readonly text?: string;
  constructor(kind: DiskProblem, message: string, text?: string) {
    super(message);
    this.name = 'DiskError';
    this.kind = kind;
    this.text = text;
  }
}

const isGone = (name: string) => `“${name}” no longer exists`;
const isTaken = (name: string) => `“${name}” already exists in that folder`;
const isNotAllowed = (name: string) => `You don't have permission to access “${name}”`;
const isElsewhere = (name: string) => `“${name}” can't be moved to another disk`;

const REASONS: Readonly<Record<string, [DiskProblem, (name: string) => string]>> = {
  ENOENT: ['not-found', isGone],
  ENOTDIR: ['not-found', isGone],
  EISDIR: ['not-found', isGone],
  EACCES: ['no-access', isNotAllowed],
  EPERM: ['no-access', isNotAllowed],
  EROFS: ['no-access', (name) => `“${name}” is on a read-only disk`],
  ENOSPC: ['no-access', (name) => `There isn't enough disk space for “${name}”`],
  EEXIST: ['taken', isTaken],
  EXDEV: ['invalid', isElsewhere],
};

/** Does something to a file, and says in the user's words why the disk refused it: `missing`, where there is none */
async function onDisk<T>(file: string, work: () => Promise<T>, missing?: () => string): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const [kind, message] = REASONS[(error as NodeJS.ErrnoException).code ?? ''] ?? [];
    if (!kind || !message) throw error;
    throw new DiskError(kind, kind === 'not-found' && missing ? missing() : message(path.basename(file)));
  }
}

/** Whether `there` is in a directory, or is it. On Windows there is no way from one drive to another */
export function isWithin(directory: string, there: string): boolean {
  const way = path.relative(directory, there);
  return !path.isAbsolute(way) && way.split(path.sep)[0] !== '..';
}

/** Where a file of a folder is on this disk. Nothing outside the folder has a path in it */
export function whereIs(folder: string, file: string): string {
  const there = path.resolve(folder, file);
  if (!isWithin(folder, there)) throw new DiskError('invalid', `“${file}” is outside the folder`);
  return there;
}

/** Where something in a folder is. The folder itself isn't in it: it is moved and named as the page it is */
function entryAt(folder: string, file: string): string {
  const there = whereIs(folder, file);
  if (there === path.resolve(folder)) throw new DiskError('invalid', `“${path.basename(folder)}” is the folder itself`);
  return there;
}

const inFolder = (folder: string, there: string) => path.relative(folder, there).split(path.sep).join('/');

/** The directory a person typed or chose, `~` standing for their own */
export async function directoryAt(typed: string): Promise<string> {
  const named = typed.trim();
  if (!named) throw new DiskError('invalid', 'Choose a folder');
  const directory = path.resolve(named.replace(/^~(?=$|[/\\])/, () => os.homedir()));
  const found = await onDisk(
    directory,
    () => fs.stat(directory),
    () => `The folder “${named}” doesn't exist`,
  );
  if (!found.isDirectory()) throw new DiskError('invalid', `“${path.basename(directory)}” isn't a folder`);
  return directory;
}

/** What opens a file: the page's editor takes markdown and plain text, and the code surface the rest */
export type DiskKind = 'folder' | 'markdown' | 'text' | 'other';

const kindOf = (name: string): DiskKind => (/\.(md|markdown)$/i.test(name) ? 'markdown' : /\.(txt|text)$/i.test(name) ? 'text' : 'other');

export interface DiskEntry {
  /** Its path in the folder */
  file: string;
  name: string;
  kind: DiskKind;
  /** Where it is on this disk */
  path: string;
  /** How many bytes a file has. A link that leads nowhere has neither this nor a time */
  size?: number;
  /** When it was changed last */
  changedAt?: number;
}

const byName = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** What is in a folder, or in one further in: folders first, each kind by name. What starts with a dot is left out */
export async function listFiles(folder: string, within = ''): Promise<DiskEntry[]> {
  const directory = whereIs(folder, within);
  const found = await onDisk(directory, () => fs.readdir(directory, { withFileTypes: true }));
  const entries = await Promise.all(
    found
      .filter(({ name }) => !name.startsWith('.'))
      .map(async (entry) => {
        const there = path.join(directory, entry.name);
        // A link is what it leads to. One that leads nowhere is still a file, which can be renamed and deleted
        const facts = await fs.stat(there).catch(() => undefined);
        const isFolder = (facts ?? entry).isDirectory();
        return {
          file: inFolder(folder, there),
          name: entry.name,
          kind: isFolder ? 'folder' : kindOf(entry.name),
          path: there,
          ...(facts && { changedAt: facts.mtimeMs, ...(!isFolder && { size: facts.size }) }),
        } satisfies DiskEntry;
      }),
  );
  return entries.toSorted((a, b) => Number(b.kind === 'folder') - Number(a.kind === 'folder') || byName.compare(a.name, b.name));
}

/** What a page shows of a file. Its lines end in `\n`, whatever they end in on the disk */
export interface FileText {
  /** The front matter, up to the text */
  head: string;
  /** The text. How many empty lines a markdown file ends in says nothing, so they aren't shown, and stay */
  text: string;
}

/** The most text a page's editor takes. A longer file opens where code does */
const MOST_BYTES = 1024 * 1024;

/** What is being done with the text of a file, by where it is */
const turns = new Map<string, Promise<unknown>>();

/** Reads and writes of one file are done one after another, in the order they were asked for, and answered in it */
async function inTurn<T>(there: string, work: () => Promise<T>): Promise<T> {
  const turn = Promise.allSettled([turns.get(there)]).then(work);
  turns.set(there, turn);
  try {
    return await turn;
  } finally {
    if (turns.get(there) === turn) turns.delete(there);
  }
}

export async function readText(folder: string, file: string): Promise<FileText> {
  const there = whereIs(folder, file);
  const { head, text } = await inTurn(there, async () => partsOf(there, await onDisk(there, () => fs.readFile(there))));
  return { head: asShown(head), text: asShown(text) };
}

/** All that a file holds, as it is on the disk */
export async function readWhole(folder: string, file: string): Promise<string> {
  const there = whereIs(folder, file);
  return textOf(there, await onDisk(there, () => fs.readFile(there)));
}

/**
 * Writes one part of a file, typed over `base`. A file that holds something else there by now is left as it is, since
 * whoever typed hasn't seen it. The other part stays as it is, whatever was done to it.
 */
export async function writeText(folder: string, file: string, part: keyof FileText, next: string, base: string): Promise<void> {
  const there = whereIs(folder, file);
  const typed = (text: string) => (part === 'text' && isMarkdown(there) ? text.replace(/\n+$/, '') : text);
  await inTurn(there, () =>
    onDisk(there, async () => {
      // Opened for both, it is the same file however it is moved meanwhile, and none is made where it was
      await using handle = await fs.open(there, 'r+');
      const { lineEnd, tail, ...parts } = partsOf(there, await handle.readFile());
      const held = asShown(parts[part]);
      if (held !== typed(base)) throw new DiskError('changed', `“${path.basename(file)}” changed on disk while you were editing it`, held);
      parts[part] = typed(next).replaceAll('\n', lineEnd);
      const bytes = Buffer.from(parts.head + parts.text + (parts.text && tail));
      for (let at = 0; at < bytes.length;) at += (await handle.write(bytes, at, bytes.length - at, at)).bytesWritten;
      await handle.truncate(bytes.length);
    }),
  );
  await noteUserChange(there);
}

const asShown = (text: string) => text.replaceAll('\r\n', '\n');
const isMarkdown = (file: string) => kindOf(file) === 'markdown';

/** A file taken apart, each part as the disk has it */
interface FileParts extends FileText {
  /** What ends the last line, in a file that has one */
  tail: string;
  lineEnd: string;
}

function partsOf(there: string, bytes: Uint8Array): FileParts {
  const written = textOf(there, bytes);
  const { head, body } = splitFrontMatter(written);
  const lineEnd = /\r?\n/.exec(written)?.[0] ?? '\n';
  if (!isMarkdown(there)) return { head, text: body, tail: '', lineEnd };
  const text = body.replace(/(?:\r?\n)+$/, '');
  return { head, text, tail: body ? body.slice(text.length) : lineEnd, lineEnd };
}

/** A file's bytes as text that is written back as the same bytes */
function textOf(there: string, bytes: Uint8Array): string {
  const name = path.basename(there);
  if (bytes.byteLength > MOST_BYTES) throw new DiskError('not-text', `“${name}” is too large to open as a page`);
  try {
    if (!bytes.includes(0)) return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
  } catch {
    // Bytes in no text
  }
  throw new DiskError('not-text', `“${name}” isn't a text file`);
}

/** A name a person gave to a file, which is one name and not a way to somewhere else */
function checkName(name: string): string {
  const said = name.trim();
  if (!said) throw new DiskError('invalid', 'Enter a name');
  if (/[/\\]/.test(said) || said === '.' || said === '..') throw new DiskError('invalid', `“${said}” isn't a valid name`);
  return said;
}

/** What is gone when something can't be made in it: the folder, and not what was to be in it */
const isFolderGone = (there: string) => () => isGone(path.basename(path.dirname(there)));

/** Makes a file in a folder, never over one that is there, and answers its path */
export async function createFile(folder: string, within: string, name: string, text = ''): Promise<string> {
  const there = path.join(whereIs(folder, within), checkName(name));
  await onDisk(there, () => fs.writeFile(there, text, { flag: 'wx' }), isFolderGone(there));
  await noteUserChange(there);
  return inFolder(folder, there);
}

export async function createFolder(folder: string, within: string, name: string): Promise<string> {
  const there = path.join(whereIs(folder, within), checkName(name));
  await onDisk(there, () => fs.mkdir(there), isFolderGone(there));
  await noteUserChange(there);
  return inFolder(folder, there);
}

/** Makes something under the first of `Untitled.md`, `Untitled 2.md`, … that is free, which the disk decides */
export async function underFreeName(name: string, create: (name: string) => Promise<string>): Promise<string> {
  const { name: stem, ext } = path.parse(name);
  for (let count = 1; ; count++) {
    try {
      return await create(count === 1 ? name : `${stem} ${count}${ext}`);
    } catch (error) {
      if (!(error instanceof DiskError && error.kind === 'taken')) throw error;
    }
  }
}

async function relocate(from: string, to: string): Promise<void> {
  if (await onDisk(from, () => isNameTaken(from, to))) throw new DiskError('taken', isTaken(path.basename(to)));
  await onDisk(from, () => fs.rename(from, to));
  await noteUserChange(from, to);
}

export async function renameFile(folder: string, file: string, name: string): Promise<string> {
  const from = entryAt(folder, file);
  const to = path.join(path.dirname(from), checkName(name));
  await relocate(from, to);
  return inFolder(folder, to);
}

/** A file of a folder on disk, or the folder itself, whose path in it is empty */
export interface DiskPlace {
  folder: string;
  file: string;
}

/**
 * Moves files into a folder, or none of them where one can't go there: a name is taken, by another of them included, or
 * the folder is on another disk. There a move is a copy and a deletion, and what stops between the two is not one.
 */
export async function moveFiles(files: readonly DiskPlace[], into: DiskPlace): Promise<void> {
  const directory = whereIs(into.folder, into.file);
  const { dev } = await onDisk(directory, () => fs.stat(directory));
  const moves = files
    .map(({ folder, file }) => entryAt(folder, file))
    .filter((from) => path.dirname(from) !== directory)
    .map((from) => ({ from, to: path.join(directory, path.basename(from)) }));
  const landing = new Set<string>();
  for (const { from, to } of moves) {
    if (isWithin(from, directory)) throw new DiskError('invalid', "A folder can't be moved into itself");
    const moving = await onDisk(from, () => fs.lstat(from));
    if (moving.dev !== dev) throw new DiskError('invalid', isElsewhere(path.basename(from)));
    if (landing.has(looseSpelling(to)) || (await isNameTaken(from, to))) throw new DiskError('taken', isTaken(path.basename(to)));
    landing.add(looseSpelling(to));
  }
  for (const { from, to } of moves) await relocate(from, to);
}
