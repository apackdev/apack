// What a terminal is called when nobody has named it: the last part of where it is.
//
// **`cwd.split('/')` is wrong in two ways.** A Windows path has no forward slashes, so splitting on one returns the
// whole of `C:\Users\someone\project` as the name — the tab would show a path where every other tab shows a word.
// And `/` has no last part at all, so a terminal there would have no name.

/** The drive a path is rooted at, when that is all the path is (`C:\` and `/` are the two shapes) */
function rootName(cwd: string): string | undefined {
  const drive = /^([A-Za-z]):[/\\]*$/.exec(cwd);
  if (drive) return `${drive[1]!.toUpperCase()}:`;
  return /^[/\\]+$/.test(cwd) ? '/' : undefined;
}

/**
 * The name to show for a terminal at `cwd`, or `undefined` when the path says nothing.
 *
 * Both separators, because the path belongs to wherever the shell is rather than to whoever is drawing it —
 * and a window drawing a remote or a WSL session is the case where assuming one is quietly wrong.
 */
export function terminalNameFor(cwd: string | undefined): string | undefined {
  const path = cwd?.trim();
  if (!path) return undefined;
  const root = rootName(path);
  if (root) return root;
  return path.split(/[/\\]/).filter(Boolean).pop();
}

/** What a terminal is called where it is spoken of: as somebody named it, and else by where it is */
export const terminalSpokenOf = ({ customTitle, cwd, title }: { customTitle?: string; cwd?: string; title: string }): string =>
  customTitle || terminalNameFor(cwd) || title;

/** What its tab and its row in the list call a terminal: as somebody named it, and else by its title, which follows its folder */
export const nameOfTerminal = ({ customTitle, title }: { customTitle?: string; title: string }): string => customTitle || title;
