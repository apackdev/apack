import { computed } from 'vue';
import { within } from '@apackdev/state';
import { useState } from '#generated/fe.ts';
import { comparisonOf, comparisonWith } from './comparison.ts';

/** What the parts of the pull requests' panel read of the folder that is open */
export function usePullRequest() {
  const { state: code, child } = useState('code');
  const { state, send, child: part } = useState(() => child('pr'));
  const { state: commit } = useState(() => child('commit'));

  /** There is none before a folder is open */
  const open = computed(() => (state.value && within(state.value, 'open') ? state.value : undefined));
  const selected = computed(() => (state.value && within(state.value, 'open.selected') ? state.value : undefined));
  const pr = computed(() => selected.value?.data.pr);

  const status = computed(() => (commit.value && within(commit.value, 'open') ? commit.value.data.status : undefined));
  /** The branch that is checked out, once git has named it: empty where a commit is without one, which git names `HEAD` */
  const branch = computed(() => (status.value?.branch === 'HEAD' ? '' : status.value?.branch));
  /** Whether it is the branch of the pull request shown, which goes by a name of its own where that is another repository's */
  const isCheckedOut = computed(() => {
    if (!pr.value) return false;
    const { number, headRefName, headInRemote } = pr.value;
    return branch.value === (headInRemote === false ? `pr/${number}` : headRefName);
  });

  /** What is compared with what, once that is known */
  const comparison = computed(() => {
    if (pr.value) return comparisonOf(pr.value);
    return open.value?.data.baseBranch ? comparisonWith(open.value.data.baseBranch) : undefined;
  });

  return { code, open, selected, pr, status, branch, isCheckedOut, comparison, send, part };
}
