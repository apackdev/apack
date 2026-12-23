import { state, transact } from './doors.ts';
import { emptyOfOld } from './trash.ts';

/** What the pages need done though nobody asks: the trash is cleared of what is too old, each time the app starts */
export const pagesSystem = state<{}>()({
  run: () => transact(emptyOfOld),
});
