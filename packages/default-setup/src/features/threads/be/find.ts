// The search over threads, by their names, their short codes and what was said in them: what the search across everything
// finds here, and the box over the sidebar of the chat.
import type { Mark, SearchArgs, SearchHit } from '@apackdev/sdk/define';
import { chatQueries } from './repository/index.ts';
import { listThreads, type ThreadRow } from './thread-list.ts';
import type { MessageSearchResult } from './types.ts';

/** Choosing one opens the chat of its thread, at the message where that is what was found */
export type ThreadHit = SearchHit & {
  open: { type: 'OPEN_THREAD_CHAT'; threadId: string } | { type: 'OPEN_MESSAGE'; threadId: string; messageId: string };
};

/** Threads by name and short code, then messages. With no text, the threads that were used last */
export function searchThreads({ text, limit }: SearchArgs): ThreadHit[] {
  const asked = text.trim().toLowerCase();
  if (!asked) return listThreads({ filter: { archived: false }, order: 'used', limit }).threads.map(threadHit);

  const isExact = ({ shortCode, topic }: ThreadRow) => Number([shortCode, topic].some((name) => name.toLowerCase() === asked));
  const isAway = ({ archived }: ThreadRow) => Number(archived === true);
  const named = listThreads({ filter: { text }, order: 'used' }).threads.toSorted(
    (a, b) => isExact(b) - isExact(a) || isAway(a) - isAway(b),
  );
  const said = chatQueries.searchMessages(text, limit);
  // A common word is in more names than there is room for. Half of it is kept for what was said
  const names = named.slice(0, Math.max(limit - said.length, Math.ceil(limit / 2)));
  return [...names.map(threadHit), ...said.slice(0, limit - names.length).map(messageHit)];
}

const nameOf = (topic: string) => topic || 'Untitled thread';

const threadHit = ({ id, topic, shortCode, status, archived }: ThreadRow): ThreadHit => ({
  id,
  title: nameOf(topic),
  detail: [shortCode, archived ? 'Archived' : status].filter(Boolean).join(' · '),
  open: { type: 'OPEN_THREAD_CHAT', threadId: id },
});

function messageHit({ messageId, threadId, topic, timestamp, snippet, marks, clippedStart, clippedEnd }: MessageSearchResult): ThreadHit {
  const before = `${DAY.format(timestamp)} · ${clippedStart ? '…' : ''}`;
  return {
    id: messageId,
    title: nameOf(topic),
    detail: `${before}${snippet}${clippedEnd ? '…' : ''}`,
    detailMarks: marks.map(([from, to]): Mark => [before.length + from, before.length + to]),
    open: { type: 'OPEN_MESSAGE', threadId, messageId },
  };
}

const DAY = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });
