// Finds a program of the user's machine: at the path they set, where its installers put it, then on the PATH.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import { errorMessage } from '@apackdev/sdk/utils/pure';

export interface Program {
  /** What it is run by where it is on the PATH */
  readonly command: string;
  /**
   * Where its installers put it, the first that exists being taken. One may start with `~` or `%A_VARIABLE%`, and have a
   * `*` for a folder named by a version, of which the newest is tried first
   */
  readonly places: Readonly<Record<'win32' | 'unix', readonly string[]>>;
}

export type ProgramTest = { success: true; resolvedPath: string } | { success: false; error: string };

const found = new Map<string, string>();

/** The path to run it by. One that is nowhere answers with its command, whose start then fails saying so */
export async function findProgram(program: Program, set?: string): Promise<string> {
  const preferred = set?.trim();
  const key = `${program.command}:${preferred ?? ''}`;
  const known = found.get(key);
  if (known) return known;
  const answer = await lookFor(program, preferred);
  found.set(key, answer);
  return answer;
}

/** Looks again for each program the next time it is needed: one was installed, or its path was set */
export function forgetFoundPrograms(): void {
  found.clear();
}

/** Whether a program runs from where `find` says it is, with nothing found earlier taken for it */
export async function testProgram(find: () => Promise<string>): Promise<ProgramTest> {
  forgetFoundPrograms();
  try {
    const resolvedPath = await find();
    await execFileWhileWorking(resolvedPath, ['--version'], { timeout: 10_000 });
    return { success: true, resolvedPath };
  } catch (error) {
    return { success: false, error: errorMessage(error) || 'Command failed' };
  }
}

async function lookFor(program: Program, preferred: string | undefined): Promise<string> {
  if (preferred && path.isAbsolute(preferred) && canRun(preferred)) return preferred;
  const places = program.places[process.platform === 'win32' ? 'win32' : 'unix'].flatMap(expand);
  const installed = places.find((place) => fs.existsSync(place));
  if (installed) return installed;
  const command = preferred && !path.isAbsolute(preferred) ? preferred : program.command;
  try {
    // `timeout` is CPU: a `--version` that is slow only because the machine is busy still answers
    await execFileWhileWorking(command, ['--version'], { timeout: 2000 });
    return command;
  } catch {
    return program.command;
  }
}

function canRun(file: string): boolean {
  try {
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch {
    return false;
  }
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
