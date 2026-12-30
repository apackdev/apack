// Which checkout a folder is in, read from its files with no git run: for whoever has to know before git may, or where there
// is none.
import * as path from 'node:path';
import { readText } from '#features/code/be/utils/file-text.ts';
import { realPathOf } from '#features/code/be/utils/real-path.ts';

/** Every folder in it by its real path */
export interface Checkout {
  /** The folder it is checked out in */
  root: string;
  /**
   * What trust in it goes by (`trust.ts`): where its git state lives, as the engine names a repository, which a linked worktree
   * shares. Where that knows nothing of the folder it is the folder itself, for a stranger's can name any repository there is
   */
  repository: string;
  /** Where it is a linked worktree of a checkout: the folder of that */
  main?: string;
}

/** The checkout that a folder is in; nothing where it is in none */
export async function checkoutOf(folder: string): Promise<Checkout | undefined> {
  for (const root of foldersFrom(await realPathOf(folder))) {
    const state = await stateOf(root);
    if (state) return { root, ...(await repositoryOf(root, state)) };
  }
  return undefined;
}

/** A folder and every one it is in, the nearest first: up to one of them, where that is given */
export function foldersFrom(folder: string, upTo?: string): string[] {
  const above = path.dirname(folder);
  return above === folder || folder === upTo ? [folder] : [folder, ...foldersFrom(above, upTo)];
}

/** Where the git state of what is checked out in a folder lies: in it, or where a file there says */
async function stateOf(root: string): Promise<string | undefined> {
  const entry = path.join(root, '.git');
  const [, named] = /^gitdir:\s*(.+?)\s*$/m.exec((await readText(entry)) ?? '') ?? [];
  const state = named === undefined ? entry : path.resolve(root, named);
  return (await readText(path.join(state, 'HEAD'))) === undefined ? undefined : realPathOf(state);
}

/** Whose checkout a folder is, as far as that repository knows of it */
async function repositoryOf(root: string, state: string): Promise<Omit<Checkout, 'root'>> {
  const entry = path.join(root, '.git');
  const read = async (name: string) => (await readText(path.join(state, name)))?.trim();
  const named = async (from: string | undefined) => (from ? realPathOf(path.resolve(state, from)) : undefined);

  const shared = await named(await read('commondir'));
  if (shared !== undefined) {
    const isLinked = path.dirname(state) === path.join(shared, 'worktrees') && (await named(await read('gitdir'))) === entry;
    if (!isLinked) return { repository: root };
    return { repository: shared, ...(path.basename(shared) === '.git' && { main: path.dirname(shared) }) };
  }
  if (state === entry) return { repository: state };
  // A submodule's says where it is checked out
  const [, worktree] = /^\s*worktree\s*=\s*(.+)$/m.exec((await read('config')) ?? '') ?? [];
  return { repository: (await named(worktree)) === root ? state : root };
}
