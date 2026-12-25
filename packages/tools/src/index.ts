import * as fs from 'node:fs';
import * as path from 'node:path';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { runCommand } from './command-tree.ts';

const pkg = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, '..', 'package.json'), 'utf-8'));

/**
 * Exit quietly when whatever is reading our stdout goes away.
 *
 * `apack profiles | head` closes the pipe under the writer, and an unhandled EPIPE crashes with a stack
 * trace that reads like a failure of the command. Any command that prints more than the pipe's buffer holds
 * can meet it.
 *
 * Only EPIPE: attaching a listener at all stops Node throwing on any stdout error, so anything else would
 * be swallowed silently, which is worse than the crash this prevents. `process.exit` is right here and
 * almost nowhere else — stdout is already closed, so there is nothing left to flush.
 *
 * `scripts/lib/exit-on-epipe.ts` is the same five lines for the repository's own programs, and is not imported: the command
 * is built from this package and those it names.
 */
function exitOnEpipe(): void {
  process.stdout.on('error', (err: NodeJS.ErrnoException) => {
    if (err.code !== 'EPIPE') throw err;
    process.exit(0);
  });
}

async function main() {
  exitOnEpipe();
  const args = process.argv.slice(2);
  const command = args[0];

  if (!command || command === '--help' || command === '-h') {
    await runCommand([]);
    return;
  }

  if (command === '--version' || command === '-v') {
    console.log(pkg.version);
    process.exit(0);
  }

  try {
    await runCommand(args);
  } catch (err) {
    console.error(errorMessage(err));
    process.exit(1);
  }
}

main();
