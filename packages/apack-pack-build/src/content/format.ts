// Content in a format of the pack's own: a folder of Markdown files, a list in JSON, or what the pack reads itself.
import * as crypto from 'node:crypto';
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ContentFieldSpec } from '@apackdev/sdk/build';
import { itemLabel, RECORD_KEYS, type ContentItem } from '@apackdev/sdk/content';
import type { ContentFormat } from '@apackdev/sdk/define';
import type { Compiled } from '../content-compiler.ts';
import { compileMarkdownTree, type MarkdownItem } from './markdown-tree.ts';

type MarkdownFormat = Extract<ContentFormat, { format: 'markdown-tree' }>;
type JsonFormat = Extract<ContentFormat, { format: 'json' }>;

/** What `from` compiles to, or what is wrong with it, each a sentence that names the item */
export async function compileFormat(
  key: string,
  from: string,
  { packDir, format, entities }: { packDir: string; format: ContentFormat; entities: readonly string[] },
): Promise<Compiled | { readonly problems: string[] }> {
  let records: ContentItem[];
  if ('compile' in format) {
    const output: unknown = await format.compile({ key, path: from, packDir, format, compileMarkdownTree });
    const problems = shapeProblems(output, 'output');
    if (problems.length > 0) return { problems: problems.map((problem) => `${key}: its \`compile\` answers bad items: ${problem}`) };
    records = withContentHashes(withEntity(output as ContentItem[], format.entity));
  } else records = compileBuiltinFormat(key, format, from);

  const problems = entityProblems(records, entities, 'items').map((problem) => `${key}: ${problem}`);
  if (problems.length > 0) return { problems };
  const identity = [...format.identity];
  const media = 'format' in format && format.format === 'markdown-tree' ? format.media : undefined;
  return {
    output: { records },
    index: { identity, count: countRecords(records), items: records.map((record) => previewOf(record, identity)) },
    ...(media !== undefined && { media: folderInside(key, from, media) }),
  };
}

/** The items of a folder or file in one of the formats that need no code of the pack */
export function compileBuiltinFormat(key: string, format: MarkdownFormat | JsonFormat, from: string): ContentItem[] {
  if (format.format === 'json') return withContentHashes(jsonRecords(key, format, from));
  const { tree, media } = format;
  const items = compileMarkdownTree(from, { branch: tree?.branch, recursive: tree !== undefined, media });
  return withContentHashes(markdownRecords(items, format));
}

function jsonRecords(key: string, { entity }: JsonFormat, from: string): ContentItem[] {
  const data = JSON.parse(fs.readFileSync(from, 'utf-8')) as unknown;
  const records = Array.isArray(data) ? data : (data as { records?: unknown }).records;
  if (!Array.isArray(records)) throw new Error(`Content "${key}": ${path.basename(from)} must hold an array of items`);
  return withEntity(records as ContentItem[], entity);
}

/** The items, each of `entity` that doesn't say what it is. Where a format has several, an item has to say */
function withEntity(items: readonly ContentItem[], entity: string | readonly string[]): ContentItem[] {
  return items.map((item) => ({
    ...item,
    ...(item.entity === undefined && typeof entity === 'string' && { entity }),
    ...(item.children && { children: withEntity(item.children, entity) }),
  }));
}

function markdownRecords(items: readonly MarkdownItem[], format: MarkdownFormat): ContentItem[] {
  const { entity, fields = {}, tree } = format;
  return items.map((item) => {
    const isFolder = item.kind === 'branch';
    const held = Object.entries(fields)
      .map(([name, spec]) => [name, fieldValue(item, spec)] as const)
      .filter(([, value]) => value !== undefined);
    return {
      entity: (isFolder && tree?.branchEntity) || entity,
      ...Object.fromEntries(held),
      ...(isFolder && { children: markdownRecords(item.children, format) }),
    };
  });
}

function fieldValue(item: MarkdownItem, { from, default: fallback, type }: ContentFieldSpec): unknown {
  const said =
    from === 'body'
      ? item.body
      : from === 'filename'
        ? item.displayName
        : from === 'path'
          ? item.path
          : item.frontmatter[from.slice('frontmatter.'.length)];
  // What is written and left empty (`title:` or `title: ""`) isn't said either
  const isSaid = said !== undefined && said !== null && said !== '';
  const value = isSaid || fallback === undefined ? said : fallback === 'filename' ? item.displayName : fallback;
  return type === 'string' && value !== undefined && value !== null ? String(value) : value;
}

const contentHash = (data: object): string => crypto.createHash('sha256').update(JSON.stringify(data)).digest('hex').slice(0, 16);

/** Gives each item without a `contentHash` one over its fields and, for a folder, over what is in it */
export function withContentHashes(records: readonly ContentItem[]): ContentItem[] {
  return records.map((record) => {
    const whole = record.children ? { ...record, children: withContentHashes(record.children) } : record;
    if (whole.contentHash) return whole;
    const fields = Object.fromEntries(Object.entries(whole).filter(([name]) => !RECORD_KEYS.has(name) && name !== 'contentHash'));
    const children = whole.children && { children: whole.children.map((child) => child.contentHash) };
    return { ...whole, contentHash: contentHash({ ...fields, ...children }) };
  });
}

/** How many items there are, with those in others */
export const countRecords = (records: readonly ContentItem[]): number =>
  records.reduce((sum, { children = [] }) => sum + 1 + countRecords(children), 0);

/** An item as the import dialog lists it */
export const previewOf = (record: ContentItem, identity: readonly string[]) => ({
  key: itemLabel(record, identity),
  ...(typeof record.description === 'string' && { description: record.description }),
  ...(record.children && { childCount: record.children.length }),
});

/** Why what a pack's own compiler answered is no list of items */
function shapeProblems(value: unknown, at: string): string[] {
  if (!Array.isArray(value)) return [`${at} is ${kindOf(value)}, not a list of items`];
  return value.flatMap((item: unknown, index): string[] => {
    const where = `${at}[${index}]`;
    if (typeof item !== 'object' || item === null || Array.isArray(item)) return [`${where} is ${kindOf(item)}, not an item`];
    const { entity, contentHash: hash, children } = item as Record<string, unknown>;
    return [
      ...(entity !== undefined && typeof entity !== 'string' ? [`${where}.entity isn't a string`] : []),
      ...(hash !== undefined && typeof hash !== 'string' ? [`${where}.contentHash isn't a string`] : []),
      ...(children === undefined ? [] : shapeProblems(children, `${where}.children`)),
    ];
  });
}

const kindOf = (value: unknown): string =>
  value === null ? 'null' : Array.isArray(value) ? 'a list' : typeof value === 'object' ? 'an object' : `a ${typeof value}`;

function entityProblems(records: readonly ContentItem[], entities: readonly string[], at: string): string[] {
  return records.flatMap(({ entity, children = [] }, index) => [
    ...(entity !== undefined && entities.includes(entity)
      ? []
      : [`${at}[${index}]: entity ${entity === undefined ? 'is missing' : `"${entity}" isn't one of ${entities.join(', ')}`}`]),
    ...entityProblems(children, entities, `${at}[${index}].children`),
  ]);
}

/** The folder with a source's media. It is copied whole, so one that led out of the source would take what is there along */
function folderInside(key: string, from: string, media: string): string {
  const folder = path.resolve(from, media);
  if (!folder.startsWith(from + path.sep)) throw new Error(`Content "${key}": its media "${media}" has to be a folder inside it`);
  return folder;
}
