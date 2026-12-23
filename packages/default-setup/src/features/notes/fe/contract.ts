// The notes surface's contract: the state it publishes and what other surfaces may send it.
//
// A leaf: it imports no machine and no other feature. `#generated/state` takes it from here, and the type of every machine
// is worked out from that.
import type { NavHistory, SurfaceInbox } from '@apackdev/sdk/fe';
import type { NoteSummary } from '../be/types.ts';

export interface NotesContext {
  /** Every note as the tree shows it: the tree view's last result, with this window's edits on top */
  notes: NoteSummary[];
  /**
   * The text of the notes open in the editor (the open note, the selected task), by id: each one's note view's last
   * result, with this window's typing on top
   */
  contents: Record<string, string>;
  /** The note this window last created, which opens with its title selected */
  createdNoteId: string | null;
  currentNoteId: string | null;
  currentNote: NoteSummary | null;
  expandedNodeIds: string[];
  taskExpandedNodeIds: string[];
  pendingSubDocumentInsert: { cursorPos: number } | null;
  lastSubDocumentInsertChildId: string | null;
  selectedNoteIds: string[];
  selectedTaskId: string | null;
  selectedTask: NoteSummary | null;
  showTrash: boolean;
  noteScrollPositions: Record<string, number>;
  panelSearchActive: boolean;
  navHistory: NavHistory<string | null>;
  viewedNoteId: string | null;
}

/** Where an editor link to a note, task or task list lands */
export type NotesInboxEvent = { type: 'NOTE.OPEN'; noteId: string };

export type Contract = {
  state: NotesContext;
  inbox: SurfaceInbox<{ pack: NotesInboxEvent }>;
};
