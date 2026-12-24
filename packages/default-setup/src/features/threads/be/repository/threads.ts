// Threads themselves: what each says of itself, and its making and its end.
import { RepositoryError, RepositoryErrorCode } from '@apackdev/sdk/repositories';
import type { IdOf } from '@apackdev/sdk/define';
import { create, query, transact, write } from '#generated/ears.ts';
import { settingsOf } from '#generated/settings.ts';
import type { ThreadCreateData, ThreadDetailView, ThreadEntity, ThreadLink } from '../types.ts';
import { linkedThreads, linkThreads, removeLinks, replaceLinks, setParent } from './links.ts';
import { assertExists, deleteMessage, messageIdsOf, messagesOfThread } from './messages.ts';

const byId = (id: IdOf): ThreadEntity | undefined => query.ids(id).ofType('Thread').pickOne() ?? undefined;

export const threadQueries = {
  byId,
  /** Every thread that is not archived */
  all: (): ThreadEntity[] =>
    query('Thread')
      .pickAll()
      .filter(({ archived }) => !archived),
  messages: messagesOfThread,
  linkedThreads,

  /** A thread as its own page shows it, or `null` once it is gone */
  detail(id: IdOf): ThreadDetailView | null {
    const thread = byId(id);
    if (!thread) return null;
    const { topic, instructions, status, tags, pinned, archived, shortCode, timestamp, lastMessageTimestamp } = thread;
    return {
      id: thread.id,
      topic,
      instructions,
      status,
      tags,
      pinned,
      archived,
      shortCode,
      timestamp,
      lastMessageTimestamp,
      linkedThreads: linkedThreads(id),
      messageIds: messageIdsOf(id),
    };
  },
} as const;

/** What of a thread can be changed. What is absent stays */
export interface ThreadChange {
  topic?: string;
  instructions?: string;
  status?: string;
  tags?: string[];
  /** All the links it is to have */
  linkedThreads?: readonly ThreadLink[];
  lastMessageTimestamp?: number;
  lastVisitedTimestamp?: number;
  archived?: boolean;
  pinned?: boolean;
}

export const threadCommands = {
  /** Makes a thread. One that is imported brings its `id` and when it was made */
  create: ({
    id: given,
    createdAt,
    topic,
    instructions,
    status: chosen,
    tags = [],
    pinned,
    linkedThreads: links = [],
  }: ThreadCreateData & { id?: string; createdAt?: number }): { id: IdOf; shortCode: string; timestamp: number; status: string } =>
    transact(() => {
      if (!topic?.trim()) throw new RepositoryError('Topic is required', RepositoryErrorCode.VALIDATION_ERROR);
      const timestamp = Date.now();
      const status = chosen || settingsOf('threads').get().statuses[0]?.label || '';
      const { id, shortCode } = create('Thread', {
        ...(given && { id: given as IdOf<'Thread'> }),
        createdAt: createdAt ?? timestamp,
        status,
        timestamp,
        lastMessageTimestamp: timestamp,
        topic,
        instructions,
        tags,
        ...(pinned && { pinned }),
      }).row();
      linkThreads(id, links);
      return { id, shortCode, timestamp, status };
    }),

  /** Adds links to those it has. One that is refused has none of them added */
  addLinks: (id: IdOf, links: readonly ThreadLink[]): void => transact(() => linkThreads(id, links)),

  /** Changes a thread. Links that are refused stay as they were, and its other fields are changed all the same */
  update(id: IdOf, { linkedThreads: links, ...fields }: ThreadChange): void {
    assertExists(id, 'Thread');
    write(id).setMany(fields);
    if (links) transact(() => replaceLinks(id, links));
  },

  markAsVisited(id: IdOf, at = Date.now()): void {
    threadCommands.update(id, { lastVisitedTimestamp: at });
  },

  linkFork(source: IdOf, fork: IdOf): void {
    write(fork).link('forked_from', source);
  },
  forkCount: (source: IdOf): number => query.ids(source).in('forked_from', 'Thread').count(),

  setParent,

  /** Deletes a thread with what was said and made in it. One that is pinned is kept */
  delete(id: IdOf): void {
    const thread = byId(id);
    if (!thread) throw new RepositoryError(`Thread ${id} not found`, RepositoryErrorCode.NOT_FOUND);
    if (thread.pinned) throw new RepositoryError(`Cannot delete pinned thread ${id}`, RepositoryErrorCode.VALIDATION_ERROR);
    for (const message of query.ids(id).out('contains', 'Message').ids()) deleteMessage(message);
    removeLinks(id);
    for (const artifact of query.all().linkedWith(id).ofType('Artifact').ids()) write(artifact).destroy();
    write(id).destroy();
  },
} as const;
