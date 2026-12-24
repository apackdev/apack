// Finds a program of the user's machine: the one they set, else where its installers put it, else on the PATH.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

export interface Program {
  /** What it is run by where it is on the PATH */
  readonly command: string;
  /**
   * Where its installers put it, the first that exists being taken. One may start with `~` or `%A_VARIABLE%`, and have a
   * `*` for a folder named by a version, of which the newest is tried first
   */
  readonly places: Readonly<Record<'win32' | 'unix', readonly string[]>>;
}

/**
 * The path to run it by: the one the user set, else where it is installed, else its command, for the PATH to answer. Whether
 * it is there is known by starting it, whose failure names what was tried.
 */
export function findProgram({ command, places }: Program, set?: string): string {
  const installed = () => places[process.platform === 'win32' ? 'win32' : 'unix'].flatMap(expand).find((place) => fs.existsSync(place));
  return set?.trim() || installed() || command;
}

/** The paths a place names on this machine: none where it needs a variable that is not set */
function expand(place: string): string[] {
  let known = true;
  const filled = place.replace(/^~(?=[\\/])/, os.homedir()).replace(/%(\w+(?:\(x86\))?)%/g, (_, name: string) => {
    const value = process.env[name];
    known &&= !!value;
    return value ?? '';
  });
  if (!known) return [];
  const [before, after] = filled.split('*', 2);
  if (after === undefined) return [path.normalize(filled)];
  try {
    return fs
      .readdirSync(before)
      .filter((name) => name.startsWith('v'))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))
      .map((version) => path.join(before, version, after));
  } catch {
    return [];
  }
}
