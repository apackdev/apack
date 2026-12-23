import { state } from '#generated/state.ts';
import type { ContractAsks, IncomingOnlyEventsOf, NormalizeAsks } from '@apackdev/sdk/events';
import { query } from '#generated/ears.ts';
import { wouldCreateCycle } from '@apackdev/sdk/ears';
import type { IdOf, SystemOf } from '@apackdev/sdk/define';
import type { Contract } from './contract.ts';
import { noteQueries, noteCommands } from './repository/index.ts';
import { exportNotes } from './export-notes.ts';
import { importNotes } from './import-notes.ts';
import { createLogger } from '@apackdev/sdk/logger';
import type { Note } from '../entities.ts';

const logger = createLogger('notes');

/** Whether putting `noteId` under `newParentId` would put a note inside itself */
const wouldNestInItself = (noteId: IdOf, newParentId: IdOf) => wouldCreateCycle(newParentId, noteId, ['contains']);

/**
 * A window's writes to its notes and its imports and exports, each answered to whoever asked: with the note it made,
 * what it imported or exported, or that it landed, or why it was refused. The surface applies its own edits at once
 * and buffers `follows` view updates while any of its writes is unanswered, which the table holds whichever way a
 * handler ends. The write runs whether or not anybody asked: an applier's or a migration's has none, and its refusal
 * is reported.
 */
