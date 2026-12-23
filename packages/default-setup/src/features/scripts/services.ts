// What scripts call as `services.data` and `services.scripts`.
import type { IdOf } from '@apackdev/sdk/define';
import { transact, untypedCreate, untypedQuery, untypedUpdate, untypedWrite } from '@apackdev/sdk/ears';
import { findScripts, servicesFor } from './find.ts';
import { runScript, type ScriptRunOptions } from './run/run.ts';

/**
 * The app's data: rows of any type, by its name. What a call writes is kept once it returns; what is written in one
 * `transact` is kept together, or not at all when that throws
 */
export const data = {
  /** `services.data.query('Thread').where('status', 'open').pickAll()` */
  query: untypedQuery,
  /** Creates a row, and answers its id */
  create: (type: string, fields: Record<string, unknown>): string => transact(() => untypedCreate(type, fields).id()),
  /** Changes the fields given and no other. `null` clears one that may be absent */
  update(id: string, changes: Record<string, unknown>): void {
    transact(() => untypedUpdate(id as IdOf, changes));
  },
  /** Deletes a row, and every link to it or from it */
  remove(id: string): void {
    transact(() => untypedWrite(id as IdOf).destroy());
  },
  /** Writes what else there is of a row, its links for one: `services.data.write(id, (row) => row.link('part_of', list))` */
  write(id: string, change: (row: ReturnType<typeof untypedWrite>) => void): void {
    transact(() => change(untypedWrite(id as IdOf)));
  },
  transact,
};

export const scripts = {
  /**
   * Runs another script, by its id or its name: an action does what it does, and a prompt answers its text.
   * `await services.scripts.run('Notify', { title: 'Done' }, { signal })`
   */
  async run(name: string, params: Readonly<Record<string, unknown>> = {}, options?: ScriptRunOptions): Promise<unknown> {
    const found = findScripts().filter(({ id, label }) => id === name || label === name);
    if (found.length !== 1) {
      throw new Error(found.length === 0 ? `There is no script "${name}"` : `Several scripts are called "${name}": name one by its id`);
    }
    return runScript(found[0]!, params, servicesFor, options);
  },
};
