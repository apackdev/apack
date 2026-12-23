// Scripts and flows as files on the user's disk: each a JSON file of its own, named after it.
import { readFile, writeFile } from 'node:fs/promises';
import * as path from 'node:path';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { fileNameOf, objectsIn } from './model/parse.ts';

/** A file that the user chose to import, as the window read it */
export interface ChosenFile {
  name: string;
  text: string;
}

/** What is in the files, each thing once by its id: of two with one id, the last. Throws for a file that `read` can't read, naming it */
export function readFiles<T extends { id: string }>(files: readonly ChosenFile[], read: (text: string) => T[]): T[] {
  const found = files.flatMap(({ name, text }) => {
    try {
      return read(text);
    } catch (error) {
      throw new Error(`${name}: ${errorMessage(error)}`, { cause: error });
    }
  });
  return [...new Map(found.map((item) => [item.id, item])).values()];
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
