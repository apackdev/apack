// What is said in a thread. A message says which thread it is in and has its place among those there, in the order they were
// said; one that waits for its turn gets a place once it is its turn, and is shown last until then. What it says is put
// together of its row and those below it (`blocks.ts`, `message-text.ts`), so a message is read here and never picked from its
// row, whose text may lack its end.
import { RepositoryError, RepositoryErrorCode } from '@apackdev/sdk/services';
import type { IdOf } from '@apackdev/sdk/define';
import { create, destroy, query, update } from '#generated/ears.ts';
import type { Message } from '../../entities.ts';
import type { BlockConfig, BlockResponse, MessageReferences, StoredBlock } from '../types.ts';
import { blocksAt, createBlocks, discardBlocks } from './blocks.ts';
import { segmentsAt, splice } from './children.ts';
import { discardMessageText } from './message-text.ts';

const FIELDS = [
  'thread',
  'place',
  'text',
  'sender',
  'timestamp',
  'blockResponse',
  'responseTimestamp',
  'createdAt',
  'updatedAt',
  'forkable',
  'references',
  'isCommand',
  'command',
  'autoHide',
  'asUser',
  'asideText',
  'asideContext',
  'status',
  'compacted',
  'turn',
] as const;

// ─── Reading ────────────────────────────────────────────────────────

/** One message, whole; `null` once it is gone */
export function messageById(messageId: IdOf): Message | null {
  const row = query.ids(messageId).ofType('Message').first(FIELDS);
  return row && wholeMessages([row])[0];
}

/** A thread's messages, whole and in the order they are shown, in as many reads however many there are */
export const messagesOfThread = (threadId: IdOf): Message[] => wholeMessages(messagesIn(threadId, FIELDS));

/** What was said in one turn of an agent */
export const messagesOfTurn = (threadId: IdOf, turn: IdOf): Message[] =>
  messagesOfThread(threadId).filter((message) => message.turn === turn);

/** Messages with what is in rows below theirs. One look at their links says what that is, and nothing is read of what isn't there */
function wholeMessages(rows: ReadonlyArray<Pick<Message, 'id' | (typeof FIELDS)[number]>>): Message[] {
  if (rows.length === 0) return [];
  const links = query.ids(rows.map(({ id }) => id)).outEdges(['has_block', 'has_message_text'], ['Block', 'MessageText']);
  const blocks = blocksAt(links.filter(({ relKind }) => relKind === 'has_block'));
  const segments = segmentsAt(
    links.filter(({ relKind }) => relKind === 'has_message_text'),
    'MessageText',
  );
  return rows.map((row) => ({
    ...row,
    entityType: 'Message',
    ...(segments.has(row.id) && { text: splice(row.text, segments.get(row.id)!) }),
    ...(blocks.has(row.id) && { blocks: blocks.get(row.id) }),
  }));
}

const allIn = (threadId: IdOf) => query.of('Message').where('thread', threadId);
const saidIn = (threadId: IdOf) => allIn(threadId).where('place', { gte: 0 });
const waitingIn = (threadId: IdOf) => allIn(threadId).where('place', { isNull: true });

/** A thread's messages with these of their fields, in the order they are shown */
export function messagesIn<const F extends readonly (keyof Message & string)[]>(threadId: IdOf, fields: F) {
  return [...saidIn(threadId).orderBy('place').all(fields), ...waitingIn(threadId).all(fields)];
}

/** Their ids. It reads nothing they say, so a view of it rests while one is written */
export const messageIdsOf = (threadId: IdOf): IdOf[] => [...saidIn(threadId).orderBy('place').ids(), ...waitingIn(threadId).ids()];

/**
 * The same of the last `limit` messages and those that wait, and whether there are others before them. The thread is read
 * back from its end, only as far as that takes: opening a long one costs its page
 */
export function messagePage(threadId: IdOf, limit: number): { messageIds: IdOf[]; hasMore: boolean } {
  const last = saidIn(threadId)
    .orderBy('place', 'desc')
    .limit(limit + 1)
    .ids();
  return { messageIds: [...last.slice(0, limit).reverse(), ...waitingIn(threadId).ids()], hasMore: last.length > limit };
}

// ─── Writing ────────────────────────────────────────────────────────

