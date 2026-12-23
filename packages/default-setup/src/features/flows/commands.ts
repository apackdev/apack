// What can be done with flows. A shipped one is code: turning it on or changing it makes a row that takes its place, and
// keeps the document it was made from.
import type { CommandScope, FlowDefinition, FlowDocument } from '@apackdev/sdk/define';
import { errorMessage, isEqual } from '@apackdev/sdk/utils/pure';
import { create, now, update, write } from '#features/scripts/doors.ts';
import { takeIn, writeExport, type ImportArgs, type ImportRefusals } from '#features/scripts/files.ts';
import { isShippedId } from '#features/scripts/model/parse.ts';
import type { Flow } from './next/entities.ts';
import { findFlow, findFlows } from './find.ts';
import { documentOf, type FlowItem } from './model/items.ts';
import { flowFile, flowsIn } from './model/transfer.ts';

type Refuse<Kind extends string> = Pick<CommandScope<Kind>, 'refuse'>;

/** Makes a flow, which is off until it is turned on */
export const add = ({ document }: { document: FlowDocument }): string => create('Flow', documentOf(document)).id();

/**
 * Stores a flow whole, over the revision it was made from, and answers the new one. Changed by somebody else since, it is
 * refused, and nothing of theirs is lost
 */
export function save(
  { id, document, revision }: { id: string; document: FlowDocument; revision: number },
  { refuse }: CommandScope<'not-found' | 'changed'>,
): number {
  const flow = flowBy(id, { refuse });
  if (flow.revision !== revision) throw refuse('changed', 'This flow was changed somewhere else');
  return store(flow, document);
}

export function setEnabled({ id, enabled }: { id: string; enabled: boolean }, scope: CommandScope<'not-found'>): void {
  update(rowOf(flowBy(id, scope)), { enabled });
}

/** Copies a flow, off, and answers the id of the copy */
export function duplicate({ id }: { id: string }, scope: CommandScope<'not-found'>): string {
  const document = documentOf(flowBy(id, scope));
  return add({ document: { ...document, label: `${document.label} (copy)` } });
}

export function rename({ id, label }: { id: string; label: string }, scope: CommandScope<'not-found'>): void {
  const flow = flowBy(id, scope);
  store(flow, { ...documentOf(flow), label });
}

/** Deletes flows of the user's own, and makes those they changed what their packs ship again, on if they were */
export function remove({ ids }: { ids: string[] }): void {
  for (const flow of findFlows()) {
    const { id, origin, enabled, rowId, shipped } = flow;
    if (!rowId || origin === 'shipped' || !ids.includes(id)) continue;
    if (enabled && shipped) store(flow, shipped, shipped);
    else write(rowId).destroy();
  }
}

/**
 * Takes in the flows of these files, all of them or none, and answers their ids. Each goes where it came from: under its own
 * id, or over the shipped flow it was made from. A new one is off
 */
export function importFiles(args: ImportArgs, scope: CommandScope<ImportRefusals>): string[] {
  const { ids, news } = takeIn(args, flowsIn, findFlows(), (file, there) => isEqual(documentOf(file), documentOf(there)), scope);
  for (const { file, now: there } of news) {
    if (there) store(there, file);
    // Its pack isn't here, so what it was made from isn't known: all of it is the user's
    else if (isShippedId(file.id)) create('Flow', { ...documentOf(file), overrides: { id: file.id, label: '', triggers: [] } });
    else create('Flow', { id: file.id as Flow['id'], ...documentOf(file) });
  }
  return ids;
}

/** Writes each as a file of its own into a folder */
export async function exportTo({ ids, folder }: { ids: string[]; folder: string }, { refuse }: CommandScope<'unwritable'>): Promise<void> {
  try {
    for (const flow of findFlows()) if (ids.includes(flow.id)) await writeExport(folder, flow, flowFile(flow));
  } catch (error) {
    throw refuse('unwritable', errorMessage(error));
  }
}

function flowBy(id: string, { refuse }: Refuse<'not-found'>): FlowItem {
  const flow = findFlow(id);
  if (!flow) throw refuse('not-found', 'That flow was deleted');
  return flow;
}

/** The row of a flow, made for a shipped one that has none yet */
const rowOf = (flow: FlowItem): Flow['id'] =>
  flow.rowId ?? create('Flow', { ...documentOf(flow), overrides: shippedAs(flow.id, flow) }).id();

const shippedAs = (id: string, document: FlowDocument): FlowDefinition => ({ id, ...documentOf(document) });

/** `start` is what the pack ships now, for a flow that is made of it, however long ago it was turned on */
function store(
  flow: FlowItem,
  document: FlowDocument,
  start: FlowDocument | undefined = flow.origin === 'shipped' ? flow : undefined,
): number {
  // By the time, so none is used twice, even where a row that counted them is gone
  const revision = Math.max(now(), flow.revision + 1);
  update(rowOf(flow), {
    // What the document doesn't have, the flow no longer has
    description: null,
    ...documentOf(document),
    revision,
    ...(start && { overrides: shippedAs(flow.id, start) }),
  });
  return revision;
}
