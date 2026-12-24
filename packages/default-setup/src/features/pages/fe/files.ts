// What a person can do to the files of folders on disk. They are deleted by the system's own trash, which only the window
// can reach, and every other change is asked of the backend.
import type { Ref } from 'vue';
import { confirm, notify, type FeatureClient, type Place } from '@apackdev/sdk/fe';
import { formatCount } from '@apackdev/ui/format';
import { openSurface } from '#generated/fe.ts';
import type { DiskEntry } from '../disk.ts';
import type { pages } from '../feature.ts';
import type { PageFile } from '../files.ts';
import { nameOf, nodeIdOf, parentOf } from './nodes.ts';
import type { Places } from './pages.ts';
import { dropTexts, renameTexts, saveTexts } from './saved-text.ts';
import { told } from './told.ts';

/** Opens a file where code is written */
export const openAsCode = (path: string): void => openSurface('code', { type: 'explorer.OPEN_FILE', path });

/** A file as a list of them has it */
export type ListedFile = Pick<PageFile, 'id'> & { entry: DiskEntry };

export interface FileActionsOptions {
  run: FeatureClient<typeof pages>['run'];
  place: Place<Places>;
  /** What was just made, whose name is typed next: a page or a file where it is open, a folder where it is listed */
  fresh: Ref<string | undefined>;
  renaming: Ref<string | null>;
  /** Opens a folder in the tree */
  expand(folder: PageFile): void;
}

export function fileActions({ run, place, fresh, renaming, expand }: FileActionsOptions) {
  /** The path of the file that is open in what is at `file`, or nothing when it is another's */
  const openIn = ({ id, file }: PageFile): string | undefined => {
    const open = place.at('file');
    return open?.id === id && `${open.file}/`.startsWith(`${file}/`) ? open.file.slice(file.length) : undefined;
  };

  /** Goes on with what was open or typed in a file, or in a folder, that is somewhere else now */
  function follow(from: PageFile, to: PageFile): void {
    renameTexts(nodeIdOf(from), nodeIdOf(to));
    const rest = openIn(from);
    if (rest === undefined) return;
    const { openedAs = nodeIdOf({ id: from.id, file: from.file + rest }) } = place.at('file')!;
    place.go('file', { id: to.id, file: to.file + rest, openedAs }, { replace: true });
  }

  /** Whether what was typed in these is stored, which a file has to have before it is somewhere else */
  async function areStored(files: readonly PageFile[]): Promise<boolean> {
    const stored = await Promise.all(files.map((file) => saveTexts(nodeIdOf(file))));
    const waiting = files[stored.indexOf(false)];
    if (!waiting) return true;
    notify({ kind: 'warning', title: `Your changes to “${nameOf(waiting.file)}” aren't saved yet`, text: 'Open the file to see why.' });
    return false;
  }

  return {
    open({ id, entry }: ListedFile) {
      if (entry.kind === 'folder') expand({ id, file: entry.file });
      else if (entry.kind === 'other') openAsCode(entry.path);
      else if (openIn({ id, file: entry.file }) !== '') place.go('file', { id, file: entry.file });
    },

    async addFile(folder: PageFile) {
      const added = await told(run.addFile({ ...folder, name: 'Untitled.md' }));
      if (!added.ok) return;
      const file = { id: folder.id, file: added.value };
      fresh.value = nodeIdOf(file);
      expand(folder);
      place.go('file', file);
    },

    async addFolder(folder: PageFile) {
      const added = await told(run.addFolder({ ...folder, name: 'New folder' }));
      if (!added.ok) return;
      expand(folder);
      renaming.value = nodeIdOf({ id: folder.id, file: added.value });
    },

    async rename(file: PageFile, name: string) {
      if (name === nameOf(file.file) || !(await areStored([file]))) return;
      const renamed = await told(run.renameFile({ ...file, name }));
      if (renamed.ok) follow(file, { id: file.id, file: renamed.value });
    },

    async move(files: PageFile[], into: PageFile) {
      if (!(await areStored(files)) || !(await told(run.moveFiles({ files, into }))).ok) return;
      for (const file of files) follow(file, { id: into.id, file: [into.file, nameOf(file.file)].filter(Boolean).join('/') });
    },

    /** Puts files in the system's trash, once the person said so. One in a folder that goes there goes with it */
    async remove(chosen: readonly ListedFile[]) {
      const isIn = (file: ListedFile, folder: ListedFile) => file.id === folder.id && file.entry.file.startsWith(`${folder.entry.file}/`);
      const files = chosen.filter((file) => !chosen.some((other) => isIn(file, other)));
      const isSure = await confirm({
        title: `Move ${files.length === 1 ? `“${files[0].entry.name}”` : formatCount(files.length, 'file')} to the system trash?`,
        text: `You can restore ${files.length === 1 ? 'it' : 'them'} from there.`,
        action: 'Move to trash',
        danger: true,
      });
      if (!isSure) return;
      for (const [id, those] of Map.groupBy(files, (file) => file.id)) {
        const gone: string[] = [];
        for (const { entry } of those) {
          if (await window.electronAPI?.shell.trashItem(entry.path)) gone.push(entry.file);
          else notify({ kind: 'error', title: `Couldn't move “${entry.name}” to the trash`, text: "It's still in its folder." });
        }
        if (gone.length > 0) await told(run.filesDeleted({ id, files: gone }));
        for (const file of gone) dropTexts(nodeIdOf({ id, file }));
        if (gone.some((file) => openIn({ id, file }) !== undefined)) place.go('Document', { id }, { replace: true });
      }
    },

    show: (path: string) => void window.electronAPI?.shell.showItemInFolder(path),
    copyPath: (path: string) => void navigator.clipboard.writeText(path),
  };
}

export const folderOf = ({ id, entry }: ListedFile): PageFile => ({
  id,
  file: entry.kind === 'folder' ? entry.file : parentOf(entry.file),
});
