import { settingsOf } from '#generated/settings.ts';

import type { AppGitRepository } from '#features/sourceControl/be/app-git-repository.ts';
import { withRepository } from '#features/sourceControl/be/repositories.ts';
import { gitHubApiFor } from '#features/pullRequests/be/on-github.ts';
import type { GhPullRequest, GhPRComment, GhReviewThread } from '#features/pullRequests/be/types.ts';
import { realPathOf } from '../utils/real-path.ts';
import { userChangesSince } from './user-changes.ts';
import path from 'path';
import os from 'os';

/** Where a git operation runs: `cwd` names the folder whose repository it is for, and defaults to `workingFolder()` */
export interface GitFolderOptions {
  cwd?: string;
}

export interface CliServiceType {
  /** The folder work that names none runs in: the one last opened in the code panel, then the default one; nothing when neither is set */
  workingFolder(): string | undefined;
  git: {
    readCurrentBranch(opts?: GitFolderOptions): Promise<string>;
    /**
     * Return the unified diff for the working copy vs HEAD. Pass a list of
     * paths to restrict to specific files, absolute or as the repository names
     * them, from its top; omit to get all changes. Used by the agents' chats to
     * assemble a `diff` artifact of what a turn changed.
     */
    readDiff(paths?: string[], opts?: GitFolderOptions): Promise<string>;
    /**
     * A copy of the working tree, or of the files `paths` names, kept outside the repository: its id, for
     * `changedSince` and `restoreCheckpoint`, and the files too large to be kept, which it can say nothing of
     */
    checkpoint(opts?: GitFolderOptions & { paths?: string[] }): Promise<{ id: string; notKept: string[] }>;
    /** What differs now from a copy, each file with whether it was added, modified or deleted since; of `paths` alone when given */
    changedSince(
      id: string,
      opts?: GitFolderOptions & { paths?: string[] },
    ): Promise<{ path: string; change: 'added' | 'modified' | 'deleted' }[]>;
    /**
     * The patch from one copy to another, of the files `paths` names from the top of the checkout. It reads only the
     * copies: nothing of the repository's is refreshed or locked, and its configuration does not change the text
     */
    diffBetween(from: string, to: string, opts: GitFolderOptions & { paths: string[] }): Promise<string>;
    /** Puts the working tree back as a copy has it, removing what was made since; `paths` alone when given */
    restoreCheckpoint(id: string, opts?: GitFolderOptions & { paths?: string[] }): Promise<void>;
    /**
     * Files as the repository names them, from its top with `/` between: `paths` are absolute, or from the folder. One
     * outside the repository has no such name and is left out
     */
    pathsInRepository(paths: string[], opts?: GitFolderOptions): Promise<string[]>;
  };
  /** The files and folders the user changed through the app from a time (`Date.now()`) on, by their real paths */
  userChangesSince(time: number): string[];
  /** The pull requests of the repository the working directory's remote names on GitHub, with the app's sign-in */
  github: {
    /** `null` where there is none, and where GitHub could not be asked */
    findPRForBranch(branch?: string, opts?: GitFolderOptions): Promise<GhPullRequest | null>;
    getPRDetails(number: number, repo?: { owner: string; name: string }): Promise<GhPullRequest & { comments: GhPRComment[] }>;
    getReviewThreads(number: number, repo?: { owner: string; name: string }): Promise<GhReviewThread[]>;
  };
}

