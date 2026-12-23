// The library surface's contract: the state it publishes and what other surfaces may send it.
//
// A leaf: it imports no machine and no other feature. `#generated/state` takes it from here, and the type of every machine
// is worked out from that.
import type { NavHistory, SurfaceInbox } from '@apackdev/sdk/fe';
import type { BreadcrumbItem, DocumentDTO, LibraryItem } from '../be/types.ts';
import type { IdOf } from '@apackdev/sdk/define';

export interface LibraryContext {
  // Core view state
  currentView: 'browser' | 'create' | 'edit';
  editingDocument?: DocumentDTO;
  editingDocumentId?: IdOf;

  // File browser fields
  items: LibraryItem[];
  currentFolderId: IdOf | null;
  currentPath: string[];
  selectedItems: IdOf[];
  selectedDocument: DocumentDTO | null;
  sortBy: 'name' | 'modified' | 'size' | 'kind';
  sortDirection: 'asc' | 'desc';
  breadcrumbs: BreadcrumbItem[];
  editingItem?: LibraryItem;
  itemToEdit?: IdOf | null;
  newItemId?: IdOf | null;

  // Tree view fields
  expandedFolderIds: IdOf[];
  expandedFolderChildren: Record<IdOf, LibraryItem[]>;
  loadingFolderIds: IdOf[];

  // The folders shown whose contents are on disk, which are fetched rather than watched
  diskFolderIds: (IdOf | null)[];

  // Symlink context
  isInSymlinkContext: boolean;
  currentSymlinkRootId: string | null;
  symlinkBasePath: string | null;
  isBroken: boolean;
  lastKnownPath: string | null;

  // Why the last of this window's writes or fetches was not done, until the user dismisses it
  writeError: string | null;

  navHistory: NavHistory<IdOf | null>;
}

/** Where an editor link into the library lands */
export type LibraryInboxEvent = { type: 'EDIT_DOCUMENT'; documentId: IdOf } | { type: 'NAVIGATE_TO_FOLDER'; folderId: IdOf | null };

export type Contract = {
  state: LibraryContext;
  inbox: SurfaceInbox<{ pack: LibraryInboxEvent }>;
};
