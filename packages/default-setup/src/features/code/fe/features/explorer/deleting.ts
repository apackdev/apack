// What is asked before files are deleted, which is for good and closes the tabs they are open in.
import type { Read } from '@apackdev/state';
import { confirm } from '@apackdev/sdk/fe';
import { formatCount } from '@apackdev/ui/format';
import type { FileInfo } from '#features/code/be/types.ts';

/** How many of several are named */
const NAMED = 5;
const listOf = (names: readonly string[]) =>
  new Intl.ListFormat('en').format(names.length > NAMED ? [...names.slice(0, NAMED), `${names.length - NAMED} more`] : names);

/** Asks whether to delete these. `unsaved` are the files that go with them while a tab holds text of them that nobody saved */
export function confirmDelete(files: readonly Read<FileInfo>[], unsaved: readonly string[]): Promise<boolean> {
  const hasFolder = files.some(({ type }) => type === 'directory');
  const names = listOf(files.map(({ name }) => `“${name}”`));
  const [title, gone] =
    files.length > 1
      ? [
          `Delete ${formatCount(files.length, 'item')}?`,
          `${names} will be permanently deleted${hasFolder ? ', with everything in them' : ''}.`,
        ]
      : hasFolder
        ? ['Delete folder?', `${names} and everything in it will be permanently deleted.`]
        : ['Delete file?', `${names} will be permanently deleted.`];
  const lost =
    unsaved.length === 1
      ? [`“${unsaved[0]}” is open with unsaved changes, which will be lost too.`]
      : unsaved.length > 1
        ? [`${unsaved.length} files are open with unsaved changes, which will be lost too: ${listOf(unsaved)}.`]
        : [];
  return confirm({ title, text: [gone, "This can't be undone.", ...lost].join(' '), action: 'Delete', danger: true });
}
