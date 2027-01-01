// What an agent says that it has, as the answer to a command lists it, in Markdown.
import { shortened } from '#features/threads/one-line.ts';

/** The most that is said of what something is: a sentence or two. The model that it was written for has more to read */
const LONGEST = 160;

/** The signs that Markdown would take for its own in the middle of a line */
const SIGN = /[\\`*_~<>[\]|]/g;

/** A list of them, or `none` where there are none, and a note below it */
export const listOf = (lines: string[], none: string, note?: string): string =>
  [lines.length > 0 ? lines.map((line) => `- ${line}`).join('\n') : none, ...(note ? [note] : [])].join('\n\n');

/** What a text that is no Markdown says of something, in a line */
export const inShort = (description: string): string => shortened(description.replace(/\s+/g, ' ').trim(), LONGEST);

/** Something by its name, for such a list, with what such a text says of it */
export function lineOf(name: string, description: string): string {
  const is = inShort(description).replace(SIGN, '\\$&');
  return `\`${name}\`${is && `: ${is}`}`;
}
