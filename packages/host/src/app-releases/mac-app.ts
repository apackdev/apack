// An app of ours as it lies on a Mac: what it says it is, who signed it, what runs from it, and who may change it.
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import semver from 'semver';
import { execFileWhileWorking } from '@apackdev/sdk/progress';
import type { AppChannel } from '@apackdev/sdk/utils';
import { holdExclusiveLock, type ExclusiveLock } from '../exclusive-lock.ts';
import { recoverReplacedDir } from '../replace-dir.ts';
import { appIdOf, PRODUCT_NAMES } from './products.ts';

/** Runs one of the system's programs and answers what it printed, which a spec stands in for */
export type RunProgram = (command: string, args: readonly string[], signal?: AbortSignal) => Promise<string>;

export const runProgram: RunProgram = async (command, args, signal) => (await execFileWhileWorking(command, args, { signal })).stdout;

/** What is installed at `appPath` now, or nothing when it is not there or says no version */
export function installedVersion(appPath: string): string | null {
  const plist = path.join(appPath, 'Contents', 'Info.plist');
  if (!fs.existsSync(plist)) return null;
  try {
    const raw = execFileSync('plutil', ['-extract', 'CFBundleShortVersionString', 'raw', plist], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return semver.valid(raw.trim());
  } catch {
    return null;
  }
}

export function bundleExists(appPath: string): boolean {
  try {
    const stat = fs.lstatSync(appPath);
    if (!stat.isDirectory() || stat.isSymbolicLink())
      throw new Error(`${appPath} is not an app directory. Move it aside before continuing.`);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw error;
  }
}

/** Refuses what isn't this channel's app, of `expectedVersion` where one is, and answers its version */
export function validateAppBundle(appPath: string, channel: AppChannel, expectedVersion?: string): string {
  if (!bundleExists(appPath)) throw new Error(`Download does not contain ${PRODUCT_NAMES[channel]}.app.`);
  const plist = path.join(appPath, 'Contents', 'Info.plist');
  const id = execFileSync('plutil', ['-extract', 'CFBundleIdentifier', 'raw', plist], { encoding: 'utf8' }).trim();
  const version = installedVersion(appPath);
  if (id !== appIdOf(channel) || !version || (expectedVersion !== undefined && version !== expectedVersion)) {
    throw new Error(`App identity or version does not match ${PRODUCT_NAMES[channel]}${expectedVersion ? ` ${expectedVersion}` : ''}.`);
  }
  const executable = path.join(appPath, 'Contents', 'MacOS', PRODUCT_NAMES[channel]);
  if (!fs.lstatSync(executable).isFile()) throw new Error('Downloaded app has no regular executable.');
  fs.accessSync(executable, fs.constants.X_OK);
  return version;
}

/**
 * What the signature of an app's next version has to show for macOS to take it for the same app: the name it is known by,
 * and who signed it. It is the app's *designated requirement*, in codesign's own language. By it, too, the new version is
 * given what the person allowed the old one, such as the microphone and the keys of the Keychain.
 *
 * Nothing for a copy that nobody signed, as a local build is: an ad-hoc signature names that one build and no other.
 */
export async function requirementOf(appPath: string, run: RunProgram = runProgram): Promise<string | undefined> {
  const printed = await run('codesign', ['--display', '--requirements', '-', appPath]).catch(() => '');
  const requirement = /^(?:# )?designated => (.+)$/m.exec(printed)?.[1];
  return requirement?.startsWith('cdhash ') ? undefined : requirement;
}

/**
 * What a first copy has to show, which there is none to compare with: that it is this channel's app, and what macOS asks of
 * any app from outside its store, that Apple knows who signed it and has looked at it
 */
export const firstRequirement = (channel: AppChannel): string =>
  [
    `identifier "${appIdOf(channel)}"`,
    'anchor apple generic',
    'certificate 1[field.1.2.840.113635.100.6.2.6] exists',
    'certificate leaf[field.1.2.840.113635.100.6.1.13] exists',
    'notarized',
  ].join(' and ');

/**
 * Refuses an app that anything in it was changed since it was signed, or whose signature doesn't show `requirement`. Nothing
 * else looks: what a program downloads isn't marked as a browser's downloads are, so macOS opens it without a word
 */
export async function assertSigned(
  appPath: string,
  requirement: string,
  run: RunProgram = runProgram,
  signal?: AbortSignal,
): Promise<void> {
  try {
    await run('codesign', ['--verify', '--deep', '--strict', `-R=${requirement}`, appPath], signal);
  } catch (cause) {
    signal?.throwIfAborted();
    throw new Error("The download isn't signed by who signed the app it is for, so it wasn't installed.", { cause });
  }
}

/** A program that runs from an app's bundle */
export interface AppProcess {
  pid: number;
  parentPid: number;
  command: string;
}

/** Every process of the machine, as `ps` prints them. With their command lines that can be more than Node's buffer holds */
const listProcesses = (): string => execFileSync('ps', ['-axo', 'pid=,ppid=,command='], { encoding: 'utf8', maxBuffer: 2 ** 26 });

/**
 * What runs from an app's bundle: the app, its helpers and its command line. The broker of its terminals isn't counted: one
 * that keeps a terminal goes on through an update (docs/references/broker.md)
 */
export function processesOf(appPath: string, printed: string = listProcesses()): AppProcess[] {
  return printed.split('\n').flatMap((line) => {
    const [, pid, parentPid, command] = /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(line) ?? [];
    if (!command?.startsWith(`${appPath}/Contents/`) || command.includes('/apack-terminal serve ')) return [];
    return [{ pid: Number(pid), parentPid: Number(parentPid), command }];
  });
}

/**
 * Holds an app's place against whoever else would install, replace or remove it, which is the command line or the app
 * itself, and puts right what one of them left there that was ended in the middle of it. The next one is told `what` goes on
 */
export function holdAppPlace(appPath: string, what: string, options: { releaseOnSignal?: boolean } = {}): ExclusiveLock {
  const folder = path.dirname(appPath);
  const held = holdExclusiveLock({
    ...options,
    file: path.join(folder, `.${path.basename(appPath, '.app')}.manage.lock`),
    what,
    refuse: (holder) => new Error(`Another app operation is running: ${holder}. Try again once it finishes.`),
  });
  try {
    recoverReplacedDir(folder, appPath);
    return held;
  } catch (error) {
    held.release();
    throw error;
  }
}
