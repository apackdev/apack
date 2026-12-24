// A message's blocks. Each is a row, and what grows in one while an agent works is rows below it: the next characters of its
// text, and the uses of a tool. So a write costs what is written, however long the block has got. Once it has stopped growing
// it is one row again.
import { RepositoryError, RepositoryErrorCode } from '@apackdev/sdk/repositories';
import type { IdOf } from '@apackdev/sdk/define';
import { create, query, write } from '#generated/ears.ts';
import type { BlockConfig, StoredBlock, ToolActivityEntry } from '../types.ts';
import { groupByParent, inOrder, nextIndexOf, rowsByIdOf, splice, type Segment } from './children.ts';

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

/** Where a block that has stopped growing keeps those details, by entry: beside its `props`, which a message is read with */
const DETAILS = 'entryDetails';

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

/** The blocks of these messages, whole and in order, in as many reads however many there are */
export function blocksOfMessages(messageIds: readonly IdOf[]): Map<IdOf, StoredBlock[]> {
  if (messageIds.length === 0) return new Map();
  const edges = inOrder(query.ids(messageIds).outEdges('has_block', 'Block'));
  if (edges.length === 0) return new Map();
  const ids = edges.map((edge) => edge.target);
  const rows = rowsByIdOf(ids, ['type', 'props'] as const);
  const children = childrenOf(ids);
  return groupByParent(edges, (id): StoredBlock | undefined => {
    const row = rows.get(id);
    return row && { id, type: row.type as string, props: wholeProps(children, id, (row.props ?? {}) as Props) };
  });
}

export const blocksOf = (messageId: IdOf): StoredBlock[] => blocksOfMessages([messageId]).get(messageId) ?? [];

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
  const kept = query.ids(blockId).pickOne([DETAILS] as const)?.[DETAILS] as Record<string, Details> | undefined;
  const growing = query.ids(blockId).outEdges('has_entry', 'ToolEntry');
  const rows = rowsByIdOf(
    growing.map((edge) => edge.target),
    ['entryId', 'details'] as const,
  );
  return { ...kept, ...Object.fromEntries([...rows.values()].map(({ entryId, details }) => [entryId, details as Details])) };
}

function childrenOf(blockIds: readonly IdOf[]): Children {
  const textEdges = query.ids(blockIds).outEdges('has_text', 'BlockText');
  const entryEdges = inOrder(query.ids(blockIds).outEdges('has_entry', 'ToolEntry'));
  const texts = rowsByIdOf(
    textEdges.map((edge) => edge.target),
    ['at', 'text'] as const,
  );
  const uses = rowsByIdOf(
    entryEdges.map((edge) => edge.target),
    ENTRY_FIELDS,
  );
  return {
    segments: groupByParent(textEdges, (id): Segment | undefined => {
      const row = texts.get(id);
      return row && { id, at: row.at as number, text: row.text as string };
    }),
    entries: groupByParent(entryEdges, (id): Entry | undefined => {
      const { entryId, ...use } = uses.get(id) ?? {};
      return entryId === undefined ? undefined : { id, entry: { ...use, id: entryId } as ToolActivityEntry };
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
  return blocks.map((block, at) => {
    const id: IdOf = create('Block', { type: block.type, props: block.props }).id();
    write(messageId).link('has_block', id, { info: { index: from + at } });
    // One that is a copy names the block it is of, and has the details of its tools' uses in them (`blocksForCopy`)
    const { props, details } = withoutDetails('blockId' in block.props ? { ...block.props, blockId: id } : block.props);
    if (details) write(id).set(DETAILS, details);
    if (props !== block.props) write(id).set('props', props);
    return { id, type: block.type, props };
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
  write(held).setMany({ type: block.type, props: block.props });
  return held;
}

const blockOfType = (messageId: IdOf, type: string): IdOf | undefined =>
  query
    .ids(messageId)
    .outEdges('has_block', 'Block')
    .map((edge) => edge.target)
    .find((id) => query.ids(id).pickOne(['type'] as const)?.type === type);

/** Changes some of a block's props, and leaves the others and what the block holds beside them as they are */
export function changeBlockProps({ blockId, props }: { blockId: IdOf; props: Props }): void {
  write(blockId).merge('props', props);
}

/** Removes a message's block of that type, if it has one */
export function removeMessageBlock({ messageId, type }: { messageId: IdOf; type: string }): void {
  const held = blockOfType(messageId, type);
  if (!held) return;
  discardSegments(held);
  discardEntries(held);
  write(messageId).unlink('has_block', held);
  write(held).destroy();
}

/** Appends the next characters of a block's text, which start at `at` */
export function appendMessageBlockText({ blockId, at, text }: { blockId: IdOf; at: number; text: string }): void {
  if (!text) return;
  if (!query.ids(blockId).ofType('Block').first()) {
    throw new RepositoryError(`Block ${blockId} not found`, RepositoryErrorCode.NOT_FOUND);
  }
  write(blockId).link('has_text', create('BlockText', { at, text }).id());
  const segments = segmentsOf(blockId);
  if (segments.length < SEGMENTS_BEFORE_FOLD) return;
  const props = propsOf(blockId);
  write(blockId).set('props', { ...props, content: splice(props.content, segments) });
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
    const kept = details && query.ids(held).ofType('ToolEntry').pickOne(['details'])?.details;
    write(held).setMany({ ...entry, ...(details && { details: { ...kept, ...details } }) });
    return held;
  }
  const index = nextIndexOf(query.ids(blockId).outEdges('has_entry', 'ToolEntry'));
  const created = create('ToolEntry', { entryId: id, ...entry, ...(details && { details }) }).id();
  write(blockId).link('has_entry', created, { info: { index } });
  return created;
}

/** Makes a block that has stopped growing one row again */
export function compactMessageBlock({ blockId }: { blockId: IdOf }): void {
  const children = childrenOf([blockId]);
  const hasEntries = children.entries.has(blockId);
  if (!hasEntries && !children.segments.has(blockId)) return;
  write(blockId).set('props', wholeProps(children, blockId, propsOf(blockId)));
  if (hasEntries) write(blockId).set(DETAILS, entryDetailsOf(blockId));
  discardSegments(blockId);
  discardEntries(blockId);
}

const propsOf = (blockId: IdOf): Props => (query.ids(blockId).pickOne(['props'] as const)?.props ?? {}) as Props;

/** Has a message's blocks go as it goes: a row takes none along that it holds */
export function discardBlocks(messageId: IdOf, how: 'trash' | 'destroy'): void {
  for (const { target: id } of query.ids(messageId).outEdges('has_block', 'Block')) {
    discardSegments(id);
    discardEntries(id);
    if (how === 'trash') write(id).trash();
    else write(id).destroy();
  }
}

function discardSegments(blockId: IdOf): void {
  for (const { target } of query.ids(blockId).outEdges('has_text', 'BlockText')) discard(blockId, 'has_text', target);
}

function discardEntries(blockId: IdOf): void {
  for (const { target } of query.ids(blockId).outEdges('has_entry', 'ToolEntry')) discard(blockId, 'has_entry', target);
}

function discard(blockId: IdOf, kind: 'has_text' | 'has_entry', id: IdOf): void {
  write(blockId).unlink(kind, id);
  write(id).destroy();
}
