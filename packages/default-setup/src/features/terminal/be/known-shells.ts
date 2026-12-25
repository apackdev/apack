// Which shells this machine will start, and why that is a question with a derived answer.
//
// **A shell can arrive as data.** A restored terminal spawns the `shell` its row holds, and a row is data: a
// console over the database writes one, `apack db exec` writes one, and restoring a backup replaces the whole
// store with no row-level validation. "Import a backup someone sent you" is enough to turn a stored string into
// an executable at the next boot. So such a shell has to be checked against something that is not itself.
//
// **The answer the system already has is `/etc/shells`.** It is what `chsh` validates against, so it covers
// fish, nushell and a Homebrew bash without anyone enumerating them, and it moves when the user installs a
// shell rather than when this file is edited. Beside it, the user's own `$SHELL`, which is theirs by
// definition and is what an unconfigured terminal starts.
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';

/** Where POSIX records the shells a user may be given. Windows has no equivalent, and no `$SHELL` either. */
const ETC_SHELLS = '/etc/shells';

/**
 * The shells Windows has a name for, each one resolved before it counts.
 *
 * **Measured on a stock Windows Server 2025 image, 2026-11-07**: `powershell.exe` and `cmd.exe` are in
 * System32, `wsl.exe` is there too, and `pwsh.exe` and `bash.exe` are absent — PowerShell 7 and Git Bash are
 * separate installs.
 *
 * So it is a list of **names**, not paths, and a name only counts once the machine resolves it — which is what
 * keeps this the same kind of answer as `/etc/shells`: what this machine will start, rather than what
 * somebody typed into this file. A path whose basename is one of these but which resolves somewhere else is
 * refused, since `C:\evil\cmd.exe` is exactly the stored string this is for.
 */
const WINDOWS_SHELLS = ['powershell.exe', 'pwsh.exe', 'cmd.exe', 'bash.exe', 'wsl.exe'];

/** Where this machine's `PATH` finds `name`, or `undefined` */
function resolvedOnPath(name: string, env: NodeJS.ProcessEnv): string | undefined {
  const dirs = (env.PATH ?? env.Path ?? '').split(path.win32.delimiter).filter(Boolean);
  for (const dir of dirs) {
    const candidate = path.win32.join(dir, name);
    try {
      if (fs.statSync(candidate).isFile()) return candidate;
    } catch {
      /* not here */
    }
  }
  return undefined;
}

/**
 * The shell an unconfigured terminal starts: the user's own.
 *
 * Not validated against anything, because there is nothing above it to validate against — it is the login
 * shell the OS gave them, and a terminal that refused it would be refusing the user's own machine.
 */
export function defaultShell(platform: NodeJS.Platform = process.platform, env = process.env): string {
  if (platform === 'win32') return 'powershell.exe';
  return env.SHELL || '/bin/sh';
}

/**
 * The shells this machine lists, read once: `shellIsKnown` asks on every create, restart, adopt and restored row.
 * Memoised by path, so the specs' own file is still answered for: they pass `file`.
 */
const listed = new Map<string, string[]>();
export function listedShells(file = ETC_SHELLS): string[] {
  const held = listed.get(file);
  if (held) return held;
  const shells = readListedShells(file);
  listed.set(file, shells);
  return shells;
}

/** Every shell the file lists now, without comments and blank lines; none when there is no such file */
function readListedShells(file = ETC_SHELLS): string[] {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  return text
    .split('\n')
    .map((line) => line.replace(/#.*$/, '').trim())
    .filter((line) => line.length > 0);
}

/** Whether `shell` is one this machine will start */
export function shellIsKnown(
  shell: string,
  options: {
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
    listed?: readonly string[];
    /** Where this machine finds a shell by name; the real one walks `PATH` */
    resolve?: (name: string) => string | undefined;
  } = {},
): boolean {
  const platform = options.platform ?? process.platform;
  const env = options.env ?? process.env;
  const candidate = shell.trim();
  if (candidate.length === 0) return false;
  if (candidate === defaultShell(platform, env)) return true;
  if (platform === 'win32') {
    // **`path.win32`, not `path`**: a Windows path read on a Mac has no separators as far as `node:path` is
    // concerned, so its basename is the whole string, and every shell named by its full path would be refused
    const name = path.win32.basename(candidate).toLowerCase();
    if (!WINDOWS_SHELLS.includes(name)) return false;
    const resolve = options.resolve ?? ((one: string) => resolvedOnPath(one, env));
    const found = resolve(name);
    if (found === undefined) return false;
    // A bare name is what the machine resolved; a full path has to *be* it, or `C:\\evil\\cmd.exe` passes
    return candidate === name || candidate.toLowerCase() === found.toLowerCase();
  }
  const listed = options.listed ?? listedShells();
  return listed.includes(candidate);
}

/**
 * `shell` if this machine will start it, and the user's own shell if it will not.
 *
 * **The fallback is a different value from the one refused**: returning the rejected value is a check that
 * cannot change an outcome.
 */
export function shellToStart(
  shell: string | undefined,
  options: {
    platform?: NodeJS.Platform;
    env?: NodeJS.ProcessEnv;
    listed?: readonly string[];
    resolve?: (name: string) => string | undefined;
  } = {},
): { shell: string; refused?: string } {
  const fallback = defaultShell(options.platform ?? process.platform, options.env ?? process.env);
  if (shell === undefined || shell.trim().length === 0) return { shell: fallback };
  if (shellIsKnown(shell, options)) return { shell: shell.trim() };
  return { shell: fallback, refused: shell };
}

/**
 * `cwd` if it is a directory this user can reach, and their home directory if it is not.
 *
 * The same shape and the same reason: a restored terminal's `cwd` is a stored string, and a directory that
 * is gone, or was never one, is not somewhere to start a shell.
 */
export function directoryToStart(cwd: string | undefined): { cwd: string; refused?: string } {
  const home = os.homedir();
  if (!cwd || cwd.trim().length === 0) return { cwd: home };
  try {
    if (fs.statSync(cwd).isDirectory()) return { cwd };
  } catch {
    /* gone, or not reachable */
  }
  return { cwd: home, refused: cwd };
}

/**
 * What ends a line that is typed for the person, for a shell on `platform`. A terminal on a target names no `shell`.
 *
 * **What the Enter key sends, `\r`.** A line editor takes it as that key, and for what reads its line from the terminal
 * itself, the terminal makes a `\n` of it. A `\n` is a key of its own to a line editor, Ctrl+J: most run the line then
 * too, but not for a person who gave that key another meaning.
 *
 * **Except in a Windows console for any shell but PowerShell**, measured through a real ConPTY on 2026-11-07 and the day
 * after: `cmd` runs a line at `\r\n` alone, while PowerShell takes the line at the `\r` and waits for more at the `\n`, so
 * it shows `>>` and nothing runs.
 *
 * Of what runs on a target nothing is known here, so it is sent `\r` whatever this machine is. `cmd` alone is known not to
 * run a line at it.
 *
 * It belongs to the session rather than to the window, which is why it is computed here and carried on the
 * descriptor: a window has no idea which shell is on the other end.
 */
export function submitFor(shell: string | undefined, platform: NodeJS.Platform = process.platform): string {
  if (platform !== 'win32' || !shell) return '\r';
  const name = path.win32.basename(shell).toLowerCase();
  return name.startsWith('powershell') || name.startsWith('pwsh') ? '\r' : '\r\n';
}
