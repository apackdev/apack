import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { EARS } from '../types/entities.ts';
import { boundEars as ears, transact, untypedCreate, untypedWrite, untypedQuery as query } from '../ears/index.ts';
import { RESERVED_ATTRIBUTES, type QueryBuilder } from '@elmdb/ears';
import {
  _getMediaPath,
  loadJSON,
  selectsAll,
  type ContentApplier,
  type ApplyContext,
  type ApplyResult,
  type AppliedItem,
} from '../utils/index.ts';
import { resolve, resolveRemoval, type LiveEntity } from './merge.ts';
import { contentPackId } from '../utils/apply.ts';
import { contentFile } from './content-index.ts';
import { RECORD_KEYS, itemLabel, type CompiledContentFile, type ContentItem } from './item-types.ts';
import { errorMessage } from '../utils/shared.ts';
import type { ContentEditPolicy } from './edit-policy.ts';

export interface FormatApplierOptions {
  key: string;
  /** The entity types the entry writes (the format's `entity`): what `wipe-and-replace` removes */
  entities: string[];
  /** Fields matched to find an existing row (`parent` = the tree parent) */
  identity?: string[];
  /** The relation from a parent row to each child row */
  relKind?: string;
  /** The entry copies media: `media/<file>` links are rewritten to `media://<id>/<file>` */
  media?: boolean;
  onUserEdit?: ContentEditPolicy;
}

const DEFAULT_REL_KIND = 'contains';
/** Which item a written entity came from, independent of fields a user can change (a renamed entity keeps it) */
const CONTENT_KEY = 'contentKey' as EARS.AttrKind;
const MEDIA_LINK_RE = /!\[([^\]]*)\]\((media\/([^)]+))\)/g;

/** Only a new row can be given these. From then on the engine keeps them itself */
const GIVEN_ONCE: ReadonlySet<string> = new Set(RESERVED_ATTRIBUTES);

const without = (record: ContentItem, names: ReadonlySet<string>): Record<string, unknown> =>
  Object.fromEntries(Object.entries(record).filter(([name]) => !names.has(name)));

/** What a record says of its row */
const rowOf = (record: ContentItem) => without(record, RECORD_KEYS);

/** The fields of a record that every apply writes */
const fieldsOf = (record: ContentItem) => without(rowOf(record), GIVEN_ONCE);

/** The fields the applier tracks for a record: every field it sets but its contentHash */
function trackedFieldNames(record: ContentItem): string[] {
  return Object.keys(fieldsOf(record))
    .filter((field) => field !== 'contentHash')
    .sort();
}

/** The digest every hash here is taken with: one for a whole item, one per part */
function hashValues(values: unknown[]): string {
  return crypto.createHash('sha256').update(JSON.stringify(values)).digest('hex').slice(0, 16);
}

/**
 * A hash per field, read from the entity (`AppliedItem.parts`, `@apackdev/sdk/utils`). The path of a field's
 * part is the field's name.
 *
 * **Only the fields the applier wrote**, which is why this takes the list rather than reading the entity's
 * keys: a hash over everything stored would move when the user or another pack adds an attribute, and read
 * as our edit.
 */
function fieldParts(id: EARS.EntityId, fields: string[]): Record<string, string> {
  const row = ears().getRow(id);
  return Object.fromEntries(fields.map((field) => [field, hashValues([row?.[field] ?? null])]));
}

/** The content key an entity was written under — read through the trash, as a row is — or undefined when none was */
const contentKeyOf = (id: EARS.EntityId): string | undefined => ears().getAttr(id, CONTENT_KEY) as string | undefined;

/** The parts of a recorded item whose value in the database is no longer what we wrote */
export function driftedFieldParts(item: AppliedItem, id: EARS.EntityId): string[] {
  const live = fieldParts(id, Object.keys(item.parts));
  return Object.keys(item.parts)
    .filter((path) => live[path] !== item.parts[path])
    .sort();
}

/** A record's place in its entry: the entry key, then each ancestor's and its own entity and identity */
export function childContentKey(parentKey: string, record: ContentItem, identity: readonly string[]): string {
  const fields = identity.filter((name) => name !== 'parent');
  const values = fields.length > 0 ? fields.map((name) => record[name] ?? null) : [itemLabel(record, identity)];
  return `${parentKey}/${encodeURIComponent(JSON.stringify([record.entity ?? null, ...values]))}`;
}

