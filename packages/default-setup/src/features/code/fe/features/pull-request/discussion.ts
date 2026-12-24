// What is said about a pull request: its comments, and the threads of its reviews. What is written is shown at once, and
// taken back by itself where GitHub refuses it.
import { given, type Read } from '@apackdev/state';
import { confirm, freshKey } from '@apackdev/sdk/fe';
import type { GhPRComment, GhReviewThread } from '#features/pullRequests/be/types.ts';
import { state, type PackNet } from '#generated/fe.ts';
import { inFolder, type OverFolder } from '../../utils/in-folder.ts';
import { getCommentDatabaseId } from './comment-id.ts';
import { commentDrafts } from './drafts.ts';
import { failed, type PartReport, type Refusal } from './reports.ts';

type Asks = PackNet['systems']['pullRequests']['asks'];
/** What an ask is made with, beside the folder it is about */
type Input<Name extends keyof Asks> = Omit<Asks[Name]['args'], 'directory'>;

export interface Deletion {
  ask: 'deleteComment' | 'deleteReviewComment';
  commentId: number;
}

/** What a person writes of it, by the ask that GitHub is told it with. Comments of a review are numbered by themselves */
export type Write =
  | { ask: 'addComment'; body: string }
  | { ask: 'editComment' | 'editReviewComment'; commentId: number; body: string }
  | { ask: 'replyToThread'; threadId: string; body: string }
  | { ask: 'resolveThread'; threadId: string; isResolved: boolean }
  | Deletion;

/** What there is of it: `comments` is `null` until they were read, with the rest of the pull request's details */
interface Said {
  comments: GhPRComment[] | null;
  threads: GhReviewThread[];
}

/** A thread as it is held, and shown */
export type HeldThread = Read<Said>['threads'][number];

type WriteUnderWay = Write & { at: number };

type DiscussionShape = {
  data: Said & {
    directory: string;
    number: number;
    url: string;
    /** What was written and GitHub has not answered yet, the oldest first */
    writes: Record<string, WriteUnderWay>;
  };
  reports: PartReport;
  calls: {
    comments: 'single';
    threads: 'single';
    addComment: { readonly each: Input<'addComment'> };
    editComment: { readonly each: Input<'editComment'> };
    replyToThread: { readonly each: Input<'replyToThread'> };
    resolveThread: { readonly each: Input<'resolveThread'> };
    editReviewComment: { readonly each: Input<'editReviewComment'> };
    confirmDelete: { readonly single: Deletion };
    deleteComment: { readonly each: Input<'deleteComment'> };
    deleteReviewComment: { readonly each: Input<'deleteReviewComment'> };
  };
};

export type DiscussionEvent =
  /** The comments were read, with the pull request's details */
  | { type: 'COMMENTS_READ'; comments: GhPRComment[] }
  | { type: 'WRITE'; write: Write }
  /** Asks the person first */
  | { type: 'DELETE'; write: Deletion };

/** What is read again once GitHub has taken a write: the images in it, its number and who wrote it are GitHub's to say */
const READ_AFTER = {
  addComment: 'comments',
  editComment: 'comments',
  deleteComment: 'comments',
  replyToThread: 'threads',
  resolveThread: 'threads',
  editReviewComment: 'threads',
  deleteReviewComment: 'threads',
} as const satisfies Record<Write['ask'], keyof Said>;

/** What was written, as it stands until GitHub has given it its number and its writer */
const placeholder = (key: string, { body, at }: { body: string; at: number }) => ({
  id: key,
  body,
  author: { login: '…' },
  createdAt: new Date(at).toISOString(),
  viewerDidAuthor: true,
});

/** What is said once `write` is in it: to show, where GitHub has not answered it, and to hold where it has taken it */
export function applied({ comments, threads }: Read<Said>, key: string, write: Read<WriteUnderWay>): Read<Said> {
  const inComments = (change: (all: readonly Read<GhPRComment>[]) => readonly Read<GhPRComment>[]) => ({
    comments: comments && change(comments),
    threads,
  });
  const inThreads = (change: (thread: HeldThread) => HeldThread) => ({ comments, threads: threads.map(change) });

  switch (write.ask) {
    case 'addComment':
      return inComments((all) => [...all, { ...placeholder(key, write), url: '' }]);
    case 'editComment': {
      const { commentId, body } = write;
      return inComments((all) =>
        all.map((comment) => (getCommentDatabaseId(comment) === commentId ? { ...comment, body, rawBody: body } : comment)),
      );
    }
    case 'deleteComment':
      return inComments((all) => all.filter((comment) => getCommentDatabaseId(comment) !== write.commentId));
    case 'replyToThread':
      return inThreads((thread) =>
        thread.id === write.threadId
          ? { ...thread, comments: [...thread.comments, { ...placeholder(key, write), databaseId: 0 }] }
          : thread,
      );
    case 'resolveThread':
      return inThreads((thread) => (thread.id === write.threadId ? { ...thread, isResolved: write.isResolved } : thread));
    case 'editReviewComment': {
      const { commentId, body } = write;
      return inThreads((thread) => ({
        ...thread,
        comments: thread.comments.map((comment) => (comment.databaseId === commentId ? { ...comment, body } : comment)),
      }));
    }
    case 'deleteReviewComment':
      return inThreads((thread) => ({
        ...thread,
        comments: thread.comments.filter(({ databaseId }) => databaseId !== write.commentId),
      }));
  }
}

