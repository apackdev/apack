// What a session is called that was given no name: after what the user said first in it.
import { inOneLine, shortened } from '#features/threads/one-line.ts';

/** What an agent is told before the user's words, where it is told above them what was said without it (`said.ts`) */
export const USER_SAYS = 'The user now says:';

/** A name made of the first message an agent was told, or nothing where it has no words of the user's */
export const nameFrom = (told: string): string => shortened(inOneLine(told.split(USER_SAYS).at(-1)!), 80);
