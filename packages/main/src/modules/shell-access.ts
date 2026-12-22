// What this process hands to the OS on a window's word: a URL for the user's browser, a file for its default app.
// A window renders what the user wrote, what a model answered and what a pack's frontend built, so a request arriving
// here is untrusted whatever asked for it, and these two rules are where that is decided — not a list of approved
// sites, which would either block the links people actually open or grow until it approves everything.
//
// @see https://www.electronjs.org/docs/latest/tutorial/security#14-do-not-use-openexternal-with-untrusted-content
import { shell } from 'electron';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { URL } from 'node:url';
import { summarizeUrl, webUrlProblem } from '@apackdev/sdk/utils/pure';

/**
 * Why `url` isn't a link to open in the user's browser, or undefined when it is.
 *
 * The scheme and credential rules are shared with the in-app tab (`webUrlProblem`), because the same
 * untrusted text reaches both doors and a rule written twice is a rule one door loses (S4). What is this
 * door's alone is the help host, which addresses an article inside the app and not a site.
 */
export function externalUrlProblem(url: string): string | undefined {
  const problem = webUrlProblem(url);
  if (problem) return problem;
  if (new URL(url).hostname === 'help.apack.invalid') return 'it addresses an internal help article';
  return undefined;
}

/**
 * Extensions a system runs, installs or follows somewhere else rather than opens, whichever system it is: a file arrives
 * from anywhere, and one that is only text here is refused too rather than asked which machine this is.
 */
const RUNS_ON_OPEN = new Set([
  // macOS. An `.app` or a `.workflow` is a folder, and runs; an `.inetloc` or a `.fileloc` opens the address in it
  '.app',
  '.command',
  '.tool',
  '.terminal',
  '.workflow',
  '.action',
  '.scpt',
  '.scptd',
  '.applescript',
  '.osax',
  '.pkg',
  '.mpkg',
  '.prefpane',
  '.saver',
  '.mobileconfig',
  '.inetloc',
  '.fileloc',
  '.webloc',
  // Windows
  '.exe',
  '.com',
  '.bat',
  '.cmd',
  '.pif',
  '.scr',
  '.cpl',
  '.msc',
  '.msi',
  '.msp',
  '.mst',
  '.msix',
  '.msixbundle',
  '.appx',
  '.appxbundle',
  '.appinstaller',
  '.application',
  '.appref-ms',
  '.gadget',
  '.hta',
  '.chm',
  '.reg',
  '.inf',
  '.lnk',
  '.url',
  '.scf',
  '.ps1',
  '.psm1',
  '.vb',
  '.vbs',
  '.vbe',
  '.js',
  '.jse',
  '.ws',
  '.wsf',
  '.wsh',
  // Linux
  '.desktop',
  '.appimage',
  '.run',
  // Wherever their interpreter is installed
  '.jar',
  '.jnlp',
  '.sh',
  '.bash',
  '.zsh',
  '.csh',
  '.ksh',
  '.fish',
  '.py',
  '.pyw',
  '.pyz',
  '.pl',
  '.rb',
]);

/** The extension a system goes by: Windows drops the dots and spaces that trail a name, so `setup.exe.` is `setup.exe` */
const extensionOf = (filePath: string) => path.extname(filePath.replace(/[. ]+$/, '')).toLowerCase();

/**
 * Why `filePath` isn't a file to hand to its default app, or undefined when it is. A link is judged by its own name and
 * by the file it leads to, which is the one the system opens. With no extension the system goes by the file, and macOS
 * runs an executable one in Terminal.
 */
export async function openablePathProblem(filePath: string): Promise<string | undefined> {
  if (!filePath) return 'it is empty';
  const runs = 'the system would run it rather than open it';
  if (RUNS_ON_OPEN.has(extensionOf(filePath))) return runs;
  try {
    const target = await fs.realpath(filePath);
    if (RUNS_ON_OPEN.has(extensionOf(target))) return runs;
    const stats = await fs.stat(target);
    if (stats.isFile() && !extensionOf(target) && (stats.mode & 0o111) !== 0) return runs;
  } catch {
    return 'there is no such file';
  }
  return undefined;
}

/** Opens `url` in the user's browser, or refuses it, saying which host was asked for and why it was refused */
export async function openExternalUrl(url: string): Promise<void> {
  const problem = externalUrlProblem(url);
  if (problem) {
    console.warn(`[shell] Refused to open "${summarizeUrl(url)}": ${problem}`);
    return;
  }
  await shell.openExternal(url);
}

/** Opens `filePath` with its default application, or refuses it */
export async function openFilePath(filePath: string): Promise<void> {
  const problem = await openablePathProblem(filePath);
  if (problem) {
    console.warn(`[shell] Refused to open "${filePath}": ${problem}`);
    return;
  }
  const failure = await shell.openPath(filePath);
  if (failure) throw new Error(failure);
}
