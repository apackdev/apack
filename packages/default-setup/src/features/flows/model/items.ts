// The flows there are: what the packs ship, and what the user made or changed of those.
import type { FlowDefinition, FlowDocument } from '@apackdev/sdk/define';
import { isEqual } from '@apackdev/sdk/utils/pure';

/**
 * A flow of the user's. One made of a shipped one takes its place, and keeps the document it started from: while the two
 * are the same, all the user did was turn it on, and what the pack ships goes on being what runs
 */
export interface FlowRow extends FlowDocument {
  id: string;
  enabled: boolean;
  /** One more with each change, so an editor can tell that what it started from is no longer what is there */
  revision: number;
  overrides?: FlowDocument & { id: string };
}

export interface FlowItem extends FlowDocument {
  /** What its runs and other flows name it by: a shipped one keeps its id when the user changes it */
  id: string;
  origin: 'shipped' | 'edited' | 'own';
  enabled: boolean;
  /** 0 where nothing is stored */
  revision: number;
  /** The user's row, where there is one */
  rowId?: string;
  /** Of an edited one: the document the user started from, and what the pack ships now */
  startedFrom?: FlowDocument;
  shipped?: FlowDocument;
}

/**
 * Every flow, by label. One that was edited stays when its pack is off, as one of the user's own, under the id its runs and
 * other flows know it by. One that was only turned on goes with its pack, and comes back on with it
 */
export function flowItems(shipped: readonly FlowDefinition[], rows: readonly FlowRow[]): FlowItem[] {
  const changed = new Map(rows.flatMap((row) => (row.overrides ? [[row.overrides.id, row] as const] : [])));
  const fromPacks = shipped.map((flow): FlowItem => {
    const row = changed.get(flow.id);
    const document = documentOf(flow);
    if (!row) return { ...document, id: flow.id, origin: 'shipped', enabled: false, revision: 0 };
    if (!isEdited(row)) return { ...document, ...stored(row), id: flow.id, origin: 'shipped' };
    return {
      ...documentOf(row),
      ...stored(row),
      id: flow.id,
      origin: 'edited',
      startedFrom: documentOf(row.overrides!),
      shipped: document,
    };
  });
  const isShipped = new Set(shipped.map(({ id }) => id));
  const own = rows
    .filter((row) => !row.overrides || (!isShipped.has(row.overrides.id) && isEdited(row)))
    .map((row): FlowItem => ({ ...documentOf(row), ...stored(row), id: row.overrides?.id ?? row.id, origin: 'own' }));
  return [...fromPacks, ...own].toSorted((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
}

const stored = ({ id, enabled, revision }: FlowRow) => ({ rowId: id, enabled, revision });
const isEdited = (row: FlowRow): boolean => row.overrides !== undefined && !isEqual(documentOf(row), documentOf(row.overrides));

export const documentOf = ({ label, description, triggers }: FlowDocument): FlowDocument => ({
  label,
  ...(description !== undefined && { description }),
  triggers,
});
