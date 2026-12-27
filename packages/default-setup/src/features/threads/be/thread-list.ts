// The one question every list of threads asks: which of them, in what order, and how many. The list, the board, the
// sidebar of the chat, its recent and its archived threads and the tabs are each an answer to it.
import { query } from '#generated/ears.ts';
import type { IdOf } from '@apackdev/sdk/define';
import { withChatState } from './chat-state.ts';
import type { ChatState, ThreadEntity } from './types.ts';

/** Which threads: the ones all of this holds for. What is not given holds for every thread */
export interface ThreadFilter {
  /** It is one of these */
  ids?: readonly IdOf[];
  /** Whether it was archived */
  archived?: boolean;
  /** Whether it is pinned */
  pinned?: boolean;
  /** It has one of these statuses */
  statuses?: readonly string[];
  /** It has none of these statuses: with those there are, the threads left in one that is gone */
  exceptStatuses?: readonly string[];
  /** It has one of these tags */
  tags?: readonly string[];
  /** What goes on in it is one of these */
  states?: readonly string[];
  /** Each word of this is in its name or its short code */
  text?: string;
  /** It stands under no other thread */
  isRoot?: true;
}

/** What puts one thread before another, the later one first: when it was made, last visited, last written to, or last used either way */
export type ThreadOrder = 'created' | 'visited' | 'message' | 'used';

export interface ThreadListArgs {
  filter?: ThreadFilter;
  order?: ThreadOrder;
  pinnedFirst?: boolean;
  /** How many there may be. All of them where it is not given */
  limit?: number;
}

/** A thread as a list shows it */
export interface ThreadRow extends Pick<ThreadEntity, 'id' | 'shortCode' | 'topic' | 'status' | 'pinned' | 'archived'> {
  tags: string[];
  /** What goes on in it, by the id the settings have for that (`chatStates`) */
  state: string;
  /** When it was last visited or written to, or made where it was neither, in milliseconds since the Unix epoch */
  usedAt: number;
}

export interface ThreadList {
  threads: ThreadRow[];
  /** How many there are, with those that are more than `limit` */
  total: number;
}

const FIELDS = [
  'shortCode',
  'topic',
  'status',
  'tags',
  'pinned',
  'archived',
  'timestamp',
  'lastVisitedTimestamp',
  'lastMessageTimestamp',
  'turn',
] as const;

type Stored = Pick<ThreadEntity, 'id' | (typeof FIELDS)[number]> & { chatState: ChatState };

export function listThreads({ filter = {}, order = 'used', pinnedFirst = false, limit }: ThreadListArgs): ThreadList {
  const all = filter.ids ? query.ids(filter.ids).ofType('Thread') : query.of('Thread');
  const stored = (filter.isRoot ? all.hasNoLink({ relKinds: ['parent_of'], dir: 'in' }) : all).all(FIELDS);
  const found = withChatState(stored).filter(holdsFor(filter));
  const at = TIMES[order];
  const isFirst = ({ pinned }: Stored) => Number(pinnedFirst && pinned === true);
  const ordered = found.toSorted((a, b) => isFirst(b) - isFirst(a) || at(b) - at(a));
  return { threads: ordered.slice(0, limit).map(rowOf), total: found.length };
}

/** Every tag that is on a thread, by name */
export function tagsInUse(): string[] {
  const tags = query
    .of('Thread')
    .all(['tags'])
    .flatMap((thread) => thread.tags ?? []);
  return [...new Set(tags)].toSorted((a, b) => a.localeCompare(b));
}

const TIMES: Record<ThreadOrder, (thread: Stored) => number> = {
  created: ({ timestamp }) => timestamp,
  visited: ({ timestamp, lastVisitedTimestamp }) => lastVisitedTimestamp ?? timestamp,
  message: ({ timestamp, lastMessageTimestamp }) => lastMessageTimestamp ?? timestamp,
  // Not the later of all three: an imported thread is made as it comes in, and what was said in it can be years old
  used: ({ timestamp, lastVisitedTimestamp = 0, lastMessageTimestamp = 0 }) =>
    Math.max(lastVisitedTimestamp, lastMessageTimestamp) || timestamp,
};

function holdsFor({ archived, pinned, statuses, exceptStatuses, tags, states, text }: ThreadFilter): (thread: Stored) => boolean {
  const words = text?.toLowerCase().split(/\s+/).filter(Boolean) ?? [];
  return (thread) =>
    (archived === undefined || archived === (thread.archived === true))
    && (pinned === undefined || pinned === (thread.pinned === true))
    && (!statuses || statuses.includes(thread.status))
    && !exceptStatuses?.includes(thread.status)
    && (!tags || tags.some((tag) => thread.tags?.includes(tag)))
    && (!states || states.includes(thread.chatState))
    && words.every((word) => [thread.topic, thread.shortCode].some((name) => name.toLowerCase().includes(word)));
}

function rowOf(thread: Stored): ThreadRow {
  const { id, shortCode, topic, status, tags = [], pinned, archived, chatState: state } = thread;
  return {
    id,
    shortCode,
    topic,
    status,
    tags,
    state,
    usedAt: TIMES.used(thread),
    ...(pinned && { pinned }),
    ...(archived && { archived }),
  };
}
