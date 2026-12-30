// The pull requests' window half, started as the Code surface starts it, over a port that records what it asks: a case
// sends what the panel does, and answers what GitHub and git are asked. The shell's questions are answered as it says.
import { onTestFinished } from 'vitest';
import { within, type EventsOf, type ShapeOf, type Value } from '@apackdev/state';
import type { GitStatusFile } from '@apackdev/git';
import { fakePrompts, startFeTestRuntime, stopFeTestRuntime } from '@apackdev/sdk/testing';
import type { GhPRComment, GhPullRequest, GhReviewComment, GhReviewThread, PRDetails } from '#features/pullRequests/be/types.ts';
import { comparisonOf, comparisonWith } from '#features/code/fe/features/pull-request/comparison.ts';
import { shownOf, type discussionState, type Write } from '#features/code/fe/features/pull-request/discussion.ts';
import type { prListState } from '#features/code/fe/features/pull-request/list.ts';
import { pullRequestState, type PullRequestEvent } from '#features/code/fe/features/pull-request/state.ts';
import { startMachine } from '../../../_support/asks.ts';

const AT = '2026-11-14T00:00:00Z';

/** An open one into `main`, from a branch of the checkout's remote, but for what a case names */
export const prOf = (number: number, more: Partial<GhPullRequest> = {}): GhPullRequest => ({
  number,
  title: `PR ${number}`,
  body: '',
  baseRefName: 'main',
  headRefName: `feature-${number}`,
  headRefOid: `head-of-${number}`,
  headInRemote: true,
  openFromSameHead: [],
  state: 'OPEN',
  url: `https://github.com/o/r/pull/${number}`,
  isDraft: false,
  author: { login: 'me' },
  createdAt: AT,
  updatedAt: AT,
  ...more,
});

/** One of the person's own */
export const commentOf = (id: number, body = `comment ${id}`, more: Partial<GhPRComment> = {}): GhPRComment => ({
  id: `IC_${id}`,
  url: `https://github.com/o/r/pull/1#issuecomment-${id}`,
  body,
  author: { login: 'me' },
  createdAt: AT,
  viewerDidAuthor: true,
  ...more,
});

export const reviewCommentOf = (databaseId: number, body = `said ${databaseId}`): GhReviewComment => ({
  id: `RC_${databaseId}`,
  databaseId,
  body,
  author: { login: 'me' },
  createdAt: AT,
  viewerDidAuthor: true,
});

/** An unresolved one on the first line of a file, begun with the first of its comments */
export const threadOf = (id: string, comments = [reviewCommentOf(100)], more: Partial<GhReviewThread> = {}): GhReviewThread => ({
  id,
  isResolved: false,
  isOutdated: false,
  path: 'a.ts',
  line: 1,
  comments,
  ...more,
});

let reads = 0;
/** What GitHub says of one when it is asked about it, later than it was asked about any before */
export const detailsOf = (pr: GhPullRequest, comments: GhPRComment[] = []): PRDetails => ({ pr, comments, fetchedAt: ++reads });

export const fileOf = (path: string, status: GitStatusFile['status'] = 'modified'): GitStatusFile => ({ path, status, staged: false });

/** What the panel looks at once it is chosen, over `/repo`. `confirm` is what the person says to every question */
export function startPullRequests({ isShown = true, confirm = true }: { isShown?: boolean; confirm?: boolean } = {}) {
  const prompts = fakePrompts({ confirm });
  // What a state asks as work of its own goes over the same port
  startFeTestRuntime({ prompts, client: { ask: (...asked) => h.port.ask(...asked) } });
  const h = startMachine(pullRequestState, { reports: ['PR_OPEN_DIFF', 'PR_OPEN_FILE', 'PR_SELECT_PANEL'] });
  onTestFinished(() => {
    h.stop();
    stopFeTestRuntime();
  });
  h.send({ type: 'CODE_STARTED', directory: '/repo' });
  if (isShown) h.send({ type: 'pr.SHOWN', isNew: true });

  const askOf = (name: string, nth?: number) => (nth === undefined ? h.latestAsk(name) : h.asksOf(name)[nth]!);
  const send = (event: PullRequestEvent) => h.send(event);
  const started = {
    ...h,
    send,
    prompts,
    /** What it holds of the folder that is open */
    open: () => {
      const value = h.read();
      if (!within(value, 'open')) throw new Error(`no folder is open: it is ${value.at}`);
      return value;
    },
    /** What it holds of the pull request shown, where there is one */
    selected: () => {
      const value = h.read();
      return within(value, 'open.selected') ? value : undefined;
    },
    /** The pull request shown */
    shown: () => started.selected()?.data.pr,
    /** Why something was not done, as it is said */
    failure: () => started.open().data.failure?.message,
    /** The files the comparison shown came to, once they were read */
    files: () => {
      const pr = started.shown();
      const { baseBranch, compared } = started.open().data;
      return compared[(pr ? comparisonOf(pr) : comparisonWith(baseBranch)).key]?.files.map(({ path }) => path);
    },
    list: () => h.child('list') as Value<ShapeOf<typeof prListState>>,
    tellList: (event: EventsOf<typeof prListState>) => h.sys.send(h.childHandle('list') as never, event as never),
    /** What is said about the pull request shown, with what was written of it since */
    said: () => shownOf((h.child('discussion') as Value<ShapeOf<typeof discussionState>>).data),
    write: (write: Write) => h.sys.send(h.childHandle('discussion') as never, { type: 'WRITE', write } as never),
    tellDiscussion: (event: EventsOf<typeof discussionState>) => h.sys.send(h.childHandle('discussion') as never, event as never),
    /** What was asked under a name, in its order */
    asked: (name: string) => h.asksOf(name).map(({ event }) => event),
    /** Answers what was asked last under a name, or the one of them that a case names */
    answer: (name: string, value?: unknown, nth?: number) => askOf(name, nth).answer(value),
    refuse: (name: string, message: string, more?: Record<string, unknown>, nth?: number) =>
      askOf(name, nth).refuse(message, { kind: 'github', ...more }),
    /** Asks what the branch has, which is this one, or none */
    onBranch: async (pr: GhPullRequest | null) => {
      send({ type: 'pr.REFRESH' });
      await started.answer('findForBranch', pr);
    },
    /** Asks what the branch has, which is none, and what it would be merged into */
    onBranchOfNone: async (base = 'main') => {
      await started.onBranch(null);
      await started.answer('suggestBase', base);
    },
    pick: async (pr: GhPullRequest, comments?: GhPRComment[]) => {
      send({ type: 'pr.SELECT', number: pr.number });
      await started.answer('readDetails', detailsOf(pr, comments));
    },
  };
  return started;
}

export type PullRequests = ReturnType<typeof startPullRequests>;
