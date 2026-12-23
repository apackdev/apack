// The piece of a page's text that a search shows: the line it matched in as a reader sees it, with the matches marked.

/** A part of a text, from one position up to another */
export type Mark = readonly [from: number, to: number];

export interface Excerpt {
  text: string;
  marks: Mark[];
}

/** What of a line of markdown says how it looks or where it leads, rather than being its text */
const MARKUP = new RegExp(
  [
    // A heading, a quote, an item of a list, a task
    /^\s*(?:#{1,6}\s+|(?:>\s?)+|(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?)/,
    // What is around the words of a link or a picture, its address with it
    /!?\[(?=(?:\\.|[^\]\\])*\]\()|\]\((?:<[^>]*>|[^)\s]*)(?:\s+"[^"]*")?\)/,
    /(?<!\\)[*`~]+|(?<![\\\w])_+(?=\S)|(?<=[^\s\\])_+(?!\w)|<\/?[a-z][^>]*>|\\(?=[^\w\s])/i,
  ]
    .map(({ source }) => source)
    .join('|'),
  'gi',
);

const MOST_CHARACTERS = 180;
/** How much is shown before the first match */
const LEAD = 40;

/** The first line of a text */
export const beginningOf = (markdown: string): Excerpt => around(asRead(/^.*\S.*$/m.exec(markdown)?.[0] ?? '', []));

/** The line of the first of `marks` that a reader sees, if any is: one in the address of a link isn't */
export function excerptOf(markdown: string, marks: readonly Mark[]): Excerpt | undefined {
  let past = 0;
  for (const [from] of marks) {
    if (from < past) continue;
    const start = markdown.lastIndexOf('\n', from) + 1;
    const end = markdown.indexOf('\n', from);
    past = end === -1 ? markdown.length : end;
    const inLine = marks.filter(([at]) => at >= start && at < past).map(([at, to]): Mark => [at - start, to - start]);
    const line = asRead(markdown.slice(start, past), inLine);
    if (line.marks.length > 0) return around(line);
  }
  return undefined;
}

/** A line without its markup, its marks where their words are now */
function asRead(line: string, marks: readonly Mark[]): Excerpt {
  const read: Excerpt = { text: '', marks: [] };
  let at = 0;
  const take = (to: number) => {
    const moved = read.text.length - at;
    for (const mark of marks) {
      const [from, end] = [Math.max(mark[0], at), Math.min(mark[1], to)];
      if (from < end) read.marks.push([from + moved, end + moved]);
    }
    read.text += line.slice(at, to);
  };
  for (const { index, 0: markup } of line.matchAll(MARKUP)) {
    take(index);
    at = index + markup.length;
  }
  take(line.length);
  return read;
}

/** The part of a long line that its first mark is in, cut between words */
function around({ text, marks }: Excerpt): Excerpt {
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
