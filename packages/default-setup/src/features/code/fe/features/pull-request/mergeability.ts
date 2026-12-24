// Whether GitHub would merge a pull request now, and why not where it wouldn't.
import type { Read } from '@apackdev/state';
import type { GhPullRequest } from '#features/pullRequests/be/types.ts';

type StatusCheck = Read<NonNullable<GhPullRequest['statusCheckRollup']>[number]>;

const FAILED = new Set(['FAILURE', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED']);
const RUNNING = new Set(['QUEUED', 'IN_PROGRESS', 'PENDING']);

export const isFailing = ({ conclusion, state }: StatusCheck): boolean =>
  (!!conclusion && FAILED.has(conclusion)) || state === 'FAILURE' || state === 'ERROR';

export const isPending = ({ status, conclusion, state }: StatusCheck): boolean =>
  status ? RUNNING.has(status) && !conclusion : state === 'PENDING';

/** What stands in the way of a merge */
export interface Hindrance {
  /** `danger` is for somebody to put right, `warning` is over by itself, and `neutral` is still to be done */
  tone: 'neutral' | 'warning' | 'danger';
  /** All of it in a line */
  reason: string;
  title: string;
  text: string;
  /** The checks it is about, each with how it stands */
  checks: { name: string; standing: string }[];
}

/** Why GitHub wouldn't merge it now, the first there is to do about it first */
export function hindranceOf(pr: Read<GhPullRequest>): Hindrance | undefined {
  const { baseRefName: base, isDraft, mergeable, mergeStateStatus, reviewDecision, statusCheckRollup } = pr;
  const all = statusCheckRollup ?? [];
  const failing = all.filter(isFailing);
  const pending = all.filter(isPending);
  const because = (tone: Hindrance['tone'], reason: string, title: string, text: string): Hindrance => ({
    tone,
    reason,
    title,
    text,
    checks: (tone === 'danger' ? failing : tone === 'warning' ? pending : []).map(({ name, conclusion, status, state }) => ({
      name: name || 'Unnamed check',
      standing: (conclusion || status || state || '').toLowerCase().replaceAll('_', ' '),
    })),
  });

  if (isDraft) {
    return because(
      'neutral',
      "Can't merge: this is a draft",
      'Draft pull request',
      "Drafts can't be merged. Select “Ready” to mark this one as ready for review.",
    );
  }
  if (mergeable === 'CONFLICTING' || mergeStateStatus === 'DIRTY') {
    return because(
      'danger',
      "Can't merge: the branch has conflicts with the base branch",
      'Merge conflicts',
      `This branch has conflicts with ${base}. Resolve them locally and push.`,
    );
  }
  if (mergeStateStatus === 'BEHIND') {
    return because(
      'neutral',
      "Can't merge: the branch is out of date",
      'Branch is out of date',
      `Update this branch with the latest changes from ${base} before merging.`,
    );
  }
  if (reviewDecision === 'CHANGES_REQUESTED') {
    return because(
      'danger',
      "Can't merge: a reviewer requested changes",
      'Changes requested',
      'A reviewer requested changes. Address them before merging.',
    );
  }
  if (reviewDecision === 'REVIEW_REQUIRED') {
    return because(
      'neutral',
      "Can't merge: a review is required",
      'Review required',
      'This pull request needs an approving review before it can be merged.',
    );
  }
  if (failing.length > 0) {
    return because('danger', "Can't merge: checks failed", 'Checks failed', 'One or more required checks failed.');
  }
  if (pending.length > 0) {
    return because('warning', "Can't merge: checks are still running", 'Checks running', 'Waiting for the required checks to finish.');
  }
  if (mergeStateStatus === 'BLOCKED') {
    return because(
      'neutral',
      "Can't merge: branch protection rules block it",
      'Blocked by branch protection',
      "This repository's branch protection rules are blocking the merge.",
    );
  }
  if (mergeable === 'UNKNOWN' || mergeStateStatus === 'UNKNOWN') {
    return because(
      'warning',
      'Checking if it can be merged…',
      'Checking if it can be merged',
      'GitHub is checking if this pull request can be merged. Refresh in a moment.',
    );
  }
  return undefined;
}
