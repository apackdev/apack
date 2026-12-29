// Finding a message by its words, for the search of the threads.
import type { IdOf, Mark } from '@apackdev/sdk/define';
import { messageAsRead } from '#features/pages/as-read.ts';
import { query } from '#generated/ears.ts';
import type { MessageSearchResult } from '../types.ts';
import { byId } from './children.ts';

/** How far before its first match a snippet starts, and how long it is, in UTF-16 units */
const LEAD = 40;
const LENGTH = 180;

/** A message counts half as much for each week it is older */
const HALF_LIFE_MS = 7 * 24 * 60 * 60 * 1000;

/** The part of a line around its first mark, with where the marks are in it. One that reaches beyond it is cut */
export function snippetOf(text: string, marks: readonly Mark[]) {
  const first = marks[0]?.[0] ?? 0;
  const start = Math.max(0, Math.min(first - LEAD, text.length - LENGTH));
  const end = Math.min(text.length, start + LENGTH);
  const inside = marks
    .filter(([from, to]) => to > start && from < end)
    .map(([from, to]): [number, number] => [Math.max(from, start) - start, Math.min(to, end) - start]);
  return { snippet: text.slice(start, end), marks: inside, clippedStart: start > 0, clippedEnd: end < text.length };
}

/**
 * The messages that have the words of `text`, the last of them as far as it is typed, each with its thread. The best match is
 * first, and of equal ones the newer. Summaries are left out: nobody said them
 */
export function searchMessages(text: string, limit = 20): MessageSearchResult[] {
  if (!text.trim()) return [];
  const best = bestOf(text, limit);
  const hits = byId(
    query
      .ids(best)
      .ofType('Message')
      .search(text, { prefix: true })
      .hits({ fields: ['thread', 'text', 'sender', 'timestamp'], highlights: true }),
  );
  const threads = byId(
    query
      .ids([...hits.values()].map(({ row }) => row.thread))
      .ofType('Thread')
      .all(['topic']),
  );
  return best.flatMap((messageId): MessageSearchResult[] => {
    const { row, highlights } = hits.get(messageId)!;
    const thread = threads.get(row.thread);
    if (!thread) return [];
    // A mark says which text of a list it is in. A message's is one
    const marks = (highlights?.text ?? []).map(([, from, to]): Mark => [from, to]);
    const line = messageAsRead({ text: row.text, marks });
    const { id: threadId, topic } = thread;
    return [{ messageId, threadId, topic, sender: row.sender, timestamp: row.timestamp, ...snippetOf(line.text, line.marks) }];
  });
}

/** Ranks all that have the words by little of each. Only of the few that are shown is the text read, and looked for them in */
function bestOf(text: string, limit: number): IdOf<'Message'>[] {
  const now = Date.now();
  return query
    .of('Message')
    .search(text, { prefix: true })
    .hits({ fields: ['sender', 'timestamp'] })
    .filter(({ row }) => row.sender !== 'marker')
    .map(({ id, score, row }) => ({ id, rank: score * 2 ** (-Math.max(0, now - row.timestamp) / HALF_LIFE_MS) }))
    .toSorted((a, b) => b.rank - a.rank)
    .slice(0, limit)
    .map(({ id }) => id);
}
