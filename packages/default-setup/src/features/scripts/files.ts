// Scripts and flows as files on the user's disk: each a JSON file of its own, named after it.
import { readFile, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import type { CommandScope } from '@apackdev/sdk/define';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { fileNameOf, objectsIn } from './model/parse.ts';

/** A file that the user chose to import, as the window read it */
export interface ChosenFile {
  name: string;
  text: string;
}

/** What an import is asked with. It asks before it changes what is there: `replace` says yes */
export interface ImportArgs {
  files: ChosenFile[];
  replace?: boolean;
}

/** Why an import took in nothing: a file isn't one, or something is there already and is another */
export type ImportRefusals = { 'unreadable': {}; 'would-replace': { labels: string[] } };

/** Something a file holds, and what is there now under its id */
interface Found<T, Now> {
  file: T;
  now: Now | undefined;
}

/**
 * What these files hold: `ids` of all of it, and as `news` what isn't there just as it is. Of two with one id, the last
 * counts. It refuses where any of them can't be read, and where one would change what is there and nobody said yes to that
 */
export function takeIn<T extends { id: string }, Now extends { id: string; label: string }>(
  { files, replace = false }: ImportArgs,
  read: (text: string) => T[],
  there: readonly Now[],
  isSame: (file: T, now: Now) => boolean,
  { refuse }: Pick<CommandScope<ImportRefusals>, 'refuse'>,
): { ids: string[]; news: Found<T, Now>[] } {
  const found = new Map<string, T>();
  for (const { name, text } of files) {
    try {
      for (const item of read(text)) found.set(item.id, item);
    } catch (error) {
      throw refuse('unreadable', `${name}: ${errorMessage(error)}`);
    }
  }
  const known = new Map(there.map((item) => [item.id, item]));
  const news = [...found.values()].map((file) => ({ file, now: known.get(file.id) })).filter(({ file, now }) => !now || !isSame(file, now));
  const labels = news.flatMap(({ now }) => now?.label ?? []);
  if (labels.length > 0 && !replace) throw refuse('would-replace', 'Some of these are there already', { labels });
  return { ids: [...found.keys()], news };
}

/**
 * Writes `text` into a folder, as a file named after `label`. It goes over the file that was exported from the same thing
 * before, and beside any other of that name
 */
export async function writeExport(folder: string, { id, label }: { id: string; label: string }, text: string): Promise<void> {
  const name = fileNameOf(label);
  for (let copy = 1; ; copy++) {
    const file = path.join(folder, copy === 1 ? `${name}.json` : `${name}-${copy}.json`);
    try {
      // `wx` writes only where there is no file, one that was made a moment ago included
      return await writeFile(file, text, { flag: 'wx' });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    }
    if (holds(await readFile(file, 'utf8'), id)) return writeFile(file, text);
  }
}

/** Whether a file is the export of this one thing */
function holds(text: string, id: string): boolean {
  try {
    const [first, ...others] = objectsIn(text);
    return first?.id === id && others.length === 0;
  } catch {
    return false;
  }
}
