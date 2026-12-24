// Writes a pack's compiled content to the database, item by item: each finds its row, and `merge.ts` says what becomes of it.
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ContentManifest } from '../framework/pack-manifest.ts';
import type { EARS } from '../types/entities.ts';
import { boundEars as ears, transact, untypedCreate, untypedWrite, untypedQuery as query } from '../ears/index.ts';
import { RESERVED_ATTRIBUTES, type QueryBuilder } from '@elmdb/ears';
import {
  _getMediaPath,
  loadJSON,
  selectsAll,
  type ContentApplier,
  type ApplyContext,
  type ApplyRecord,
  type ApplyResult,
  type AppliedItem,
} from '../utils/index.ts';
import { resolve, type Resolution } from './merge.ts';
import { contentPackId } from '../utils/apply.ts';
import { contentFile } from './content-index.ts';
import { RECORD_KEYS, itemLabel, type CompiledContentFile, type ContentItem } from './item-types.ts';
import { errorMessage } from '../utils/shared.ts';

interface FormatApplierOptions extends ContentManifest {
  /** The entry's name in the pack's `content` */
  key: string;
}

/** Which item a row was written from. No field that the user can change is part of it, so a row that was renamed keeps it */
const CONTENT_KEY = 'contentKey' as EARS.AttrKind;
const MEDIA_LINK_RE = /!\[([^\]]*)\]\((media\/([^)]+))\)/g;

/** What the log says of an item */
const SAID: Record<Resolution, string> = {
  create: 'created',
  update: 'updated',
  unchanged: 'skipped',
  edited: 'skipped (edited)',
  'user-owned': "skipped (the user's own)",
  deleted: 'skipped (deleted)',
  kept: 'skipped (existing)',
};

/** Only a new row can be given these. From then on the engine keeps them itself */
const GIVEN_ONCE: ReadonlySet<string> = new Set(RESERVED_ATTRIBUTES);

const without = (item: ContentItem, names: ReadonlySet<string>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(item).filter(([name]) => !names.has(name)));

/** What an item says of its row */
const rowOf = (item: ContentItem) => without(item, RECORD_KEYS);

/** The fields of an item that each apply writes, its hash among them */
const fieldsOf = (item: ContentItem) => without(rowOf(item), GIVEN_ONCE);

/**
 * A hash of what the row holds in each of these fields. They are those that an apply writes: one that the user or another pack
 * added is no edit of the item
 */
function hashFields(id: EARS.EntityId, fields: string[]): Record<string, string> {
  const row = ears().getRow(id);
  const hash = (value: unknown) =>
    crypto
      .createHash('sha256')
      .update(JSON.stringify([value ?? null]))
      .digest('hex')
      .slice(0, 16);
  return Object.fromEntries(fields.map((field) => [field, hash(row?.[field])]));
}

/** Whether a field of the row no longer holds what the last apply wrote */
function isEdited({ parts }: AppliedItem, id: EARS.EntityId): boolean {
  const now = hashFields(id, Object.keys(parts));
  return Object.entries(parts).some(([field, hash]) => now[field] !== hash);
}

/** An item's place in its entry: the key of what it is in, and its own entity and identity */
function childContentKey(parentKey: string, item: ContentItem, identity: readonly string[]): string {
  const values = identity.filter((name) => name !== 'parent').map((name) => item[name] ?? null);
  return `${parentKey}/${encodeURIComponent(JSON.stringify([item.entity ?? null, ...values]))}`;
}

interface ContentRow {
  id: EARS.EntityId;
  contentHash?: string;
  contentKey?: string;
  trashedAt?: number;
}

/**
 * The row that was written from the item with this content key. One in the trash is found too, which is how an apply knows that
 * the user threw it away and makes no other beside it
 */
function contentRow(entityType: string | undefined, contentKey: string): ContentRow | undefined {
  if (!entityType) return undefined;
  return (query.withTrashed(entityType) as QueryBuilder).where(CONTENT_KEY, contentKey).pickAll()[0] as ContentRow | undefined;
}

/**
 * Writes the items of one entry, `<key>.content.json`, each with those in it. An item is written whole or not at all: one that
 * the database refuses leaves the row as it was, and the next apply tries it again.
 *
 * - **An apply** brings the pack's rows to the version it ships, and deletes those it no longer ships. What the user changed or
 *   deleted stays as they have it, and they are known by what the last apply recorded (`ctx.applied`).
 * - **An import** is the user asking for the content (`ctx.mode`): `keep-existing` makes what is missing,
 *   `replace-on-collision` writes over what is there, a row of the user's own and one in the trash too, and `wipe-and-replace`
 *   first deletes every row of the entry's types, whoever made it.
 *
 * A row that another pack or another entry wrote is no row of these items, whatever its name.
 */
