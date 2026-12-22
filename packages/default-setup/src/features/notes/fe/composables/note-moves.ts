import type { NoteSummary } from '#generated/types.ts';

export type DropPosition = 'before' | 'after' | 'on';

export type Notes = readonly NoteSummary[];

export const findNote = (notes: Notes, id: string | null) => notes.find((note) => note.id === id);

/** The notes in `parentId`, or at the top when it is null, in the order they show */
export const childrenOf = (notes: Notes, parentId: string | null) =>
  notes.filter((note) => (note.parentId ?? null) === parentId).sort((a, b) => a.displayOrder - b.displayOrder);

export function isDescendant(notes: Notes, noteId: string, ancestorId: string): boolean {
  return childrenOf(notes, ancestorId).some((child) => child.id === noteId || isDescendant(notes, noteId, child.id));
}

const holdsTasks = (note: NoteSummary | undefined) => note?.noteType === 'task' || note?.noteType === 'tasklist';

/**
 * Whether a note may go before or after `targetId`, or into it (null is the top of the tree). A task stays among
 * tasks, and nothing is placed by a completed note, which is shown apart.
 */
export function mayMove(notes: Notes, noteId: string, targetId: string | null, position: DropPosition): boolean {
  if (targetId === noteId || (targetId && isDescendant(notes, targetId, noteId))) return false;
  const isTask = findNote(notes, noteId)?.noteType === 'task';
  const target = findNote(notes, targetId);
  if (position === 'on') return !isTask || holdsTasks(target);
  if (target?.completed) return false;
  return !isTask || !targetId || holdsTasks(findNote(notes, target?.parentId ?? null));
}

/** Where a note lands beside another, as an index into the notes there without it */
export function indexBeside(
  notes: Notes,
  noteId: string,
  targetId: string,
  position: 'before' | 'after',
): { parentId: string | null; index: number } {
  const parentId = findNote(notes, targetId)?.parentId ?? null;
  const others = childrenOf(notes, parentId).filter((note) => note.id !== noteId);
  return { parentId, index: others.findIndex((note) => note.id === targetId) + (position === 'after' ? 1 : 0) };
}
