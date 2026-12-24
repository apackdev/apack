// One git engine for each folder in use, whoever uses it: the system that watches the folder the Code surface shows, and
// each command for as long as it runs. An engine keeps what it read, and orders what it writes, so two on one folder
// would read everything twice and miss each other's writes.
import { GitUnusableError } from '@apackdev/git';
import { createLogger } from '@apackdev/sdk/events';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { openGitRepository, type AppGitRepository } from './app-git-repository.ts';
import { gitPath } from './git-program.ts';

const logger = createLogger('git');

interface Held {
  repository: AppGitRepository;
  /** The git it was opened with */
  git: string;
  holders: number;
}
const held = new Map<string, Held>();

/** What is held of `directory`, unless git is another one by now. Those who hold that one keep it, and nobody else is given it */
function heldNow(directory: string): Held | undefined {
  const entry = held.get(directory);
  return entry?.git === gitPath() ? entry : undefined;
}

/**
 * The repository of `directory`, held open until `release`. The last to release it closes it, which lets go of what it
 * has open there, its readers and a fetch under way: on Windows those hold the folder in place
 */
export function holdRepository(directory: string): { repository: AppGitRepository; release: () => Promise<void> } {
  const entry = heldNow(directory) ?? { repository: openGitRepository(directory), git: gitPath(), holders: 0 };
  held.set(directory, entry);
  entry.holders += 1;
  let isHeld = true;
  return {
    repository: entry.repository,
    release: async () => {
      if (!isHeld) return;
      isHeld = false;
      entry.holders -= 1;
      if (entry.holders > 0) return;
      if (held.get(directory) === entry) held.delete(directory);
      await entry.repository.close().catch((error: unknown) => {
        logger.warn('A repository could not be closed', { directory, error: errorMessage(error) });
      });
    },
  };
}

/** Does `work` with the repository of `directory`, held open until the work has ended, and closed after it where nobody else holds it */
export async function withRepository<T>(directory: string, work: (repository: AppGitRepository) => Promise<T> | T): Promise<T> {
  const { repository, release } = holdRepository(directory);
  try {
    return await work(repository);
  } catch (error) {
    // It asked once whether its git can be used, and keeps to that. The next is a new one, which finds a git that was
    // installed since
    if (error instanceof GitUnusableError && held.get(directory)?.repository === repository) held.delete(directory);
    throw error;
  } finally {
    await release();
  }
}

/** The repository of `directory` where somebody holds it open */
export const repositoryOf = (directory: string): AppGitRepository | undefined => heldNow(directory)?.repository;
