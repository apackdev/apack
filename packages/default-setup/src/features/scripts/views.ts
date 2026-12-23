import { findScript, findScripts } from './find.ts';
import type { ScriptItem } from './model/items.ts';

/** A script as a list or a form shows it */
export type ScriptSummary = Omit<ScriptItem, 'code' | 'startedFrom' | 'shipped'>;

export const all = (): ScriptSummary[] =>
  findScripts().map(({ code: _code, startedFrom: _from, shipped: _shipped, ...summary }) => summary);

export const byId = ({ id }: { id: string }): ScriptItem | null => findScript(id) ?? null;
