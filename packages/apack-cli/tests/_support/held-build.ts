// A build that waits, for a spec that does something while one runs: the pack's content compiler says it started and goes
// on when it is let. It waits without giving the thread back, as a module that never returns does, so a signal ends the
// build only where nothing listens for it. Both files are in the pack's work folder, which is no input of a build.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { settles } from '@apackdev/sdk/testing/waiting';

/** The source of that compiler, which writes no rows */
export const HELD_COMPILER = `import { existsSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
export default ({ packDir }: { packDir: string }) => {
  const at = (name: string) => join(packDir, '.apack', name);
  writeFileSync(at('starting'), String(process.pid));
  renameSync(at('starting'), at('started'));
  const pause = new Int32Array(new SharedArrayBuffer(4));
  while (!existsSync(at('go'))) Atomics.wait(pause, 0, 0, 20);
  return [];
};
`;

/** Resolves once the build of the pack at `root` waits, with the id of its process */
export async function buildHeld(root: string): Promise<number> {
  const started = path.join(root, '.apack', 'started');
  await settles(() => fs.accessSync(started));
  return Number(fs.readFileSync(started, 'utf8'));
}

export const letBuildGo = (root: string): void => fs.writeFileSync(path.join(root, '.apack', 'go'), '');