function createCliService(): CliServiceType {
  function workingFolder(): string | undefined {
    const { baseDirectory, defaultBaseDirectory } = settingsOf('code').get() ?? {};
    const folder = baseDirectory || defaultBaseDirectory;
    return folder ? fromHome(folder) : undefined;
  }

  function resolveCwd(): string {
    const cwd = workingFolder();
    if (!cwd) {
      throw new Error('No project directory configured. Open a directory in the Code panel first.');
    }
    return cwd;
  }

  /** A folder as a path, `~` standing for the user's own */
  function fromHome(folder: string): string {
    if (folder === '~') return os.homedir();
    return folder.startsWith('~/') ? path.join(os.homedir(), folder.slice(2)) : folder;
  }

  /** The folder an operation is for */
  function folderFor(opts?: GitFolderOptions): string {
    return opts?.cwd === undefined ? resolveCwd() : fromHome(opts.cwd);
  }

  /**
   * Does one operation with the repository of a folder, opened where the folder really is: git answers for a folder
   * inside a repository from there, whatever link led to it
   */
  async function withGitRepo<T>(run: (repo: AppGitRepository) => Promise<T>, folder?: string): Promise<T> {
    return withRepository(await realPathOf(folderFor({ cwd: folder })), run);
  }

  /** The top of the checkout a folder is in, where it really is; nothing for a folder in none */
  async function repositoryTop(folder: string): Promise<string | undefined> {
    const directories = await withGitRepo((repo) => repo.resolveGitDirectories(), folder);
    return directories ? path.resolve(await realPathOf(folder), directories.prefix.replace(/[^/]+/g, '..')) : undefined;
  }

  /**
   * A file as it is named from a folder, `/` between; nothing for one outside it. By where the file really is: a folder
   * reached through a link is spelled one way by the user and another by what works in it
   */
  async function nameFrom(top: string, file: string): Promise<string | undefined> {
    const name = path.relative(top, await realPathOf(file));
    return name === '..' || name.startsWith(`..${path.sep}`) || path.isAbsolute(name) ? undefined : name.split(path.sep).join('/');
  }

  return {
    workingFolder,
    userChangesSince,
    git: {
      async readCurrentBranch(opts): Promise<string> {
        return withGitRepo((repo) => repo.readCurrentBranch(), opts?.cwd);
      },
      async readDiff(paths?: string[], opts?: GitFolderOptions): Promise<string> {
        if (!paths || paths.length === 0) return withGitRepo((repo) => repo.readDiff(), opts?.cwd);
        const folder = folderFor(opts);
        const top = await repositoryTop(folder);
        if (top === undefined) return withGitRepo((repo) => repo.readDiffs(paths), folder);
        // Read from the top, where a name from it is a path too
        const named = await Promise.all(paths.map(async (file) => (path.isAbsolute(file) && (await nameFrom(top, file))) || file));
        return withGitRepo((repo) => repo.readDiffs(named), top);
      },
      async checkpoint(opts) {
        return withGitRepo((repo) => repo.checkpoint(opts?.paths), opts?.cwd);
      },
      async changedSince(id, opts) {
        return withGitRepo((repo) => repo.changedSince(id, opts?.paths), opts?.cwd);
      },
      async diffBetween(from, to, opts) {
        return withGitRepo((repo) => repo.diffBetween(from, to, opts.paths), opts.cwd);
      },
      async restoreCheckpoint(id, opts): Promise<void> {
        await withGitRepo((repo) => repo.restoreCheckpoint(id, opts?.paths), opts?.cwd);
      },
      async pathsInRepository(paths, opts) {
        const folder = folderFor(opts);
        const top = await repositoryTop(folder);
        if (top === undefined) return [];
        return (await Promise.all(paths.map((file) => nameFrom(top, path.resolve(folder, file))))).filter((name) => name !== undefined);
      },
    },
    github: {
      async findPRForBranch(branch?: string, opts?: GitFolderOptions): Promise<GhPullRequest | null> {
        try {
          const { api, branchName } = await withGitRepo(
            async (repository) => ({
              branchName: branch || (await repository.readCurrentBranch()),
              api: await gitHubApiFor(repository),
            }),
            opts?.cwd,
          );
          return await api.findPRForBranch(branchName);
        } catch {
          return null;
        }
      },
      async getPRDetails(number: number, repo?: { owner: string; name: string }): Promise<GhPullRequest & { comments: GhPRComment[] }> {
        const api = await withGitRepo((repository) => gitHubApiFor(repository, repo));
        return api.getPRDetails(number);
      },
      async getReviewThreads(number: number, repo?: { owner: string; name: string }): Promise<GhReviewThread[]> {
        const api = await withGitRepo((repository) => gitHubApiFor(repository, repo));
        return api.getReviewThreads(number);
      },
    },
  };
}

export const cliService = createCliService();
