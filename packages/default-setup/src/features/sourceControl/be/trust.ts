// The repositories the user has said may have git run what their own configuration and hooks name, each by where its git
// state really lives. A linked worktree shares its repository's.
import { create, query, write } from '#generated/ears.ts';

const rowsOf = (repository: string) => query('TrustedRepository').where('path', repository).ids();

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

/** Git asks again before it runs anything that this repository names */
export function forgetTrust({ repository }: { repository: string }): void {
  for (const id of rowsOf(repository)) write(id).destroy();
}

/** Every trusted repository, by path */
export const trustedRepositories = (): string[] =>
  query('TrustedRepository')
    .pick(['path'])
    .map(({ path }) => path)
    .sort();
