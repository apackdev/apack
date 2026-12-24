// What is said in a thread. A message is a row the thread links to, and the order of those links is the order it is said in;
// a message that waits for its turn stands last. What it says is put together of that row and those below it (`blocks.ts`,
// `message-text.ts`), so a message is read here and never picked from its row, whose text may lack its end.
import { RepositoryError, RepositoryErrorCode } from '@apackdev/sdk/repositories';
import type { IdOf } from '@apackdev/sdk/define';
import { create, query, write } from '#generated/ears.ts';
import type { Message } from '../../entities.ts';
import type { BlockConfig, BlockResponse, MessageReferences, StoredBlock } from '../types.ts';
import { blocksOf, blocksOfMessages, createBlocks, discardBlocks } from './blocks.ts';
import { splice, type Segment } from './children.ts';
import { discardMessageText, segmentsOfMessages } from './message-text.ts';

const FIELDS = [
  'id',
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
  const row = query.ids(messageId).pickOne(FIELDS);
  if (!row) return null;
  return wholeMessage(row as Partial<Message>, blocksOf(messageId), segmentsOfMessages([messageId]).get(messageId));
}

/** A thread's messages, whole and in the order they are shown, in as many reads however many there are */
export function messagesOfThread(threadId: IdOf): Message[] {
  const rows = query.ids(threadId).out('contains', 'Message').pick(FIELDS) as Array<Partial<Message> & { id: IdOf }>;
  const ids = rows.map(({ id }) => id);
  const blocks = blocksOfMessages(ids);
  const segments = segmentsOfMessages(ids);
  return queuedLast(rows.map((row) => wholeMessage(row, blocks.get(row.id), segments.get(row.id))));
}

/** What was said in one turn of an agent */
export const messagesOfTurn = (threadId: IdOf, turn: IdOf): Message[] =>
  messagesOfThread(threadId).filter((message) => message.turn === turn);

function wholeMessage(row: Partial<Message>, blocks: StoredBlock[] = [], segments: Segment[] = []): Message {
  return {
    ...row,
    entityType: 'Message',
    ...(segments.length > 0 && { text: splice(row.text, segments) }),
    ...(blocks.length > 0 && { blocks }),
  } as Message;
}

/** The ids of a thread's messages, in the order they are shown. It reads nothing they say, so a view of it rests while one is written */
export const messageIdsOf = (threadId: IdOf): IdOf[] =>
  queuedLast(query.ids(threadId).out('contains', 'Message').pick(['status'])).map(({ id }) => id);

/**
 * The same of the last `limit` messages and those that wait, and whether there are others before them. The thread is read
 * back from its end, only as far as that takes: opening a long one costs its page
 */
export function messagePage(threadId: IdOf, limit: number): { messageIds: IdOf[]; hasMore: boolean } {
  for (let count = limit + 4; ; count *= 2) {
    const last = query.ids(threadId).out('contains', 'Message').reverse().limit(count).pick(['status']).reverse();
    const said = last.filter(({ status }) => status !== 'queued');
    if (said.length <= limit && last.length === count) continue;
    const page = [...said.slice(-limit), ...last.filter(({ status }) => status === 'queued')];
    return { messageIds: page.map(({ id }) => id), hasMore: said.length > limit };
  }
}

function queuedLast<T extends { status?: Message['status'] }>(messages: readonly T[]): T[] {
  return [...messages.filter(({ status }) => status !== 'queued'), ...messages.filter(({ status }) => status === 'queued')];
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
  /** Whether those that wait are left where they are: for each but the last of many that are added */
  skipRelink?: boolean;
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

export function addMessage({ threadId, blocks, skipRelink, timestamp = Date.now(), ...said }: NewMessage): AddedMessage {
  assertExists(threadId, 'Thread');
  const { sender } = said;
  if (!SENDERS.includes(sender)) {
    throw new RepositoryError(`Invalid sender type. Must be one of: ${SENDERS.join(', ')}`, RepositoryErrorCode.VALIDATION_ERROR);
  }
  const text = said.text.trim();
  const id: IdOf = create('Message', { ...present(said), text, sender, timestamp, createdAt: timestamp }).id();
  linkLast(threadId, id);
  write(threadId).set('lastMessageTimestamp', timestamp);
  const stored = blocks && createBlocks(id, blocks);
  if (!skipRelink) relinkQueued(threadId, id);
  return { id, threadId, text, sender, timestamp, ...(stored && { blocks: stored }) };
}

/** The fields that say something. One that is false or empty is as good as absent, but for `forkable`, which is so unless it says no */
function present<T extends object>(fields: T): Partial<T> {
  return Object.fromEntries(
    Object.entries(fields).filter(([name, value]) => (name === 'forkable' ? value !== undefined : !!value)),
  ) as Partial<T>;
}

function linkLast(threadId: IdOf, messageId: IdOf): void {
  write(threadId).link('contains', messageId);
  write(messageId).link('contains', threadId);
}

function moveToEnd(threadId: IdOf, messageId: IdOf): void {
  write(threadId).unlink('contains', messageId);
  write(messageId).unlink('contains', threadId);
  linkLast(threadId, messageId);
}

/** Moves the messages that wait after those that were added, in their order, but for `except`, which was added last */
export function relinkQueued(threadId: IdOf, except?: IdOf): void {
  const queued = query('Message')
    .where('status', 'queued')
    .linkedTo('contains', threadId)
    .ids()
    .filter((id) => id !== except);
  if (!queued.length) return;
  // Read from the end, which they are at
  const inOrder = query.ids(threadId).out('contains', 'Message').reverse().within(queued).limit(queued.length).ids().reverse();
  for (const id of inOrder) moveToEnd(threadId, id);
}

export type MessageChange = Partial<
  Pick<Message, 'text' | 'blockResponse' | 'responseTimestamp' | 'forkable' | 'status' | 'compacted' | 'asideText'>
>;

/** Changes a message: a field given as `undefined` is taken away, and one that is not given is left as it is */
export function updateMessageState({ messageId, updates }: { messageId: IdOf; updates: MessageChange }): void {
  assertExists(messageId, 'Message');
  // What was appended to the text is in the one it is given
  if (updates.text !== undefined) discardMessageText(messageId);
  write(messageId).setMany(updates);
  for (const field of Object.keys(updates) as Array<keyof MessageChange>) {
    if (field !== 'text' && updates[field] === undefined) write(messageId).delete(field);
  }
  if (updates.status !== 'queued') return;
  for (const { target: threadId } of query.ids(messageId).outEdges('contains', 'Thread')) moveToEnd(threadId, messageId);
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
  write(messageId).destroy();
}

export function assertExists(id: IdOf, type: 'Thread' | 'Message'): void {
  if (!query.ids(id).ofType(type).exists()) throw new RepositoryError(`${type} ${id} not found`, RepositoryErrorCode.NOT_FOUND);
}
