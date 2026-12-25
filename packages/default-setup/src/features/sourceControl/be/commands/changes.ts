// What is changed in a checkout and what is done with it short of a commit: shown side by side, staged, discarded,
// settled where two sides conflict, and stashed.
import { NOTHING_CHANGED, StashConflictError } from '@apackdev/git';
import type { ChangedFile, DiscardKept, DiscardRestored, StashEntry } from '@apackdev/git';
import { fileText, withoutMark } from '#features/code/be/utils/file-text.ts';
import { broadcast } from '#generated/events.ts';
import { reading, writing, type GitScope } from '../repository-work.ts';
import type { GitDiff, UndoableAfter } from '../types.ts';
import { undoableAfter } from '../undoable.ts';

/** The two sides of a file's change, staged or not */
export async function readDiff(
  { directory, path, staged }: { directory: string; path: string; staged: boolean },
  { refuse }: GitScope,
): Promise<GitDiff> {
  return reading(directory, refuse, async (repository) => {
    const isImage = repository.isImageFile(path);
    // The editor draws the change from the file's two sides, so those are what is read: no patch is made
    const read = async (file: string, side: 'HEAD' | 'index' | 'working') =>
      isImage ? repository.getFileContentAsDataUrl(file, side) : withoutMark(await repository.readFileContent(file, side));

    const rows = await repository.readStatus();
    const row =
      rows.find((file) => file.path === path && file.staged === staged)
      // A file inside a folder listed as one row has no row of its own, and is untracked like the folder
      ?? (!staged && rows.some((file) => file.isDirectory && path.startsWith(file.path))
        ? { path, status: 'untracked' as const, staged }
        : undefined);

    let originalContent: string;
    let modifiedContent: string;
    if (!row) {
      // The file has no change on this side any more: both sides are what it holds now, so the diff is empty, and an
      // edit made in it is an edit to the file as it is
      originalContent = modifiedContent = await read(path, staged ? 'index' : 'working').catch(() => '');
    } else if (row.status === 'unmerged') {
      originalContent = await read(path, 'HEAD');
      modifiedContent = await read(path, 'working');
    } else {
      const isNew = row.status === 'added' || row.status === 'untracked';
      // What is staged was renamed from another path, which is where its last commit has it
      originalContent = isNew ? '' : await (staged ? read(row.originalPath ?? path, 'HEAD') : read(path, 'index'));
      modifiedContent = row.status === 'deleted' ? '' : await read(path, staged ? 'index' : 'working');
    }

    // What is typed into the right side of a change that is not staged is saved over the file. Whether it can be is for the
    // file's bytes to say: read as UTF-8, those that are not have been replaced
    const isOtherEncoding =
      !staged
      && !isImage
      && modifiedContent.includes('\uFFFD')
      && fileText((await repository.readFileBytes(path)) ?? new Uint8Array()).isOtherEncoding;

    // The pieces of the change that can be staged one at a time, cut by git from the file as it is now
    const hunks = isImage ? [] : await repository.readHunks(path, staged);
    // A conflicted file is shown as its three sides, in place of the markers git wrote into one file
    const sides = row?.status === 'unmerged' && !isImage ? await repository.conflictSides(path).catch(() => undefined) : undefined;
    return {
      path,
      staged,
      originalContent,
      modifiedContent,
      isImage,
      ...(isOtherEncoding && { isOtherEncoding }),
      ...(sides && !sides.binary && { conflict: { base: sides.base, ours: sides.ours, theirs: sides.theirs } }),
      hunks,
    };
  });
}

/** Stages files, which for a conflicted one says that it is resolved */
export async function stage({ directory, paths }: { directory: string; paths: string[] }, { refuse }: GitScope): Promise<void> {
  await writing(directory, refuse, (repository) => repository.stageFiles(paths));
}

export async function unstage({ directory, paths }: { directory: string; paths: string[] }, { refuse }: GitScope): Promise<void> {
  await writing(directory, refuse, async (repository) => {
    const rows = await repository.readStatus();
    // A file renamed in the index is staged at both its paths. Its row there says which was the other: one edited since
    // has a second row, unstaged, that does not
    const renamedFrom = paths.flatMap((path) => rows.find((file) => file.path === path && file.staged)?.originalPath ?? []);
    await repository.unstageFiles([...new Set([...paths, ...renamedFrom])]);
  });
}