/** A message to be added. What is absent is not written */
export interface NewMessage {
  threadId: IdOf;
  text: string;
  sender: Message['sender'];
  blocks?: BlockConfig[];
  forkable?: boolean;
  references?: MessageReferences;
  isCommand?: boolean;
  command?: string;
  autoHide?: boolean;
  asUser?: boolean;
  asideContext?: string;
  blockResponse?: BlockResponse;
  responseTimestamp?: number;
  asideText?: string;
  compacted?: boolean;
  status?: Message['status'];
  turn?: IdOf;
  /** When it was said, for one that was said elsewhere (epoch ms). Now, where it is absent */
  timestamp?: number;
}

export interface AddedMessage {
  id: IdOf;
  threadId: IdOf;
  text: string;
  sender: Message['sender'];
  timestamp: number;
  blocks?: StoredBlock[];
}

const SENDERS: readonly string[] = ['user', 'assistant', 'system', 'marker'] satisfies Array<Message['sender']>;

export function addMessage({ threadId, blocks, timestamp = Date.now(), ...said }: NewMessage): AddedMessage {
  assertExists(threadId, 'Thread');
  const { sender } = said;
  if (!SENDERS.includes(sender)) {
    throw new RepositoryError(`Invalid sender type. Must be one of: ${SENDERS.join(', ')}`, RepositoryErrorCode.VALIDATION_ERROR);
  }
  const text = said.text.trim();
  const place = said.status === 'queued' ? undefined : nextPlaceIn(threadId);
  const id = create('Message', { ...present(said), thread: threadId, place, text, sender, timestamp, createdAt: timestamp });
  update(threadId, { lastMessageTimestamp: timestamp });
  const stored = blocks && createBlocks(id, blocks);
  return { id, threadId, text, sender, timestamp, ...(stored && { blocks: stored }) };
}

/** The fields that say something. One that is false or empty is as good as absent, but for `forkable`, which is so unless it says no */
function present<T extends object>(fields: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(fields).filter(([name, value]) => (name === 'forkable' ? value !== undefined : !!value)),
  ) as Partial<T>;
}

/** The place after all that was said in a thread by now */
export function nextPlaceIn(threadId: IdOf): number {
  const last = allIn(threadId).orderBy('place', 'desc').first(['place']);
  return (last?.place ?? -1) + 1;
}

export type MessageChange = Partial<
  Pick<Message, 'text' | 'blockResponse' | 'responseTimestamp' | 'forkable' | 'status' | 'compacted' | 'asideText'>
>;

/**
 * Changes a message: a field given as `undefined` is taken away, and one that is not given is left as it is. One that waited
 * and doesn't any more is said now, after all that was said meanwhile
 */
export function updateMessageState({ messageId, updates }: { messageId: IdOf; updates: MessageChange }): void {
  const { thread, place } = query.ids(messageId).ofType('Message').first(['thread', 'place']) ?? {};
  if (!thread) throw notFound('Message', messageId);
  const { text, ...others } = updates;
  // What was appended to the text is in the one it is given
  if (text !== undefined) discardMessageText(messageId);
  const cleared = Object.keys(others).filter((field) => others[field as keyof typeof others] === undefined);
  const isPlaced = 'status' in updates ? updates.status !== 'queued' : place !== undefined;
  update(messageId, {
    ...updates,
    ...Object.fromEntries(cleared.map((field) => [field, null])),
    ...(isPlaced !== (place !== undefined) && { place: isPlaced ? nextPlaceIn(thread) : null }),
  });
}

/** Keeps what the user answered to a message's blocks */
export function updateMessageBlockResponse({ messageId, response }: { messageId: IdOf; response: BlockResponse }): void {
  updateMessageState({ messageId, updates: { blockResponse: response, responseTimestamp: Date.now() } });
}

/** Deletes a message with all it holds. One that is gone already stays gone */
export function deleteMessage(messageId: IdOf): void {
  if (!query.ids(messageId).ofType('Message').exists()) return;
  discardBlocks(messageId, 'destroy');
  discardMessageText(messageId);
  destroy(messageId);
}

export function assertExists(id: IdOf, type: 'Thread' | 'Message'): void {
  if (!query.ids(id).ofType(type).exists()) throw notFound(type, id);
}

const notFound = (type: string, id: IdOf) => new RepositoryError(`${type} ${id} not found`, RepositoryErrorCode.NOT_FOUND);
