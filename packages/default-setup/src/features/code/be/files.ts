// What is done to files on disk, each named by its whole path. What can't be done says why, and where (`FileError`).
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { versionOf } from './open-files.ts';
import type { FileContent, FileFailure, FileInfo } from './types.ts';
import { fileText, writeText } from './utils/file-text.ts';
import { isNameTaken } from './utils/taken-name.ts';

export class FileError extends Error implements FileFailure {
  readonly code: FileFailure['code'];
  readonly path: string;

  constructor(code: FileFailure['code'], message: string, at: string) {
    super(message);
    this.code = code;
    this.path = at;
  }
}

/** Why something wasn't done, in words for a person. What the disk says of a file it names is of the one asked for, `at` */
export function fileErrorOf(error: unknown, at: string): FileError {
  if (error instanceof FileError) return error;
  const { code, message } = error as NodeJS.ErrnoException;
  if (code === 'ENOENT') return new FileError('NOT_FOUND', 'File not found', at);
  if (code === 'EACCES' || code === 'EPERM') return new FileError('PERMISSION_DENIED', 'Permission denied', at);
  return new FileError('IO_ERROR', message, at);
}

/** What is in a folder, its folders first. What git keeps of a repository there is left out: nothing in it is for a person to change */
export async function listFolder(folder: string): Promise<FileInfo[]> {
  const entries = await fs.readdir(folder, { withFileTypes: true }).catch((error: NodeJS.ErrnoException) => {
    throw error.code === 'ENOENT' ? new FileError('NOT_FOUND', 'Folder not found', folder) : error;
  });
  return entries
    .filter(({ name }) => name !== '.git')
    .map((entry): FileInfo => ({
      name: entry.name,
      path: path.join(folder, entry.name),
      type: entry.isDirectory() ? 'directory' : 'file',
    }))
    .sort((a, b) => (a.type === b.type ? a.name.localeCompare(b.name) : a.type === 'directory' ? -1 : 1));
}

const MAX_FILE_SIZE = 10 * 1024 * 1024;

const VIDEO_EXTENSIONS = new Set(['mp4', 'webm', 'mkv', 'avi', 'mov', 'wmv', 'flv', 'm4v']);

/** The images a window draws. One of another kind is read as any file is, and found to be binary */
const IMAGE_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  svg: 'image/svg+xml',
  ico: 'image/x-icon',
  webp: 'image/webp',
  bmp: 'image/bmp',
};

/** A file as an editor shows it: its text, an image as a URL that holds it, and of a video or a binary file only what it is */
export async function readFile(file: string): Promise<FileContent> {
  // Asked before it is read: a file written meanwhile is another than this says, however much of it was read
  const stats = await fs.stat(file);
  if (stats.isDirectory()) throw new FileError('IO_ERROR', 'This is a folder, not a file', file);
  const facts = { size: stats.size, version: versionOf(stats) };

  const extension = path.extname(file).slice(1).toLowerCase();
  if (VIDEO_EXTENSIONS.has(extension)) return { ...facts, kind: 'video', content: '' };
  if (stats.size > MAX_FILE_SIZE)
    throw new FileError('FILE_TOO_LARGE', `Files larger than ${MAX_FILE_SIZE / 1024 / 1024} MB can't be opened here`, file);

  const imageType = IMAGE_TYPES[extension];
  if (imageType) return { ...facts, kind: 'image', content: `data:${imageType};base64,${await fs.readFile(file, 'base64')}` };
  const bytes = await fs.readFile(file);
  if (bytes.includes(0)) return { ...facts, kind: 'binary', content: '' };
  const { text, isOtherEncoding } = fileText(bytes);
  return { ...facts, kind: isOtherEncoding ? 'other-encoding' : 'text', content: text };
}

export async function writeFile(file: string, content: string): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await writeText(file, content);
}

