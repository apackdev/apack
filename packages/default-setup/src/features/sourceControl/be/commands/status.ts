// What a checkout's status is, and what stands in the way of reading it.
import type { GitStatusFile, MergePreview, RepositorySnapshot } from '@apackdev/git';
import { UnsafeOwnershipError } from '@apackdev/git';
import { startTrusted } from '#features/agents/be/answers.ts';
import { transact } from '#generated/ears.ts';
import { tell } from '#generated/events.ts';
import type { AppGitRepository } from '../app-git-repository.ts';
import { SettledFailure } from '../failures.ts';
import { reading, writing, type GitScope } from '../repository-work.ts';
import { rememberTrust } from '../trust.ts';
import type { CheckoutStatus, SlowStatus } from '../types.ts';

/** The most changed files whose lines are counted with the status: past it the list is scrolled, not read */
const COUNTED_FILES = 500;

/** Whether git has a file monitor of its own on this system. Linux has none */
const HAS_FILE_MONITOR = process.platform === 'darwin' || process.platform === 'win32';

/** A slow status that turning git's speed-ups on would change, as the panel offers it */
function speedUpOf({ slowStatus }: RepositorySnapshot): SlowStatus | undefined {
  if (!slowStatus || (slowStatus.untrackedCache && (slowStatus.fileMonitor || !HAS_FILE_MONITOR))) return undefined;
  return { ...slowStatus, fileMonitorAvailable: HAS_FILE_MONITOR };
}

/** What a pull would do, worked out without moving anything: asked only when there is something to pull */
const pullPreviewOf = async (
  repository: AppGitRepository,
  { hasUpstream, behind }: RepositorySnapshot,
): Promise<MergePreview | undefined> =>
  hasUpstream && behind > 0 ? repository.previewMerge('@{upstream}').catch(() => undefined) : undefined;

/** Each file's count is git's own, which takes two more processes: not for more files than a person reads down a list of */
const countsOf = async (repository: AppGitRepository, files: GitStatusFile[]) =>
  files.length <= COUNTED_FILES ? repository.lineCounts().catch(() => undefined) : undefined;

const NO_REPOSITORY = 'This folder isn\'t a Git repository. Run "git init" in it to create one.';

/** What the source control panel shows of the checkout in `directory` */
export async function readStatus({ directory }: { directory: string }, { refuse }: GitScope): Promise<CheckoutStatus> {
  // Somebody is looking: whatever was put off while nobody was is checked now
  tell('sourceControl', { type: 'STATUS_ASKED', directory });
  const status = await reading(directory, refuse, async (repository): Promise<CheckoutStatus> => {
    if (!(await repository.isGitRepository())) throw new SettledFailure(NO_REPOSITORY, { code: 'not-a-repository' });
    const snapshot = await repository.readSnapshot();
    const counts = await countsOf(repository, snapshot.files);
    const pullPreview = await pullPreviewOf(repository, snapshot);
    const slowStatus = speedUpOf(snapshot);
    const signIn = repository.autoFetchSignIn;
    return {
      files: snapshot.files,
      truncated: snapshot.truncated,
      ...(counts && { counts }),
      branch: snapshot.branch,
      hasUpstream: snapshot.hasUpstream,
      commitsAhead: snapshot.ahead,
      commitsBehind: snapshot.behind,
      ...(pullPreview && { pullPreview }),
      hasIdentity: snapshot.hasIdentity,
      ...(snapshot.operation && { operation: snapshot.operation }),
      ...(slowStatus && { slowStatus }),
      watching: !repository.hasWatchFailed,
      ...(snapshot.watchSilent && { watchSilent: true }),
      fetchSuspended: repository.isAutoFetchSuspended,
      ...(signIn && { signIn }),
    };
  });
  // The window has its answer: what the remote has is fetched behind it, and announced if it differs
  tell('sourceControl', { type: 'FETCH_IF_DUE', directory });
  return status;
}

/** The files in an untracked folder the panel lists as one row */
export async function readUntracked(
  { directory, path }: { directory: string; path: string },
  { refuse }: GitScope,
): Promise<{ files: string[]; truncated: boolean }> {
  return reading(directory, refuse, (repository) => repository.listUntracked(path));
}

/**
 * Turns on git's own file monitor and untracked cache for the repository, on the user's click: it writes its config.
 * Answers which of the two it turned on
 */
export async function speedUpStatus(
  { directory }: { directory: string },
  { refuse }: GitScope,
): Promise<{ fileMonitor: boolean; untrackedCache: boolean }> {
  return writing(directory, refuse, (repository) => repository.speedUpStatus());
}

/** Its watches were not opened while the repository was refused, and its files not read: everything is looked at again */
const lookAgain = () => tell('code', { type: 'CHECK_FOR_EXTERNAL_CHANGES' });

/**
 * Remembers that the user trusts the repository of `directory`, after which git runs there as it does anywhere, and the
 * agents that wait for that start. The asker says which it showed the user, and any other is refused: trust is not handed
 * out by name
 */
export async function trustRepository(
  { directory, repository: shown }: { directory: string; repository: string },
  { refuse }: GitScope,
): Promise<void> {
  await writing(directory, refuse, async (repository) => {
    const { repository: asking } = await repository.readTrust();
    if (!asking || asking !== shown) throw new Error('Another repository is open now');
    transact(() => {
      rememberTrust(asking);
      startTrusted(asking);
    });
  });
  lookAgain();
}

/**
 * Adds the repository of `directory` to the user's safe.directory, when git refuses it for who owns it. The path is the
 * one git names now, asked again here: the asker says only that the user trusts it, and the user's global git
 * configuration is written for no path a window sends
 */
export async function trustOwnership({ directory }: { directory: string }, { refuse }: GitScope): Promise<void> {
  await writing(directory, refuse, async (repository) => {
    const refusal = await repository.isGitRepository().then(
      () => undefined,
      (error: unknown) => error,
    );
    if (refusal === undefined) throw new Error('Git already trusts this repository');
    if (!(refusal instanceof UnsafeOwnershipError)) throw refusal;
    await repository.trustOwnership(refusal.directory);
  });
  lookAgain();
}
