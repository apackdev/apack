// The scripts there are: what the packs ship, and what the user wrote or made of those.
import type { ParamSchema, ParamsSchema, ScriptScope } from '@apackdev/sdk/define';

/** What a script is, wherever it came from */
export interface ScriptFields {
  kind: 'action' | 'prompt';
  label: string;
  description?: string;
  category: string;
  params: ParamsSchema;
  /** What it answers, or for a prompt what the model does */
  output?: ParamSchema;
  /** The body of a function that has a script's names in scope */
  code: string;
}

/** A script that a pack ships, by `<pack>/<id>` */
export interface ShippedScript extends ScriptFields {
  id: string;
  run(scope: ScriptScope): unknown;
}

/** A script of the user's. One made of a shipped one takes its place, and keeps the code it started from */
export interface ScriptRow extends ScriptFields {
  id: string;
  overrides?: { id: string; code: string };
}

export interface ScriptItem extends ScriptFields {
  /** What a flow names it by: a shipped one keeps its id when the user edits it */
  id: string;
  origin: 'shipped' | 'edited' | 'own';
  /** The user's row, where there is one */
  rowId?: string;
  /** Of an edited one: the code the user started from, and what the pack ships now */
  startedFrom?: string;
  shipped?: ShippedScript;
}

/** Every script, by label. An edited one whose pack is off stays, as one of the user's own, under the id flows know it by */
export function scriptItems(shipped: readonly ShippedScript[], rows: readonly ScriptRow[]): ScriptItem[] {
  const edited = new Map(rows.flatMap((row) => (row.overrides ? [[row.overrides.id, row] as const] : [])));
  const fromPacks = shipped.map((script): ScriptItem => {
    const row = edited.get(script.id);
    return row
      ? { ...fieldsOf(row), id: script.id, origin: 'edited', rowId: row.id, startedFrom: row.overrides!.code, shipped: script }
      : { ...fieldsOf(script), id: script.id, origin: 'shipped', shipped: script };
  });
  const isShipped = new Set(shipped.map(({ id }) => id));
  const own = rows
    .filter(({ overrides }) => !overrides || !isShipped.has(overrides.id))
    .map((row): ScriptItem => ({ ...fieldsOf(row), id: row.overrides?.id ?? row.id, origin: 'own', rowId: row.id }));
  return [...fromPacks, ...own].toSorted((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
}

export const fieldsOf = ({ kind, label, description, category, params, output, code }: ScriptFields): ScriptFields => ({
  kind,
  label,
  ...(description !== undefined && { description }),
  category,
  params,
  ...(output !== undefined && { output }),
  code,
});
