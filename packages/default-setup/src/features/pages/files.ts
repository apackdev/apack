// What the windows ask of the folders on disk among the pages. Their files have no rows: the page of a folder says where it
// is, and counts what was done in it from here, so that every window knows to read there again.
import * as path from 'node:path';
import type { ChangesOf, CommandScope } from '@apackdev/sdk/define';
import { query, transact, update } from '#generated/ears.ts';
import { noteUserChange } from '#features/code/be/services/user-changes.ts';
import {
  createFile,
  createFolder,
  directoryAt,
  DiskError,
  listFiles,
  moveFiles,
  readText,
  renameFile,
  underFreeName,
  whereIs,
  writeText,
  type DiskEntry,
  type DiskProblem,
  type FileText,
} from './disk.ts';
import type { Document, PageId } from './entities.ts';
import { addPage } from './places.ts';
import type { PagePlace } from './tree.ts';

/** A file by its path in the folder a page shows. An empty path is that folder itself */
export interface PageFile {
  id: PageId;
  file: string;
}

type DiskRefusals = Record<Exclude<DiskProblem, 'changed'>, {}> & { changed: { text: string } };
export type DiskScope = CommandScope<DiskRefusals>;

export const fileCommands = {
  /** Puts a folder on disk among the pages */
  linkFolder: async (
    { directory, target, position = 'inside' }: { directory: string } & Partial<PagePlace>,
    scope: DiskScope,
  ): Promise<PageId> => {
    const found = await onDisk(scope, () => directoryAt(directory));
    return transact(() => addPage({ title: nameOf(found), path: found }, { target, position }, scope));
  },

  /** Shows another folder where one was, as when it was moved on the disk. A page that has the folder's name follows it */
  relinkFolder: async ({ id, directory }: { id: PageId; directory: string }, scope: DiskScope): Promise<void> => {
    const found = await onDisk(scope, () => directoryAt(directory));
    transact(() => {
      const before = folderOf(id, scope);
      const isNamedAfterIt = query.ids(id, { includeTrashed: true }).first(['title'])?.title === nameOf(before);
      update(id, { path: found, ...(isNamedAfterIt && { title: nameOf(found) }) });
    });
  },

  /** What is in a folder, or in one further in */
  listFiles: async ({ id, file }: PageFile, scope: DiskScope): Promise<DiskEntry[]> =>
    onDisk(scope, () => listFiles(folderOf(id, scope), file)),

  readFile: async ({ id, file }: PageFile, scope: DiskScope): Promise<FileText> => onDisk(scope, () => readText(folderOf(id, scope), file)),

  /** Writes what was typed over `base` in a part of a file. One that holds something else by now is refused, with that */
  saveFile: async (
    { id, file, part, text, base }: PageFile & { part: keyof FileText; text: string; base: string },
    scope: DiskScope,
  ): Promise<{ text: string }> => {
    await onDisk(scope, () => writeText(folderOf(id, scope), file, part, text, base));
    count([id], 'fileSaves');
    return { text };
  },

  /** Makes a file in a folder, under the first name like its own that is free, and answers its path */
  addFile: async ({ id, file, name, text }: PageFile & { name: string; text?: string }, scope: DiskScope): Promise<string> =>
    changing([id], scope, () => underFreeName(name, (free) => createFile(folderOf(id, scope), file, free, text))),

  addFolder: async ({ id, file, name }: PageFile & { name: string }, scope: DiskScope): Promise<string> =>
    changing([id], scope, () => underFreeName(name, (free) => createFolder(folderOf(id, scope), file, free))),

  /** Gives a file another name, and answers its path then */
  renameFile: async ({ id, file, name }: PageFile & { name: string }, scope: DiskScope): Promise<string> =>
    changing([id], scope, () => renameFile(folderOf(id, scope), file, name)),

  /** Moves files into a folder, of the same page or another: all of them or none */
  moveFiles: async ({ files, into }: { files: PageFile[]; into: PageFile }, scope: DiskScope): Promise<void> => {
    const placeOf = ({ id, file }: PageFile) => ({ folder: folderOf(id, scope), file });
    const pages = [...files, into].map(({ id }) => id);
    await changing(pages, scope, () => moveFiles(files.map(placeOf), placeOf(into)));
  },

  /** Notes that files went to the system's trash, where a window puts them itself */
  filesDeleted: async ({ id, files }: { id: PageId; files: string[] }, scope: DiskScope): Promise<void> => {
    const folder = folderOf(id, scope);
    await changing([id], scope, () => noteUserChange(...files.map((file) => whereIs(folder, file))));
  },
};

const nameOf = (directory: string): string => path.basename(directory) || directory;

/** The folder a page shows. One in the trash still does, so that what was typed in a file of it is stored */
function folderOf(id: PageId, { refuse }: DiskScope): string {
  const folder = query.ids(id, { includeTrashed: true }).first(['path'])?.path;
  if (folder === undefined) throw refuse('not-found', 'This folder is no longer in Pages');
  return folder;
}

/** Does something on the disk, and refuses it in the words the disk's own refusal has */
export async function onDisk<T>({ refuse }: DiskScope, work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (!(error instanceof DiskError)) throw error;
    const { kind, message, text } = error;
    throw kind === 'changed' ? refuse(kind, message, { text: text! }) : refuse(kind, message);
  }
}

/** Does something to the files of folders. The windows then list them again, also when it wasn't all done */
async function changing<T>(ids: readonly PageId[], scope: DiskScope, work: () => Promise<T>): Promise<T> {
  try {
    return await onDisk(scope, work);
  } finally {
    count(ids, 'fileChanges');
  }
}

const count = (ids: readonly PageId[], what: 'fileChanges' | 'fileSaves'): void =>
  transact(() => {
    for (const { id, ...counted } of query.ids([...new Set(ids)], { includeTrashed: true }).all([what])) {
      const changes: ChangesOf<typeof Document> = {};
      changes[what] = (counted[what] ?? 0) + 1;
      update(id, changes, { touch: false });
    }
  });
