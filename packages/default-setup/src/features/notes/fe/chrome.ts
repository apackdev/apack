import type { Value } from '@apackdev/state';
import type { SurfaceChrome } from '@apackdev/sdk/fe';
import { Trash2 } from 'lucide-vue-next';
import { type NotesShape, getAncestorChain } from './state.ts';

const notesChrome: SurfaceChrome<Value<NotesShape>> = {
  default: { label: 'Notes', target: 'welcome' },
  states: {
    welcome: {
      breadcrumb: { label: 'Notes', target: 'welcome' },
    },
    editor: {
      breadcrumb: ({ data }) => {
        if (!data.currentNoteId || !data.currentNote) return [];
        const ancestors = getAncestorChain(data.notes, data.currentNoteId);
        const crumbs = [
          ...ancestors.map((a) => ({ label: (a.icon ? a.icon + ' ' : '') + a.title, target: 'editor', info: a.id })),
          {
            label: (data.currentNote.icon ? data.currentNote.icon + ' ' : '') + data.currentNote.title,
            target: 'editor',
            info: data.currentNoteId,
          },
        ];
        if (data.selectedTask) {
          // Build full path from tasklist to selected task (including intermediate parent tasks)
          const taskAncestors = getAncestorChain(data.notes, data.selectedTask.id);
          const taskListIndex = taskAncestors.findIndex((a) => a.id === data.currentNoteId);
          const intermediates = taskAncestors.slice(taskListIndex + 1);
          for (const t of intermediates) {
            crumbs.push({ label: (t.icon ? t.icon + ' ' : '') + t.title, target: 'editor', info: t.id });
          }
          crumbs.push({
            label: (data.selectedTask.icon ? data.selectedTask.icon + ' ' : '') + data.selectedTask.title,
            target: 'editor',
            info: data.selectedTask.id,
          });
        }
        return crumbs;
      },
      menu: ({ data }) => {
        const deleteId = data.selectedTaskId ?? data.currentNoteId;
        if (!deleteId) return [];
        const deleteTitle = (data.selectedTask ?? data.currentNote)?.title || 'this note';
        return [
          {
            label: 'Delete Note',
            icon: Trash2,
            iconColor: 'text-red-400',
            event: { type: 'NOTE.DELETE' as const, noteId: deleteId },
            confirm: `Are you sure you want to delete "${deleteTitle}"?`,
          },
        ];
      },
    },
  },
};

export default notesChrome;
