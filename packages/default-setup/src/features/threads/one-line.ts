import { withoutReferences } from '#features/pages/links.ts';

/** What the editor writes so that a sign stays one in Markdown: `1\.`, `&lt;` */
const SIGN = /\\([!-/:-@[-`{-~])|&(lt|gt);/g;
/** The same, and space, with its `&nbsp;` for an empty line */
const SIGN_OR_SPACE = new RegExp(`${SIGN.source}|(?:\\s|&nbsp;)+`, 'g');

/** Code, in which every sign is what was typed. A backtick that begins none has a backslash before it */
const CODE = /(?<ticks>`+)(?!`)[\s\S]*?(?<!`)\k<ticks>(?!`)/;
const CODE_OR_SIGN = new RegExp(`${CODE.source}|${SIGN.source}`, 'g');

const signOf = (sign?: string, name?: string): string | undefined => sign ?? (name && (name === 'lt' ? '<' : '>'));

/** What was typed for a message, sign by sign, for what takes it exactly, such as the name of a folder */
export const asTyped = (markdown: string): string =>
  markdown.replace(CODE_OR_SIGN, (written, _ticks, sign?: string, name?: string) => signOf(sign, name) ?? written);

/**
 * What a message says, in one line, as a label or a name has it: with the words alone of what it refers to, and without
 * the marks the editor writes for its signs
 */
export const inOneLine = (markdown: string): string =>
  withoutReferences(markdown)
    .replace(SIGN_OR_SPACE, (_written, sign?: string, name?: string) => signOf(sign, name) ?? ' ')
    .trim();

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
