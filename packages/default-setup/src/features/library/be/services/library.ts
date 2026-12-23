import * as path from 'path';
import { repository } from '#generated/repository.ts';
import type { DocumentDTO, CollectionDTO, LibraryItem } from '#features/library/be/types.ts';
import { EARS, transact } from '#generated/ears.ts';
import * as symlink from '#features/library/be/repository/symlink.ts';
import type { ContentSection, DocumentShortCode } from '#features/library/be/types.ts';

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

const CODE_EXTENSIONS = new Set([
  'ts',
  'tsx',
  'js',
  'jsx',
  'py',
  'json',
  'html',
  'css',
  'yaml',
  'yml',
  'go',
  'rs',
  'java',
  'c',
  'cpp',
  'rb',
  'sh',
  'sql',
  'xml',
  'vue',
  'php',
  'swift',
  'kt',
  'scss',
  'less',
  'jsonc',
]);

function getContentInfoForFile(name: string): { type: 'markdown' } | { type: 'code'; language: string } | { type: 'text' } {
  const ext = name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'md') return { type: 'markdown' };
  if (CODE_EXTENSIONS.has(ext)) return { type: 'code', language: ext };
  return { type: 'text' };
}

function normalizeContent(content: string | ContentSection[]): ContentSection[] {
  if (typeof content === 'string') {
    return [{ type: 'markdown' as const, text: content }];
  }
  return content;
}

/** A document's sections as the text a file holds: the ones that are text */
const textOf = (content: readonly ContentSection[]): string =>
  content
    .flatMap((section) => (section.type === 'markdown' || section.type === 'text' || section.type === 'code' ? [section.text] : []))
    .join('\n');

function makeSymlinkDocumentDTO(id: string, name: string, content: ContentSection[]): DocumentDTO {
  return {
    id,
    name,
    content,
    tags: [],
    displayOrder: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  } as DocumentDTO;
}

function makeSymlinkCollectionDTO(id: string, name: string): CollectionDTO {
  return {
    id,
    name,
    path: [],
    documentCount: 0,
    childCollections: [],
    displayOrder: 0,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  } as CollectionDTO;
}

// ---------------------------------------------------------------------------
// LibraryService
// ---------------------------------------------------------------------------

export class LibraryService {
  // Lookups

  async find(id: EARS.EntityId): Promise<DocumentDTO | undefined> {
    if (symlink.isSymlinkId(id)) {
      const resolved = symlink.resolveSymlinkPath(id);
      if (!resolved) return undefined;
      const text = await symlink.readFile(resolved.absolutePath);
      const name = path.basename(resolved.absolutePath);
      const info = getContentInfoForFile(name);
      const section: ContentSection = info.type === 'code' ? { type: 'code', text, language: info.language } : { type: info.type, text };
      return makeSymlinkDocumentDTO(id, name, [section]);
    }
    const document = repository.libraryQueries.findDocument(id);
    return document || undefined;
  }

  async findByCode(shortCode: string): Promise<DocumentDTO | undefined> {
    const document = repository.libraryQueries.findDocumentByShortCode(shortCode as DocumentShortCode);
    return document || undefined;
  }

  async findByName(name: string): Promise<DocumentDTO | undefined> {
    const allDocuments = repository.libraryQueries.getDocuments();
    return allDocuments.find((doc: DocumentDTO) => doc.name === name);
  }

  async findByPath(collectionPath: string[], name: string): Promise<DocumentDTO | undefined> {
    const allDocuments = repository.libraryQueries.getDocuments();
    return allDocuments.find((doc: DocumentDTO) => {
      if (doc.name !== name) return false;
      const docPath = doc.collectionPath ?? [];
      if (docPath.length !== collectionPath.length) return false;
      return collectionPath.every((seg, i) => docPath[i] === seg);
    });
  }

  async getText(id: EARS.EntityId): Promise<string | undefined> {
    const doc = await this.find(id);
    return doc && textOf(doc.content);
  }

  async list(folderId?: EARS.EntityId): Promise<LibraryItem[]> {
    const folderContents = await repository.libraryQueries.getFolderContents(folderId ?? null);
    return folderContents.items;
  }

  // Mutations

  async create(params: {
    name: string;
    content: string | ContentSection[];
    tags?: string[];
    parentId?: string;
    /** What the document is: `commands` makes it a slash-command list */
    documentType?: string;
  }): Promise<DocumentDTO> {
    const { name, parentId } = params;
    const content = normalizeContent(params.content);
    const tags = params.tags ?? [];

    const resolved = parentId ? symlink.resolveSymlinkPath(parentId) : null;
    if (resolved) {
      await symlink.createFile(resolved.absolutePath, name, textOf(content));
      const newId = symlink.buildSymlinkId(
        resolved.collectionId,
        path.relative(
          symlink.getSymlinkCollectionPath(resolved.collectionId) || resolved.absolutePath,
          path.join(resolved.absolutePath, name),
        ),
      );
      return makeSymlinkDocumentDTO(newId, name, content);
    }

    return transact(() =>
      createDbDocument({
        name,
        content,
        tags,
        parentId,
        documentType: params.documentType,
      }),
    );
  }

  async update(params: { id: string; name?: string; content?: string | ContentSection[]; tags?: string[] }): Promise<DocumentDTO> {
    const { id } = params;

    if (symlink.isSymlinkId(id)) {
      const resolved = symlink.resolveSymlinkPath(id);
      if (!resolved) throw new Error(`Document not found: ${id}`);
      const name = params.name ?? path.basename(resolved.absolutePath);
      // The file is written only with the text an update brings: one without any leaves what it holds
      if (params.content === undefined) return { ...(await this.find(id as EARS.EntityId))!, name };
      const content = normalizeContent(params.content);
      await symlink.writeFile(resolved.absolutePath, textOf(content));
      return makeSymlinkDocumentDTO(id, name, content);
    }

    return transact(() => updateDbDocument(params));
  }

