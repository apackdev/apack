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
