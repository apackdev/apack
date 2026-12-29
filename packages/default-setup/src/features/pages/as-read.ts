// A markdown text as its reader sees it, for where its words stand alone, as in the rows of a search. What is marked in the
// text is marked in the words too, but for what a reader doesn't see, as the address of a link.
import type { Mark } from '@apackdev/sdk/define';

/** A text and what is marked in it, in the order it stands there */
export interface Marked {
  text: string;
  marks: readonly Mark[];
}

/** A part of a text, and what is written in its place */
interface Rewritten {
  from: number;
  to: number;
  as: string;
}

interface Line {
  from: number;
  to: number;
  /** It is of a block of code, which is read as it is written */
  isCode: boolean;
}

const ENTITIES: Readonly<Record<string, string>> = { lt: '<', gt: '>', amp: '&', nbsp: ' ' };

/**
 * What of a line of markdown is, or may be, no text of it. Each is looked for up to a sign or a length that ends it, and not
 * to the end of the line: a file may be one line of a megabyte
 */
const MARKUP = new RegExp(
  [
    // A sign that stands for itself
    /\\(?<sign>[!-/:-@[-`{-~])|&(?<entity>lt|gt|amp|nbsp);/,
    // Code and an address: what is in them is text as it is
    /(?<ticks>`+)(?!`).*?(?<!`)\k<ticks>(?!`)|(?<address><[a-z][a-z\d+.-]+:[^\s<>]+>)/,
    // A heading, a quote, an item of a list, a task
    /^\s*(?:#{1,6}\s+|(?:>\s?)+|(?:[-*+]|\d+[.)])\s+(?:\[[ x]\]\s+)?)/,
    // What is around the words of a link or a picture, its address with it
    /!?\[(?=(?:\\.|[^\]\\]){0,500}\]\()|\]\((?:<[^<>]*>|(?:[^()\s]|\([^()\s]*\))*)(?:\s+"[^"]*")?\)/,
    // What is around bold, italic and struck out words
    /(?<run>\*+|_+|~~)/,
    /(?<tag><\/?[a-z][^<>]*>)/,
  ]
    .map(({ source }) => source)
    .join('|'),
  'gi',
);

const FENCE = /^\s*(?<fence>`{3,}|~{3,})(?<rest>.*)$/;
/** No word is in it, as in the line under the head of a table, or in one between two parts */
const RULE = /^[\s|:=*_-]+$/;

/** The lines of a text that say something. What is around a block of code says nothing */
export function* linesOf(text: string): Generator<Line, undefined> {
  let open: string | undefined;
  for (const { 0: line, index: from } of text.matchAll(/.+/g)) {
    const { fence, rest = '' } = FENCE.exec(line)?.groups ?? {};
    const isFence = open ? fence?.startsWith(open) && !rest.trim() : fence && !rest.includes('`');
    if (isFence) open = open ? undefined : fence;
    else if (line.trim() && (open || !RULE.test(line))) yield { from, to: from + line.length, isCode: open !== undefined };
  }
}

/** Whether a run of `*`, `_` or `~~` can begin what it says of the words after it, and end what one before it began */
function standing(run: string, before = ' ', after = ' ') {
  const isApart = (beside: string) => run[0] !== '_' || !/[\p{L}\p{N}_]/u.test(beside);
  return { begins: /\S/.test(after) && isApart(before), ends: /\S/.test(before) && isApart(after) };
}

/** What of a line is markup, in the order it stands there. A page draws the tags in it, and a message shows them */
function markupIn(line: string, { hasTags }: { hasTags: boolean }): Rewritten[] {
  const parts: Rewritten[] = [];
  const leaveOut = (from: number, to: number) => parts.push({ from, to, as: '' });
  /** The runs that began something, and what is left of each */
  const begun: { sign: string; from: number; to: number }[] = [];

  for (const { 0: found, index: from, groups = {} } of line.matchAll(MARKUP)) {
    const to = from + found.length;
    const { sign, entity, ticks, address, run, tag } = groups;
    if (sign) leaveOut(from, from + 1);
    else if (entity) parts.push({ from, to, as: ENTITIES[entity.toLowerCase()] });
    else if (ticks || address) {
      const around = ticks?.length ?? 1;
      leaveOut(from, from + around);
      leaveOut(to - around, to);
    } else if (run) {
      const { begins, ends } = standing(run, line[from - 1], line[to]);
      let at = from;
      while (ends && at < to) {
        const last = begun.findLastIndex(({ sign: one }) => one === run[0]);
        if (last === -1) break;
        const beginning = begun[last];
        const length = Math.min(to - at, beginning.to - beginning.from);
        leaveOut(beginning.to - length, beginning.to);
        leaveOut(at, at + length);
        beginning.to -= length;
        at += length;
        // What began within it ends with it
        begun.length = beginning.to > beginning.from ? last + 1 : last;
      }
      if (begins && at < to) begun.push({ sign: run[0], from: at, to });
    } else if (!tag || hasTags) leaveOut(from, to);
  }
  return parts.toSorted((a, b) => a.from - b.from);
}

/** A text with some of its parts, in the order they stand there, written another way */
function rewritten({ text, marks }: Marked, parts: readonly Rewritten[]): Marked {
  let [written, last] = ['', 0];
  for (const { from, to, as } of parts) {
    written += text.slice(last, from) + as;
    last = to;
  }

  let [passed, longer] = [0, 0];
  /** Where a place of the text is then. It is asked for one after the other, and within a part it is where that begins */
  const placeOf = (at: number): number => {
    for (; passed < parts.length && parts[passed].to <= at; passed += 1) {
      const { from, to, as } = parts[passed];
      longer += as.length - (to - from);
    }
    return Math.min(at, parts[passed]?.from ?? at) + longer;
  };
  return {
    text: written + text.slice(last),
    marks: marks.map(([from, to]): Mark => [placeOf(from), placeOf(to)]).filter(([from, to]) => from < to),
  };
}

/** One line of a page as its reader sees it */
export function lineAsRead({ text, marks }: Marked, { from, to, isCode }: Line): Marked {
  const line = {
    text: text.slice(from, to),
    marks: marks.filter(([at]) => at >= from && at < to).map(([at, end]): Mark => [at - from, Math.min(end, to) - from]),
  };
  return isCode ? line : rewritten(line, markupIn(line.text, { hasTags: true }));
}

/** All of a message as its reader sees it, in one line */
export function messageAsRead(message: Marked): Marked {
  const parts: Rewritten[] = [];
  let last = 0;
  for (const { from, to, isCode } of linesOf(message.text)) {
    parts.push({ from: last, to: from, as: ' ' });
    const markup = isCode ? [] : markupIn(message.text.slice(from, to), { hasTags: false });
    parts.push(...markup.map((part) => ({ from: part.from + from, to: part.to + from, as: part.as })));
    last = to;
  }
  parts.push({ from: last, to: message.text.length, as: ' ' });

  const line = rewritten(message, parts);
  const spaces = [...line.text.matchAll(/\s+/g)].map(({ 0: space, index: from }) => {
    const to = from + space.length;
    return { from, to, as: from === 0 || to === line.text.length ? '' : ' ' };
  });
  return rewritten(line, spaces);
}
