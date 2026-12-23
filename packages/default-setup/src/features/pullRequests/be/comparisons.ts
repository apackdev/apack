// What a pull request changes, or what a branch does that has none yet: its two sides fetched, and the files that differ
// read from where they parted.
import { errorMessage } from '@apackdev/sdk/utils/pure';
import type { AppGitRepository } from '#features/sourceControl/be/app-git-repository.ts';
import { services } from '#generated/services.ts';
import { gitHubOf } from './on-github.ts';

/** What is compared: `prNumber` reads the head from what GitHub keeps of that pull request, which outlives its branch */
export interface ComparisonAsk {
  baseBranch: string;
  headBranch?: string;
  prNumber?: number;
}

/** A comparison's two sides, fetched: the commit a file's original side is read at, and the ref of its changes */
export interface Comparison {
  /** Where the head left the base: the merge-base, which is what the comparison's files are listed from */
  original: string;
  head: string;
}

/** Each comparison a checkout's files were last listed from, so that opening one of them fetches nothing, for as long as the checkout is held open */
const compared = new WeakMap<AppGitRepository, Map<string, Comparison>>();

const keyOf = ({ baseBranch, headBranch, prNumber }: ComparisonAsk): string => `${baseBranch}...${headBranch ?? ''}#${prNumber ?? ''}`;

/** The comparison its files were last listed from, or a new one where they were not */
export const comparisonOf = async (repository: AppGitRepository, ask: ComparisonAsk): Promise<Comparison> =>
  compared.get(repository)?.get(keyOf(ask)) ?? compareAgain(repository, ask);

/**
 * Fetches a comparison's two sides, once, and works out where its files are read from. The head is what GitHub
 * keeps of a pull request where the asker names one (`refs/pull/<n>/head`), which outlives its branch and covers a
 * fork's, the branch's own fetched where only it is named, and the checkout's `HEAD` otherwise; the pull request's
 * ref and the base come from the remote naming the repository the pull request is on (`remotesOf`). A comparison with
 * a remote head is against the base as the remote has it, which is what GitHub compares with; one of the checkout
 * against its local base, or the remote's where there is no local one. Either side missing is said, by name
 */
export async function compareAgain(repository: AppGitRepository, ask: ComparisonAsk): Promise<Comparison> {
  const { baseBranch, headBranch, prNumber } = ask;
  let head = 'HEAD';
  let base = baseBranch;
  if (prNumber || headBranch) {
    const remotes = await remotesOf(repository);
    const baseRemote = await baseRemoteOf(repository, remotes);
    head = prNumber
      ? await repository.fetchPullRequest(prNumber, baseRemote)
      : await fetchSide(repository, headBranch!, remotes.remote, 'head');
    base = await fetchSide(repository, baseBranch, baseRemote, 'base');
  } else if (!(await repository.commitsExist(baseBranch))) {
    const remote = await repository.readRemote();
    base = remote && (await repository.commitsExist(`${remote.name}/${baseBranch}`)) ? `${remote.name}/${baseBranch}` : '';
    if (!base) throw new Error(`${baseBranch}, the branch this is compared with, is not a branch here or on the remote.`);
  }
  const original = await repository.mergeBase(base, head);
  if (!original) throw new Error(`${headBranch ?? 'This branch'} and ${baseBranch} share no commit, so there is nothing to compare.`);

  const comparison = { original, head };
  const ofRepository = compared.get(repository) ?? new Map<string, Comparison>();
  compared.set(repository, ofRepository.set(keyOf(ask), comparison));
  return comparison;
}

/**
 * The remotes a comparison fetches from: the head's, and the base's, which is where GitHub keeps a pull request's
 * ref. They are one remote but for a fork, whose base is its parent's (`gitHubOf`). Where GitHub cannot be asked —
 * no sign-in, or a remote elsewhere — both are the one the current branch follows, else `origin`, else the only one
 */
async function remotesOf(repository: AppGitRepository): Promise<{ remote: string; baseRemote?: string }> {
  const known = await gitHubOf(repository).catch(() => undefined);
  if (known) return known;
  const remote = await repository.readRemote();
  if (!remote) throw new Error("This repository has no remote, so a pull request's branches cannot be fetched.");
  return { remote: remote.name, baseRemote: remote.name };
}

/** The remote naming the repository a fork's pull requests are on, which nothing can be fetched from without */
export async function baseRemoteOf(repository: AppGitRepository, remotes: { baseRemote?: string }): Promise<string> {
  if (remotes.baseRemote) return remotes.baseRemote;
  const { github } = await gitHubOf(repository);
  const parent = `${github.repo.owner}/${github.repo.name}`;
  throw new Error(
    `This checkout is of a fork of ${parent}, and no remote here names ${parent}: add one (git remote add upstream ${services.github.endpoints.web}/${parent}.git) to read its pull requests' changes.`,
  );
}

/** Git's words for a fetch of a branch the remote does not have */
const notOnRemote = (error: unknown): boolean => /couldn't find remote ref/i.test(errorMessage(error));

/** Fetches `branch` from `remote`, saying of a branch the remote does not have which side it is */
export async function fetchSide(repository: AppGitRepository, branch: string, remote: string, side: 'base' | 'head'): Promise<string> {
  try {
    return await repository.fetchRemoteBranch(branch, remote);
  } catch (error) {
    if (!notOnRemote(error)) throw new Error(`${branch} could not be fetched from ${remote}: ${errorMessage(error)}`);
    throw new Error(
      side === 'head'
        ? `${branch} is no longer on the remote, so its changes cannot be compared.`
        : `${branch}, the branch this is compared with, is not on the remote.`,
    );
  }
}
