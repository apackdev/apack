// The piece of a page's text that a search shows: the line it matched in as a reader sees it, with the matches marked.
import type { Mark } from '@apackdev/sdk/define';
import { lineAsRead, linesOf, type Marked } from './as-read.ts';

const MOST_CHARACTERS = 180;
/** How much is shown before the first match */
const LEAD = 40;

/** The first line of a text */
export function beginningOf(markdown: string): Marked {
  const text = { text: markdown, marks: [] };
  const first = linesOf(markdown).next().value;
  return first ? around(lineAsRead(text, first)) : { text: '', marks: [] };
}

/** The line of the first of `marks` that a reader sees, if any is: one in the address of a link isn't */
export function excerptOf(markdown: string, marks: readonly Mark[]): Marked | undefined {
  let next = 0;
  for (const line of linesOf(markdown)) {
    while (next < marks.length && marks[next][0] < line.from) next += 1;
    if (next === marks.length) return undefined;
    if (marks[next][0] >= line.to) continue;
    const read = lineAsRead({ text: markdown, marks }, line);
    if (read.marks.length > 0) return around(read);
  }
  return undefined;
}

/** The part of a long line that its first mark is in, cut between words */
function around({ text, marks }: Marked): Marked {
  if (text.length <= MOST_CHARACTERS) return { text, marks };
  const first = marks[0]?.[0] ?? 0;
  const from = first <= LEAD ? 0 : text.indexOf(' ', first - LEAD) + 1;
  const last = text.lastIndexOf(' ', from + MOST_CHARACTERS);
  const to = from + MOST_CHARACTERS >= text.length ? text.length : last > first ? last : from + MOST_CHARACTERS;
  const [before, after] = [from > 0 ? '…' : '', to < text.length ? '…' : ''];
  const moved = before.length - from;
  return {
    text: before + text.slice(from, to) + after,
    marks: marks
      .filter(([at, end]) => at < to && end > from)
      .map(([at, end]): Mark => [Math.max(at, from) + moved, Math.min(end, to) + moved]),
  };
}
