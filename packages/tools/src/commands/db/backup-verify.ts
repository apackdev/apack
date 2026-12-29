import * as path from 'node:path';
import { parseArgs } from 'node:util';
import { readBackup } from '@apackdev/host/backup';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import type { DbIo } from './target.ts';

export const VERIFY_USAGE = 'Usage: apack db backup verify <dir> [--json]';

/** What the backup in `dir` holds, all of what it was made with. A restore takes one that lost some of it, or that has more, when it is told to */
export function verifyBackup(dir: string) {
  const contents = readBackup(dir);
  if (contents.unknownDatabases.length) throw new Error(`This apack has no store for ${contents.unknownDatabases.join(', ')}`);
  if (contents.missing.length) throw new Error(`The backup was made with ${contents.missing.join(', ')}, which it has no more`);
  return { valid: true, path: dir, ...contents };
}

export async function dbBackupVerify(args: string[], io: DbIo): Promise<void> {
  const { values, positionals } = parseArgs({ args, options: { json: { type: 'boolean' } }, allowPositionals: true, strict: true });
  if (positionals.length !== 1) throw new Error(VERIFY_USAGE);
  const dir = path.resolve(positionals[0]!);
  let result;
  try {
    result = verifyBackup(dir);
  } catch (error) {
    if (values.json) io.out(JSON.stringify({ valid: false, path: dir, error: errorMessage(error) }));
    throw error;
  }
  if (values.json) io.out(JSON.stringify(result));
  else
    io.out(
      `Valid backup: ${result.path}\nHolds: ${result.parts.join(', ')}${result.appVersion ? `\nApp version: ${result.appVersion}` : ''}`,
    );
}
