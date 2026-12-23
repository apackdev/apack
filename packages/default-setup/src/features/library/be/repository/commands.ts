import { create, write, query, transact } from '#generated/ears.ts';
import * as path from 'path';
import type { IdOf } from '@apackdev/sdk/define';
import type { DocumentDTO, CollectionDTO, LibraryItem } from '../types.ts';
import { libraryQueries } from './queries.ts';
import {
  collectionPath,
  collectionRepository,
  displayOrderOf,
  documentRepository,
  nextDisplayOrder,
  parentCollectionOf,
} from '@apackdev/sdk/repositories';
import { formatFileSize, getContentLength } from './helpers.ts';
import { wouldCreateCycle } from '@apackdev/sdk/ears';
import type { ContentSection } from '#features/library/be/types.ts';

export const libraryCommands = {
  createDocument(
    name: string,
    content: ContentSection[],
    tags: string[],
    collectionId?: IdOf,
    id?: string,
    contentHash?: string,
    /** What the document is: `commands` makes it a slash-command list, as frontmatter does for content */
    documentType?: string,
  ): DocumentDTO {
    const row = documentRepository.create({
      name,
      content,
      tags,
      parentId: collectionId,
      id,
      contentHash,
      documentType,
    });
    return libraryQueries.findDocument(row.id as IdOf)!;
  },

  updateDocument(
    id: IdOf,
    name: string,
    content: ContentSection[],
    tags: string[],
    collectionId?: IdOf,
    contentHash?: string,
    /** What the document is: `commands` makes it a slash-command list */
    documentType?: string,
  ): DocumentDTO {
    // `parentId` only when the caller named one: omitted leaves the document in its folder
    documentRepository.update(id, {
      name,
      content,
      tags,
      contentHash,
      documentType,
      ...(collectionId !== undefined && { parentId: collectionId }),
    });
    return libraryQueries.findDocument(id)!;
  },

  deleteDocument(id: IdOf): void {
    documentRepository.remove(id);
  },

  createCollection(name: string, description?: string, parentId?: IdOf, id?: string, contentHash?: string): CollectionDTO {
    const now = Date.now();
    const displayOrder = nextDisplayOrder(parentId || null);
    const collectionId = create('Collection', {
      ...(id && { id: id as IdOf }),
      createdAt: now,
      name,
      displayOrder,
      ...(contentHash && { contentHash }),
      ...(description && { description }),
    }).id();
    if (parentId) {
      write(parentId).link('parent_of', collectionId);
    }

    const path = collectionPath(collectionId);

    return {
      id: collectionId,
      name,
      description,
      parentId,
      path,
      documentCount: 0,
      childCollections: [],
      displayOrder,
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
    };
  },

  updateCollection(id: IdOf, name: string, description?: string, contentHash?: string): CollectionDTO {
    const collectionId = id;

    const attrs: Record<string, unknown> = {
      name,
      ...(contentHash && { contentHash }),
    };

    if (description !== undefined) {
      attrs.description = description;
    }

    write(collectionId).setMany(attrs);
    const collections = query.ids(collectionId).pickAll();
    const collection = collections[0];
    const documentCount = query.ids(collectionId).out('contains', 'Document').pickAll().length;

    const childCollections = query.ids(collectionId).out('parent_of', 'Collection').pick(['name', 'description', 'createdAt', 'updatedAt']);

    const path = collectionPath(collectionId);

    const buildChildren = (children: typeof childCollections): CollectionDTO[] =>
      children.map((child) => ({
        id: child.id,
        name: child.name as string,
        description: child.description as string | undefined,
        path: collectionPath(child.id as IdOf),
        documentCount: query
          .ids(child.id as IdOf)
          .out('contains', 'Document')
          .count(),
        childCollections: buildChildren(
          query
            .ids(child.id as IdOf)
            .out('parent_of', 'Collection')
            .pick(['name', 'description', 'createdAt', 'updatedAt']),
        ),
        displayOrder: displayOrderOf(child),
        createdAt: new Date(child.createdAt as number).toISOString(),
        updatedAt: new Date((child.updatedAt as number) || (child.createdAt as number)).toISOString(),
      }));

    return {
      id: collectionId,
      name: collection!.name as string,
      description: collection!.description as string | undefined,
      path,
      documentCount,
      childCollections: buildChildren(childCollections),
      displayOrder: displayOrderOf(collection!),
      createdAt: new Date(collection!.createdAt as number).toISOString(),
      updatedAt: new Date((collection!.updatedAt as number) || (collection!.createdAt as number)).toISOString(),
    };
  },

  deleteCollection(id: IdOf): void {
    collectionRepository.remove(id);
  },

  /** A document with no folder given moves to the root, which is `null` to the repository */
  moveDocument(documentId: IdOf, newCollectionId?: IdOf): DocumentDTO {
    documentRepository.update(documentId, { parentId: newCollectionId ?? null });
    return libraryQueries.findDocument(documentId)!;
  },

  renameItem(id: IdOf, name: string, type: 'document' | 'folder'): LibraryItem {
    const entityId = id;
    const now = Date.now();

    if (type === 'document') documentRepository.update(entityId, { name });
    else collectionRepository.update(entityId, { name });

    if (type === 'document') {
      const doc = libraryQueries.findDocument(entityId);
      if (!doc) {
        throw new Error(`Document ${entityId} not found`);
      }
      // Ensure content is an array
      const content = doc.content || [];
      return {
        type: 'document',
        id: entityId,
        name,
        shortCode: doc.shortCode,
        parentId: doc.collectionId || null,
        content: content,
        tags: doc.tags,
        size: formatFileSize(getContentLength(content)),
        kind: 'Document',
        displayOrder: displayOrderOf(doc),
        createdAt: doc.createdAt,
        updatedAt: new Date(now).toISOString(),
      };
    } else {
      const collections = query.ids(entityId).pickAll();
      const collection = collections[0]!;
      const childCount = 0; // Simplified for now

      // Find parent folder
      const parentId = parentCollectionOf(entityId);

      return {
        type: 'folder',
        id: entityId,
        name,
        parentId,
        childCount,
        size: `${childCount} items`,
        kind: 'Folder',
        displayOrder: displayOrderOf(collection),
        createdAt: new Date(collection.createdAt as number).toISOString(),
        updatedAt: new Date(now).toISOString(),
      };
    }
  },

  deleteItems(ids: IdOf[]): void {
    transact(() => {
      for (const id of ids) {
        // Check entity type from ID prefix
        if (id.startsWith('Document-')) {
          libraryCommands.deleteDocument(id as IdOf);
        } else if (id.startsWith('Collection-')) {
          libraryCommands.deleteCollection(id);
        }
      }
    });
  },

  moveItems(ids: IdOf[], targetFolderId: IdOf | null): void {
    transact(() => {
      for (const id of ids) {
        if (id.startsWith('Document-')) {
          libraryCommands.moveDocument(id, targetFolderId || undefined);
        } else if (id.startsWith('Collection-')) {
          // Move collection to new parent, unless that would put the folder inside itself
          const collectionId = id;
          if (targetFolderId && wouldCreateCycle(targetFolderId, collectionId, ['parent_of'])) continue;

          const currentParent = parentCollectionOf(collectionId);

          // Remove from current parent if exists
          if (currentParent) {
            write(currentParent).unlink('parent_of', collectionId);
          }

          // Add to new parent if specified
          if (targetFolderId) {
            write(targetFolderId).link('parent_of', collectionId);
          }

          // Update display order
          const displayOrder = nextDisplayOrder(targetFolderId);
          write(collectionId).set('displayOrder', displayOrder);
        }
      }
    });
  },

  createSymlinkCollection(name: string, symlinkPath: string, parentId?: IdOf, id?: string): CollectionDTO {
    const now = Date.now();
    const displayOrder = nextDisplayOrder(parentId || null);
    const collectionId = create('Collection', {
      ...(id && { id: id as IdOf }),
      createdAt: now,
      name,
      symlinkPath,
      displayOrder,
    }).id();

    if (parentId) {
      write(parentId).link('parent_of', collectionId);
    }

    const path = collectionPath(collectionId);

    return {
      id: collectionId,
      name,
      parentId,
      path,
      documentCount: 0,
      childCollections: [],
      displayOrder,
      createdAt: new Date(now).toISOString(),
      updatedAt: new Date(now).toISOString(),
      symlinkPath,
    };
  },

  updateSymlinkPath(collectionId: IdOf, newPath: string): CollectionDTO {
    const now = Date.now();
    const newName = path.basename(newPath) || 'Symlink';
    write(collectionId).setMany({ symlinkPath: newPath, name: newName });

    const col = query.ids(collectionId).pickAll()[0];
    const colPath = collectionPath(collectionId);
    const parentId = parentCollectionOf(collectionId) || undefined;

    return {
      id: collectionId,
      name: newName,
      parentId,
      path: colPath,
      documentCount: 0,
      childCollections: [],
      displayOrder: (col.displayOrder as number) || 0,
      createdAt: new Date(col.createdAt as number).toISOString(),
      updatedAt: new Date(now).toISOString(),
      symlinkPath: newPath,
    };
  },

  updateDocumentTags(documentId: IdOf, tags: string[]): void {
    documentRepository.update(documentId, { tags });
  },
} as const;
