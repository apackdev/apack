// The threads views: what the feature stores, each run again after every commit that changes its result and sent to
// the window that asked. The chat and the detail page list their messages by id, and each message is its own view, so
// a reply streaming into one message re-runs that message's view and nothing else: no list here reads a message's
// content.
import { defineViews } from '@apackdev/sdk/framework';
import { repository } from '#generated/repository.ts';
import type { EARS } from '#generated/ears.ts';
import { listArtifacts, readArtifact } from './artifacts.ts';
import { listThreads, tagsInUse, type ThreadList, type ThreadListArgs } from './thread-list.ts';

export const threadViews = defineViews({
  /** The threads a list asks for, as it shows them */
  threads: (args: ThreadListArgs): ThreadList => listThreads(args),
  /** Every tag that is on a thread */
  tags: (): string[] => tagsInUse(),
  /** A thread as its detail page shows it, `null` once it is gone */
  detail: ({ id }: { id: string }) => repository.threadQueries.detail(id as EARS.EntityId),
  /** A thread as the chat shows it, with the ids of its last `limit` messages and its queued ones; `null` once gone */
  chat: ({ threadId, limit }: { threadId: string; limit: number }) => repository.chatQueries.chatPage(threadId as EARS.EntityId, limit),
  /**
   * The full details of one block's tool entries, by entry id — what a hover reveals.
   *
   * Apart from the message's view because the collapsed row shows a summary and `details.output` is the
   * whole tool result: a window asks for these only once the block is open, so neither a streaming turn nor
   * a thread of finished ones reads every tool's output to draw its rows.
   */
  entryDetails: ({ blockId }: { blockId: string }) => repository.chatQueries.entryDetails(blockId as EARS.EntityId),
  /** One message, whole; `null` once it is gone */
  message: ({ id }: { id: string }) => repository.chatQueries.messageById(id as EARS.EntityId),
  /** What was made in a thread, the latest first, as a list names it */
  artifacts: ({ threadId }: { threadId: string }) => listArtifacts(threadId as EARS.EntityId),
  /** One of those whole; `null` once it is gone */
  artifact: ({ id }: { id: string }) => readArtifact(id as EARS.EntityId),
});
