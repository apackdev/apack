// What a session is called that was given no name: after what the user said first in it.
import { inOneLine } from '#features/threads/one-line.ts';

/** What an agent is told before the user's words, where it is told above them what was said without it (`said.ts`) */
export const USER_SAYS = 'The user now says:';

const LONGEST = 80;

/** A name made of the first message an agent was told, or nothing where it has no words of the user's */
export function nameFrom(told: string): string {
  const name = inOneLine(told.split(USER_SAYS).at(-1)!);
  return name.length > LONGEST ? `${name.slice(0, LONGEST - 1).trimEnd()}…` : name;
}
