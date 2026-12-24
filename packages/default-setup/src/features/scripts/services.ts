// What scripts call as `services.data` and `services.scripts`.
import type { IdOf } from '@apackdev/sdk/define';
import { WRITE_HELPER_NAMES } from '@apackdev/sdk/database-console';
import { transact, untypedCreate, untypedQuery, untypedUpdate, untypedWrite } from '@apackdev/sdk/ears';
import { untypedAsk } from '@apackdev/sdk/events';
import { findScripts, servicesFor } from './find.ts';
import { runScript, type ScriptRunOptions } from './run/run.ts';

/** The app's own console, which writes and runs queries for the Developer page too */
const CONSOLE = 'host/developer';

/**
 * The app's data: rows of any type, by its name. What a call writes is kept once it returns; what is written in one
 * `transact` is kept together, or not at all when that throws
 */
export const data = {
  /** `services.data.query('Thread').where('status', 'open').pickAll()` */
  query: untypedQuery,
  /** Creates a row, and answers its id */
  create: (type: string, fields: Record<string, unknown>): IdOf => transact(() => untypedCreate(type, fields).id()),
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
  /**
   * What a question in words finds, with the query that was written for it: by the user's agent, or by `model` with their API
   * key. `const { rows } = await services.data.ask('Which threads are open?', { signal })`
   */
  async ask(question: string, { model, signal }: { model?: string; signal?: AbortSignal } = {}): Promise<{ query: string; rows: unknown }> {
    const written = await untypedAsk(CONSOLE, 'writeCode', { kind: 'query', words: question, model }, { signal });
    if (!written.ok) throw new Error(`Couldn't write a query: ${written.failure.message}`);
    const query = String(written.value).trim();
    const ran = await untypedAsk(CONSOLE, 'runCode', { kind: 'query', code: query }, { signal });
    if (ran.ok) return { query, rows: (ran.value as { result?: unknown }).result ?? null };
    const { message } = ran.failure;
    const missing = /^(\w+) is not defined/.exec(message)?.[1];
    const why =
      missing && WRITE_HELPER_NAMES.includes(missing) ? `it would change data (${missing}), and a question can only read` : message;
    throw new Error(`The query written for this question failed: ${why}\n\n${query}`);
  },
};

export const scripts = {
  /**
   * Runs another script, by its id or its name: an action does what it does, and a prompt answers its text.
   * `await services.scripts.run('Notify', { title: 'Done' }, { signal })`
   */
  async run(name: string, params: Readonly<Record<string, unknown>> = {}, options?: ScriptRunOptions): Promise<unknown> {
    const found = findScripts().filter(({ id, label }) => id === name || label === name);
    if (found.length !== 1) {
      throw new Error(
        found.length === 0 ? `There is no script named "${name}"` : `Several scripts are named "${name}". Use the ID of one instead`,
      );
    }
    return runScript(found[0]!, params, servicesFor, options);
  },
};
