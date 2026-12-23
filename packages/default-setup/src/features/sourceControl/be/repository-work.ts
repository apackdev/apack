// How a command works on a repository: held open while it does, a failure refused with why and what can be done about
// it, and a write announced to every window.
import type { GitProgress } from '@apackdev/git';
import type { CommandScope } from '@apackdev/sdk/framework';
import { tell } from '#generated/events.ts';
import type { AppGitRepository } from './app-git-repository.ts';
import { failureOf, SettledFailure } from './failures.ts';
import { withRepository } from './repositories.ts';
import type { GitFailure, GitProgressDuring, ProgressDuring } from './types.ts';

/** What a command over a repository may be refused as: git's failure, with what can be done about it */
export type GitScope<Progress = unknown> = CommandScope<{ git: GitFailure }, Progress>;

/** The same for a command that changes commits: `published` where a remote branch holds them, which the user may go on with */
export type RewritingScope = CommandScope<{ git: GitFailure; published: {} }>;

type RefuseGit = (kind: 'git', message: string, failure: GitFailure) => Error;
type Work<T> = (repository: AppGitRepository) => Promise<T> | T;

/** Reads from the repository of `directory` */
export async function reading<T>(directory: string, refuse: RefuseGit, read: Work<T>): Promise<T> {
  try {
    return await withRepository(directory, read);
  } catch (error) {
    const { message, failure } = failureOf(error);
    throw refuse('git', message, failure);
  }
}

/**
 * Writes to the repository of `directory`, and has it announced. A write that failed changed nothing and is not, but
 * for one `changedAnyway` says may have left the repository somewhere else
 */
export function writing<T>(
  directory: string,
  refuse: RefuseGit,
  write: Work<T>,
  changedAnyway: (error: unknown) => boolean = () => false,
): Promise<T> {
  const announce = () => tell('sourceControl', { type: 'WRITTEN', directory });
  return reading(directory, refuse, async (repository) => {
    let answer: T;
    try {
      answer = await write(repository);
    } catch (error) {
      if (changedAnyway(error)) announce();
      throw error;
    }
    announce();
    return answer;
  });
}

/** Changes commits: one that a remote branch already holds is refused as `published`, which the window asks about */
export function rewriting<T>(directory: string, refuse: RewritingScope['refuse'], rewrite: Work<T>): Promise<T> {
  return writing(
    directory,
    (kind, message, failure) => (failure.code === 'published' ? refuse('published', message) : refuse(kind, message, failure)),
    rewrite,
  );
}

/** A push or a pull, which failed can be run again, with what can be done where the remote asked for a sign-in */
export async function remotely<T>(during: 'push' | 'pull', repository: AppGitRepository, running: Promise<T>): Promise<T> {
  try {
    return await running;
  } catch (error) {
    const { message, failure } = failureOf(error);
    const signIn = failure.code === 'authentication' ? await repository.signInHelp().catch(() => undefined) : undefined;
    throw new SettledFailure(message, { ...failure, during, ...(signIn && { signIn }) });
  }
}

/** Passes on what git says of how far along it is, as the progress of `during` */
export const progressDuring =
  (progress: (update: GitProgressDuring) => void, during: ProgressDuring) =>
  (said: GitProgress): void =>
    progress({ during, ...said });
