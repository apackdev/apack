// A message's own text while it is still being said: what was appended to it since is in rows below it, as a block's is
// (`blocks.ts`), and becomes part of the text once the message has been said.
import { RepositoryError, RepositoryErrorCode } from '@apackdev/sdk/services';
import type { IdOf } from '@apackdev/sdk/define';
import { create, destroy, link, query, update } from '#generated/ears.ts';
import { SEGMENTS_BEFORE_FOLD } from './blocks.ts';
import { segmentsAt, splice } from './children.ts';

/** Appends the next characters of a message's text, which start at `at` */
export function appendMessageText({ messageId, at, text }: { messageId: IdOf; at: number; text: string }): void {
  if (!text) return;
  if (!query.ids(messageId).ofType('Message').exists()) {
    throw new RepositoryError(`Message ${messageId} not found`, RepositoryErrorCode.NOT_FOUND);
  }
  link(messageId, 'has_message_text', create('MessageText', { at, text }));
  if (query.ids(messageId).outEdges('has_message_text', 'MessageText').length >= SEGMENTS_BEFORE_FOLD) foldMessageText({ messageId });
}

/** Makes what was appended part of the text, which is where a search finds it */
export function foldMessageText({ messageId }: { messageId: IdOf }): void {
  const segments = segmentsAt(query.ids(messageId).outEdges('has_message_text', 'MessageText'), 'MessageText').get(messageId);
  if (!segments) return;
  update(messageId, { text: splice(query.ids(messageId).ofType('Message').first(['text'])?.text, segments) });
  discardMessageText(messageId);
}

/** The same for every message, and how many there were: nothing is being said as the app starts, so one that was then was cut off */
export function foldStrandedMessageText(): number {
  const messages = query.of('MessageText').in('has_message_text', 'Message').ids();
  for (const messageId of messages) foldMessageText({ messageId });
  return messages.length;
}

export function discardMessageText(messageId: IdOf): void {
  for (const id of query.ids(messageId).out('has_message_text', 'MessageText').ids()) destroy(id);
}