/** A content key names the writing pack before the entry key */
export const contentKeyPrefix = (packId: string) => `${packId}:`;

/**
 * A content key as something to show someone — `memos / Memo "Shopping list"`.
 *
 * The key already holds everything a reader needs: each level after the entry key is the entity type and
 * the identity values that name the item, which is why nothing has to be stored beside it to say what an
 * item *is*. This is the one reader of that format, so `childContentKey` above and this stay together.
 *
 * **Total by construction**, because its callers are diagnostics: a segment it cannot take apart is shown
 * as it is rather than throwing in the middle of a log line.
 */
export function describeContentKey(key: string): string {
  const colon = key.indexOf(':');
  return (colon === -1 ? key : key.slice(colon + 1))
    .split('/')
    .map((segment, index) => {
      if (index === 0) return segment;
      try {
        // `childContentKey` writes `[entity, ...identity values]`, and an absent value as null
        const [entity, ...values] = JSON.parse(decodeURIComponent(segment)) as unknown[];
        const named = values.map((value) => (typeof value === 'string' ? `"${value}"` : JSON.stringify(value)));
        return [entity, ...named].filter((part) => part !== null).join(' ');
      } catch {
        return segment;
      }
    })
    .join(' / ');
}

/**
 * The entry a content key belongs to and the label of its top-level item — what asking for that one item
 * back takes (`importCompiledContent`'s `include`, which names an entry key and the labels under it).
 *
 * It reads the same two things `describeContentKey` renders, from the same two writers
 * (`childContentKey`, `contentKeyPrefix`), and is total for the same reason: a key it cannot take apart is
 * one nothing can be selected from, which it says by handing back nothing.
 *
 * **The label is the *top-level* item's**, which is the whole of what a selection can address: a selection
 * filters the compiled file's own records, and a child is written by the walk under whichever parent it
 * belongs to. So restoring a child restores the item it is part of, which is what an item is.
 */
export function contentKeySelection(key: string): { entryKey: string; label: string } | undefined {
  const colon = key.indexOf(':');
  const [entryKey, firstChild] = (colon === -1 ? key : key.slice(colon + 1)).split('/');
  if (!entryKey || !firstChild) return undefined;
  try {
    const [, label] = JSON.parse(decodeURIComponent(firstChild)) as unknown[];
    return typeof label === 'string' ? { entryKey, label } : undefined;
  } catch {
    return undefined;
  }
}

/** What a content key's entity answers for: its id, and the two fields an apply decides with */
export interface ContentEntity {
  id: EARS.EntityId;
  contentHash?: string;
  trashedAt?: number;
}

/**
 * The entity one content key names, found the way a later apply finds one. An entity type of `undefined` is
 * an item nothing recorded one for, and names no entity.
 *
 * **The keyed lookup sees trashed rows (`query.withTrashed`), and that is the whole of how an apply knows the user
 * removed one.** A trashed row keeps the `contentKey` being searched for. Hide it and `findByIdentity` misses too,
 * since every other read skips the trash, so the record is created again: a fresh copy beside the one in the
 * trash, every time the pack's compiled content changes.
 *
 * **It reaches only as far as the feature's delete does.** A row destroyed rather than trashed leaves nothing
 * carrying a content key, so nothing here can tell that it ever existed — the entity's own delete is what
 * decides which it is (`trash()` against `destroy()`).
 */
export function contentEntity(entityType: string | undefined, key: string): ContentEntity | undefined {
  if (!entityType) return undefined;
  return (query.withTrashed(entityType) as QueryBuilder).where(CONTENT_KEY, key).pickAll()[0] as ContentEntity | undefined;
}

/**
 * Records that this run's content declares `key` (`ApplyRecord.defined`, `@apackdev/sdk/utils`).
 *
 * **It is the content that declares a key, never the walk.** A writer calls this over everything its
 * compiled file holds, before it writes anything, because what the removals are computed from is the
 * difference between the keys the last apply wrote and the keys this pack ships — and the walk is full of
 * decisions that stop it short of an item it means to keep.
 */
