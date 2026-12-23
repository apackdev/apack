// The threads views: what the feature stores, each run again after every commit that changes its result and sent to
// the window that asked. The chat and the detail page list their messages by id, and each message is its own view, so
// a reply streaming into one message re-runs that message's view and nothing else: no list here reads a message's
// content.
import { threadQueries, chatQueries } from './repository/index.ts';
import type { IdOf } from '@apackdev/sdk/define';
import type { RecentThreadsSortOrder } from './repository/index.ts';
import { listThreads, tagsInUse, type ThreadList, type ThreadListArgs } from './thread-list.ts';

export const threadViews = {
  /** The threads a list asks for, as it shows them */
  threads: (args: ThreadListArgs): ThreadList => listThreads(args),
  /** Every tag that is on a thread */
  tags: (): string[] => tagsInUse(),
  /** The threads the list and the board show: every one not archived, newest first */
  list: () => threadQueries.listed(),
  /** The archived threads, in the order the recent threads are sorted */
  archived: ({ sortOrder }: { sortOrder: RecentThreadsSortOrder }) => threadQueries.archivedThreads(sortOrder),
  /** The threads the chat's sidebar lists: at most `limit`, in `sortOrder` */
  recent: ({ limit, sortOrder }: { limit: number; sortOrder: RecentThreadsSortOrder }) => chatQueries.recentThreads(limit, sortOrder),
  /** A thread as its detail page shows it, `null` once it is gone */
  detail: ({ id }: { id: string }) => threadQueries.detail(id as IdOf),
  /** A thread as the chat shows it, with the ids of its last `limit` messages and its queued ones; `null` once gone */
  chat: ({ threadId, limit }: { threadId: string; limit: number }) => chatQueries.chatPage(threadId as IdOf, limit),
  /**
   * The full details of one block's tool entries, by entry id — what a hover reveals.
   *
   * Apart from the message's view because the collapsed row shows a summary and `details.output` is the
   * whole tool result: a window asks for these only once the block is open, so neither a streaming turn nor
   * a thread of finished ones reads every tool's output to draw its rows.
   */
  entryDetails: ({ blockId }: { blockId: string }) => chatQueries.entryDetails(blockId as IdOf),
  /** One message, whole; `null` once it is gone */
  message: ({ id }: { id: string }) => chatQueries.messageById(id as IdOf),
  /** The messages the panel's search box matches, most relevant first and newer before older, each with its thread */
  messageSearch: ({ query }: { query: string }) => chatQueries.searchMessages(query),
  /** An open tab's thread: its label, whether it is pinned, and its artifacts; `null` once it is gone */
  tab: ({ threadId }: { threadId: string }) => chatQueries.tab(threadId as IdOf),
};
