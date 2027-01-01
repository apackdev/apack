// A message that begins with a slash and a name, as `/tidy the kitchen` does: what an agent takes for a command or a skill of its
// own, where it has one of that name, and for words otherwise.
import { asTyped } from '#features/threads/one-line.ts';

/** A name has no slash in it, so a path is none: `/usr/bin is full` */
const CALL = /^\/([^\s/]+)(?:\s+([\s\S]*))?$/;

/** What a message calls by its name, and the words it has after that */
export function calledIn(text: string): { name: string; words: string } | undefined {
  const [, name, words = ''] = CALL.exec(text) ?? [];
  return name === undefined ? undefined : { name, words };
}

/** A message as an agent is told it: in its Markdown, but for one that calls something, which is told sign by sign as it was typed */
export function toldAs(markdown: string): string {
  const typed = asTyped(markdown);
  return calledIn(typed) ? typed : markdown;
}