const defineKey = (ctx: ApplyContext, key: string): void => {
  ctx.applied?.defined.add(key);
};

/**
 * Records what this run wrote for one item (`ApplyRecord.written`).
 *
 * **Only for an item the run actually wrote.** An item it skipped keeps whatever the last run recorded, and
 * carrying that forward is the caller's — so this is not the counterpart of `defineKey`, which fires for
 * every key the content declares whatever the outcome.
 */
const recordApplied = (ctx: ApplyContext, key: string, item: AppliedItem): void => {
  ctx.applied?.written.set(key, item);
};

/**
 * Writes the records of `<key>.content.json`: finds the row of each, creates, updates or skips it, and walks
 * its children under it. `resolve` (`merge.ts`) decides which:
 * - `keep-existing` skips an existing row and its subtree.
 * - `force` updates whatever row there is, the user's own and one in the trash too.
 * - Otherwise a row with no stored hash is user-owned and left alone. A row whose stored hash matches
 *   the record's is left alone. A row whose hash differs is left alone when a field no longer holds what is
 *   recorded that we wrote (edited), and updated when they all do or nothing is recorded. Children are still
 *   visited.
 * - `wipe-and-replace` first removes every row of the entry's entity types, whoever created it (other
 *   packs' rows and the user's too), even when the file has no records of a type. An import does it once for a type
 *   that several entries write.
 * - A row another item's apply claimed (another pack's, or another entry's of this pack) isn't this record's.
 * - A record is written whole or not at all: one the database refuses leaves the row as it was, and the next
 *   apply tries it again.
 */
