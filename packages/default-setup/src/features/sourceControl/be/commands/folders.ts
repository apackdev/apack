// The folders a repository has beside the one it is asked of: its worktrees, its submodules, and the repositories under
// a folder.
import type { FoundRepository, WorktreeEntry } from '@apackdev/git';
import { tell } from '#generated/events.ts';
import { AppGitRepository } from '../app-git-repository.ts';
import { progressDuring, reading, writing, type GitScope } from '../repository-work.ts';
import type { GitProgressDuring } from '../types.ts';

export async function readWorktrees({ directory }: { directory: string }, { refuse }: GitScope): Promise<WorktreeEntry[]> {
  return reading(directory, refuse, (repository) => repository.worktreeList());
}

export async function addWorktree(
  { directory, path, branch, createBranch }: { directory: string; path: string; branch?: string; createBranch?: boolean },
  { refuse }: GitScope,
): Promise<void> {
  await writing(directory, refuse, (repository) => repository.worktreeAdd(path, branch, createBranch));
}

export async function removeWorktree(
  { directory, path, force }: { directory: string; path: string; force?: boolean },
  { refuse }: GitScope,
): Promise<void> {
  await writing(directory, refuse, (repository) => repository.worktreeRemove(path, force));
}

/** Moves the Code surface to one of the repository's worktrees. A path it does not list as one is refused, and the folder stays */
export async function switchWorktree({ directory, path }: { directory: string; path: string }, { refuse }: GitScope): Promise<void> {
  await reading(directory, refuse, async (repository) => {
    const worktrees = await repository.worktreeList();
    if (!worktrees.some((worktree) => worktree.path === path)) throw new Error(`${path} isn't a worktree of this repository`);
  });
  tell('code', { type: 'SELECT_REPOSITORY', path });
}

/** The repositories under a folder: its own, nested ones, submodules and linked worktrees. None where it can't be read */
export async function findRepositories({ under }: { under: string }): Promise<{ repositories: FoundRepository[]; truncated: boolean }> {
  return AppGitRepository.repositoriesUnder(under).catch(() => ({ repositories: [], truncated: false }));
}

/**
 * Brings a submodule to the commit the repository records for it, setting it up first if it is not: what makes a
 * submodule's row that says it is on another commit go away, short of committing the commit it is on
 */
export async function updateSubmodule(
  { directory, path }: { directory: string; path: string },
  { refuse, progress }: GitScope<GitProgressDuring>,
): Promise<void> {
  await writing(directory, refuse, (repository) =>
    repository.updateSubmodules([path], { onProgress: progressDuring(progress, 'submodule') }),
  );
}
