import * as path from 'node:path';
import { realpath } from 'node:fs/promises';

/** Where a file really is, past every link on the way to it; the end of its path that is not there stays as it is named */
export async function realPathOf(file: string): Promise<string> {
  try {
    return await realpath(file);
  } catch {
    const folder = path.dirname(file);
    return folder === file ? file : path.join(await realPathOf(folder), path.basename(file));
  }
}
