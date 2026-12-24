// The pull requests there are to pick from, as GitHub lists them: those that stand as asked for, searched, and a page
// at a time.
import { given, type Read } from '@apackdev/state';
import type { PRListState } from '#features/pullRequests/be/github-api.ts';
import type { GhPullRequest } from '#features/pullRequests/be/types.ts';
import { state } from '#generated/fe.ts';
import { failed, type PartReport } from './reports.ts';

type ListShape = {
  data: {
    directory: string;
    state: PRListState;
    /** The words looked for, without the space around them */
    query: string;
    prs: GhPullRequest[];
    /** Where the next page begins, `null` where there is none */
    next: string | null;
    /** Whether GitHub has listed any, so that none is an answer */
    isRead: boolean;
  };
  reports: PartReport;
  calls: { first: 'single'; more: 'single' };
};

export type ListEvent =
  /** It is looked at: what it held is read again, and is there until then */
  { type: 'READ' } | { type: 'READ_MORE' } | { type: 'SHOW_STATE'; state: PRListState } | { type: 'SEARCH'; query: string };

const UNREAD = { prs: [], next: null, isRead: false };

const asked = ({ directory, state, query }: Read<ListShape['data']>) => ({ directory, state, ...(query && { query }) });

/** Reads the first page of what is asked for now, and leaves the next one of what was */
function readFirst({ cancel, call }: { cancel(name: 'more'): void; call(name: 'first'): void }): void {
  cancel('more');
  call('first');
}

export const prListState = state<ListShape, ListEvent>()({
  data: { directory: given, state: 'open', query: '', ...UNREAD },
  calls: ({ single }) => ({
    first: single('pullRequests', 'list', {
      whenPending: 'restart',
      args: asked,
      done: (outcome, { report }) => {
        if (!outcome.ok) return failed(outcome, { report });
        const { prs, next } = outcome.value;
        return { data: { prs, next, isRead: true } };
      },
    }),
    more: single('pullRequests', 'list', {
      args: (data) => ({ ...asked(data), ...(data.next !== null && { after: data.next }) }),
      done: (outcome, { data, report }) => {
        if (!outcome.ok) return failed(outcome, { report });
        // One opened since the page before has moved the last of that onto this one
        const held = new Set(data.prs.map(({ number }) => number));
        return { data: { prs: [...data.prs, ...outcome.value.prs.filter(({ number }) => !held.has(number))], next: outcome.value.next } };
      },
    }),
  }),
  on: {
    READ: (_event, scope) => {
      readFirst(scope);
    },
    READ_MORE: (_event, { data, snapshot, call }) => {
      if (data.next !== null && !snapshot.pending.first) call('more');
    },
    SHOW_STATE: ({ state: next }, scope) => {
      if (next === scope.data.state) return;
      readFirst(scope);
      return { data: { state: next, ...UNREAD } };
    },
    SEARCH: ({ query: typed }, scope) => {
      const query = typed.trim();
      if (query === scope.data.query) return;
      readFirst(scope);
      return { data: { query, ...UNREAD } };
    },
  },
});
