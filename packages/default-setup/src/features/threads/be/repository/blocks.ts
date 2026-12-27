// A message's blocks. Each is a row, and what grows in one while an agent works is rows below it: the next characters of its
// text, and the uses of a tool. So a write costs what is written, however long the block has got. Once it has stopped growing
// it is one row again.
import type { Edge } from '@apackdev/sdk/ears';
import { RepositoryError, RepositoryErrorCode } from '@apackdev/sdk/services';
import type { IdOf } from '@apackdev/sdk/define';
import { create, destroy, link, newId, query, trash, update } from '#generated/ears.ts';
import type { BlockConfig, StoredBlock, ToolActivityEntry } from '../types.ts';
import { byId, groupByParent, inOrder, nextIndexOf, segmentsAt, splice, type Segment } from './children.ts';

type Props = BlockConfig['props'];
type Details = ToolActivityEntry['details'];

/**
 * How many segments a text has before they become part of it. A view of the message puts them together again with each one
 * that is appended, so without an end to them that costs more the longer an agent talks; and a text that is not whole is
 * found by no search.
 */
export const SEGMENTS_BEFORE_FOLD = 32;

/**
 * What a block says of a tool's use. Its `details`, which may be a whole file that was read, are not among it: a message is
 * read with everything that is appended to it, and they are shown to who asks for them (`entryDetailsOf`)
 */
const ENTRY_FIELDS = ['entryId', 'tool', 'kind', 'summary', 'status', 'durationMs', 'outputSummary'] as const;

interface Entry {
  id: IdOf;
  entry: ToolActivityEntry;
}

/** What each block holds in rows of its own */
interface Children {
  segments: Map<IdOf, Segment[]>;
  entries: Map<IdOf, Entry[]>;
}

// ─── Reading ────────────────────────────────────────────────────────

/** The blocks that these links of messages lead to, whole and in order by their message, in as many reads however many there are */
export function blocksAt(links: readonly Edge[]): Map<IdOf, StoredBlock[]> {
  if (links.length === 0) return new Map();
  const ids = links.map(({ targetId }) => targetId);
  const rows = byId(query.ids(ids).ofType('Block').all(['type', 'props']));
  const children = childrenOf(ids);
  return groupByParent(inOrder(links), (id): StoredBlock | undefined => {
    const row = rows.get(id);
    return row && { id, type: row.type, props: wholeProps(children, id, row.props) };
  });
}

export const blocksOf = (messageId: IdOf): StoredBlock[] =>
  blocksAt(query.ids(messageId).outEdges('has_block', 'Block')).get(messageId) ?? [];

/** A message's blocks to be written elsewhere, which takes the details of each tool's use along */
export const blocksForCopy = (messageId: IdOf): StoredBlock[] =>
  blocksOf(messageId).map((block) => {
    const entries = block.props.entries as ToolActivityEntry[] | undefined;
    if (!Array.isArray(entries) || entries.length === 0) return block;
    const details = entryDetailsOf(block.id);
    const whole = entries.map((entry) => (details[entry.id] ? { ...entry, details: details[entry.id] } : entry));
    return { ...block, props: { ...block.props, entries: whole } };
  });

/** What went into each tool's use and came of it, by entry, whether the block still grows or not */
export function entryDetailsOf(blockId: IdOf): Record<string, Details> {
  const kept = query.ids(blockId).ofType('Block').first(['entryDetails'])?.entryDetails;
  const growing = query.ids(blockId).out('has_entry', 'ToolEntry').all(['entryId', 'details']);
  return { ...kept, ...Object.fromEntries(growing.map(({ entryId, details }) => [entryId, details])) };
}

function childrenOf(blockIds: readonly IdOf[]): Children {
  const links = query.ids(blockIds).outEdges(['has_text', 'has_entry'], ['BlockText', 'ToolEntry']);
  const entryLinks = links.filter(({ relKind }) => relKind === 'has_entry');
  const entryIds = entryLinks.map(({ targetId }) => targetId);
  const uses = byId(entryIds.length > 0 ? query.ids(entryIds).ofType('ToolEntry').all(ENTRY_FIELDS) : []);
  return {
    segments: segmentsAt(
      links.filter(({ relKind }) => relKind === 'has_text'),
      'BlockText',
    ),
    entries: groupByParent(inOrder(entryLinks), (id): Entry | undefined => {
      const row = uses.get(id);
      if (!row) return undefined;
      const { entryId, id: _row, ...use } = row;
      return { id, entry: { ...use, id: entryId } };
    }),
  };
}

const segmentsOf = (blockId: IdOf): Segment[] => childrenOf([blockId]).segments.get(blockId) ?? [];
const entriesOf = (blockId: IdOf): Entry[] => childrenOf([blockId]).entries.get(blockId) ?? [];

/** A block's props as whoever draws it reads them: its text in `content`, the uses of tools in `entries` */
function wholeProps({ segments, entries }: Children, blockId: IdOf, props: Props): Props {
  const text = segments.get(blockId) ?? [];
  const uses = entries.get(blockId) ?? [];
  return {
    ...props,
    ...(text.length > 0 && { content: splice(props.content, text) }),
    // With the block's own id, by which their details are asked for
    ...(uses.length > 0 && { entries: uses.map(({ entry }) => entry), blockId }),
  };
}

