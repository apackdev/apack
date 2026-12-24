// The commits of what is checked out: made, changed, taken back, and read as a history.
import * as path from 'node:path';
import type { BlameLine, HistoryCommit, HistoryPage, RewriteStep, Trailer } from '@apackdev/git';
import { emitFlowEvent } from '#generated/events.ts';
import { settingsOf } from '#generated/settings.ts';
import type { AppGitRepository } from '../app-git-repository.ts';
import { writeCommitMessage } from '../commit-message.ts';
import { failureOf, SettledFailure } from '../failures.ts';
import { reading, rewriting, writing, type GitScope, type RewritingScope } from '../repository-work.ts';
import type { RewriteAction, UndoableAfter } from '../types.ts';
import { lastUndoable, undoableAfter } from '../undoable.ts';

/**
 * A message as it is committed: without the trailers the settings name (`trailersRemovedOnCommit`), by key whatever
 * its case, as git reads a key
 */
async function asCommitted(repository: AppGitRepository, message: string): Promise<string> {
  const { trailersRemovedOnCommit } = settingsOf('sourceControl').get();
  const removed = new Set(trailersRemovedOnCommit.map((key) => key.toLowerCase()));
  return removed.size === 0 ? message : repository.withoutTrailers(message, ({ key }) => removed.has(key.toLowerCase()));
}

/** Commits what is staged */
export async function commit({ directory, message }: { directory: string; message: string }, { refuse }: GitScope): Promise<UndoableAfter> {
  return writing(directory, refuse, async (repository) => {
    if ((await repository.readStagedFiles()).length === 0) {
      throw new Error('No files staged for commit. Please stage files before committing.');
    }
    await repository.commit(await asCommitted(repository, message)).catch((error: unknown) => {
      const { message: said, failure } = failureOf(error);
      if (!said.includes('Please tell me who you are')) throw error;
      throw new SettledFailure(
        'Git user not configured. Run "git config --global user.email" and "git config --global user.name"',
        failure,
      );
    });
    await tellOfCommit(repository, directory);
    return undoableAfter(repository);
  });
}

/** Tells the flows of the commit just made. It stands whether or not it can be read back */
async function tellOfCommit(repository: AppGitRepository, directory: string): Promise<void> {
  try {
    const [branch, [made]] = await Promise.all([repository.readCurrentBranch(), repository.gitLog(1)]);
    if (made)
      emitFlowEvent('git.committed', {
        directory,
        branch,
        hash: made.hash,
        message: [made.subject, made.body].filter(Boolean).join('\n\n'),
      });
  } catch {
    // The next read of the repository says what is wrong with it
  }
}

/**
 * Amends the last commit with what is staged, and with `message` in place of its own where one is given. One that a
 * remote branch already holds is refused as `published`, and amended only once the user says to go on
 */
export async function amend(
  { directory, message, evenIfPublished }: { directory: string; message?: string; evenIfPublished?: boolean },
  { refuse }: RewritingScope,
): Promise<UndoableAfter> {
  return rewriting(directory, refuse, async (repository) => {
    await repository.amend({ message: message === undefined ? undefined : await asCommitted(repository, message), evenIfPublished });
    return undoableAfter(repository);
  });
}

/** A commit's whole message, for rewording it */
export async function readCommitMessage({ directory, hash }: { directory: string; hash: string }, { refuse }: GitScope): Promise<string> {
  return reading(directory, refuse, (repository) => repository.commitMessage(hash));
}

/** The trailers git reads at the end of a message */
export async function readTrailers(
  { directory, message }: { directory: string; message: string },
  { refuse }: GitScope,
): Promise<Trailer[]> {
  return reading(directory, refuse, (repository) => repository.trailersIn(message));
}

/** A message without one of its trailers, every line of it: the message as it was where it has no such trailer */
export async function removeTrailer(
  { directory, message, trailer }: { directory: string; message: string; trailer: Trailer },
  { refuse }: GitScope,
): Promise<string> {
  return reading(directory, refuse, (repository) =>
    repository.withoutTrailers(message, ({ key, value }) => key === trailer.key && value === trailer.value),
  );
}

/** How many commits a page of the history holds */
const HISTORY_PAGE = 100;

/** The furthest back a rewrite reaches, in commits from what is checked out */
const REWRITE_REACH = 1000;

/**
 * What rewriting one commit asks of the engine: the commits from the one the rewrite starts after to what is checked
 * out, oldest first, each kept but `hash`, which is reworded, folded into the one before it or dropped. Refused for a
 * commit what is checked out does not hold, for a range with a merge in it, which a rewrite would flatten, and for a
 * fold of a first commit, which has nothing before it.
 */
