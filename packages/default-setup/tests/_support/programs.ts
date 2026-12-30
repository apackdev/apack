// The programs of the tests' own, which the app starts in the place of others.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/** Where each was written, by where it is from */
const written = new Map<string, string>();
let folder: string | undefined;

/**
 * Puts the one that is at `source` at `to` as well. It runs on the Node this runs on, whatever starts it. macOS looks into a program
 * file as that is started for the first time, which takes four times as long as to run it (125 ms to 32, 2026-12-30). So each is
 * written once for all the places it is put, and is the same file in them, which nobody may write to
 */
export function placeProgram(source: URL, to: string): void {
  let program = written.get(source.href);
  if (program === undefined) {
    program = path.join((folder ??= madeForNow()), `${written.size}.mjs`);
    fs.writeFileSync(program, fs.readFileSync(source, 'utf8').replace(/^#!.*/, `#!${process.execPath}`), { mode: 0o500 });
    written.set(source.href, program);
  }
  try {
    fs.linkSync(program, to);
  } catch {
    // On another volume it can only be a file of its own
    fs.copyFileSync(program, to);
  }
}

function madeForNow(): string {
  const made = fs.mkdtempSync(path.join(os.tmpdir(), 'programs-'));
  process.once('exit', () => fs.rmSync(made, { recursive: true, force: true }));
  return made;
}
