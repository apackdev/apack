// A summary stands in a thread for the messages it sums up, which it links to and hides until it is opened.
import type { IdOf } from '@apackdev/sdk/define';
import { create, query, write } from '#generated/ears.ts';
import { assertExists, messagesOfThread, relinkQueued } from './messages.ts';

/** Adds the summary of all that was said by now, or of what was said from a message on, and hides that */
export function createMarkerMessage({ threadId, text, turn, from }: { threadId: IdOf; text: string; turn?: IdOf; from?: IdOf }): {
  id: IdOf;
  timestamp: number;
  compactedMessageIds: IdOf[];
} {
  assertExists(threadId, 'Thread');
  const summedUp = summedUpBy(threadId, from);
  const timestamp = Date.now();
  const id: IdOf = create('Message', { text: text.trim(), timestamp, sender: 'marker', createdAt: timestamp, ...(turn && { turn }) }).id();
  write(id).link('contains', threadId);
  write(threadId).link('contains', id).set('lastMessageTimestamp', timestamp);
  relinkQueued(threadId);
  for (const message of summedUp) {
    write(id).link('compacts', message);
    write(message).set('compacted', true);
  }
  return { id, timestamp, compactedMessageIds: summedUp };
}

/**
 * The messages a summary is of: none that is summed up already, and none that has yet to be sent. An earlier summary stays in
 * sight, unless it is among what was said from a message on
 */
function summedUpBy(threadId: IdOf, from?: IdOf): IdOf[] {
  const messages = messagesOfThread(threadId);
  const first = from ? messages.findIndex(({ id }) => id === from) : 0;
  if (first < 0) return [];
  return messages
    .slice(first)
    .filter(({ sender, compacted, status }) => (from || sender !== 'marker') && !compacted && status !== 'queued')
    .map(({ id }) => id);
}

/** Shows or hides what a summary is of */
export function toggleMarkerCompacted(marker: IdOf, compacted: boolean): void {
  assertExists(marker, 'Message');
  for (const id of query.ids(marker).out('compacts', 'Message').ids()) write(id).set('compacted', compacted);
}
