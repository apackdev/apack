// What can be done with scripts. A shipped one is code: the first change makes a row that takes its place, and holds the code
// it was made from.
import type { ChangesOf, CommandScope } from '@apackdev/sdk/define';
import { truncateResult } from '@apackdev/sdk/steps';
import { errorMessage, isEqual } from '@apackdev/sdk/utils/pure';
import { create, query, settingsOf, update, write } from './doors.ts';
import type { Script } from './entities.ts';
import { readFiles, writeExport, type ChosenFile } from './files.ts';
import { findScript, findScripts, servicesFor } from './find.ts';
import { fieldsOf, type ScriptFields } from './model/items.ts';
import { NO_PARAMS } from './model/params.ts';
import { isShippedId } from './model/parse.ts';
import { scriptFile, scriptsIn, type ScriptFile } from './model/transfer.ts';
import { runScript } from './run/run.ts';

type Changes = Omit<ChangesOf<typeof Script>, 'overrides'>;

export const add = ({ kind, label, ...more }: Pick<ScriptFields, 'kind' | 'label'> & Partial<ScriptFields>): string =>
  create('Script', { category: 'General', params: NO_PARAMS, code: '', ...more, kind, label }).id();

export function change({ id, changes }: { id: string; changes: Changes }, { refuse }: CommandScope<'not-found'>): void {
  const script = findScript(id);
  if (!script) throw refuse('not-found', 'That script was deleted');
  update(script.rowId ?? create('Script', { ...fieldsOf(script), overrides: { id, code: script.code } }).id(), changes);
}

export function duplicate({ id }: { id: string }, { refuse }: CommandScope<'not-found'>): string {
  const script = findScript(id);
  if (!script) throw refuse('not-found', 'That script was deleted');
  return create('Script', { ...fieldsOf(script), label: `${script.label} (copy)` }).id();
}

/** Deletes what the user made: a script of their own is gone, and one made of a shipped script is what its pack ships again */
export function remove({ ids }: { ids: string[] }): void {
  for (const { id, rowId } of findScripts()) if (rowId && ids.includes(id)) write(rowId).destroy();
}

/** Calls a category by another name in every script of the user's. What a pack ships stays where the pack puts it */
export function renameCategory({ from, to }: { from: string; to: string }): void {
  for (const { id } of query('Script').where('category', from).pickAll()) update(id, { category: to });
  const settings = settingsOf('scripts');
  const color = settings.get().categoryColors[from];
  if (color !== undefined) settings.set({ path: ['categoryColors', to], value: color });
}

/**
 * Runs what is on the screen, saved or not, and answers its result, short enough to show. What it reports on the way is the
 * command's progress
 */
export async function run(
  { script, params }: { script: ScriptFields; params: Record<string, unknown> },
  { refuse, signal, progress }: CommandScope<'threw', string>,
): Promise<unknown> {
  try {
    return truncateResult(await runScript(script, params, servicesFor, { signal, progress })) ?? null;
  } catch (error) {
    throw refuse('threw', errorMessage(error));
  }
}

/**
 * Takes in the scripts of these files, all of them or none, and answers their ids. Each goes where it came from: under its
 * own id, or over the shipped script it was made from. It asks before it changes one that is there: `replace` says yes
 */
export function importFiles(
  { files, replace = false }: { files: ChosenFile[]; replace?: boolean },
  { refuse }: CommandScope<{ 'unreadable': {}; 'would-replace': { labels: string[] } }>,
): string[] {
  let found: ScriptFile[];
  try {
    found = readFiles(files, scriptsIn);
  } catch (error) {
    throw refuse('unreadable', errorMessage(error));
  }
  const known = new Map(findScripts().map((script) => [script.id, script]));
  const news = found
    .map((file) => ({ file, now: known.get(file.id) }))
    .filter(({ file, now }) => !now || !isEqual(fieldsOf(file), fieldsOf(now)));
  const labels = news.flatMap(({ now }) => now?.label ?? []);
  if (labels.length > 0 && !replace) throw refuse('would-replace', 'Some of these scripts are there already', { labels });
  for (const { file, now } of news) {
    const { id, ...fields } = file;
    // What the file doesn't have, the script no longer has
    if (now?.rowId) update(now.rowId, { description: null, output: null, ...fields });
    else if (isShippedId(id)) create('Script', { ...fields, overrides: { id, code: now?.code ?? fields.code } });
    else create('Script', { id: id as Script['id'], ...fields });
  }
  return found.map(({ id }) => id);
}

/** Writes each as a file of its own into a folder */
export async function exportTo({ ids, folder }: { ids: string[]; folder: string }, { refuse }: CommandScope<'unwritable'>): Promise<void> {
  try {
    for (const script of findScripts()) if (ids.includes(script.id)) await writeExport(folder, script, scriptFile(script));
  } catch (error) {
    throw refuse('unwritable', errorMessage(error));
  }
}
