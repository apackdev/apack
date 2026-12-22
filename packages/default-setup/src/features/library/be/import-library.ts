/**
 * Library Import Function
 *
 * Imports library items from an export directory. Auto-detects format:
 * - If exported-library.json exists → JSON import (full-fidelity)
 * - Otherwise scans for .md files → Markdown import (flat structure)
 *
 * Media files are copied to new entity directories and URLs rewritten.
 * Entity IDs are persisted from export data to preserve internal document and folder reference pills.
 */

import * as fs from 'node:fs'
import * as path from 'node:path'
import { repository } from '#generated/repository.ts';
import type { EARS } from '#generated/ears.ts'
import { untypedQuery } from '@apackdev/sdk/ears';
import { restoreJsonMediaRefs, restoreMarkdownMediaRefs, toDisplayName } from '@apackdev/sdk/utils'
import { parseDocumentSections } from '@apackdev/sdk/content'
import { parseFrontmatter } from './utils.ts'
import type { ContentSection } from '#features/library/be/types.ts';
import type { ExportedCollection, ExportedDocument, ExportedItem, ExportedSymlink } from './export-types.ts';
import { errorMessage } from '@apackdev/sdk/utils/pure';

/** An item as an import finds it: what the export wrote, or a file edited since, so any field may be missing */
type Imported<Item extends ExportedItem> = Pick<Item, 'type'> & Partial<Item>

interface ImportResult {
  created: number
  skipped: number
  mediaRestored: number
  errors: string[]
}

export function importLibrary(importDir: string): ImportResult {
  const jsonPath = path.join(importDir, 'exported-library.json')

  if (fs.existsSync(jsonPath)) {
    return importLibraryJson(importDir, jsonPath)
  }

  // Check for .md files or subdirectories (collections)
  const entries = fs.readdirSync(importDir, { withFileTypes: true })
  const hasMdFiles = entries.some(e => e.isFile() && e.name.endsWith('.md'))
  const hasSubdirs = entries.some(e => e.isDirectory() && e.name !== 'media')
  if (hasMdFiles || hasSubdirs) {
    return importLibraryMarkdown(importDir)
  }

  return { created: 0, skipped: 0, mediaRestored: 0, errors: [`No exported-library.json or .md files found in ${importDir}`] }
}

// ── JSON Import ──────────────────────────────────────────────

function importLibraryJson(importDir: string, jsonPath: string): ImportResult {
  const result: ImportResult = { created: 0, skipped: 0, mediaRestored: 0, errors: [] }

  let parsed: unknown
  try {
    parsed = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'))
  } catch {
    result.errors.push('Failed to parse exported-library.json')
    return result
  }

  const items = Array.isArray(parsed) ? parsed : (parsed as { items?: unknown } | null)?.items
  if (!Array.isArray(items)) {
    result.errors.push('Invalid import data: expected an array of items')
    return result
  }

  const hasMedia = fs.existsSync(path.join(importDir, 'media'))
  processItems(items, undefined, result, importDir, hasMedia)
  return result
}

function processItems(
  items: unknown[],
  parentId: EARS.EntityId | undefined,
  result: ImportResult,
  importDir: string,
  hasMedia: boolean,
): void {
  for (let i = 0; i < items.length; i++) {
    const item = items[i] as Imported<ExportedSymlink> | Imported<ExportedCollection> | Imported<ExportedDocument> | null | undefined
    if (!item?.type) {
      result.errors.push(`Item at index ${i} is missing a "type" field`)
      result.skipped++
      continue
    }

    switch (item.type) {
      case 'symlink':
        importSymlink(item, parentId, result, i)
        break
      case 'collection':
        importCollection(item, parentId, result, i, importDir, hasMedia)
        break
      case 'document':
        importDocument(item, parentId, result, i, importDir, hasMedia)
        break
      default:
        result.errors.push(`Item at index ${i} has unknown type "${(item as { type: unknown }).type}"`)
        result.skipped++
    }
  }
}

function importSymlink(item: Imported<ExportedSymlink>, parentId: EARS.EntityId | undefined, result: ImportResult, index: number): void {
  if (!item.name || !item.symlinkPath) {
    result.errors.push(`Symlink at index ${index} is missing required fields (name, symlinkPath)`)
    result.skipped++
    return
  }

  if (!fs.existsSync(item.symlinkPath)) {
    result.errors.push(`Symlink "${item.name}": path does not exist: ${item.symlinkPath}`)
    result.skipped++
    return
  }

  // Skip entity if its ID already exists in the database
  if (untypedQuery.withTrashed.ids(item.id as EARS.EntityId).exists()) {
    result.errors.push(`Skipped symlink "${item.name}": entity ID already exists (${item.id})`)
    result.skipped++
    return
  }

  try {
    repository.libraryCommands.createSymlinkCollection(
      item.name, item.symlinkPath, parentId,
      item.id,
    )
    result.created++
  } catch (err) {
    const message = errorMessage(err)
    result.errors.push(`Failed to create symlink "${item.name}": ${message}`)
    result.skipped++
  }
}

function importCollection(
  item: Imported<ExportedCollection>,
  parentId: EARS.EntityId | undefined,
  result: ImportResult,
  index: number,
  importDir: string,
  hasMedia: boolean,
): void {
  if (!item.name) {
    result.errors.push(`Collection at index ${index} is missing required field "name"`)
    result.skipped++
    return
  }

  // Skip entity if its ID already exists in the database
  if (untypedQuery.withTrashed.ids(item.id as EARS.EntityId).exists()) {
    result.errors.push(`Skipped collection "${item.name}": entity ID already exists (${item.id})`)
    result.skipped++
    return
  }

  try {
    const collection = repository.libraryCommands.createCollection(
      item.name, item.description, parentId,
      item.id,
    )
    result.created++

    // Recurse into children
    if (Array.isArray(item.children) && item.children.length > 0) {
      processItems(item.children, collection.id as EARS.EntityId, result, importDir, hasMedia)
    }
  } catch (err) {
    const message = errorMessage(err)
    result.errors.push(`Failed to create collection "${item.name}": ${message}`)
    result.skipped++
  }
}