export function createFormatApplier(options: FormatApplierOptions): ContentApplier {
  const { key, entities, identity = [], relKind = DEFAULT_REL_KIND } = options;

  return {
    key,
    apply(ctx: ApplyContext): ApplyResult {
      const counts: ApplyResult = { created: 0, updated: 0, skipped: 0 };
      const file = loadJSON<CompiledContentFile>(path.join(ctx.compiledDir, contentFile(key)));
      if (!file) {
        ctx.log(`  ${key} file not found, skipping`);
        return counts;
      }
      const packId = contentPackId(ctx.compiledDir);
      const rootKey = `${contentKeyPrefix(packId)}${key}`;
      const records = selectsAll(ctx.include)
        ? file.records
        : file.records.filter((record) => (ctx.include as ReadonlySet<string>).has(itemLabel(record, identity)));

      if (ctx.mode === 'wipe-and-replace') {
        wipe(entities.filter((entity) => !ctx.wiped?.has(entity)));
        for (const entity of entities) ctx.wiped?.add(entity);
        ctx.log(`  ${key} wiped`);
      }

      const mediaDir = options.media ? path.join(ctx.compiledDir, 'media', key) : undefined;
      const errors: string[] = [];

      /**
       * The entity written from this item, however it's been renamed since; otherwise one without a content
       * key that matches by identity (a user's row with its name), so an apply never adds a copy beside it.
       */
      const find = (record: ContentItem, contentKey: string, parentId?: EARS.EntityId): ContentEntity | undefined => {
        // Seeing a trashed row is how an apply knows the user removed one; `contentEntity` says why
        const keyed = contentEntity(record.entity, contentKey);
        if (keyed) return keyed;
        const match = findByIdentity(record, parentId);
        // A row carrying another record's content key (or another pack's) isn't this record's, whatever its name
        return match && contentKeyOf(match.id) === undefined ? match : undefined;
      };

      const findByIdentity = (record: ContentItem, parentId?: EARS.EntityId): ContentEntity | undefined => {
        const fields = identity.filter((name) => name !== 'parent');
        if (fields.length === 0) throw new Error(`Content "${key}" needs "identity": the fields that say which row an item is`);
        const [first, ...rest] = fields;
        const candidates = (
          query(record.entity as EARS.Entity)
            .where(first, record[first])
            .pickAll() as Array<Record<string, unknown> & ContentEntity>
        ).filter((row) => rest.every((name) => row[name] === record[name]));
        return identity.includes('parent') ? candidates.find((row) => query.ids(row.id).in(relKind).ids()[0] === parentId) : candidates[0];
      };

      /** What the next apply compares the entity with, once the record is written */
      const recorded = (id: EARS.EntityId, record: ContentItem, contentKey: string) =>
        recordApplied(ctx, contentKey, {
          entityType: record.entity,
          contentHash: record.contentHash,
          parts: fieldParts(id, trackedFieldNames(record)),
        });

      const create = (record: ContentItem, parentId: EARS.EntityId | undefined, contentKey: string): EARS.EntityId => {
        const entity = record.entity as EARS.Entity;
        const id = (record.id as EARS.EntityId | undefined) ?? ears().newId(entity);
        try {
          transact(() => {
            untypedCreate(entity, { ...rowOf(restoreMedia(record, id, mediaDir, ctx.log)), id, contentKey });
            if (parentId) untypedWrite(parentId).link(relKind, id);
          });
        } catch (error) {
          if (mediaDir) fs.rmSync(path.join(_getMediaPath(), id), { recursive: true, force: true });
          throw error;
        }
        recorded(id, record, contentKey);
        return id;
      };

      /**
       * Fields the last apply set and the record no longer sets are dropped. With nothing recorded of the row, there is no
       * telling them from fields the user set, so none are.
       *
       * One in the trash is taken out of it, with the version that is written or not at all. Only `force` reaches one: every other
       * path reads it as the user's deletion.
       */
      const update = ({ id, trashedAt }: ContentEntity, record: ContentItem, applied: AppliedItem | undefined, contentKey: string) => {
        const sets = new Set(trackedFieldNames(record));
        transact(() => {
          if (trashedAt !== undefined) untypedWrite(id).restore();
          const row = untypedWrite(id).setMany({ ...fieldsOf(restoreMedia(record, id, mediaDir, ctx.log)), contentKey });
          for (const field of Object.keys(applied?.parts ?? {})) if (!sets.has(field)) row.delete(field);
        });
        recorded(id, record, contentKey);
      };

      /**
       * **Every key this entry's content declares, derived from the content and not from the walk.**
       *
       * It has to be the content: the walk reaches an item and then decides, and several of those decisions
       * stop it — the mode says to keep what is there, the user deleted the item, the database refused it.
       * A key the walk never reached is still a key the pack ships, and reading "not reached" as "no longer
       * shipped" is how the removal pass below would delete the very subtree each of those branches exists to
       * protect.
       *
       * So this runs once, over every item in the file, before anything is written. A selection is not
       * excluded either: what a run was asked to write is a different question from what the pack declares.
       */
      const declare = (items: ContentItem[] | undefined, parentKey: string) => {
        for (const record of items ?? []) {
          const contentKey = childContentKey(parentKey, record, identity);
          defineKey(ctx, contentKey);
          declare(record.children, contentKey);
        }
      };

      const visit = (items: ContentItem[], parentId: EARS.EntityId | undefined, parentKey: string) => {
        for (const record of items) {
          const label = itemLabel(record, identity);
          const contentKey = childContentKey(parentKey, record, identity);
          try {
            const existing = find(record, contentKey, parentId);
            const applied = ctx.applied?.before.get(contentKey);
            const live: LiveEntity | undefined = existing && {
              contentHash: existing.contentHash,
              trashed: existing.trashedAt !== undefined,
            };
            const { resolution, parts, offer } = resolve({
              applied,
              ...(record.contentHash !== undefined && { incoming: record.contentHash }),
              ...(live !== undefined && { live }),
              ...(ctx.mode !== undefined && { mode: ctx.mode }),
              ...(options.onUserEdit !== undefined && { onUserEdit: options.onUserEdit }),
              ...(ctx.force === true && { force: true }),
              drifted: () => (applied && existing ? driftedFieldParts(applied, existing.id) : []),
            });

            if (resolution === 'create') {
              const id = create(record, parentId, contentKey);
              counts.created++;
              ctx.log(`  ${key} created: ${label}`);
              if (record.children) visit(record.children, id, contentKey);
              continue;
            }

            /**
             * **The user removed it, which settles every other question.** An entity carrying this item's key
             * and marked deleted is one we created and the user threw away, and a key the last apply wrote
             * with no entity behind it now is one they destroyed outright. Recreating either is the one
             * outcome nobody wants.
             *
             * **Its children are not visited either way**, since they would be created under a parent that is
             * deleted or gone. `wipe-and-replace` never reaches here: `wipe` removed the entities first, the
             * deleted ones with them, which is what that mode means.
             */
            if (resolution === 'absent-by-deletion') {
              counts.skipped++;
              ctx.log(`  ${key} skipped (${existing ? 'deleted' : 'removed'}): ${label}`);
              continue;
            }
            // The mode says to leave whatever is there alone, which includes its subtree
            if (resolution === 'kept') {
              counts.skipped++;
              ctx.log(`  ${key} skipped (existing): ${label}`);
              continue;
            }

            if (resolution === 'fast-forward') {
              update(existing!, record, applied, contentKey);
              counts.updated++;
              ctx.log(`  ${key} updated: ${label}`);
            } else {
              counts.skipped++;
              if (resolution === 'conflict') {
                if (offer) {
                  ctx.applied?.offers.set(contentKey, {
                    kind: 'update',
                    parts: parts ?? [],
                    ...(record.contentHash !== undefined && { contentHash: record.contentHash }),
                  });
                }
                ctx.log(`  ${key} skipped (edited: ${(parts ?? []).join(', ')}): ${label}`);
              } else if (resolution === 'user-owned') {
                ctx.log(`  ${key} skipped (untracked): ${label}`);
              } else {
                ctx.log(`  ${key} skipped: ${label}`);
              }
            }
            if (record.children) visit(record.children, existing!.id, contentKey);
          } catch (err) {
            const message = errorMessage(err);
            errors.push(`${record.entity ?? key} "${label}": ${message}`);
            counts.skipped++;
          }
        }
      };

      /**
       * The items this entry wrote that its content no longer declares: removed while they are still ours,
       * kept and flagged once the user has edited one.
       *
       * **A content key whose file did not load contributes none**, which is structural rather than checked:
       * `apply` returns above before reaching this, so a key that said nothing is never diffed against. And
       * an import carries no record at all, so asking for a pack's data back never removes anything —
       * which is the whole of what makes removal an apply's act.
       */
      const removals = () => {
        const record = ctx.applied;
        if (!record) return;
        const prefix = `${rootKey}/`;
        const gone = [...record.before].filter(([itemKey]) => itemKey.startsWith(prefix) && !record.defined.has(itemKey));
        const verdicts = gone.map(([itemKey, item]) => {
          const found = contentEntity(item.entityType, itemKey);
          // One the user has already thrown away is theirs to restore: destroying it would take the undo with it
          const entity = found?.trashedAt === undefined ? found : undefined;
          return {
            itemKey,
            entity,
            ...resolveRemoval({
              live: entity !== undefined,
              ...(options.onUserEdit !== undefined && { onUserEdit: options.onUserEdit }),
              drifted: () => (entity ? driftedFieldParts(item, entity.id) : []),
            }),
          };
        });
        /**
         * Removal follows the parent chain, so keeping a child keeps the entities above it.
         *
         * Looking only within `gone` is complete: `declare` walks the content's tree, so a declared child
         * implies a declared parent, and a key in `gone` therefore has no declared descendants.
         */
        const keptUnder = (itemKey: string) => verdicts.some((v) => v.resolution !== 'remove' && v.itemKey.startsWith(`${itemKey}/`));
        for (const verdict of verdicts) {
          if (verdict.resolution === 'removed-but-edited') {
            if (verdict.offer) record.offers.set(verdict.itemKey, { kind: 'removed', parts: verdict.parts ?? [] });
            ctx.log(`  ${key} kept (dropped from the content, and edited): ${verdict.itemKey}`);
            continue;
          }
          if (keptUnder(verdict.itemKey)) {
            ctx.log(`  ${key} kept (dropped from the content, and holds an item the user edited): ${verdict.itemKey}`);
            continue;
          }
          if (verdict.entity) untypedWrite(verdict.entity.id).destroy();
          record.removed.add(verdict.itemKey);
          ctx.log(`  ${key} removed (dropped from the content): ${verdict.itemKey}`);
        }
      };

      declare(file.records, rootKey);
      visit(records, undefined, rootKey);
      removals();
      if (errors.length > 0) counts.errors = errors;
      return counts;
    },
  };
}

/** Removes every row of the entity types, the trashed ones too: whoever made it and wherever it is */
function wipe(entities: string[]): void {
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
