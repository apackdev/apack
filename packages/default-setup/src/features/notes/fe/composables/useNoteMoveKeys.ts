import type { Ref } from 'vue';
import { placeIn, useMoveKeys } from '@apackdev/ui/composables/useMoveKeys';
import { childrenOf, findNote, indexBeside, mayMove, type Notes } from './note-moves.ts';

interface NoteMoveKeysOptions {
  notes: Readonly<Ref<Notes>>;
  /** The note whose children are the first level drawn, null where that is the top of the tree */
  rootId: Readonly<Ref<string | null>>;
  /** What the notes are drawn in, which finds the title of one that moved */
  tree: Readonly<Ref<HTMLElement | null>>;
  onReorder: (noteId: string, newParentId: string | null, newIndex: number) => void;
  /** Shows what is in a note, since one moved into it would be out of sight */
  onReveal: (noteId: string) => void;
}

const titleOf = (notes: Notes, id: string | null) => findNote(notes, id)?.title || 'Untitled';

/**
 * Keys that move the note the focus is in, following the rules dragging does: Alt with the up or down arrow among the
 * notes beside it, with the right arrow into the one above it, and with the left arrow out of the one it is in.
 */
export function useNoteMoveKeys({ notes, rootId, tree, onReorder, onReveal }: NoteMoveKeysOptions) {
  const parentOf = (id: string) => findNote(notes.value, id)?.parentId ?? null;
  const siblings = (id: string) => childrenOf(notes.value, parentOf(id));

  /** The notes ahead of one, the nearest first, or those after it */
  function toward(id: string, by: 1 | -1) {
    const all = siblings(id);
    const at = all.findIndex((note) => note.id === id);
    return by === 1 ? all.slice(at + 1) : all.slice(0, at).reverse();
  }

  function place(id: string, targetId: string | undefined, position: 'before' | 'after') {
    if (targetId === undefined || !mayMove(notes.value, id, targetId, position)) return false;
    const { parentId, index } = indexBeside(notes.value, id, targetId, position);
    onReorder(id, parentId, index);
  }

  /** Past the nearest note it may be placed by. A completed one isn't, and may not be drawn between the others */
  const step = (id: string, by: 1 | -1) => {
    const position = by === 1 ? 'after' : 'before';
    return place(id, toward(id, by).find((note) => mayMove(notes.value, id, note.id, position))?.id, position);
  };

  return useMoveKeys<string>({
    moves: {
      ArrowUp: (id) => step(id, -1),
      ArrowDown: (id) => step(id, 1),
      ArrowRight: (id) => {
        const into = toward(id, -1).find((note) => !note.completed && mayMove(notes.value, id, note.id, 'on'));
        if (!into) return false;
        onReveal(into.id);
        onReorder(id, into.id, childrenOf(notes.value, into.id).length);
      },
      ArrowLeft: (id) => (parentOf(id) === rootId.value ? false : place(id, parentOf(id) ?? undefined, 'after')),
    },
    placeOf: (id) => {
      const place = placeIn(
        siblings(id)
          .filter((note) => !note.completed || note.id === id)
          .map((note) => note.id),
        id,
      );
      return parentOf(id) === rootId.value ? place : `${place} in ${titleOf(notes.value, parentOf(id))}`;
    },
    nameOf: (id) => titleOf(notes.value, id),
    controlOf: (id) => tree.value?.querySelector<HTMLElement>(`[data-note-tree-item="${CSS.escape(id)}"] [data-note-title]`),
  });
}
