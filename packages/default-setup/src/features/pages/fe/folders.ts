// What is in the folders on disk that are open in the tree. It is read again when something in one was changed from here,
// and when the window comes back to the front, since other programs change them too.
import { computed, onScopeDispose, shallowReactive, watch } from 'vue';
import type { Outcome } from '@apackdev/state';
import type { DiskEntry } from '../disk.ts';
import type { PageId } from '../entities.ts';
import type { PageFile } from '../files.ts';
import type { PageTree } from '../tree.ts';
import { nodeIdOf, type Listing } from './nodes.ts';
import { isCutOff } from './saved-text.ts';

export interface Folders {
  /** What is in a folder, once it was read */
  listed(folder: PageFile): Listing | undefined;
  /** Reads what is in the folders of a page again */
  refresh(id: PageId): void;
}

/** Reads the folders that `open` answers, for as long as it answers them */
export function useFolders(
  open: () => readonly PageFile[],
  tree: () => PageTree,
  list: (folder: PageFile) => Promise<Outcome<DiskEntry[], { kind: string; message: string }>>,
): Folders {
  const listings = shallowReactive(new Map<string, Listing>());
  /** The last time each was asked for: what an earlier one answers late is not how the folder is now */
  const asked = new Map<string, symbol>();

  const read = async (folder: PageFile) => {
    const name = nodeIdOf(folder);
    const turn = Symbol(name);
    asked.set(name, turn);
    const answer = await list(folder);
    if (asked.get(name) !== turn || (!answer.ok && isCutOff(answer.failure) && listings.has(name))) return;
    listings.set(name, answer.ok ? { entries: answer.value } : { problem: answer.failure.message });
  };

  /** Each folder by its name, with what says that it has to be read again */
  const wanted = computed(
    () =>
      new Map(
        open().map((folder) => {
          const { path, fileChanges = 0 } = tree().page(folder.id) ?? {};
          return [nodeIdOf(folder), { folder, state: `${fileChanges} ${path}` }];
        }),
      ),
  );
  watch(
    wanted,
    (now, before) => {
      for (const name of listings.keys()) if (!now.has(name)) listings.delete(name);
      for (const name of asked.keys()) if (!now.has(name)) asked.delete(name);
      for (const [name, { folder, state }] of now) if (before?.get(name)?.state !== state) void read(folder);
    },
    { immediate: true },
  );

  const readAll = () => {
    for (const { folder } of wanted.value.values()) void read(folder);
  };
  window.addEventListener('focus', readAll);
  onScopeDispose(() => window.removeEventListener('focus', readAll));

  return {
    listed: (folder) => listings.get(nodeIdOf(folder)),
    refresh(id) {
      for (const { folder } of wanted.value.values()) if (folder.id === id) void read(folder);
    },
  };
}
