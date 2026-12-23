/** A subcommand of the CLI, run once: its output as text (`run`), or parsed as the JSON it prints (`runJson`) */

import { execOnce, type ExecOnceOptions } from './runner.ts';
import { ClaudeProtocolError } from './errors.ts';

export type SubcommandOptions = ExecOnceOptions;

/** Run a subcommand, return trimmed stdout. */
export async function run(args: readonly string[], opts: SubcommandOptions = {}): Promise<string> {
  const { stdout } = await execOnce(args, opts);
  return stdout.trim();
}

/** Run a subcommand and `JSON.parse` its stdout. Throws on parse failure. */
export async function runJson<T = unknown>(args: readonly string[], opts: SubcommandOptions = {}): Promise<T> {
  const raw = await run(args, opts);
  try {
    return JSON.parse(raw) as T;
  } catch (err) {
    throw new ClaudeProtocolError(`expected JSON from \`claude ${args.join(' ')}\``, raw, err);
  }
}
