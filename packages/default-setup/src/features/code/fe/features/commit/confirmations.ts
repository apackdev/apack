// What is asked before something of a repository is thrown away or rewritten, in words that say what comes back.
import { confirm } from '@apackdev/sdk/fe';

/** What can't be taken back once it is done */
const FINAL = "This can't be undone.";

/** Asks before `action`: `after` says how it can be taken back, where it can */
export const confirmWrite = (title: string, text: string, action: string, after = FINAL): Promise<boolean> =>
  confirm({ title, text: `${text}\n\n${after}`, action, danger: true });

/** Asks before a write changes commits a remote branch already holds. `why` is what git's engine says of them */
export const confirmPublished = (why: string, action: string): Promise<boolean> =>
  confirm({ title: 'Change commits that are already pushed?', text: why, action, danger: true });

/** How many of the files that can't be brought back are named */
const NAMED = 5;

/**
 * Asks before the changes to `paths` are discarded. Undo brings back what that removes, but for the files `notKept`,
 * which are too large to keep a copy of
 */
export function confirmDiscard(paths: readonly string[], notKept: readonly string[]): Promise<boolean> {
  const what =
    paths.length === 1
      ? `Unstaged changes to this file will be discarded:\n${paths[0]}`
      : `Unstaged changes to ${paths.length} files will be discarded.`;
  const isAnyKept = notKept.length < paths.length;
  const lost = [
    `${notKept.length === 1 ? 'This file is' : 'These files are'} too large to keep a copy of and can't be restored:`,
    ...notKept.slice(0, NAMED).map((path) => `• ${path}`),
    ...(notKept.length > NAMED ? [`and ${notKept.length - NAMED} more`] : []),
  ].join('\n');
  return confirm({
    title: 'Discard changes?',
    text: [what, ...(isAnyKept ? ['A copy is kept for 14 days, and Undo restores it.'] : []), ...(notKept.length > 0 ? [lost] : [])].join(
      '\n\n',
    ),
    action: 'Discard changes',
    danger: true,
  });
}
