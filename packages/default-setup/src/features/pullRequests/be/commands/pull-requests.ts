// The pull requests themselves: listed, read, opened, changed, merged and checked out.
import type { BranchCheckout } from '@apackdev/git';
import type { CommandScope } from '@apackdev/sdk/framework';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import type { AppGitRepository } from '#features/sourceControl/be/app-git-repository.ts';
import { withRepository } from '#features/sourceControl/be/repositories.ts';
import type { GitFailure } from '#features/sourceControl/be/types.ts';
import { tell } from '#generated/events.ts';
import { baseRemoteOf, fetchSide } from '../comparisons.ts';
import { GitHubApiError, type GitHubApi, type GitHubApiFailure, type PRListPage, type PRListState } from '../github-api.ts';
import { asShown, gitHubOf, onCheckout, onGitHub, refusedBy, type PullRequestScope } from '../on-github.ts';
import type { GhPullRequest, PRDetails } from '../types.ts';

/** Whether this app's sign-in can work with the pull requests of the repository the remote names: `ok`, or why not, with what to tell the user */
export async function checkAccess({ directory }: { directory: string }): Promise<{ access: 'ok' | GitHubApiFailure; message?: string }> {
  try {
    await withRepository(directory, async (repository) => (await gitHubOf(repository)).github.checkAccess());
    return { access: 'ok' };
  } catch (error) {
    return { access: error instanceof GitHubApiError ? error.reason : 'failed', message: errorMessage(error) };
  }
}

/** A page of the pull requests in `state`, newest first, from `after` (the last page's `next`), by `query` where there is one; `next` is `null` on the last */
export async function list(
  { directory, state, query, after }: { directory: string; state: PRListState; query?: string; after?: string },
  { refuse }: PullRequestScope,
): Promise<PRListPage> {
  return onGitHub(directory, refuse, (github) => github.listPRs({ state, ...(query && { query }), ...(after && { after }) }));
}

/** The current branch's own pull request, `null` where it has none */
export async function findForBranch({ directory }: { directory: string }, { refuse }: PullRequestScope): Promise<GhPullRequest | null> {
  return onCheckout(directory, refuse, async (repository) => {
    const branch = await currentBranch(repository);
    // A detached HEAD is no branch, and so has no pull request of its own: GitHub is not asked
    if (branch === undefined) return null;
    const { github, remote } = await gitHubOf(repository);
    const found = await github.findPRForBranch(await nameOnRemote(repository, branch, remote));
    return found && asShown(github, found);
  });
}

/** A pull request's details once GitHub has worked out whether it can merge */
export async function readDetails(
  { directory, number }: { directory: string; number: number },
  { refuse }: PullRequestScope,
): Promise<PRDetails> {
  return onGitHub(directory, refuse, (github) => settledDetails(github, number));
}

/** Opens a pull request from the branch checked out */
export async function create(
  { directory, ...proposed }: { directory: string; title: string; body: string; base?: string; draft?: boolean },
  { refuse }: PullRequestScope,
): Promise<GhPullRequest> {
  return onCheckout(directory, refuse, async (repository) => {
    const branch = await currentBranch(repository);
    if (branch === undefined) {
      throw new Error('The checkout is on a detached HEAD, not a branch. Check out a branch to open a pull request from it.');
    }
    const { github, remote } = await gitHubOf(repository);
    const { comments: _comments, ...pr } = await github.createPR({ ...proposed, head: await nameOnRemote(repository, branch, remote) });
    return pr;
  });
}

/**
 * Changes its title, body or base. A base moved has GitHub work out again whether it can merge, so its details are
 * answered once it has; the words don't, and nothing is
 */
export async function update(
  { directory, number, ...changes }: { directory: string; number: number; title?: string; body?: string; base?: string },
  { refuse }: PullRequestScope,
): Promise<PRDetails | undefined> {
  return onGitHub(directory, refuse, async (github) => {
    await github.updatePR(number, changes);
    return changes.base ? detailsIfRead(github, number) : undefined;
  });
}

/**
 * Makes a draft of it, or marks it ready. Ready is what has GitHub work out whether it can merge, so its details are
 * answered once it has, where they could be read
 */
export async function setDraft(
  { directory, number, isDraft }: { directory: string; number: number; isDraft: boolean },
  { refuse }: PullRequestScope,
): Promise<PRDetails | undefined> {
  return onGitHub(directory, refuse, async (github) => {
    if (isDraft) {
      await github.markDraft(number);
      return undefined;
    }
    await github.markReady(number);
    return detailsIfRead(github, number);
  });
}

/**
 * `sha` is the head shown: GitHub merges nothing where the head has moved since (`head-moved`). A refused merge
 * carries the pull request read again, where it could be, so the panel shows what refused it
 */
