import type { Mark } from '@apackdev/sdk/define';
import { aroundReferences } from '#features/pages/links.ts';

/** A text and what is marked in it, in the order it stands there */
interface Marked {
  text: string;
  marks: readonly Mark[];
}

/** A part of a text, and what is written in its place */
interface Rewritten {
  from: number;
  to: number;
  as: string;
}

/** What the editor writes so that a sign stays one in Markdown: `1\.`, `&lt;` */
const SIGN = /\\([!-/:-@[-`{-~])|&(lt|gt);/g;
/** The same, and space, with its `&nbsp;` for an empty line */
const SIGN_OR_SPACE = new RegExp(`${SIGN.source}|(?:\\s|&nbsp;)+`, 'g');

const signOf = (sign?: string, name?: string): string | undefined => sign ?? (name && (name === 'lt' ? '<' : '>'));

/** What was typed for a message, sign by sign, for what takes it exactly, such as the name of a folder */
export const asTyped = (markdown: string): string =>
  markdown.replace(SIGN, (_written, sign?: string, name?: string) => signOf(sign, name)!);

/**
 * What a message says, in one line, as a label or a name has it: with the words alone of what it refers to, and without
 * the marks the editor writes for its signs
 */
export const inOneLine = (markdown: string): string => markedInOneLine({ text: markdown, marks: [] }).text;

/** The same, with what is marked in the message marked in the line. What isn't in that, as an address, has no mark */
export function markedInOneLine(message: Marked): Marked {
  const around = aroundReferences(message.text).map((part) => ({ ...part, as: '' }));
  const words = rewritten(message, around);
  const signs = [...words.text.matchAll(SIGN_OR_SPACE)].map(({ 0: whole, 1: sign, 2: name, index: from }) => {
    const to = from + whole.length;
    const space = from === 0 || to === words.text.length ? '' : ' ';
    return { from, to, as: signOf(sign, name) ?? space };
  });
  return rewritten(words, signs);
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

/**
 * A text of `length` characters at most, with "…" at its end where there is more of it. It ends with a whole word, unless
 * that leaves less than half of the length, as with a long address or in a language without spaces
 */
export function shortened(text: string, length: number): string {
  if (text.length <= length) return text;
  const space = text.lastIndexOf(' ', length - 1);
  const cut = text.slice(0, space > length / 2 ? space : length - 1);
  // It ends in no comma, nor in the first half of an emoji, which is two characters
  return `${cut.replace(/[\s,;:]+$|[\uD800-\uDBFF]$/, '')}…`;
}