/** Makes something in a folder, and answers where: under the name it is to have, or where something has that, with a number after it */
async function madeIn(
  folder: string,
  { name, ext }: { name: string; ext: string },
  make: (at: string) => Promise<unknown>,
): Promise<string> {
  for (let number = 1; ; number++) {
    const at = path.join(folder, `${name}${number > 1 ? ` (${number})` : ''}${ext}`);
    try {
      await make(at);
      return at;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
  }
}

/** What stands after a dot in a folder's name says nothing of its kind, so that its number comes after all of it */
export const createFolder = (folder: string, name: string): Promise<string> => madeIn(folder, { name, ext: '' }, (at) => fs.mkdir(at));

/** Deletes a file, or a folder with what is in it. Of a link only the link goes */
export async function deleteFile(file: string): Promise<void> {
  await fs.rm(file, { recursive: true });
}

/** Refuses when something else already has the name `file` is about to take, which `fs.rename` would write over */
async function refuseTaken(file: string, to: string): Promise<void> {
  if (await isNameTaken(file, to)) throw new FileError('IO_ERROR', `${to} already exists`, to);
}

export async function renameFile(file: string, to: string): Promise<void> {
  await refuseTaken(file, to);
  await fs.rename(file, to);
}

/** Refuses to put a folder into itself or a folder in it: moved it has nowhere to be, and copied it never ends */
function refuseIntoItself(file: string, to: string, done: 'moved' | 'copied'): void {
  if (!(path.normalize(to) + path.sep).startsWith(path.normalize(file) + path.sep)) return;
  throw new FileError('IO_ERROR', `A folder can't be ${done} into itself or a folder inside it`, file);
}

/**
 * Moves files and folders into a folder, all of them or, where one would land on a name that is taken, another of them
 * included, or in itself, none. `moved` hears of each once it is there.
 */
export async function moveFiles(
  files: readonly string[],
  folder: string,
  moved: (from: string, to: string) => Promise<void> | void,
): Promise<void> {
  const moves = files.map((from) => ({ from, to: path.join(folder, path.basename(from)) }));
  for (const [index, { from, to }] of moves.entries()) {
    if (moves.slice(0, index).some((other) => other.to === to)) {
      throw new FileError('IO_ERROR', `More than one of these items is named "${path.basename(to)}"`, to);
    }
    refuseIntoItself(from, to, 'moved');
    await naming(from, refuseTaken(from, to));
  }
  await fs.mkdir(folder, { recursive: true });
  for (const { from, to } of moves) {
    await naming(from, renameFile(from, to));
    await moved(from, to);
  }
}

/** Says which of several files it was that something couldn't be done to */
const naming = (file: string, work: Promise<void>): Promise<void> =>
  work.catch((error: unknown) => {
    throw fileErrorOf(error, file);
  });

/**
 * Copies a file, or a folder with what is in it, into a folder, and answers where: under its own name, or where something has
 * that, with a number after it
 */
export async function copyInto(file: string, folder: string): Promise<string> {
  try {
    return (await fs.stat(file)).isDirectory() ? await copyFolder(file, folder) : await copyFile(file, folder);
  } catch (error) {
    throw fileErrorOf(error, file);
  }
}

const copyFile = (file: string, folder: string): Promise<string> =>
  madeIn(folder, path.parse(file), (at) => fs.copyFile(file, at, fs.constants.COPYFILE_EXCL));

/** All of it or nothing: what was copied before something couldn't be is taken away again */
async function copyFolder(copied: string, folder: string): Promise<string> {
  const from = await fs.realpath(copied);
  refuseIntoItself(from, await fs.realpath(folder), 'copied');
  const copy = await createFolder(folder, path.basename(copied));
  try {
    // A link in it is copied as it is written: it would lead back into what was copied otherwise
    await fs.cp(from, copy, { recursive: true, verbatimSymlinks: true });
    return copy;
  } catch (error) {
    await fs.rm(copy, { recursive: true, force: true });
    throw error;
  }
}
