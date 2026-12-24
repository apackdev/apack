// Finding a message by its words, for the search of the threads.
import type { IdOf, Mark } from '@apackdev/sdk/define';
import { query } from '#generated/ears.ts';
import { markedInOneLine } from '../../one-line.ts';
import type { MessageSearchResult } from '../types.ts';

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

/** The messages `text` is in, the best match first and of equal ones the newer, each with its thread. Summaries are left out: nobody said them */
export function searchMessages(text: string, limit = 20): MessageSearchResult[] {
  if (!text.trim()) return [];
  const hits = hitsOf(text, limit);
  const threads = threadsOf(hits.map(({ id }) => id));
  return hits
    .flatMap(({ id, row, highlights }): MessageSearchResult[] => {
      const thread = threads.get(id);
      if (!thread) return [];
      // A mark says which text of a list it is in. A message's is one
      const marks = (highlights?.text ?? []).filter(([at]) => at === 0).map(([, from, to]): Mark => [from, to]);
      const line = markedInOneLine({ text: row.text ?? '', marks });
      return [{ messageId: id, ...thread, sender: row.sender, timestamp: row.timestamp, ...snippetOf(line.text, line.marks) }];
    })
    .slice(0, limit);
}

/** Asks for more until there are enough that are no summary, or no more of any kind */
function hitsOf(text: string, limit: number) {
  for (let count = limit; ; count *= 2) {
    const all = query('Message')
      .search(text, { prefix: true, recency: { field: 'timestamp', halfLife: HALF_LIFE_MS } })
      .limit(count)
      .hits({ fields: ['text', 'sender', 'timestamp'], highlights: true });
    const said = all.filter(({ row }) => row.sender !== 'marker');
    if (said.length >= limit || all.length < count) return said;
  }
}

/** The thread each of these messages is in, and its topic, in two reads */
function threadsOf(messageIds: readonly IdOf[]): Map<IdOf, Pick<MessageSearchResult, 'threadId' | 'topic'>> {
  const edges = query.ids(messageIds).outEdges('contains', 'Thread');
  const threads = query.ids([...new Set(edges.map((edge) => edge.target))]).ofType('Thread');
  const topics = new Map<IdOf, string>(threads.pick(['topic']).map(({ id, topic }) => [id, topic]));
  return new Map(edges.map(({ source, target }) => [source, { threadId: target, topic: topics.get(target) ?? '' }]));
}
