// apack db repl: console code line by line, on the data dir's database
import type { AppDatabase } from '@apackdev/host/database';
import * as readline from 'node:readline/promises';
import { runQueryCode, runTransactionCode } from '@apackdev/sdk/services';
import {
  ALLOW_RUNNING_APP_OPTION,
  ALLOW_RUNNING_APP_USAGE,
  connectRunningAppTransactions,
  consoleScope,
  openTarget,
  parseDbArgs,
  TARGET_USAGE,
  withDatabase,
  type DbIo,
} from './target.ts';

import { toPretty } from './output.ts';

/**
 * What the database refuses with once another process changed its schema or replaced its data after this one opened it: the
 * app did, as it may on starting again. Nothing was written, and what the session had read is gone
 */
const CHANGED_UNDER_IT: readonly unknown[] = ['SCHEMA_CHANGED', 'DATA_REPLACED'];

const OPTIONS = {
  write: { type: 'boolean', default: false },
  ...ALLOW_RUNNING_APP_OPTION,
} as const;

export const REPL_USAGE = [
  'Usage: apack db repl [--write] [options]',
  '',
  'Runs each line you enter as query code (with --write, as transaction code) and prints its result. A line is a',
  'function body: `return query.of(EARS.Entity.Thread).count()`. .exit (or Ctrl+D) closes the database and exits.',
  "With --write while apack is running, routes each line through the running app's local tool socket.",
  '',
  'Options:',
  '  --write                Transaction code: the write helpers too. Each line is saved',
  ALLOW_RUNNING_APP_USAGE,
  TARGET_USAGE,
].join('\n');

export async function dbRepl(args: string[], io: DbIo, input: NodeJS.ReadableStream = process.stdin): Promise<void> {
  const { values, positionals, target } = parseDbArgs(args, OPTIONS, REPL_USAGE);
  if (positionals.length > 0) throw new Error(`Unexpected argument ${positionals[0]}\n\n${REPL_USAGE}`);
  const write = values.write as boolean;
  const allowRunningApp = values['allow-running-app'] as boolean;

  if (write && !allowRunningApp) {
    const routed = await connectRunningAppTransactions(target, io);
    if (routed) {
      const lines = readline.createInterface({ input, terminal: false });
      io.err('Transaction code, one line at a time; .exit to quit');
      try {
        for await (const line of lines) {
          const code = line.trim();
          if (code === '.exit') break;
          if (!code) continue;
          try {
            const answer = await routed.execute(code);
            io.out(toPretty(answer));
          } catch (error) {
            io.err(`Error: ${(error as Error).message}`);
          }
        }
      } finally {
        lines.close();
        await routed.close();
      }
      return;
    }
  }

  const open = () => openTarget(target, { changes: write ? 'rows' : 'nothing', command: 'repl', allowRunningApp }, io);
  let db = await open();
  let dbClosed = false;
  let scope = consoleScope(db);
  const run = write ? runTransactionCode : runQueryCode;
  const lines = readline.createInterface({ input, terminal: false });
  io.err(`${write ? 'Transaction' : 'Query'} code, one line at a time; .exit to quit`);
  const session: AppDatabase = {
    ...db,
    close: () => {
      if (dbClosed) return;
      dbClosed = true;
      db.close();
    },
  };
  await withDatabase(session, async () => {
    try {
      for await (const line of lines) {
        const code = line.trim();
        if (code === '.exit') break;
        if (!code) continue;
        try {
          let answer;
          try {
            answer = await run(code, scope);
          } catch (error) {
            const { cause } = error as { cause?: { code?: unknown } };
            if (!CHANGED_UNDER_IT.includes(cause?.code)) throw error;
            dbClosed = true;
            db.close();
            try {
              db = await open();
              dbClosed = false;
            } catch (reopenError) {
              io.err(`Error: ${(reopenError as Error).message}`);
              break;
            }
            scope = consoleScope(db);
            answer = await run(code, scope);
          }
          io.out(toPretty(answer));
        } catch (error) {
          io.err(`Error: ${(error as Error).message}`);
        }
      }
    } finally {
      lines.close();
    }
  });
}
