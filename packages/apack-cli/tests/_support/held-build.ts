// A build that waits, for a spec that does something while one runs: a module of the pack says it started and goes on
// when it is let. It waits without giving the thread back, as a module that never returns does, so a signal ends the
// build only where nothing listens for it. Both files are in the pack's work folder, which is no input of a build.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { settles } from '@apackdev/sdk/testing/waiting';

/** The function that waits. A build runs in its pack's folder */
const HOLD = `import { existsSync, renameSync, writeFileSync } from 'node:fs';
const hold = () => {
  writeFileSync('.apack/starting', String(process.pid));
  renameSync('.apack/starting', '.apack/started');
  const pause = new Int32Array(new SharedArrayBuffer(4));
  while (!existsSync('.apack/go')) Atomics.wait(pause, 0, 0, 20);
};
`;

/** The source of a content compiler that waits, and then writes no rows */
export const HELD_COMPILER = `${HOLD}export default () => {
  hold();
  return [];
};
`;

/** The source of a module that waits where it is imported, and then leaves something open */
export const HELD_MODULE = `${HOLD}hold();
setInterval(() => {}, 1_000);
`;

/** Resolves once the build of the pack at `root` waits, with the id of its process */
export async function buildHeld(root: string): Promise<number> {
  const started = path.join(root, '.apack', 'started');
  await settles(() => fs.accessSync(started));
  return Number(fs.readFileSync(started, 'utf8'));
}

export const letBuildGo = (root: string): void => fs.writeFileSync(path.join(root, '.apack', 'go'), '');
