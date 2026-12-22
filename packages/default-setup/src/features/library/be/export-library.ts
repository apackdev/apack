/**
 * Library Export Functions
 *
 * Exports all library items (collections, documents, symlinks).
 * Supports JSON (full-fidelity) and Markdown (flat, human-readable) formats.
 */

import { query } from '#generated/ears.ts';
import { EARS } from '#generated/ears.ts';
import { collectionOfDocument } from '@apackdev/sdk/repositories';
import { isRootCollection } from './repository/helpers.ts';
import { extractMediaRefs, copyMediaByRef } from '@apackdev/sdk/utils';
import { createExportDir } from '@apackdev/sdk/utils';
import type { ExportFormat } from './export-types.ts';
import { exportLibraryMarkdown } from './export-markdown.ts';
import { countExportedItems } from './utils.ts';
import { writeExportJson } from '@apackdev/sdk/utils';
import type { ContentSection } from '#features/library/be/types.ts';
import type { ExportedItem } from '#features/library/be/export-types.ts';

function buildCollectionTree(collectionId: EARS.EntityId): ExportedItem {
  const entity = query.ids(collectionId).pickAll()[0];
  if (!entity) {
    return { type: 'collection', name: 'Unknown', children: [] };
  }

  const symlinkPath = entity.symlinkPath as string | undefined;
  if (symlinkPath) {
    return {
      id: entity.id as string,
      type: 'symlink',
      name: entity.name as string,
      symlinkPath,
    };
  }

  const children: ExportedItem[] = [];

  // Add child collections
  const childCollections = query.ids(collectionId).out(EARS.RelKind.PARENT_OF, EARS.Entity.Collection).pickAll();

  for (const child of childCollections) {
    children.push(buildCollectionTree(child.id as EARS.EntityId));
  }

  // Add documents in this collection
  const documents = query.ids(collectionId).out(EARS.RelKind.CONTAINS, EARS.Entity.Document).pickAll();

  for (const doc of documents) {
    children.push({
      id: doc.id as string,
      type: 'document',
      name: doc.name as string,
      content: (doc.content as ContentSection[]) || [],
      tags: (doc.tags as string[]) || [],
    });
  }

  return {
    id: entity.id as string,
    type: 'collection',
    name: entity.name as string,
    ...(entity.description ? { description: entity.description as string } : {}),
    children,
  };
}

/** Build the full export tree and count items. Shared by both JSON and Markdown exporters. */
export function buildExportTree(): { items: ExportedItem[]; itemCount: number } {
  const items: ExportedItem[] = [];
  let itemCount = 0;

  // Get all root collections
  const allCollections = query(EARS.Entity.Collection).pickAll();
  for (const col of allCollections) {
    if (isRootCollection(col.id as EARS.EntityId)) {
      const item = buildCollectionTree(col.id as EARS.EntityId);
      items.push(item);
      itemCount += countExportedItems(item);
    }
  }

  // Get root-level documents (not in any collection)
  const allDocuments = query(EARS.Entity.Document).pickAll();
  for (const doc of allDocuments) {
    const collectionId = collectionOfDocument(doc.id as EARS.EntityId);
    if (!collectionId) {
      items.push({
        id: doc.id as string,
        type: 'document',
        name: doc.name as string,
        content: (doc.content as ContentSection[]) || [],
        tags: (doc.tags as string[]) || [],
      });
      itemCount++;
    }
  }

  return { items, itemCount };
}

function exportLibraryJson(outputDir: string): { filePath: string; itemCount: number; mediaCopied: number } {
  outputDir = createExportDir(outputDir, 'library');
  const { items, itemCount } = buildExportTree();

  const exportData = {
    version: 1,
    items,
  };

  const filePath = writeExportJson(outputDir, 'exported-library.json', exportData);

  // Copy referenced media files into outputDir/media/{entityId}/
  const mediaCopied = copyMediaByRef(collectMediaRefs(items), outputDir);

  return { filePath, itemCount, mediaCopied };
}

function collectMediaRefs(items: ExportedItem[]) {
  const refs: ReturnType<typeof extractMediaRefs> = [];
  for (const item of items) {
    if (item.type === 'document') {
      for (const section of item.content) {
        if ((section.type === 'markdown' || section.type === 'text') && 'text' in section) {
          refs.push(...extractMediaRefs(section.text));
        }
      }
    } else if (item.type === 'collection') {
      refs.push(...collectMediaRefs(item.children));
    }
  }
  return refs;
}

export function exportLibrary(
  outputDir: string,
  format: ExportFormat = 'markdown',
): { filePath: string; itemCount: number; mediaCopied: number } {
  return format === 'json' ? exportLibraryJson(outputDir) : exportLibraryMarkdown(outputDir);
}