// ─── Writing ────────────────────────────────────────────────────────

/** Adds blocks to a message, after those it has, and answers them as they are read */
export function createBlocks(messageId: IdOf, blocks: readonly BlockConfig[]): StoredBlock[] {
  const from = nextIndexOf(query.ids(messageId).outEdges('has_block', 'Block'));
  return blocks.map(({ type, props: given }, at) => {
    const id = newId('Block');
    // One that is a copy names the block it is of, and has the details of its tools' uses in them (`blocksForCopy`)
    const { props, details } = withoutDetails('blockId' in given ? { ...given, blockId: id } : given);
    create('Block', { id, type, props, entryDetails: details });
    link(messageId, 'has_block', id, { info: { index: from + at } });
    return { id, type, props };
  });
}

function withoutDetails(props: Props): { props: Props; details?: Record<string, Details> } {
  const entries = props.entries as ToolActivityEntry[] | undefined;
  if (!Array.isArray(entries) || !entries.some((entry) => entry?.details)) return { props };
  const details = Object.fromEntries(entries.flatMap((entry) => (entry.details ? [[entry.id, entry.details]] : [])));
  return { props: { ...props, entries: entries.map(({ details: _details, ...entry }) => entry) }, details };
}

/**
 * Writes a message's block of that type, or adds one, and answers its row. Given the row an earlier write answered, it reads
 * nothing to find it, which is what a reply that streams writes with
 */
export function writeMessageBlock({ messageId, block, blockId }: { messageId: IdOf; block: BlockConfig; blockId?: IdOf }): IdOf {
  const held = blockId ?? blockOfType(messageId, block.type);
  if (!held) return createBlocks(messageId, [block])[0].id;
  // What it is given is all of its text, and all of its entries where it has any
  discardSegments(held);
  if (block.props.entries !== undefined) discardEntries(held);
  update(held, { type: block.type, props: block.props });
  return held;
}

const blockOfType = (messageId: IdOf, type: string): IdOf | undefined =>
  query.ids(messageId).out('has_block', 'Block').where('type', type).limit(1).ids()[0];

/** Changes some of a block's props, and leaves the others and what the block holds beside them as they are */
export function changeBlockProps({ blockId, props }: { blockId: IdOf; props: Props }): void {
  update(blockId, { props: { ...propsOf(blockId), ...props } });
}

/** Appends the next characters of a block's text, which start at `at` */
export function appendMessageBlockText({ blockId, at, text }: { blockId: IdOf; at: number; text: string }): void {
  if (!text) return;
  if (!query.ids(blockId).ofType('Block').exists()) {
    throw new RepositoryError(`Block ${blockId} not found`, RepositoryErrorCode.NOT_FOUND);
  }
  link(blockId, 'has_text', create('BlockText', { at, text }));
  const segments = segmentsOf(blockId);
  if (segments.length < SEGMENTS_BEFORE_FOLD) return;
  const props = propsOf(blockId);
  update(blockId, { props: { ...props, content: splice(props.content, segments) } });
  discardSegments(blockId);
}

/** Writes a tool's use, or adds it, and answers its row, given which it reads nothing to find it. What it says anew of the details is added to them */
export function writeToolEntry({
  blockId,
  entry: { id, details, ...entry },
  entryRowId,
}: {
  blockId: IdOf;
  entry: ToolActivityEntry;
  entryRowId?: IdOf;
}): IdOf {
  const held = entryRowId ?? entriesOf(blockId).find((one) => one.entry.id === id)?.id;
  if (held) {
    const kept = details && query.ids(held).ofType('ToolEntry').first(['details'])?.details;
    update(held, { ...entry, ...(details && { details: { ...kept, ...details } }) });
    return held;
  }
  const index = nextIndexOf(query.ids(blockId).outEdges('has_entry', 'ToolEntry'));
  const created = create('ToolEntry', { entryId: id, ...entry, ...(details && { details }) });
  link(blockId, 'has_entry', created, { info: { index } });
  return created;
}

/** Makes a block that has stopped growing one row again */
export function compactMessageBlock({ blockId }: { blockId: IdOf }): void {
  const children = childrenOf([blockId]);
  const hasEntries = children.entries.has(blockId);
  if (!hasEntries && !children.segments.has(blockId)) return;
  update(blockId, {
    props: wholeProps(children, blockId, propsOf(blockId)),
    ...(hasEntries && { entryDetails: entryDetailsOf(blockId) }),
  });
  discardSegments(blockId);
  discardEntries(blockId);
}

const propsOf = (blockId: IdOf): Props => query.ids(blockId).ofType('Block').first(['props'])?.props ?? {};

/** Has a message's blocks go as it goes: a row takes none along that it holds */
export function discardBlocks(messageId: IdOf, how: 'trash' | 'destroy'): void {
  for (const id of query.ids(messageId).out('has_block', 'Block').ids()) {
    discardSegments(id);
    discardEntries(id);
    if (how === 'trash') trash(id);
    else destroy(id);
  }
}

function discardSegments(blockId: IdOf): void {
  for (const id of query.ids(blockId).out('has_text', 'BlockText').ids()) destroy(id);
}

function discardEntries(blockId: IdOf): void {
  for (const id of query.ids(blockId).out('has_entry', 'ToolEntry').ids()) destroy(id);
}
