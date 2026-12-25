// What the search across everything finds in Code: the files of the folder it is over.
import { sep } from 'node:path';
import type { SearchArgs, SearchHit } from '@apackdev/sdk/define';
import type { CommandScope } from '@apackdev/sdk/framework';
import { ask } from '#generated/events.ts';
import { findFiles } from './file-search.ts';
import { rankFiles } from './found-files.ts';
import { recentFiles } from './recent-files.ts';

/** The files whose path has what is typed, the likeliest first: all of them before anything is, with those opened last on top */
export async function findOpenable({ text, limit }: SearchArgs, { signal }: Pick<CommandScope, 'signal'>): Promise<SearchHit[]> {
  const started = await ask('code', 'GET_CODE_START');
  const folder = started.ok && started.value.baseDirectory;
  if (!folder) return [];
  const top = folder.endsWith(sep) ? folder : folder + sep;
  /** Paths as they are from the folder on, parted by `/` on any system */
  const inFolder = (paths: readonly string[]) =>
    paths.filter((path) => path.startsWith(top)).map((path) => path.slice(top.length).replaceAll(sep, '/'));

  const files = inFolder(await findFiles(folder, signal));
  return rankFiles(files, { text, limit, opened: inFolder(recentFiles()) }).map(
    ({ path, name, nameMarks, folder: inside, folderMarks }) => {
      const whole = top + path.replaceAll('/', sep);
      return {
        id: whole,
        title: name,
        titleMarks: nameMarks,
        ...(inside && { detail: inside, detailMarks: folderMarks }),
        open: { type: 'OPEN_FILE', path: whole },
      };
    },
  );
}