export const notesSystem: SystemOf<Contract> = state<{}, IncomingOnlyEventsOf<Contract>, NormalizeAsks<ContractAsks<Contract>>>()({
  run: () => {
    const expired = noteQueries.expiredSoftDeleted(7);
    if (expired.length === 0) return;
    for (const note of expired) {
      try {
        noteCommands.delete(note.id as IdOf);
      } catch {
        // Already deleted or missing — skip
      }
    }
    logger.info(`Cleaned up ${expired.length} expired soft-deleted notes`);
  },
  on: {
    VIEW_NOTE: (ev, { now }) => {
      if (!noteQueries.byId(ev.id as IdOf)) return;
      noteCommands.update(ev.id as IdOf, { lastSeen: now }, true);
    },
  },
  answers: {
    CREATE_NOTE: (args) => {
      const note = noteCommands.create({
        title: args.title,
        content: args.content,
        icon: args.icon,
        parentId: args.parentId,
        noteType: args.noteType,
        completed: args.completed,
        displayOrder: args.displayOrder,
      });

      // If this note has a parent, append sub-document link to parent content
      if (args.parentId && !args.skipContentSync) {
        const parentNote = noteQueries.byId(args.parentId as IdOf);
        if (parentNote) {
          const linkMarkdown = `\n\n[${args.title}](document://${note.id})`;
          const newContent = (parentNote.content || '') + linkMarkdown;
          noteCommands.update(args.parentId as IdOf, { content: newContent });
        }
      }

      const summary = noteQueries.summary(note.id as IdOf);
      // Only the window that asked opens it; every window's tree has it through the tree view
      return summary ? { note: summary } : {};
    },
    UPDATE_NOTE: (args, { refuse }) => {
      const noteId = args.id as IdOf;
      const noteBeforeUpdate = noteQueries.byId(noteId) as Note | undefined;
      if (!noteBeforeUpdate) throw refuse('not-found', `No note ${noteId}`);
      const updates: Record<string, unknown> = {};

      if (args.title !== undefined) updates.title = args.title;
      if (args.content !== undefined) updates.content = args.content;
      if (args.icon !== undefined) updates.icon = args.icon;
      if (args.hideCompletedChildren !== undefined) updates.hideCompletedChildren = args.hideCompletedChildren;
      if (args.favorite !== undefined) updates.favorite = args.favorite;
      if (args.completed !== undefined) {
        updates.completed = args.completed;
        // When completing: save current displayOrder
        if (args.completed && !noteBeforeUpdate.completed) {
          updates.savedDisplayOrder = noteBeforeUpdate.displayOrder;
        }
      }

      noteCommands.update(noteId, updates);

      // When uncompleting: restore saved position
      // A cleared position is removed, so the note holds none
      if (args.completed === false && noteBeforeUpdate.savedDisplayOrder != null) {
        const parentIds = query.ids(noteId).in('contains', 'Note').ids();
        const parentId = parentIds.length > 0 ? parentIds[0] : null;
        noteCommands.reorder(noteId, parentId, noteBeforeUpdate.savedDisplayOrder);
        noteCommands.update(noteId, { savedDisplayOrder: null }, true);
      }

      const updatedNote = noteQueries.byIdDTO(noteId);
      if (updatedNote) {
        // Sync sub-document link title in parent note when child is renamed
        if (args.title !== undefined && updatedNote.parentId) {
          const parentNote = noteQueries.byId(updatedNote.parentId as IdOf);
          if (parentNote?.content) {
            const linkPattern = new RegExp(
              `\\[([^\\]]*)\\]\\(document:\\/\\/${(noteId as string).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`,
              'g',
            );
            const newContent = parentNote.content.replace(linkPattern, `[${args.title}](document://${noteId})`);
            if (newContent !== parentNote.content) {
              noteCommands.update(updatedNote.parentId as IdOf, { content: newContent });
            }
          }
        }
      }
    },
    DELETE_NOTE: (args) => {
      // Get parent before deletion for update
      const noteDTO = noteQueries.byIdDTO(args.id as IdOf);
      const parentId = noteDTO?.parentId;

      // Collect all descendant IDs before soft-deletion
      const collectDescendants = (id: IdOf): string[] => {
        const children = noteQueries.children(id);
        const descendantIds: string[] = [];
        for (const child of children) {
          descendantIds.push(child.id);
          descendantIds.push(...collectDescendants(child.id as IdOf));
        }
        return descendantIds;
      };
      const descendantIds = collectDescendants(args.id as IdOf);

      // Remove link markdown from referencing notes before deletion
      const allDeletedIds = [args.id, ...descendantIds];
      const deletedSet = new Set(allDeletedIds);
      const affectedRefIds = new Set<string>();

      for (const deletedId of allDeletedIds) {
        const refIds = noteQueries.referencedBy(deletedId as IdOf);
        for (const refId of refIds) {
          if (!deletedSet.has(refId)) {
            affectedRefIds.add(refId);
          }
        }
      }

      for (const refId of affectedRefIds) {
        const note = noteQueries.byId(refId as IdOf);
        if (!note?.content) continue;

        let newContent = note.content;
        for (const deletedId of allDeletedIds) {
          const escaped = deletedId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
          const linkPattern = new RegExp(`\\[([^\\]]*)\\]\\(note:\\/\\/${escaped}\\)`, 'g');
          newContent = newContent.replace(linkPattern, '$1');
        }
        if (newContent === note.content) continue;

        noteCommands.update(refId as IdOf, { content: newContent });
      }

      // Strip document:// links from parent note content (no REFERENCES relation for these)
      if (parentId) {
        const parentNote = noteQueries.byId(parentId as IdOf);
        if (parentNote?.content) {
          let newContent = parentNote.content;
          for (const deletedId of allDeletedIds) {
            const escaped = deletedId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const documentPattern = new RegExp(`\\\\?\\[([^\\]\\\\]*)\\\\?\\]\\(document:\\/\\/${escaped}(?:\\?[^)]*)?\\)\\n?\\n?`, 'g');
            newContent = newContent.replace(documentPattern, '');
          }
          if (newContent !== parentNote.content) {
            noteCommands.update(parentId as IdOf, { content: newContent });
          }
        }
      }

      // Soft-delete instead of hard-delete (moves to trash)
      noteCommands.softDelete(args.id as IdOf);
    },
    SOFT_DELETE_NOTE: (args) => {
      noteCommands.softDelete(args.id as IdOf);
    },
    RESTORE_NOTE: (args) => {
      noteCommands.restore(args.id as IdOf);
    },
    MOVE_NOTE: (args) => {
      const newParentId = args.newParentId as IdOf | null;

      for (const noteId of args.ids) {
        const id = noteId as IdOf;

        // Skip a drop onto itself or into its own subtree
        if (newParentId && wouldNestInItself(id, newParentId)) continue;

        // Find current parent to skip same-parent no-op
        const currentParentIds = query.ids(id).in('contains', 'Note').ids();
        const currentParentId = currentParentIds.length > 0 ? currentParentIds[0] : null;
        if (currentParentId === newParentId) continue;

        noteCommands.move(id, newParentId);
      }
    },
    REORDER_NOTE: (args) => {
      const noteId = args.id as IdOf;
      const newParentId = args.newParentId as IdOf | null;

      // Skip a drop onto itself or into its own subtree
      if (newParentId && wouldNestInItself(noteId, newParentId)) return;
      noteCommands.reorder(noteId, newParentId, args.newIndex);
    },
    PERMANENTLY_DELETE_NOTE: (args) => {
      noteCommands.delete(args.id as IdOf);
    },
    EMPTY_TRASH: () => {
      for (const note of noteQueries.trashedDTOs()) {
        try {
          noteCommands.delete(note.id as IdOf);
        } catch {
          // Gone already: deleted with its parent, or by another window
        }
      }
    },
    EXPORT_NOTES: ({ directory, format }) => exportNotes(directory, format),
    IMPORT_NOTES: ({ directory }, { refuse }) => {
      const result = importNotes(directory);
      if (result.created === 0 && result.errors.length > 0) throw refuse('invalid', result.errors.join('\n'));
      return { count: result.created, ...(result.errors.length > 0 ? { errors: result.errors } : {}) };
    },
  },
});

export default notesSystem;
