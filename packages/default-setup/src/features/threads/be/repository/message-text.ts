// A message's own text while it is still being said: what was appended to it since is in rows below it, as a block's is
// (`blocks.ts`), and becomes part of the text once the message has been said.
import { RepositoryError, RepositoryErrorCode } from '@apackdev/sdk/repositories';
import type { IdOf } from '@apackdev/sdk/define';
import { create, query, write } from '#generated/ears.ts';
import { SEGMENTS_BEFORE_FOLD } from './blocks.ts';
import { groupByParent, rowsByIdOf, splice, type Segment } from './children.ts';

/** What was appended to each of these messages, in as many reads however many there are */
export function segmentsOfMessages(messageIds: readonly IdOf[]): Map<IdOf, Segment[]> {
  if (messageIds.length === 0) return new Map();
  const edges = query.ids(messageIds).outEdges('has_message_text', 'MessageText');
  const rows = rowsByIdOf(
    edges.map((edge) => edge.target),
    ['at', 'text'] as const,
  );
  return groupByParent(edges, (id): Segment | undefined => {
    const row = rows.get(id);
    return row && { id, at: row.at as number, text: row.text as string };
  });
}

/** Appends the next characters of a message's text, which start at `at` */
export function appendMessageText({ messageId, at, text }: { messageId: IdOf; at: number; text: string }): void {
  if (!text) return;
  if (!query.ids(messageId).ofType('Message').first()) {
    throw new RepositoryError(`Message ${messageId} not found`, RepositoryErrorCode.NOT_FOUND);
  }
  write(messageId).link('has_message_text', create('MessageText', { at, text }).id());
  if (query.ids(messageId).outEdges('has_message_text', 'MessageText').length >= SEGMENTS_BEFORE_FOLD) foldMessageText({ messageId });
}

/** Makes what was appended part of the text, which is where a search finds it */
export function foldMessageText({ messageId }: { messageId: IdOf }): void {
  const segments = segmentsOfMessages([messageId]).get(messageId);
  if (!segments) return;
  write(messageId).set('text', splice(query.ids(messageId).ofType('Message').pickOne(['text'])?.text, segments));
  discardMessageText(messageId);
}

/** The same for every message, and how many there were: nothing is being said as the app starts, so one that was then was cut off */
export function foldStrandedMessageText(): number {
  const segments = query('MessageText').ids();
  const messages = new Set(
    query
      .ids(segments)
      .inEdges('has_message_text', 'Message')
      .map((edge) => edge.source),
  );
  for (const messageId of messages) foldMessageText({ messageId });
  return messages.size;
}

export function discardMessageText(messageId: IdOf): void {
  for (const { target } of query.ids(messageId).outEdges('has_message_text', 'MessageText')) {
    write(messageId).unlink('has_message_text', target);
    write(target).destroy();
  }
}