export async function merge(
  { directory, number, method, sha }: { directory: string; number: number; method?: 'merge' | 'squash' | 'rebase'; sha?: string },
  { refuse }: CommandScope<{ github: { reason: GitHubApiFailure; details?: PRDetails }; git: GitFailure }>,
): Promise<void> {
  let details: PRDetails | undefined;
  try {
    await withRepository(directory, async (repository) => {
      const { github } = await gitHubOf(repository);
      await github.mergePR(number, method, sha).catch(async (error: unknown) => {
        details = await detailsIfRead(github, number);
        throw error;
      });
    });
  } catch (error) {
    if (!details || !(error instanceof GitHubApiError)) throw refusedBy(refuse, error);
    throw refuse('github', error.message, { reason: error.reason, details });
  }
  // GitHub moved the base, which the repository here has yet to hear of
  tell('sourceControl', { type: 'FETCH', directory });
}

export async function close({ directory, number }: { directory: string; number: number }, { refuse }: PullRequestScope): Promise<void> {
  await onGitHub(directory, refuse, (github) => github.closePR(number));
}

/**
 * Deletes a pull request's branch through GitHub, only where it is a branch of the repository the checkout's
 * remote names — another repository's is not this checkout's to delete — that no other open pull request is
 * from. One GitHub already deleted, on merge say, is deleted
 */
export async function deleteBranch(
  { directory, number }: { directory: string; number: number },
  { refuse }: PullRequestScope,
): Promise<void> {
  await onGitHub(directory, refuse, async (github, repository, { remote }) => {
    const { branch, headInRemote } = await github.readHead(number);
    if (!headInRemote) {
      throw new Error(`#${number} is from a branch of another repository, a fork, which is not this checkout's to delete.`);
    }
    const others = (await github.openPRsFromBranch(branch)).filter((other) => other !== number);
    if (others.length > 0) {
      const named = others.map((other) => `#${other}`).join(', ');
      throw new Error(
        `${branch} is kept: open pull request${others.length > 1 ? 's' : ''} ${named} ${others.length > 1 ? 'are' : 'is'} from it too.`,
      );
    }
    await github.deleteBranch(branch);
    // Deleted through GitHub, so git's record of it here goes too, as a fetch that prunes would take it
    await repository.deleteRemoteTrackingBranch(branch, remote);
  });
  tell('sourceControl', { type: 'FETCH', directory });
}

/**
 * Checks out the pull request's head as a branch here, and answers with it and what that did to a branch already there.
 * A head on the checkout's own remote is that remote's branch, fetched and checked out under its name, following it;
 * any other — a fork's — is GitHub's ref of the pull request, fetched from the remote naming the repository it is on and
 * checked out as `pr/<number>`, following nothing, since nothing here can push to it. A branch already here is moved
 * only forward (`checkoutBranchAt`). Every window is shown the checkout, as after any write here
 */
export async function checkout(
  { directory, number }: { directory: string; number: number },
  { refuse }: PullRequestScope,
): Promise<{ branch: string; checkout: BranchCheckout }> {
  const checkedOut = await onGitHub(directory, refuse, async (github, repository, remotes) => {
    const { branch, headInRemote } = await github.readHead(number);
    if (headInRemote) {
      const ref = await fetchSide(repository, branch, remotes.remote, 'head');
      return { branch, checkout: await repository.checkoutBranchAt(branch, ref, { track: true }) };
    }
    const ref = await repository.fetchPullRequest(number, await baseRemoteOf(repository, remotes));
    const local = `pr/${number}`;
    return { branch: local, checkout: await repository.checkoutBranchAt(local, ref) };
  });
  tell('sourceControl', { type: 'WRITTEN', directory });
  return checkedOut;
}

/** The branch checked out; nothing on a detached HEAD, which is no branch */
async function currentBranch(repository: AppGitRepository): Promise<string | undefined> {
  const branch = await repository.readCurrentBranch();
  return branch === 'HEAD' ? undefined : branch;
}

/** What the remote calls `branch`, the one checked out: the branch it follows there, where it follows one, and otherwise the same */
async function nameOnRemote(repository: AppGitRepository, branch: string, remote: string): Promise<string> {
  const upstream = (await repository.refsModel()).branches.find(({ current, remote: isRemote }) => current && !isRemote)?.upstream;
  return upstream?.startsWith(`${remote}/`) ? upstream.slice(remote.length + 1) : branch;
}

/** A pull request's details once GitHub has worked out whether it can merge, stamped with when they were read */
async function settledDetails(github: GitHubApi, number: number): Promise<PRDetails> {
  const { comments = [], ...pr } = await github.fetchPRDetailsSettled(number);
  await asShown(github, pr);
  for (const comment of comments) await asShown(github, comment);
  return { pr, comments, fetchedAt: Date.now() };
}

/** Those details where GitHub gives them: a write that succeeded is not refused for a read after it that did not */
const detailsIfRead = (github: GitHubApi, number: number): Promise<PRDetails | undefined> =>
  settledDetails(github, number).catch(() => undefined);