/** What there is to see: what GitHub holds, with what was written since */
export const shownOf = ({ comments, threads, writes }: Read<DiscussionShape['data']>): Read<Said> =>
  Object.entries(writes).reduce<Read<Said>>((said, [key, write]) => applied(said, key, write), { comments, threads });

/** Lets go of the text a write was made of, now that GitHub has it, but not of one that was written on since */
function letGoOf(write: Read<Write>, url: string): void {
  const drafts = commentDrafts(url).value;
  switch (write.ask) {
    case 'addComment':
      if (drafts.newComment === write.body) drafts.newComment = '';
      break;
    case 'editComment':
      if (drafts.edits[write.commentId] === write.body) drafts.edits[write.commentId] = undefined;
      break;
    case 'editReviewComment':
      if (drafts.reviewEdits[write.commentId] === write.body) drafts.reviewEdits[write.commentId] = undefined;
      break;
    case 'replyToThread':
      if (drafts.replies[write.threadId] === write.body) drafts.replies[write.threadId] = undefined;
  }
}

interface AnsweredScope {
  key: string;
  data: Read<DiscussionShape['data']>;
  report(event: PartReport): void;
  call(name: 'comments' | 'threads'): void;
}

/** What each write is asked with, and what its answer makes of it: one refused is taken back, and nothing else with it */
const written = {
  args: <Asked extends object>(_key: string, input: Asked, data: OverFolder) => inFolder(input, data),
  done: (outcome: { ok: true } | { ok: false; failure: Refusal }, { key, data, report, call }: AnsweredScope) => {
    const { [key]: write, ...writes } = data.writes;
    if (!outcome.ok) {
      failed(outcome, { report });
      return { data: { writes } };
    }
    letGoOf(write, data.url);
    call(READ_AFTER[write.ask]);
    return { data: { writes, ...applied(data, key, write) } };
  },
};

export const discussionState = state<DiscussionShape, DiscussionEvent>()({
  data: { directory: given, number: given, url: given, comments: given, threads: [], writes: {} },
  setup: ({ data, call }) => {
    if (data.comments) call('threads');
  },
  calls: ({ single, each }) => ({
    comments: single('pullRequests', 'readComments', {
      whenPending: 'restart',
      args: ({ directory, number }) => ({ directory, number }),
      // What was written is there without it
      done: (outcome) => {
        if (outcome.ok) return { data: { comments: outcome.value } };
      },
    }),
    threads: single('pullRequests', 'readThreads', {
      whenPending: 'restart',
      args: ({ directory, number }) => ({ directory, number }),
      done: (outcome, { report }) => {
        if (!outcome.ok) return failed(outcome, { report });
        return { data: { threads: outcome.value } };
      },
    }),
    addComment: each('pullRequests', 'addComment', written),
    editComment: each('pullRequests', 'editComment', written),
    replyToThread: each('pullRequests', 'replyToThread', written),
    resolveThread: each('pullRequests', 'resolveThread', written),
    editReviewComment: each('pullRequests', 'editReviewComment', written),
    confirmDelete: single({
      work: () => confirm({ title: 'Delete this comment?', text: "This can't be undone.", action: 'Delete', danger: true }),
      done: (outcome, { input, raise }) => {
        if (outcome.ok && outcome.value) raise({ type: 'WRITE', write: input });
      },
    }),
    deleteComment: each('pullRequests', 'deleteComment', written),
    deleteReviewComment: each('pullRequests', 'deleteReviewComment', written),
  }),
  on: {
    COMMENTS_READ: ({ comments }, { call }) => {
      call('threads');
      return { data: { comments } };
    },
    WRITE: ({ write }, { data, now, call, report }) => {
      const key = freshKey();
      const { number } = data;
      switch (write.ask) {
        case 'addComment':
          call('addComment', key, { number, body: write.body });
          break;
        case 'editComment':
        case 'editReviewComment':
          call(write.ask, key, { commentId: write.commentId, body: write.body });
          break;
        case 'replyToThread': {
          // GitHub takes a reply to the comment a thread begins with, and to no other
          const [first] = data.threads.find(({ id }) => id === write.threadId)?.comments ?? [];
          if (!first) return;
          call('replyToThread', key, { number, commentId: first.databaseId, body: write.body });
          break;
        }
        case 'resolveThread':
          call('resolveThread', key, { threadId: write.threadId, isResolved: write.isResolved });
          break;
        case 'deleteComment':
        case 'deleteReviewComment':
          call(write.ask, key, { commentId: write.commentId });
      }
      report({ type: 'GITHUB_FAILURE_OVER' });
      return { data: { writes: { ...data.writes, [key]: { ...write, at: now } } } };
    },
    DELETE: ({ write }, { call }) => {
      call('confirmDelete', write);
    },
  },
});
