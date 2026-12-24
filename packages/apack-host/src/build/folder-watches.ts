/**
 * A watch on the folder of each file a program wants to hear of, which on Linux is what reports every save.
 *
 * The system (inotify) reports whatever happens to an entry of a watched folder, by its name: written over, replaced,
 * deleted, made anew. A watch on the file itself ends with that file, as a save by git, an agent or some editors is the end
 * of it. That another file is in its place then can't be told by the inode number either: Linux gives a deleted file's out
 * again at once.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

export interface FolderWatches {
  /** Watches the folder of `file` from now on. False when there is no such folder, or no more can be watched */
  hold(file: string): boolean;
  /** Whether that folder is watched, as far as is known without looking */
  holds(file: string): boolean;
  close(): void;
}

/**
 * @param changed is told of each held file that something happened to, or that lost its folder
 * @param refused is told why, when no more can be watched
 */
export function createFolderWatches(changed: (file: string) => void, refused: (error: unknown) => void): FolderWatches {
  const folders = new Map<string, { readonly watch: fs.FSWatcher; readonly files: Set<string> }>();

  function open(folder: string) {
    const files = new Set<string>();
    const watch = fs.watch(folder, { persistent: false }, (event, name) => {
      if (event === 'rename' && name === path.basename(folder)) {
        // The folder's own: it was removed or moved, and its watch went with it
        watch.close();
        folders.delete(folder);
        for (const file of files) changed(file);
      } else if (name !== null && files.has(path.join(folder, name))) {
        changed(path.join(folder, name));
      }
    });
    watch.on('error', refused);
    return { watch, files };
  }

  return {
    hold(file) {
      const folder = path.dirname(file);
      let held = folders.get(folder);
      if (!held) {
        try {
          held = open(folder);
        } catch (error) {
          if ((error as NodeJS.ErrnoException).code !== 'ENOENT') refused(error);
          return false;
        }
        folders.set(folder, held);
      }
      held.files.add(file);
      return true;
    },
    holds: (file) => folders.has(path.dirname(file)),
    close() {
      for (const { watch } of folders.values()) watch.close();
      folders.clear();
    },
  };
}
