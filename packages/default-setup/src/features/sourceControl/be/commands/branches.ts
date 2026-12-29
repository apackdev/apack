// The branches and tags of a repository: checked out, made, brought together, and exchanged with the remote.
import type { MergePreview, OperationMove } from '@apackdev/git';
import { storedSignIn } from '#features/pullRequests/be/sign-in.ts';
import { tell } from '#generated/events.ts';
import { failureOf, SettledFailure } from '../failures.ts';
import { repositoryOf } from '../repositories.ts';
import { progressDuring, reading, remotely, writing, type GitScope } from '../repository-work.ts';
import { isHostName } from '../sign-in-help.ts';
import type { Branches, GitProgressDuring, StartableOperation, UndoableAfter } from '../types.ts';
import { undoableAfter } from '../undoable.ts';

/** The branches of the repository and its remotes, and how each local one stands against what it follows */
export async function readBranches({ directory }: { directory: string }, { refuse }: GitScope): Promise<Branches> {
  return reading(directory, refuse, async (repository) => {
    const [branches, refs] = await Promise.all([repository.readBranches(), repository.refsModel().catch(() => undefined)]);
    const standing: Branches['standing'] = {};
    for (const { name, remote, upstream, upstreamGone, ahead, behind } of refs?.branches ?? []) {
      if (!remote) standing[name] = { ...(upstream && { upstream }), ...(upstreamGone && { upstreamGone }), ahead, behind };
    }
    return { branches, standing, ...(refs && { tags: refs.tags, remotes: refs.remotes.map(({ name }) => name) }) };
  });
}

/**
 * Checks out a branch there is, and with `pull` pulls it once it is checked out, where it follows one. A name no branch
 * has is refused with the name, which the panel offers to make. A pull that fails is refused as the pull's failure, the
 * checkout having happened
 */
export async function checkout(
  { directory, branch, pull: alsoPull }: { directory: string; branch: string; pull?: boolean },
  { refuse, progress }: GitScope<GitProgressDuring>,
): Promise<void> {
  await writing(directory, refuse, async (repository) => {
    await repository.checkoutBranch(branch, progressDuring(progress, 'checkout')).catch((error: unknown) => {
      const { message, failure } = failureOf(error);
      throw failure.code === 'unknown-ref' ? new SettledFailure(message, { ...failure, missingBranch: branch }) : error;
    });
  });
  if (!alsoPull || !(await reading(directory, refuse, (repository) => repository.readSnapshot())).hasUpstream) return;
  await pull({ directory }, { refuse, progress });
}

/** Makes a branch at what is checked out, and checks it out */
export async function createBranch({ directory, branch }: { directory: string; branch: string }, { refuse }: GitScope): Promise<void> {
  await writing(directory, refuse, (repository) => repository.createBranch(branch));
}

export async function renameBranch(
  { directory, name, to }: { directory: string; name: string; to: string },
  { refuse }: GitScope,
): Promise<void> {
  await writing(directory, refuse, (repository) => repository.renameBranch(name, to));
}

/**
 * Pushes what is checked out. Whoever asked stops it by no longer waiting, which ends git and what it started: nothing
 * has failed then, and nobody is answered
 */
export async function push({ directory }: { directory: string }, { refuse, progress, signal }: GitScope<GitProgressDuring>): Promise<void> {
  await writing(
    directory,
    refuse,
    (repository) => remotely('push', repository, repository.pushBranch(progressDuring(progress, 'push'), signal)),
    // What the remote holds of a push that was stopped is not known from here: it has the push or it does not
    () => signal.aborted,
  );
}

export async function pull(
  { directory }: { directory: string },
  { refuse, progress }: Pick<GitScope<GitProgressDuring>, 'refuse' | 'progress'>,
): Promise<void> {
  await writing(directory, refuse, (repository) => remotely('pull', repository, repository.pullBranch(progressDuring(progress, 'pull'))));
}

/**
 * Git can sign in to the host a remote asked on now that the app is signed in to GitHub (`withGitHubSignIn` gives
 * every git run that sign-in), so fetching starts again and the window runs again what was refused, `during` which it
 * was asked for. The host arrives from the window, so it is held to a host name, and to GitHub's
 */
export function setUpSignIn(
  { directory, host, during }: { directory: string; host: string; during?: 'push' | 'pull' },
  { refuse }: GitScope,
): void {
  const refused = (message: string, failure = {}) => refuse('git', message, { ...(during && { during }), ...failure });
  if (!isHostName(host)) throw refused(`Not a host name: ${JSON.stringify(host)}`);
  if (host !== 'github.com') throw refused(`apack can sign Git in to GitHub only, not to ${host}.`);
  if (!storedSignIn()) {
    // Still the sign-in that is missing, so the offer stays
    throw refused(`Sign in to GitHub to use Git with ${host}.`, { code: 'authentication', signIn: { host, kind: 'github' } });
  }
  repositoryOf(directory)?.resumeAutoFetch();
  tell('sourceControl', { type: 'WRITTEN', directory });
}

/** What merging a branch in would do, worked out without moving anything */
export async function previewMerge(
  { directory, target }: { directory: string; target: string },
  { refuse }: GitScope,
): Promise<MergePreview> {
  return reading(directory, refuse, (repository) => repository.previewMerge(target));
}

/**
 * Merges a branch in, replays what is checked out onto one, or picks a commit onto it. One that stops on a conflict is
 * `stopped`: left in progress, which the status describes, to be carried on or given up
 */
export async function startOperation(
  { directory, kind, target }: { directory: string; kind: StartableOperation; target: string },
  { refuse }: GitScope,
): Promise<{ stopped: boolean } & UndoableAfter> {
  return writing(
    directory,
    refuse,
    async (repository) => {
      const { operation } = await repository.readSnapshot();
      if (operation) throw new Error(`A ${operation.kind} of ${operation.subject} is in progress. Finish or abort it first.`);
      try {
        if (kind === 'merge') await repository.merge(target);
        else if (kind === 'rebase') await repository.rebaseOnto(target);
        else await repository.cherryPick([target]);
      } catch (error) {
        const now = await repository.readSnapshot().catch(() => undefined);
        if (!now?.operation) throw error;
        return { stopped: true };
      }
      return { stopped: false, ...(await undoableAfter(repository)) };
    },
    () => true,
  );
}

/**
 * Carries on with what git is in the middle of, leaves out the commit a rebase stopped at, or gives it up. Whether it
 * could or not, the repository may be somewhere else afterwards, which its status says
 */
export async function moveOperation({ directory, move }: { directory: string; move: OperationMove }, { refuse }: GitScope): Promise<void> {
  await writing(
    directory,
    refuse,
    (repository) => repository.moveOperation(move),
    () => true,
  );
}

/** Makes a tag at `commit`, or at what is checked out, annotated where `message` is given */
export async function createTag(
  { directory, name, commit, message }: { directory: string; name: string; commit?: string; message?: string },
  { refuse }: GitScope,
): Promise<void> {
  await writing(directory, refuse, (repository) => repository.createTag(name, { commit, message }));
}

export async function deleteTag({ directory, name }: { directory: string; name: string }, { refuse }: GitScope): Promise<void> {
  await writing(directory, refuse, (repository) => repository.deleteTag(name));
}

/** The remote has the tag then. Nothing changes here, where the tag was already, so there is nothing to announce */
export async function pushTag({ directory, name }: { directory: string; name: string }, { refuse }: GitScope): Promise<void> {
  await reading(directory, refuse, (repository) => repository.pushTag(name));
}
