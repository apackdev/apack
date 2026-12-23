// A checkout's side of GitHub: the repository its pull requests are on, asked with this app's sign-in, and the remotes
// that name it and what it is a fork of.
import type { CommandScope } from '@apackdev/sdk/framework';
import type { AppGitRepository } from '#features/sourceControl/be/app-git-repository.ts';
import { withRepository } from '#features/sourceControl/be/repositories.ts';
import { services } from '#generated/services.ts';
import { createGitHubApi, GitHubApiError, sameRepo, type GitHubApi, type GitHubApiFailure, type GitHubRepo } from './github-api.ts';
import { storedSignIn } from './sign-in.ts';
import { gitHubRepoOf } from './ssh-host.ts';

/** What a command that asks GitHub may be refused as: GitHub's reason, which the panel acts on */
export type GitHubScope<Progress = unknown> = CommandScope<{ github: { reason: GitHubApiFailure } }, Progress>;

type RefuseGitHub = (kind: 'github', message: string, detail: { reason: GitHubApiFailure }) => Error;

/**
 * A checkout's pull requests on GitHub: the API for the repository they are on, and the remotes every fetch and
 * delete of the ask uses
 */
export interface GitHubOfCheckout {
  /** On the repository the remote names, or on its parent where that is a fork (`github.head` is the fork) */
  github: GitHubApi;
  /** The remote's name, as git names it: the one the current branch follows, else `origin`, else the only one */
  remote: string;
  /**
   * The remote that names `github.repo`, which a pull request's ref and its base are fetched from: `remote` itself,
   * or for a fork the remote naming its parent (`upstream`, as a rule). Absent for a fork with no such remote
   */
  baseRemote?: string;
}

function signedInToken(): string {
  const signIn = storedSignIn();
  if (!signIn) throw new GitHubApiError('signed-out', 'Sign in to GitHub in Settings → Code to work with pull requests.');
  return signIn.token;
}

interface AskedParent {
  /** Asked with this sign-in, of this repository: under another of either, GitHub may say something else */
  token: string;
  fork: GitHubRepo;
  parent: Promise<GitHubRepo | null>;
}

/** What each checkout's repository is a fork of, as GitHub said, for as long as the checkout is held open */
const parents = new WeakMap<AppGitRepository, AskedParent>();

/** The repository the checkout's own is a fork of, `null` for one that is no fork. A failed ask is not remembered */
function parentOf(repository: AppGitRepository, api: GitHubApi, token: string): Promise<GitHubRepo | null> {
  const known = parents.get(repository);
  if (known?.token === token && sameRepo(known.fork, api.repo)) return known.parent;
  const asked = { token, fork: api.repo, parent: api.readParent() };
  parents.set(repository, asked);
  asked.parent.catch(() => {
    if (parents.get(repository) === asked) parents.delete(repository);
  });
  return asked.parent;
}

/**
 * GitHub's API for the pull requests of the repository the checkout's remote names (`readRemote`), with this
 * app's sign-in, and the remotes to fetch from. Where that repository is a fork they are its parent's: listed,
 * opened and created there, from the fork's branches. Refuses, saying which, a checkout whose remote is not on
 * GitHub and an app that is not signed in
 */
export async function gitHubOf(repository: AppGitRepository): Promise<GitHubOfCheckout> {
  const { endpoints } = services.github;
  const remote = await repository.readRemote();
  const head = remote ? await gitHubRepoOf(remote.url, endpoints.web) : undefined;
  if (!remote || !head) throw new GitHubApiError('not-github', 'This repository has no remote on github.com.');
  const token = signedInToken();
  const own = createGitHubApi({ endpoints, token, repo: head, head });
  const parent = await parentOf(repository, own, token);
  if (!parent) return { github: own, remote: remote.name, baseRemote: remote.name };
  const remotes = await repository.readRemotes();
  const named = await Promise.all(
    remotes.map(async (other) => (sameRepo(await gitHubRepoOf(other.url, endpoints.web), parent) ? other.name : undefined)),
  );
  const baseRemote = named.find((name) => name !== undefined);
  return { github: createGitHubApi({ endpoints, token, repo: parent, head }), remote: remote.name, ...(baseRemote && { baseRemote }) };
}

/** GitHub's API for the pull requests of a checkout (`gitHubOf`), or of `named` where the caller names a repository */
export async function gitHubApiFor(repository: AppGitRepository, named?: GitHubRepo): Promise<GitHubApi> {
  if (!named) return (await gitHubOf(repository)).github;
  return createGitHubApi({ endpoints: services.github.endpoints, token: signedInToken(), repo: named, head: named });
}

/** Why GitHub refused, as the asker is told it, with the reason the panel acts on; any other error as it is */
export const refusedBy = (refuse: RefuseGitHub, error: unknown): unknown =>
  error instanceof GitHubApiError ? refuse('github', error.message, { reason: error.reason }) : error;

type Work<T> = (github: GitHubApi, repository: AppGitRepository, remotes: Omit<GitHubOfCheckout, 'github'>) => Promise<T>;

/** Does `work` with GitHub's API for the pull requests of `repository`. Refused where there is no remote on GitHub or no sign-in */
export async function onGitHubOf<T>(repository: AppGitRepository, refuse: RefuseGitHub, work: Work<T>): Promise<T> {
  try {
    const { github, ...remotes } = await gitHubOf(repository);
    return await work(github, repository, remotes);
  } catch (error) {
    throw refusedBy(refuse, error);
  }
}

/** The same for the checkout in `directory` */
export const onGitHub = <T>(directory: string, refuse: RefuseGitHub, work: Work<T>): Promise<T> =>
  withRepository(directory, (repository) => onGitHubOf(repository, refuse, work));

/** A text of GitHub's as shown, with the images in it loadable, beside the text as written, which an edit starts from */
export async function asShown<T extends { body: string; rawBody?: string }>(github: GitHubApi, item: T): Promise<T> {
  item.rawBody = item.body;
  item.body = await github.resolveAssetUrls(item.body);
  return item;
}
