import type { GitDiff } from '#features/sourceControl/be/types.ts';
import type { OpenFile } from '../contract.ts';

/** The tab a file's diff is shown in: one for its staged change, another for its unstaged */
export const diffTabPath = (file: { path: string; staged: boolean }): string => `diff:${file.path}:${file.staged ? 'staged' : 'unstaged'}`;

/** What a diff's tab holds of it. The right side of an unstaged diff is the file in the working tree, edited in place */
const shown = (diff: GitDiff) => ({
  content: diff.staged ? '' : diff.modifiedContent,
  originalContent: diff.staged ? undefined : diff.modifiedContent,
  modified: false,
  isOtherEncoding: diff.isOtherEncoding,
  gitDiff: diff,
});

/** The tab a diff opens in, over the folder it was read from (`checkoutOf`) */
export const diffTab = (diff: GitDiff, checkoutOf: string): OpenFile => ({
  path: diffTabPath(diff),
  ...shown(diff),
  isDiff: true,
  gitFile: { path: diff.path, staged: diff.staged },
  checkoutOf,
});

/**
 * An open diff's tab brought up to date with its file, as read from the folder `checkoutOf`. What the user typed into
 * it and has not saved stays, with the left side moved on: the file having changed under their edit is theirs to
 * settle when they save, as it is in any other tab. Read from another folder than the tab was, the diff may be of
 * another file by the same name, and says nothing of the one the text was typed into.
 */
export function refreshedDiffTab(tab: OpenFile, diff: GitDiff, checkoutOf: string, now: number): OpenFile {
  if (diff.staged || !tab.modified) return { ...tab, ...shown(diff), checkoutOf };
  if (tab.checkoutOf !== checkoutOf) return tab;
  const changedOnDisk = diff.modifiedContent !== tab.originalContent;
  return {
    ...tab,
    gitDiff: diff,
    ...(changedOnDisk && { externallyModified: true, externalModificationTime: new Date(now), pendingSaveConflict: true }),
  };
}