export function createFormatApplier(options: FormatApplierOptions): ContentApplier {
  const { key, entities, identity, relKind = 'contains', media } = options;

  return {
    key,
    apply(ctx: ApplyContext): ApplyResult {
      const counts: ApplyResult = { created: 0, updated: 0, skipped: 0 };
      const file = loadJSON<CompiledContentFile>(path.join(ctx.compiledDir, contentFile(key)));
      if (!file) {
        ctx.log(`  ${key} file not found, skipping`);
        return counts;
      }
      const rootKey = `${contentPackId(ctx.compiledDir)}:${key}`;
      const chosen = selectsAll(ctx.include)
        ? file.records
        : file.records.filter((item) => (ctx.include as ReadonlySet<string>).has(itemLabel(item, identity)));
      const mediaDir = media ? path.join(ctx.compiledDir, 'media', key) : undefined;
      const errors: string[] = [];

      if (ctx.mode === 'wipe-and-replace') {
        wipe(entities.filter((entity) => !ctx.wiped?.has(entity)));
        for (const entity of entities) ctx.wiped?.add(entity);
        ctx.log(`  ${key} wiped`);
      }

      /** A row with the item's identity that no pack wrote. It is the user's, and no other is made beside it */
      const findUsersOwn = (item: ContentItem, parentId?: EARS.EntityId): ContentRow | undefined => {
        const [first, ...rest] = identity.filter((name) => name !== 'parent');
        if (first === undefined) throw new Error(`Content "${key}" needs "identity": the fields that say which row an item is`);
        const named = query(item.entity as EARS.Entity)
          .where(first, item[first])
          .pickAll() as Array<Record<string, unknown> & ContentRow>;
        return named.find(
          (row) =>
            row.contentKey === undefined
            && rest.every((name) => row[name] === item[name])
            && (!identity.includes('parent') || query.ids(row.id).in(relKind).ids()[0] === parentId),
        );
      };

      /** What the next apply is to know of an item that was written */
      const recordWritten = (id: EARS.EntityId, item: ContentItem, contentKey: string) =>
        ctx.applied?.written.set(contentKey, {
          entityType: item.entity,
          contentHash: item.contentHash,
          parts: hashFields(
            id,
            Object.keys(fieldsOf(item)).filter((field) => field !== 'contentHash'),
          ),
        });

      const create = (item: ContentItem, parentId: EARS.EntityId | undefined, contentKey: string): EARS.EntityId => {
        const entity = item.entity as EARS.Entity;
        const id = (item.id as EARS.EntityId | undefined) ?? ears().newId(entity);
        try {
          transact(() => {
            untypedCreate(entity, { ...rowOf(restoreMedia(item, id, mediaDir, ctx.log)), id, contentKey });
            if (parentId) untypedWrite(parentId).link(relKind, id);
          });
        } catch (error) {
          if (mediaDir) fs.rmSync(path.join(_getMediaPath(), id), { recursive: true, force: true });
          throw error;
        }
        recordWritten(id, item, contentKey);
        return id;
      };

      /**
       * A field that the last apply set and the item no longer has goes. Any other that the item doesn't have is the user's, and
       * stays. A row in the trash, which only an import that replaces writes to, comes out of it with the version that is written
       */
      const update = ({ id, trashedAt }: ContentRow, item: ContentItem, applied: AppliedItem | undefined, contentKey: string) => {
        const fields = fieldsOf(restoreMedia(item, id, mediaDir, ctx.log));
        transact(() => {
          if (trashedAt !== undefined) untypedWrite(id).restore();
          const row = untypedWrite(id).setMany({ ...fields, contentKey });
          for (const field of Object.keys(applied?.parts ?? {})) if (!(field in fields)) row.delete(field);
        });
        recordWritten(id, item, contentKey);
      };

      const visit = (items: ContentItem[], parentId: EARS.EntityId | undefined, parentKey: string) => {
        for (const item of items) {
          const label = itemLabel(item, identity);
          const contentKey = childContentKey(parentKey, item, identity);
          try {
            const row = contentRow(item.entity, contentKey) ?? findUsersOwn(item, parentId);
            const applied = ctx.applied?.before.get(contentKey);
            const resolution = resolve({
              applied,
              incoming: item.contentHash,
              live: row && { contentHash: row.contentHash, trashed: row.trashedAt !== undefined },
              mode: ctx.mode,
              isEdited: () => applied !== undefined && row !== undefined && isEdited(applied, row.id),
            });
            let id = row?.id;
            if (resolution === 'create') {
              id = create(item, parentId, contentKey);
              counts.created++;
            } else if (resolution === 'update' && row) {
              update(row, item, applied, contentKey);
              counts.updated++;
            } else counts.skipped++;
            ctx.log(`  ${key} ${SAID[resolution]}: ${label}`);
            // What is in an item that is to be left alone is left with it, and in one that is gone nothing can be
            if (item.children && resolution !== 'kept' && resolution !== 'deleted') visit(item.children, id, contentKey);
          } catch (error) {
            errors.push(`${item.entity ?? key} "${label}": ${errorMessage(error)}`);
            counts.skipped++;
          }
        }
      };

      /** Deletes what the last apply wrote and the content no longer has. One that the user has changed is theirs, and stays */
      const removeDropped = (record: ApplyRecord) => {
        // Every item the file has, not those that were visited: what was left alone, or not chosen, hasn't been dropped
        const shipped = new Set<string>();
        const add = (items: ContentItem[], parentKey: string) => {
          for (const item of items) {
            const contentKey = childContentKey(parentKey, item, identity);
            shipped.add(contentKey);
            add(item.children ?? [], contentKey);
          }
        };
        add(file.records, rootKey);

        const dropped = [...record.before]
          .filter(([contentKey]) => contentKey.startsWith(`${rootKey}/`) && !shipped.has(contentKey))
          .map(([contentKey, item]) => {
            const row = contentRow(item.entityType, contentKey);
            // One in the trash is the user's to restore
            const live = row?.trashedAt === undefined ? row : undefined;
            return { contentKey, live, isTheirs: live !== undefined && isEdited(item, live.id) };
          });
        for (const { contentKey, live, isTheirs } of dropped) {
          // What theirs is in stays with it
          if (isTheirs || dropped.some((other) => other.isTheirs && other.contentKey.startsWith(`${contentKey}/`))) {
            ctx.log(`  ${key} kept (no longer shipped, but it or an item in it was edited): ${contentKey}`);
            continue;
          }
          if (live) untypedWrite(live.id).destroy();
          record.removed.add(contentKey);
          ctx.log(`  ${key} removed (no longer shipped): ${contentKey}`);
        }
      };

      visit(chosen, undefined, rootKey);
      if (ctx.applied) removeDropped(ctx.applied);
      if (errors.length > 0) counts.errors = errors;
      return counts;
    },
  };
}

