// What a window does to files on disk, and what it finds among them. A file is named by its whole path, or with
// `checkoutOf` as git names it: from the top of the checkout that folder is in.
import { access, realpath } from 'node:fs/promises';
import { isAbsolute, normalize, resolve, sep } from 'node:path';
import type { CommandScope } from '@apackdev/sdk/framework';
import { withRepository } from '#features/sourceControl/be/repositories.ts';
import * as search from '../file-search.ts';
import * as files from '../files.ts';
import { otherVersion } from '../open-files.ts';
import { noteUserChange } from '../services/user-changes.ts';
import type { FileContent, FileFailure, FileInfo, FileSearch, SearchResult } from '../types.ts';

type FileScope = CommandScope<{ file: FileFailure }>;

interface NamedFile {
  path: string;
  checkoutOf?: string;
}

/** A path as the disk has it. One that isn't whole would lead on from wherever the app was started */
function whole(path: string): string {
  if (!isAbsolute(path)) throw new files.FileError('INVALID_PATH', `${path || 'Nothing'} is not a whole path`, path);
  return normalize(path);
}

/** Works on a file, or refuses with why it couldn't and where: at `path`, unless what failed says another */
async function at<T>(path: string, refuse: FileScope['refuse'], work: (path: string) => Promise<T>): Promise<T> {
  try {
    return await work(whole(path));
  } catch (error) {
    const { message, code, path: where } = files.fileErrorOf(error, path);
    throw refuse('file', message, { code, path: where });
  }
}

/** The same for a file git may have named, whose path then starts at the top of the checkout `checkoutOf` is in */
const atNamed = <T>({ path, checkoutOf }: NamedFile, refuse: FileScope['refuse'], work: (path: string) => Promise<T>): Promise<T> =>
  checkoutOf === undefined ? at(path, refuse, work) : at(checkoutOf, refuse, async (folder) => work(await fromTop(folder, path)));

async function fromTop(folder: string, path: string): Promise<string> {
  const directories = await withRepository(folder, (repository) => repository.resolveGitDirectories());
  if (!directories) throw new files.FileError('INVALID_PATH', `${folder} is in no git checkout`, path);
  const inside = directories.prefix.split('/').filter(Boolean);
  // Gone up from as the folder was opened, so its files keep the paths the explorer shows them by; a folder opened
  // through a link is not inside the checkout by that spelling, and the one it leads to is
  const within = inside.length === 0 || folder.endsWith(sep + inside.join(sep)) ? folder : await realpath(folder);
  return resolve(within, ...inside.map(() => '..'), path);
}

/** What is in a folder, its folders first */
export async function listFolder({ path }: { path: string }, { refuse }: FileScope): Promise<FileInfo[]> {
  return at(path, refuse, files.listFolder);
}

export async function readFile({ path }: { path: string }, { refuse }: FileScope): Promise<FileContent> {
  return at(path, refuse, files.readFile);
}

/** Waits for as long as a file is the version an editor shows (`FileContent.version`), and answers which it is then */
export async function waitForChange(
  { path, version }: { path: string; version: string },
  { signal }: CommandScope<never>,
): Promise<string> {
  return otherVersion(path, version, signal);
}

/** Where on disk a file is that git names, there or not */
export async function resolvePath({ path, checkoutOf }: Required<NamedFile>, { refuse }: FileScope): Promise<string> {
  return atNamed({ path, checkoutOf }, refuse, async (file) => file);
}

/** Writes a file, and answers where. One that git named has to be there: moved or deleted since, it isn't made again */
export async function writeFile({ content, ...file }: NamedFile & { content: string }, { refuse }: FileScope): Promise<string> {
  return atNamed(file, refuse, async (path) => {
    if (file.checkoutOf !== undefined) await access(path);
    await files.writeFile(path, content);
    await noteUserChange(path);
    return path;
  });
}

export async function createFolder({ path }: { path: string }, { refuse }: FileScope): Promise<void> {
  await at(path, refuse, files.createFolder);
}

export async function deleteFile({ path }: { path: string }, { refuse }: FileScope): Promise<void> {
  await at(path, refuse, async (file) => {
    await files.deleteFile(file);
    await noteUserChange(file);
  });
}

export async function renameFile({ path, to }: { path: string; to: string }, { refuse }: FileScope): Promise<void> {
  await at(path, refuse, async (file) => {
    const target = whole(to);
    await files.renameFile(file, target);
    await noteUserChange(file, target);
  });
}

/** Moves files and folders into a folder, all of them or none, and answers where each was and is */
export async function moveFiles(
  { paths, folder }: { paths: string[]; folder: string },
  { refuse }: FileScope,
): Promise<{ from: string; to: string }[]> {
  const moved: { from: string; to: string }[] = [];
  await at(folder, refuse, async (target) => {
    const named = paths.map(whole);
    // What is in a folder that is moving goes with it, and is not at its own path by the time its turn comes
    const moving = named.filter((path) => !named.some((other) => path.startsWith(other + sep)));
    await files.moveFiles(moving, target, async (from, to) => {
      moved.push({ from, to });
      await noteUserChange(from, to);
    });
  });
  return moved;
}

/** Copies files into a folder. One whose name is taken there gets a number after it */
export async function copyFiles({ paths, folder }: { paths: string[]; folder: string }, { refuse }: FileScope): Promise<void> {
  await at(folder, refuse, async (target) => {
    for (const path of paths.map(whole)) await noteUserChange(await files.copyInto(path, target));
  });
}

/** Every file of a folder and of the folders in it, but for what its repository ignores */
export async function findFiles({ folder }: { folder: string }, { refuse, signal }: FileScope): Promise<string[]> {
  return at(folder, refuse, (inside) => search.findFiles(inside, signal));
}

/**
 * Finds a text in the files of a folder. Whoever asked hears of each file with the lines it was found in, and is answered
 * whether that was all of them: a search ends once it has found the most it may
 */
export async function searchFiles(
  asked: FileSearch,
  { refuse, signal, progress }: CommandScope<{ search: {} }, SearchResult>,
): Promise<{ complete: boolean }> {
  try {
    return await search.searchFiles(asked, progress, signal);
  } catch (error) {
    throw error instanceof search.SearchError ? refuse('search', error.message) : error;
  }
}
