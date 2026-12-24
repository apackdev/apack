import { computed, onScopeDispose } from 'vue';
import { whatCanBeDone, type Availability, type UnavailableReason } from '@apackdev/git/availability';
import { within } from '@apackdev/state';
import { useState } from '#generated/fe.ts';
import type { ProgressDuring } from '#features/sourceControl/be/types.ts';

/** What stands in place of a branch where a commit is checked out without one */
export const DETACHED = 'Detached HEAD';

/**
 * Why something can't be done now, which the git engine decides and is worded here. That there is nothing to pull is no
 * reason: it is what was known when the remote was asked last, and a pull asks it again
 */
const REASONS: Record<Exclude<UnavailableReason, 'up-to-date'>, string> = {
  'nothing-staged': 'Nothing is staged to commit.',
  'conflicts': 'Resolve the conflicts first.',
  'no-identity': "Git doesn't know your name and email. Set user.name and user.email.",
  'operation-in-progress': 'Finish or abort the operation in progress first.',
  'no-upstream': 'This branch has no remote branch yet. Publish it first.',
  'diverged': 'This branch and its remote branch have diverged. Pull first.',
};
const reasonOf = (availability: Availability, isDetached: boolean) => {
  if (availability.possible || availability.reason === 'up-to-date') return undefined;
  return isDetached && availability.reason === 'no-upstream' ? 'No branch is checked out.' : REASONS[availability.reason];
};

/** What the parts of the source control panel read of the checkout that is open */
export function useCommit() {
  const { state: code, child } = useState('code');
  const { state, send, child: part } = useState(() => child('commit'));
  /** There is none before a folder is open */
  const commit = computed(() => (state.value && within(state.value, 'open') ? state.value : undefined));
  const status = computed(() => commit.value?.data.status ?? undefined);

  const files = computed(() => commit.value?.data.files ?? []);
  const staged = computed(() => files.value.filter((file) => file.staged));
  const conflicts = computed(() => files.value.filter((file) => file.status === 'unmerged'));
  const unstaged = computed(() => files.value.filter((file) => !file.staged && file.status !== 'unmerged'));

  /** A commit is checked out without a branch, for which git gives `HEAD` as the name */
  const isDetached = computed(() => status.value?.branch === 'HEAD');

  /** Why git can't commit, push or pull now, where it can't */
  const whyNot = computed(() => {
    const { truncated, branch, hasUpstream, commitsAhead, commitsBehind, hasIdentity, operation } = status.value ?? {};
    const can = whatCanBeDone({
      files: [...files.value],
      truncated: truncated ?? false,
      branch: branch ?? '',
      hasUpstream: hasUpstream ?? false,
      ahead: commitsAhead ?? 0,
      behind: commitsBehind ?? 0,
      hasIdentity: hasIdentity ?? true,
      ...(operation && { operation }),
    });
    const of = (availability: Availability) => reasonOf(availability, isDetached.value);
    return { commit: of(can.commit), push: of(can.push), pull: of(can.pull) };
  });

  /**
   * What there is to do with the remote, with how many commits: `null` publishes the branch. Where both have moved on it is
   * the pull, without which the remote refuses a push. In the middle of a merge or a rebase there is nothing before that is over
   */
  const toSync = computed((): { type: 'PUSH' | 'PULL'; commits: number | null } | undefined => {
    if (!status.value || status.value.operation) return undefined;
    const { hasUpstream, commitsAhead, commitsBehind } = status.value;
    if (!hasUpstream) return isDetached.value ? undefined : { type: 'PUSH', commits: null };
    if (commitsBehind > 0) return { type: 'PULL', commits: commitsBehind };
    return commitsAhead > 0 ? { type: 'PUSH', commits: commitsAhead } : undefined;
  });

  /** How far along git says it is with something, to go after its name: `: Writing objects 42%` */
  const progressOf = (during: ProgressDuring) => {
    const progress = commit.value?.data.progress;
    return progress?.during === during ? `: ${progress.stage} ${progress.percent}%` : '…';
  };

  let isGone = false;
  onScopeDispose(() => {
    isGone = true;
  });
  /**
   * Goes on with what a person answered once they did. Nothing is done where they gave it up, nor where by then the
   * panel is gone or is over another folder: what they were asked about is not what they see
   */
  async function whenAnswered<T>(asked: Promise<T | false | undefined>, goOn: (answer: T) => void): Promise<void> {
    const directory = commit.value?.data.directory;
    const answer = await asked;
    if (answer === undefined || answer === false || isGone || commit.value?.data.directory !== directory) return;
    goOn(answer as T);
  }

  return { code, commit, status, isDetached, files, staged, conflicts, unstaged, whyNot, toSync, progressOf, whenAnswered, send, part };
}