async function rewriteOf(
  repository: AppGitRepository,
  hash: string,
  action: RewriteAction,
  message?: string,
): Promise<{ base: string; steps: RewriteStep[] }> {
  const line: HistoryCommit[] = [];
  // A fold reaches one further, to the commit it is folded into
  let found = false;
  let cursor: string | undefined;
  while (line.length < REWRITE_REACH) {
    const page = await repository.history({ cursor, limit: HISTORY_PAGE });
    for (const commit of page.commits) {
      if (commit.parents.length > 1) throw new Error('A merge is among these commits, and rewriting them would flatten it.');
      line.push(commit);
      if (found || (commit.hash === hash && action !== 'squash')) {
        const base = commit.parents[0];
        if (!base) throw new Error('The first commit has nothing before it to rewrite after.');
        return {
          base,
          steps: line.reverse().map(({ hash: each }) => ({
            commit: each,
            action: each === hash ? action : 'pick',
            ...(each === hash && message !== undefined && { message }),
          })),
        };
      }
      if (commit.hash === hash) found = true;
    }
    if (!page.cursor) break;
    cursor = page.cursor;
  }
  throw new Error(
    found ? 'The first commit has nothing before it to be folded into.' : 'That commit is not among the last ones of what is checked out.',
  );
}

/**
 * Rewords a commit of what is checked out, folds it into the one before it, or drops it, keeping those after it.
 * Refused as `published` where a remote branch already holds commits it would change
 */
export async function rewriteCommit(
  {
    directory,
    hash,
    action,
    message,
    evenIfPublished,
  }: {
    directory: string;
    hash: string;
    action: RewriteAction;
    message?: string;
    evenIfPublished?: boolean;
  },
  { refuse }: RewritingScope,
): Promise<UndoableAfter> {
  return rewriting(directory, refuse, async (repository) => {
    const { base, steps } = await rewriteOf(repository, hash, action, message);
    await repository.rewrite(base, steps, { evenIfPublished });
    return undoableAfter(repository);
  });
}

/** Takes back the last write the engine made here. Refused as `published` for a commit a remote branch already holds */
export async function undoLast(
  { directory, evenIfPublished }: { directory: string; evenIfPublished?: boolean },
  { refuse }: RewritingScope,
): Promise<UndoableAfter> {
  return rewriting(directory, refuse, async (repository) => {
    // With none, the engine's own refusal of an id it does not hold, `nothing-to-undo`
    await repository.undo((await lastUndoable(repository))?.id ?? '', { evenIfPublished });
    return undoableAfter(repository);
  });
}

export async function revertCommit({ directory, hash }: { directory: string; hash: string }, { refuse }: GitScope): Promise<void> {
  await writing(directory, refuse, (repository) => repository.revertCommit(hash));
}

export async function resetToCommit(
  { directory, hash }: { directory: string; hash: string },
  { refuse }: GitScope,
): Promise<UndoableAfter> {
  return writing(directory, refuse, async (repository) => {
    await repository.resetToCommit(hash);
    return undoableAfter(repository);
  });
}

/** What is checked out and every local branch, so another branch's commits are there to be picked. Nothing where there are none */
const wholeHistoryOf = async (repository: AppGitRepository): Promise<string[] | undefined> => {
  const refs = await repository.refsModel().catch(() => undefined);
  const local = (refs?.branches ?? []).filter((branch) => !branch.remote).map((branch) => branch.name);
  return local.length > 0 ? ['HEAD', ...local] : undefined;
};

/**
 * A page of the history: the whole of it, with `path` a file's in what is checked out, and with `cursor` the page after
 * the one that answered with it. Whoever asked stops the read by no longer waiting, as a panel does that asks again
 */
export async function readHistory(
  { directory, path, cursor }: { directory: string; path?: string; cursor?: string },
  { refuse, signal }: GitScope,
): Promise<HistoryPage> {
  return reading(directory, refuse, async (repository) => {
    const refs = path || cursor ? undefined : await wholeHistoryOf(repository);
    return repository.history({ refs, cursor, path, limit: HISTORY_PAGE, signal }).catch(async (error: unknown): Promise<HistoryPage> => {
      // A branch checked out with no commit yet has no HEAD to start from, and its history is empty
      if (!signal.aborted && refs && !(await repository.commitsExist('HEAD'))) return { commits: [] };
      throw error;
    });
  });
}

/**
 * Who last changed each line of a file, leaving out the commits the repository lists to be ignored. Whoever asked stops
 * the read by no longer waiting, as an editor does that asks for another file's
 */
export async function readBlame(
  { directory, path }: { directory: string; path: string },
  { refuse, signal }: GitScope,
): Promise<BlameLine[]> {
  return reading(directory, refuse, (repository) => repository.blame(path, { signal }));
}

/** Writes a message for what is staged, or for every change where nothing is */
export async function generateMessage({ directory }: { directory: string }, { refuse, signal }: GitScope): Promise<string> {
  return reading(directory, refuse, async (repository) => {
    const hasStaged = (await repository.readStagedFiles()).length > 0;
    return writeCommitMessage({
      diff: await repository.readDiff(undefined, hasStaged),
      branch: await repository.readCurrentBranch(),
      repoName: path.basename(repository.getWorkingDir()),
      signal,
    });
  });
}