/** Removes every row of the entity types, the trashed ones too: whoever made it and wherever it is */
function wipe(entities: readonly string[]): void {
  for (const entity of entities) for (const id of query.withTrashed(entity).ids()) untypedWrite(id).destroy();
}

/** `file` lies under `root`, both already resolved: a `..` step or another root puts it outside */
function isInside(root: string, file: string): boolean {
  const relative = path.relative(root, file);
  return relative !== '' && relative.split(path.sep)[0] !== '..' && !path.isAbsolute(relative);
}

/**
 * Copies media a record links to into the row's media folder and rewrites the links. A link whose file
 * would resolve outside the compiled media folder, or be written outside the row's, is left as it is:
 * a compiled content directory can come from anywhere (Settings → Application imports one).
 */
function restoreMedia(
  record: ContentItem,
  id: EARS.EntityId,
  mediaDir: string | undefined,
  log: (...args: unknown[]) => void,
): ContentItem {
  if (!mediaDir) return record;
  const rewrite = (value: unknown): unknown => {
    if (typeof value === 'string') {
      let text = value;
      for (const match of value.matchAll(MEDIA_LINK_RE)) {
        const filename = match[3];
        const source = path.resolve(mediaDir, filename);
        const destination = path.join(_getMediaPath(), id);
        const target = path.resolve(destination, filename);
        if (!isInside(path.resolve(mediaDir), source) || !isInside(path.resolve(destination), target)) {
          log(`    media skipped (outside the media folder): ${filename}`);
          continue;
        }
        if (!fs.existsSync(source)) continue;
        // A symbolic link in the compiled media can still point elsewhere
        if (!isInside(fs.realpathSync(mediaDir), fs.realpathSync(source))) {
          log(`    media skipped (links outside the media folder): ${filename}`);
          continue;
        }
        fs.mkdirSync(destination, { recursive: true });
        fs.copyFileSync(source, target);
        log(`    media copied: ${filename}`);
        text = text.split(`media/${filename}`).join(`media://${id}/${filename}`);
      }
      return text;
    }
    if (Array.isArray(value)) return value.map(rewrite);
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, rewrite(v)]));
    return value;
  };
  return Object.fromEntries(Object.entries(record).map(([field, value]) => [field, field === 'children' ? value : rewrite(value)]));
}
