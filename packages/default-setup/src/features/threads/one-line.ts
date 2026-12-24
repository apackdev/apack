import { inWords } from '#features/pages/links.ts';

/**
 * What a message says, in one line, as a label or a name has it: with the words alone of what it refers to, and without
 * the marks the editor writes so that a sign stays one in Markdown (`1\.`, `&lt;`, `&nbsp;` for an empty line)
 */
export const inOneLine = (markdown: string): string =>
  inWords(markdown)
    .replaceAll('&nbsp;', ' ')
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replace(/\\([!-/:-@[-`{-~])/g, '$1')
    .replace(/\s+/g, ' ')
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
