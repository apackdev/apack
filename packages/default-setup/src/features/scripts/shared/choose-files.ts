// Importing and exporting as a person does it, for scripts and flows alike: they choose the files, or a folder, and are told
// what came of it.
import type { Outcome } from '@apackdev/state';
import { confirm, notify } from '@apackdev/sdk/fe';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { formatCount } from '@apackdev/ui/format';
import type { ChosenFile, ImportArgs } from '../files.ts';

/** What the things are called, for the words around them */
type Noun = 'script' | 'flow';

type Importing = Outcome<string[], { kind: string; message: string; labels?: string[] }>;
type Exporting = Outcome<void, { kind: string; message: string }>;

/** Takes in what the person chooses, asking before it changes what is there. Answers the ids, or nothing when nothing was taken in */
export async function importChosen(noun: Noun, take: (args: ImportArgs) => Promise<Importing>): Promise<string[] | undefined> {
  const files = await chooseFiles();
  if (!files) return undefined;
  let taken = await take({ files });
  if (!taken.ok && taken.failure.kind === 'would-replace') {
    const { labels = [] } = taken.failure;
    const isMeant = await confirm({
      title: labels.length === 1 ? `Replace “${labels[0]}”?` : `Replace ${formatCount(labels.length, noun)}?`,
      text: labels.length === 1 ? 'The file has a different version.' : `The files have different versions of these: ${labels.join(', ')}.`,
      action: 'Replace',
      danger: true,
    });
    if (!isMeant) return undefined;
    taken = await take({ files, replace: true });
  }
  if (!taken.ok) {
    notify({ kind: 'error', title: 'Nothing was imported', text: taken.failure.message });
    return undefined;
  }
  notify({ kind: 'success', title: `Imported ${formatCount(taken.value.length, noun)}` });
  return taken.value;
}

/** Writes these into the folder the person chooses, a file for each */
export async function exportChosen(
  noun: Noun,
  ids: string[],
  write: (args: { ids: string[]; folder: string }) => Promise<Exporting>,
): Promise<void> {
  const folder = await window.electronAPI?.fileUtils.selectDirectory();
  if (!folder) return;
  const written = await write({ ids, folder });
  if (written.ok) notify({ kind: 'success', title: `Exported ${formatCount(ids.length, noun)}`, text: folder });
  else notify({ kind: 'error', title: `Couldn't export the ${noun}s`, text: written.failure.message });
}

async function chooseFiles(): Promise<ChosenFile[] | undefined> {
  const files = window.electronAPI?.fileUtils;
  const chosen = await files?.selectPath({ type: 'file', allowMultiple: true });
  if (!files || !chosen || chosen.length === 0) return undefined;
  try {
    return await Promise.all(
      [chosen].flat().map(async (path) => ({ name: path.split(/[\\/]/).at(-1)!, text: await files.readFile(path) })),
    );
  } catch (error) {
    notify({ kind: 'error', title: 'Nothing was imported', text: errorMessage(error) });
    return undefined;
  }
}
