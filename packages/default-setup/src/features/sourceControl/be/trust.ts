// The repositories the user has said may have programs run that their own files name: by Git, for their configuration and hooks,
// and by an agent, for what it reads there (`agents/be/trust.ts`). Each is known by where its git state really lives, which a
// linked worktree shares with its repository.
import { create, destroy, query } from '#generated/ears.ts';

const rowsOf = (repository: string) => query.of('TrustedRepository').where('path', repository).ids();

export function isTrusted(repository: string): boolean {
  try {
    return rowsOf(repository).length > 0;
  } catch {
    // No data to read, as in a tool that opens a repository outside the app: none is trusted
    return false;
  }
}

export function rememberTrust(repository: string): void {
  if (!isTrusted(repository)) create('TrustedRepository', { path: repository });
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
