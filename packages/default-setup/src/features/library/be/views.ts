// The library's views: what it stores, each run again after every commit that changes it and sent to the window that
// asked. A symlinked folder's contents and its files are on disk, which no view can watch — a view reads the engine
// and nothing else — so those views say so (`onDisk`) and the window fetches them (`GET_FOLDER_CONTENTS`,
// `GET_DOCUMENT`), fetching again when the system says a folder on disk changed (`FOLDER_CHANGED`).
import { libraryQueries } from './repository/index.ts';
import type { IdOf } from '@apackdev/sdk/define';
import type { DocumentView, FolderView } from './types.ts';

export const libraryViews = {
  /** Every document and folder by name: what the reference picker offers and the panel counts */
  index: () => libraryQueries.getIndex(),
  /** A folder's contents as the library stores them, or that they are on disk */
  folder: ({ folderId }: { folderId: string | null }): FolderView =>
    libraryQueries.isDiskFolder(folderId)
      ? { onDisk: true }
      : { onDisk: false, contents: libraryQueries.engineFolderContents(folderId as IdOf | null) },
  /** A document as the library stores it, `null` once it's gone, or that it is a file on disk */
  document: ({ id }: { id: string }): DocumentView =>
    libraryQueries.isDiskDocument(id) ? { onDisk: true } : { onDisk: false, document: libraryQueries.findDocument(id as IdOf) },
};