/**
 * Stages one piece of a file's change, or with `staged` takes one back out of what is staged: `hunk` is its id. Where
 * the file has moved on under the diff the piece was taken from, it is refused, and every window reads that diff again
 */
export async function applyHunk(
  { directory, path, staged, hunk }: { directory: string; path: string; staged: boolean; hunk: string },
  { refuse }: GitScope,
): Promise<void> {
  await writing(directory, refuse, async (repository) => {
    try {
      await repository.applyHunk(path, staged, hunk);
    } catch (error) {
      // Its diff and not the status: nothing was written, and a status answer would take the reason off the screen
      broadcast('code', { type: 'repository.CHANGED', directory, changed: { ...NOTHING_CHANGED, diffs: true, files: [path] } });
      throw error;
    }
  });
}

/** Discards the changes to files, answered with what was kept of them to put back (`restoreDiscarded`) */
export async function discard({ directory, paths }: { directory: string; paths: string[] }, { refuse }: GitScope): Promise<DiscardKept> {
  return writing(directory, refuse, (repository) => repository.revertFiles(paths));
}

/** Which of the files that discarding these would remove are too large to keep a copy of, for a window about to ask */
export async function previewDiscard(
  { directory, paths }: { directory: string; paths: string[] },
  { refuse }: GitScope,
): Promise<string[]> {
  return reading(directory, refuse, (repository) => repository.discardNotKept(paths));
}

/** Puts back what a discard kept, by the id it answered with */
export async function restoreDiscarded(
  { directory, id }: { directory: string; id: string },
  { refuse }: GitScope,
): Promise<DiscardRestored> {
  return writing(directory, refuse, async (repository) => (await repository.undo(id)).discard ?? { restored: [], left: [] });
}

/** Settles a conflicted file as one of its two sides */
export async function resolveConflict(
  { directory, path, strategy }: { directory: string; path: string; strategy: 'ours' | 'theirs' },
  { refuse }: GitScope,
): Promise<void> {
  await writing(directory, refuse, (repository) => repository.resolveConflict(path, strategy));
}

export async function resolveAllConflicts(
  { directory, strategy }: { directory: string; strategy: 'ours' | 'theirs' },
  { refuse }: GitScope,
): Promise<void> {
  await writing(
    directory,
    refuse,
    async (repository) => {
      for (const { path, status } of await repository.readStatus()) {
        if (status === 'unmerged') await repository.resolveConflict(path, strategy);
      }
    },
    // Those settled before one that could not be stay settled
    () => true,
  );
}

/** Stashes what is changed: only what is staged, or only `paths`, when asked */
export async function stash(
  { directory, message, stagedOnly, paths }: { directory: string; message?: string; stagedOnly?: boolean; paths?: string[] },
  { refuse }: GitScope,
): Promise<void> {
  await writing(directory, refuse, (repository) => repository.stashPush(message, stagedOnly, paths));
}

export async function readStashes({ directory }: { directory: string }, { refuse }: GitScope): Promise<StashEntry[]> {
  return reading(directory, refuse, (repository) => repository.stashList());
}

/** The files a stash holds, read without applying it */
export async function readStashChanges(
  { directory, index }: { directory: string; index: number },
  { refuse }: GitScope,
): Promise<ChangedFile[]> {
  return reading(directory, refuse, (repository) => repository.readStashChanges(index));
}

/** A stash that conflicts is refused as the conflict, which is then in the checkout for the status to show */
const leftConflicts = (error: unknown): boolean => error instanceof StashConflictError;

/** Applies a stash and keeps it */
export async function applyStash({ directory, index }: { directory: string; index: number }, { refuse }: GitScope): Promise<void> {
  await writing(directory, refuse, (repository) => repository.stashApply(index), leftConflicts);
}

/** Applies a stash and drops it, unless it conflicts, which keeps it */
export async function popStash({ directory, index }: { directory: string; index: number }, { refuse }: GitScope): Promise<void> {
  await writing(directory, refuse, (repository) => repository.stashPop(index), leftConflicts);
}

export async function dropStash({ directory, index }: { directory: string; index: number }, { refuse }: GitScope): Promise<UndoableAfter> {
  return writing(directory, refuse, async (repository) => {
    await repository.stashDrop(index);
    return undoableAfter(repository);
  });
}

export async function clearStashes({ directory }: { directory: string }, { refuse }: GitScope): Promise<UndoableAfter> {
  return writing(directory, refuse, async (repository) => {
    await repository.stashClear();
    return undoableAfter(repository);
  });
}
