// The scripts there are: what the packs ship, and what the user wrote or made of those.
import type { ScriptManifest } from '@apackdev/sdk/framework';
import type { Script } from '../entities.ts';

/** What a script is, wherever it came from */
export type ScriptFields = Pick<Script, 'kind' | 'label' | 'description' | 'category' | 'params' | 'output' | 'code'>;

/** What is stored of one. One made of a shipped script takes its place, and keeps the code it started from */
export type ScriptRow = ScriptFields & Pick<Script, 'id' | 'overrides' | 'updatedAt'>;

export interface ScriptItem extends ScriptFields {
  /** What a flow names it by: a shipped one keeps its id when the user edits it */
  id: string;
  origin: 'shipped' | 'edited' | 'own';
  /** The user's row, where there is one, and when it was last changed */
  rowId?: ScriptRow['id'];
  updatedAt?: number;
  /** Of an edited one: the code the user started from, and what the pack ships now */
  startedFrom?: string;
  shipped?: ScriptFields;
}

/**
 * Every script, by label. `shipped` are by `<pack>/<id>`. An edited one whose pack is off stays, as one of the user's own,
 * under the id that flows know it by
 */
export function scriptItems(shipped: readonly ScriptManifest[], rows: readonly ScriptRow[]): ScriptItem[] {
  const edited = new Map(rows.flatMap((row) => (row.overrides ? [[row.overrides.id, row] as const] : [])));
  const fromPacks = shipped.map((script): ScriptItem => {
    const row = edited.get(script.id);
    return row
      ? { ...fieldsOf(row), id: script.id, origin: 'edited', ...rowOf(row), startedFrom: row.overrides!.code, shipped: fieldsOf(script) }
      : { ...fieldsOf(script), id: script.id, origin: 'shipped' };
  });
  const isShipped = new Set(shipped.map(({ id }) => id));
  const own = rows
    .filter(({ overrides }) => !overrides || !isShipped.has(overrides.id))
    .map((row): ScriptItem => ({ ...fieldsOf(row), id: row.overrides?.id ?? row.id, origin: 'own', ...rowOf(row) }));
  return [...fromPacks, ...own].toSorted((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
}

const rowOf = ({ id, updatedAt }: ScriptRow): Pick<ScriptItem, 'rowId' | 'updatedAt'> => ({ rowId: id, updatedAt });

/** A script without what is known of it beside: where it came from, and its row */
export const fieldsOf = ({ kind, label, description, category, params, output, code }: Readonly<ScriptFields>): ScriptFields => ({
  kind,
  label,
  ...(description !== undefined && { description }),
  category,
  params,
  ...(output !== undefined && { output }),
  code,
});