  async createFolder(params: { name: string; parentId?: string }): Promise<CollectionDTO> {
    const { name, parentId } = params;

    const resolved = parentId ? symlink.resolveSymlinkPath(parentId) : null;
    if (resolved) {
      await symlink.createDirectory(resolved.absolutePath, name);
      const newId = symlink.buildSymlinkId(
        resolved.collectionId,
        path.relative(
          symlink.getSymlinkCollectionPath(resolved.collectionId) || resolved.absolutePath,
          path.join(resolved.absolutePath, name),
        ),
      );
      return makeSymlinkCollectionDTO(newId, name);
    }

    return transact(() => repository.libraryCommands.createCollection(name, undefined, parentId ? (parentId as EARS.EntityId) : undefined));
  }

  async remove(ids: string[]): Promise<void> {
    const symlinkIds = ids.filter((id) => symlink.isSymlinkId(id));
    const regularIds = ids.filter((id) => !symlink.isSymlinkId(id));

    await removeSymlinkItems(symlinkIds);

    if (regularIds.length > 0) {
      transact(() => repository.libraryCommands.deleteItems(regularIds.map((id) => id as EARS.EntityId)));
    }
  }

  async move(ids: string[], targetFolderId: string | null): Promise<void> {
    const symlinkIds = ids.filter((id) => symlink.isSymlinkId(id));
    const regularIds = ids.filter((id) => !symlink.isSymlinkId(id));
    if (movesStoredOntoDisk(ids, targetFolderId)) throw new Error(STORED_NOT_ON_DISK);

    await moveSymlinkItems(symlinkIds, targetFolderId);

    if (regularIds.length > 0) {
      transact(() =>
        repository.libraryCommands.moveItems(
          regularIds.map((id) => id as EARS.EntityId),
          targetFolderId ? (targetFolderId as EARS.EntityId) : null,
        ),
      );
    }
  }

  async rename(id: string, newName: string): Promise<void> {
    if (symlink.isSymlinkId(id)) {
      const resolved = symlink.resolveSymlinkPath(id);
      if (resolved) {
        await symlink.renameItem(resolved.absolutePath, newName);
      }
      return;
    }

    transact(() => {
      // For DB items, determine type from existence checks
      const doc = repository.libraryQueries.findDocument(id as EARS.EntityId);
      if (doc) {
        repository.libraryCommands.updateDocument(id as EARS.EntityId, newName, doc.content, doc.tags, doc.collectionId);
        return;
      }

      // Must be a collection
      const collections = repository.libraryQueries.getCollections();
      const collection = collections.find((c: CollectionDTO) => c.id === id);
      if (collection) {
        repository.libraryCommands.updateCollection(id as EARS.EntityId, newName, collection.description);
      }
    });
  }
}

/** Synchronous DB-only document creation (kept outside `LibraryService`'s async facade so steps roll back on throw). */
export function createDbDocument(params: {
  name: string;
  content: string | ContentSection[];
  tags?: string[];
  parentId?: string;
  documentType?: string;
}): DocumentDTO {
  return repository.libraryCommands.createDocument(
    params.name,
    normalizeContent(params.content),
    params.tags ?? [],
    params.parentId ? (params.parentId as EARS.EntityId) : undefined,
    undefined,
    undefined,
    params.documentType,
  );
}

/** Synchronous DB-only document update (kept outside `LibraryService`'s async facade so steps roll back on throw). */
export function updateDbDocument(params: { id: string; name?: string; content?: string | ContentSection[]; tags?: string[] }): DocumentDTO {
  const existing = repository.libraryQueries.findDocument(params.id as EARS.EntityId);
  if (!existing) throw new Error(`Document not found: ${params.id}`);

  const name = params.name ?? existing.name;
  const content = params.content !== undefined ? normalizeContent(params.content) : existing.content;
  const tags = params.tags ?? existing.tags;

  return repository.libraryCommands.updateDocument(params.id as EARS.EntityId, name, content, tags, existing.collectionId);
}

/** Disk-only removal for symlink library ids (kept outside `LibraryService`'s public facade). */
export async function removeSymlinkItems(symlinkIds: string[]): Promise<void> {
  if (symlinkIds.length === 0) return;
  const paths: string[] = [];
  for (const id of symlinkIds) {
    const resolved = symlink.resolveSymlinkPath(id);
    if (resolved) paths.push(resolved.absolutePath);
  }
  if (paths.length > 0) {
    await symlink.deleteItems(paths);
  }
}

/** Why a move `movesStoredOntoDisk` finds is refused */
export const STORED_NOT_ON_DISK = 'A linked folder shows the files on disk, so nothing stored in the library can be moved into it';

/** Whether this would put something the library stores into a folder on disk, which would then show it nowhere */
export const movesStoredOntoDisk = (ids: readonly string[], targetFolderId: string | null): boolean =>
  repository.libraryQueries.isDiskFolder(targetFolderId) && ids.some((id) => !symlink.isSymlinkId(id));

/** Disk-only move for symlink library ids (kept outside `LibraryService`'s public facade). */
export async function moveSymlinkItems(symlinkIds: string[], targetFolderId: string | null): Promise<void> {
  if (symlinkIds.length === 0 || !targetFolderId) return;
  const target = symlink.resolveSymlinkPath(targetFolderId);
  if (!target) return;
  const sources = symlinkIds.flatMap((id) => symlink.resolveSymlinkPath(id)?.absolutePath ?? []);
  await symlink.moveItems(sources, target.absolutePath);
}

export const libraryService = new LibraryService();