function importDocument(
  item: Imported<ExportedDocument>,
  parentId: EARS.EntityId | undefined,
  result: ImportResult,
  index: number,
  importDir: string,
  hasMedia: boolean,
): void {
  if (!item.name) {
    result.errors.push(`Document at index ${index} is missing required field "name"`)
    result.skipped++
    return
  }

  // Skip entity if its ID already exists in the database
  if (untypedQuery.withTrashed.ids(item.id as EARS.EntityId).exists()) {
    result.errors.push(`Skipped document "${item.name}": entity ID already exists (${item.id})`)
    result.skipped++
    return
  }

  try {
    const content: ContentSection[] = Array.isArray(item.content) ? item.content : []
    const tags: string[] = Array.isArray(item.tags) ? item.tags : []

    const document = repository.libraryCommands.createDocument(
      item.name, content, tags, parentId,
      item.id,
    )
    result.created++

    if (!hasMedia) return

    // Restore media: copy files and rewrite URLs
    const newId = document.id
    let contentChanged = false

    for (const section of content) {
      if ((section.type === 'markdown' || section.type === 'text') && 'text' in section) {
        const restored = restoreJsonMediaRefs(section.text, newId, importDir)
        if (restored.mediaRestored > 0) {
          section.text = restored.content
          contentChanged = true
          result.mediaRestored += restored.mediaRestored
        }
      }
    }

    if (contentChanged) {
      repository.libraryCommands.updateDocument(
        newId as EARS.EntityId,
        item.name,
        content,
        tags,
      )
    }
  } catch (err) {
    const message = errorMessage(err)
    result.errors.push(`Failed to create document "${item.name}": ${message}`)
    result.skipped++
  }
}

// ── Markdown Import ──────────────────────────────────────────

function importLibraryMarkdown(importDir: string): ImportResult {
  const result: ImportResult = { created: 0, skipped: 0, mediaRestored: 0, errors: [] }
  const hasMedia = fs.existsSync(path.join(importDir, 'media'))
  importMarkdownDir(importDir, undefined, result, importDir, hasMedia)
  return result
}

function importMarkdownDir(
  dir: string,
  parentId: EARS.EntityId | undefined,
  result: ImportResult,
  rootImportDir: string,
  hasMedia: boolean,
): void {
  const entries = fs.readdirSync(dir, { withFileTypes: true })

  for (const entry of entries) {
    if (entry.name === 'media' || entry.name === '_meta.md') continue
    const fullPath = path.join(dir, entry.name)

    if (entry.isDirectory()) {
      // Subdirectory → collection
      let name = toDisplayName(entry.name)
      let description: string | undefined
      let oldId: string | undefined
      const metaPath = path.join(fullPath, '_meta.md')
      if (fs.existsSync(metaPath)) {
        const meta = parseFrontmatter(fs.readFileSync(metaPath, 'utf-8'))
        if (meta.name) name = meta.name
        description = meta.description
        oldId = meta.id
      }

      // Skip entity if its ID already exists in the database
      if (oldId && untypedQuery.withTrashed.ids(oldId as EARS.EntityId).exists()) {
        result.errors.push(`Skipped collection "${name}": entity ID already exists (${oldId})`)
        result.skipped++
        continue
      }

      try {
        const collection = repository.libraryCommands.createCollection(
          name, description, parentId,
          oldId,
        )
        result.created++
        importMarkdownDir(fullPath, collection.id as EARS.EntityId, result, rootImportDir, hasMedia)
      } catch (err) {
        const message = errorMessage(err)
        result.errors.push(`Failed to create collection "${name}": ${message}`)
        result.skipped++
      }
    } else if (entry.name.endsWith('.md')) {
      // .md file → document
      const basename = entry.name.slice(0, -3) // strip .md

      try {
        const raw = fs.readFileSync(fullPath, 'utf-8')
        const { tags, name: frontmatterName, id: oldId, body } = parseFrontmatter(raw)
        const name = frontmatterName || toDisplayName(basename)

        // Skip entity if its ID already exists in the database
        if (oldId && untypedQuery.withTrashed.ids(oldId as EARS.EntityId).exists()) {
          result.errors.push(`Skipped document "${name}": entity ID already exists (${oldId})`)
          result.skipped++
          continue
        }

        const content: ContentSection[] = body.trim()
          ? parseDocumentSections(body)
          : []

        const document = repository.libraryCommands.createDocument(
          name, content, tags, parentId,
          oldId,
        )
        result.created++

        if (!hasMedia || content.length === 0) continue

        // Restore media refs across all sections that contain text
        const newId = document.id
        let contentChanged = false

        for (const section of content) {
          if ((section.type === 'markdown' || section.type === 'text') && 'text' in section) {
            const restored = restoreMarkdownMediaRefs(section.text, newId, rootImportDir)
            if (restored.mediaRestored > 0) {
              section.text = restored.content
              contentChanged = true
              result.mediaRestored += restored.mediaRestored
            }
          }
        }

        if (contentChanged) {
          repository.libraryCommands.updateDocument(
            newId as EARS.EntityId,
            name,
            content,
            tags,
          )
        }
      } catch (err) {
        const message = errorMessage(err)
        result.errors.push(`Failed to import "${basename}": ${message}`)
        result.skipped++
      }
    }
  }
}
