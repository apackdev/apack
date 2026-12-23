// The write that Undo takes back.
import type { JournalEntry } from '@apackdev/git';
import type { AppGitRepository } from './app-git-repository.ts';
import type { UndoableAfter } from './types.ts';

/**
 * The newest write Undo takes back. The engine lists every write it can (`undoables`), discards among them, and a
 * discard is put back from what it removed (`restoreDiscarded`), not by Undo
 */
export async function lastUndoable(repository: AppGitRepository): Promise<JournalEntry | undefined> {
  return (await repository.undoables()).find(({ entry }) => entry.operation !== 'discard')?.entry;
}

/**
 * What Undo would take back now, for the answer to a write that can be taken back: the last write in the repository's
 * journal, unless another window or process made one since. Absent when it cannot be read, which leaves what the
 * window holds as it was
 */
export async function undoableAfter(repository: AppGitRepository): Promise<UndoableAfter> {
  try {
    const entry = await lastUndoable(repository);
    return { undoable: entry ? { id: entry.id, summary: entry.summary } : null };
  } catch {
    return {};
  }
}
