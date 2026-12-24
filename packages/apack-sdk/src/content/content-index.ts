// `content.json`, which a build writes beside a pack's compiled content: what there is under each of its keys.
import type { PackContentPreviewItem } from '../framework/preview-types.ts';
import { PACK_ID_PATTERN } from '../ids/refs.ts';
import { isPlainObject } from '../utils/shared.ts';

export const CONTENT_INDEX_FILE = 'content.json';

/** The file beside it that holds what is under `key` */
export const contentFile = (key: string): string => `${key}.content.json`;

export interface ContentIndex {
  version: 1;
  /** The pack that compiled the content: the content keys it writes name it, so two packs' items never share an entity */
  packId: string;
  entries: ContentIndexEntry[];
}

export interface ContentIndexEntry {
  key: string;
  /** Fields that name a record: include sets and previews use the first */
  identity?: string[];
  count: number;
  /** Top-level items, named as include sets name them */
  items: PackContentPreviewItem[];
}

/** @internal The index in `raw`. Throws, saying where, for anything a build wouldn't have written */
export function _parseContentIndex(raw: unknown): ContentIndex {
  if (!isPlainObject(raw) || raw.version !== 1 || !isText(raw.packId) || !PACK_ID_PATTERN.test(raw.packId) || !Array.isArray(raw.entries))
    throw new Error(`${CONTENT_INDEX_FILE} isn't the index of a pack's compiled content, which has version 1, a packId and entries`);
  const keys = new Set<string>();
  for (const [at, entry] of (raw.entries as unknown[]).entries()) {
    if (!isEntry(entry)) throw new Error(`${CONTENT_INDEX_FILE} entries.${at} isn't what a build says of a key`);
    if (keys.has(entry.key)) throw new Error(`${CONTENT_INDEX_FILE} has the key "${entry.key}" twice`);
    keys.add(entry.key);
  }
  return raw as unknown as ContentIndex;
}

const isText = (value: unknown): value is string => typeof value === 'string';
const isCount = (value: unknown): boolean => Number.isSafeInteger(value) && (value as number) >= 0;

const isEntry = (entry: unknown): entry is ContentIndexEntry =>
  isPlainObject(entry)
  && isText(entry.key)
  && entry.key !== ''
  && isCount(entry.count)
  && (entry.identity === undefined || (Array.isArray(entry.identity) && entry.identity.every(isText)))
  && Array.isArray(entry.items)
  && entry.items.every(
    (item) =>
      isPlainObject(item)
      && isText(item.key)
      && (item.description === undefined || isText(item.description))
      && (item.childCount === undefined || isCount(item.childCount)),
  );
