import { computed, onScopeDispose } from 'vue';
import { whatCanBeDone, type Availability, type UnavailableReason } from '@apackdev/git/availability';
import { within } from '@apackdev/state';
import { useState } from '#generated/fe.ts';
import type { ProgressDuring } from '#features/sourceControl/be/types.ts';

/** Why something can't be done now, which the git engine decides and is worded here */
const REASONS: Record<UnavailableReason, string> = {
  'nothing-staged': 'Nothing is staged to commit.',
  'conflicts': 'Settle the conflicts first.',
  'no-identity': 'Git has no name and email to commit with: set user.name and user.email.',
  'operation-in-progress': 'Carry on with what git is in the middle of, or give it up, first.',
  'no-upstream': 'This branch follows no remote branch: publish it first.',
  'diverged': 'This branch and the one it follows have both moved on: pull first.',
  'up-to-date': 'There is nothing to do: it is up to date.',
};
const reasonOf = (availability: Availability) => (availability.possible ? undefined : REASONS[availability.reason]);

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
    return { commit: reasonOf(can.commit), push: reasonOf(can.push), pull: reasonOf(can.pull) };
  });

  /** How far along git says it is with something, to go after its name: ` Writing objects 42%` */
  const progressOf = (during: ProgressDuring) => {
    const progress = commit.value?.data.progress;
    return progress?.during === during ? ` ${progress.stage} ${progress.percent}%` : '...';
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

  return { code, commit, status, files, staged, conflicts, unstaged, whyNot, progressOf, whenAnswered, send, part };
}
