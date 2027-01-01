// The repositories the user has said may have programs run that their own files name: by Git, for their configuration and hooks,
// and by an agent, for what it reads there (`agents/be/trust.ts`). Each is known by where its git state really lives, which a
// linked worktree shares with its repository.
import { create, destroy, query, update } from '#generated/ears.ts';

const rowsOf = (repository: string) => query.of('TrustedRepository').where('path', repository).ids();

/** Whether an agent may go by what it names */
export const isTrusted = (repository: string): boolean => rowsOf(repository).length > 0;

/** Whether Git may, which takes that its user could see what it would run */
export function isTrustedForGit(repository: string): boolean {
  try {
    const rows = query.of('TrustedRepository').where('path', repository).all(['gitUnseen']);
    return rows.some(({ gitUnseen }) => !gitUnseen);
  } catch {
    // No data to read, as in a tool that opens a repository outside the app: none is trusted
    return false;
  }
}

/** With `gitUnseen` for the agents alone, where it wasn't trusted for Git before */
export function rememberTrust(repository: string, { gitUnseen }: { gitUnseen?: boolean } = {}): void {
  const [trusted] = rowsOf(repository);
  if (trusted === undefined) create('TrustedRepository', { path: repository, ...(gitUnseen && { gitUnseen }) });
  else if (!gitUnseen) update(trusted, { gitUnseen: null });
}

/** Git and the agents ask again before they run anything that this repository names */
export function forgetTrust({ repository }: { repository: string }): void {
  for (const id of rowsOf(repository)) destroy(id);
}

/** Every trusted repository, by path */
export const trustedRepositories = (): string[] =>
  query
    .of('TrustedRepository')
    .all(['path'])
    .map(({ path }) => path)
    .sort();
