// The development loop: a save that changes what the pack's build reads becomes a development build, and a build that
// changed what the app takes from one is handed to it.
//
// **A file event is a hint; the files' content is the truth.** Events come twice, late or not at all — macOS delivers the
// ones on folders minutes or hours late at times — so an event only asks for a pass, and a pass reads the inputs and
// compares them with the ones it last built. What it reads is one list of files (`watchedFiles`), and where the watches on
// the pack's folders can miss a save of one, each is watched by itself as well (`createFileWatches`).
import { spawn } from 'node:child_process';
import { hash } from 'node:crypto';
import { once } from 'node:events';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  changedPackInputs,
  isPackInputPath,
  packInputFiles,
  packInputWatchTargets,
  type PackInputHashes,
} from '@apackdev/host/build/pack-inputs';
import { findPackBuildPackages, linkedPackageFiles } from '@apackdev/host/build/pack-receipt';
import { PACK_LAYOUT, readPackIntegrity } from '@apackdev/host/packs';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { reloadPack, type AppDelivery, type AppPlace } from '../app/app-api.ts';
import { cliBin } from '../utils.ts';
import { clearBuildLockOf } from './build-lock.ts';
import { withBuildSignals } from './build-signals.ts';
import { checkoutFor, checkoutWorkspaces } from './checkout-packages.ts';
import { createFileWatches, createInputSubscriptions, type InputSubscription } from './input-subscriptions.ts';

const DEBOUNCE_MS = 300;

/** What the loop builds: `apack pack build --dev` */
const DEVELOPMENT_BUILD = ['--dev'];

/**
 * One build of the pack at `root` in a process of its own, which ends with it. A build loads the pack's modules, and a
 * process that loaded them once would answer the next build from the ones it has.
 */
export async function runPackBuild(root: string, args: readonly string[], { signal }: { signal?: AbortSignal } = {}): Promise<void> {
  signal?.throwIfAborted();
  const child = spawn(process.execPath, [cliBin(), 'pack', 'build', ...args], { cwd: root, stdio: ['ignore', 'inherit', 'inherit'] });
  // Whatever it is doing: a build killed on the way leaves `dist` as it was
  const stop = () => child.kill('SIGKILL');
  signal?.addEventListener('abort', stop, { once: true });
  try {
    const [code, killedBy] = (await once(child, 'exit')) as [number | null, NodeJS.Signals | null];
    clearBuildLockOf(root, child.pid!);
    signal?.throwIfAborted();
    if (code !== 0) throw new Error(`the build ended with ${code === null ? killedBy : `code ${code}`}`);
  } finally {
    signal?.removeEventListener('abort', stop);
  }
}

/** Everything a build starts from that someone can change, read at one moment */
export interface WatchedInputs {
  /** Each file by its path from the pack, with its content's hash */
  readonly hashes: PackInputHashes;
  /** When the last of them was written, so that saving a file again asks for a failed build again */
  readonly savedAt: number;
}

/** A workspace's manifest and source, but for what an editor leaves there and the guides */
function sourceFiles(workspace: string): string[] {
  const source = fs.readdirSync(path.join(workspace, 'src'), { recursive: true, withFileTypes: true });
  return [
    path.join(workspace, 'package.json'),
    ...source
      .filter((entry) => entry.isFile() && !entry.name.startsWith('.') && !entry.name.endsWith('.md'))
      .map((entry) => path.join(entry.parentPath, entry.name)),
  ];
}

/**
 * The files whose change is a reason to build: the pack's own, npm's record of what is installed, the sources of the
 * packages a checkout builds for this pack (the build brings those up to date itself), and what is built of any other
 * package linked here.
 */
function watchedFiles(root: string): string[] {
  const { install, linked } = findPackBuildPackages(root);
  const elsewhere = linkedElsewhere(root, linked.values());
  return [
    ...new Set([
      ...packInputFiles(root).map((file) => path.join(root, file)),
      ...(install ? [install] : []),
      ...checkoutWorkspaces(root).flatMap(sourceFiles),
      ...elsewhere.flatMap((directory) => linkedPackageFiles(directory)),
    ]),
  ];
}

/** The linked packages that aren't the checkout's own, as `npm run deps:local` links them */
function linkedElsewhere(root: string, linked: Iterable<string>): string[] {
  const checkout = checkoutFor(root);
  if (checkout === undefined) return [...linked];
  return [...linked].filter((directory) => {
    const relative = path.relative(checkout, directory);
    // Absolute when it is on another drive
    return relative.startsWith('..') || path.isAbsolute(relative);
  });
}

export function readWatchedInputs(root: string): WatchedInputs {
  const hashes: [file: string, contents: string][] = [];
  let savedAt = 0;
  for (const file of watchedFiles(root)) {
    const stat = fs.statSync(file, { throwIfNoEntry: false });
    // Gone since it was listed, which the next reading shows
    if (!stat) continue;
    hashes.push([path.relative(root, file).split(path.sep).join('/'), hash('sha256', fs.readFileSync(file), 'hex')]);
    savedAt = Math.max(savedAt, stat.mtimeMs);
  }
  return { hashes: Object.fromEntries(hashes), savedAt };
}

/** The folders to watch for those files, and for new ones beside them */
function watchedDirectories(root: string, changed: () => void): InputSubscription[] {
  const wanted = new Map<string, InputSubscription>();
  const watch = (directory: string, recursive: boolean, receive: fs.WatchListener<string> = changed, child = '') => {
    if (!fs.existsSync(directory)) return;
    const key = JSON.stringify([directory, recursive, child]);
    if (!wanted.has(key)) wanted.set(key, { key, path: directory, recursive, receive });
  };
  for (const { directory, recursive, relative, child } of packInputWatchTargets(root)) {
    watch(
      directory,
      recursive,
      (_event, name) => {
        // Without a name the folder changed in some way. With one, it says whether that was the build's own output
        if (name === null || (child === undefined ? isPackInputPath(path.join(relative, name)) : name === child)) changed();
      },
      child,
    );
  }
  for (const workspace of checkoutWorkspaces(root)) {
    watch(workspace, false);
    watch(path.join(workspace, 'src'), true);
  }
  const { install, linked } = findPackBuildPackages(root);
  if (install) watch(path.dirname(install), false);
  for (const directory of linkedElsewhere(root, linked.values())) watch(path.join(directory, 'dist'), true);
  return [...wanted.values()];
}

/** One hash over the files of the pack's build that an app takes. No source map is among them: one moves when a comment does */
function revisionOf(root: string, isTaken: (file: string) => boolean): string {
  const files = Object.entries(readPackIntegrity(path.join(root, 'dist')).files).filter(
    ([file]) => !file.endsWith('.map') && isTaken(file),
  );
  return hash('sha256', JSON.stringify(files.sort(([a], [b]) => (a < b ? -1 : 1))), 'hex');
}

/**
 * What a checkout's app takes from a build: all of it but the frontend, which its windows have from the dev server. So a
 * build that moves only that has nothing to deliver.
 */
export function backendRevision(root: string): string {
  const { manifest, runtimeEntry, workersDir, contentDir, documentsDir, snapshot } = PACK_LAYOUT;
  const backend = [manifest, runtimeEntry, `${workersDir}/`, `${contentDir}/`, `${documentsDir}/`, snapshot];
  return revisionOf(root, (file) => backend.some((part) => file === part || file.startsWith(part)));
}

/** What a packaged app takes from a build: all of it, since no window of one loads anything from a dev server */
export const packRevision = (root: string): string => revisionOf(root, () => true);

/**
 * One run at a time, and never a lost request.
 *
 * Two things a watcher has to get right, and they pull in opposite directions. Edits arrive in bursts — a
 * formatter saving a file writes it more than once — so a request **debounces**, and the run happens once
 * the edits stop. But a bundle takes time, and an edit landing while one is in flight is the most ordinary
 * thing there is: a `return` on a busy flag loses it, and the author is then looking at an app built from
 * the file before the one they just saved, with the loop reporting nothing wrong.
 *
 * So a request that arrives mid-run is remembered and taken when that run finishes, and several of them
 * collapse into one further run rather than a queue of them. A failed run is no different: the request that
 * came in while it was failing is the author fixing the error.
 *
 * `run` is awaited and must not throw: it reports instead, so that a syntax error doesn't end the loop.
 */
export function coalescingRunner(
  run: () => Promise<void>,
  delayMs: number = DEBOUNCE_MS,
): { request: () => void; close: () => Promise<void> } {
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running = false;
  let pending = false;
  let closed = false;
  let active: Promise<void> | undefined;

  async function drain(): Promise<void> {
    running = true;
    try {
      // Cleared before the run, not after: a request that arrives during it is for the next one
      do {
        pending = false;
        await run();
      } while (pending && !closed);
    } finally {
      running = false;
    }
  }

  return {
    close() {
      closed = true;
      pending = false;
      if (timer) clearTimeout(timer);
      return active ?? Promise.resolve();
    },
    request() {
      if (closed) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        if (running) {
          pending = true;
          return;
        }
        active = drain();
      }, delayMs);
    },
  };
}

export interface WatchOptions {
  /** What the build in `dist` was made of: the reading its caller took before starting it */
  readonly built: WatchedInputs;
  /** What the app takes from a build, as a hash: `backendRevision`, unless its frontend comes from there too */
  readonly revision?: (root: string) => string;
  /** That of the build the app runs already, if it runs one */
  readonly delivered?: string;
  readonly signal?: AbortSignal;
  readonly place?: AppPlace;
  /** Builds the pack into its `dist`: `apack pack build --dev`, unless what follows a build is all a caller is after */
  readonly build?: (signal: AbortSignal) => Promise<void>;
  /** Hands the app a build whose `revision` changed. Without it the app is asked to reload the pack */
  readonly deliver?: () => Promise<AppDelivery>;
  /** Runs after every build, before anything is delivered */
  readonly onBuilt?: () => Promise<void>;
  /** Where file watches are kept on known inputs (`createFileWatches`); the running platform unless a test says. */
  readonly platform?: NodeJS.Platform;
  /**
   * False holds none of this watcher's directory watches, so an edit reaches a pass only through the file watches on
   * known inputs. `npm run soak:watch -- --files-only` uses it to show that route delivers on its own; a new file then
   * goes unseen until another edit starts a pass.
   */
  readonly directoryWatches?: boolean;
}

export interface PackBuildWatcher {
  /** Stops watching and ends a running build, resolving once both are done */
  close(): Promise<void>;
  /** Settles when the watcher has stopped: rejected when it was a watch that failed */
  readonly done: Promise<void>;
}

const named = ([first, ...more]: readonly string[]): string => `${first}${more.length > 0 ? ` and ${more.length} more` : ''}`;

/** Builds the pack at `root` again whenever its inputs stop being the ones last built, and delivers what changed */
export function startPackBuildWatcher(root: string, options: WatchOptions): PackBuildWatcher {
  const stopped = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, stopped.signal]) : stopped.signal;
  const { id: packId } = readPackIntegrity(path.join(root, 'dist'));
  const build = options.build ?? ((stop: AbortSignal) => runPackBuild(root, DEVELOPMENT_BUILD, { signal: stop }));
  const deliver = options.deliver ?? (() => reloadPack(packId, options.place));
  const revision = options.revision ?? backendRevision;
  let { built, delivered } = options;
  /** Whether nothing is left to do for `built`: its build succeeded, and an app that is running has what it takes from it */
  let settled = delivered !== undefined;
  const ended = Promise.withResolvers<void>();
  // A watcher that fails before its owner holds `done` still tells them, through it
  ended.promise.catch(() => {});

  async function buildAndDeliver(change: string): Promise<void> {
    await build(signal);
    if (readPackIntegrity(path.join(root, 'dist')).id !== packId) {
      throw new Error("the pack's id changed, so start the development session again");
    }
    await options.onBuilt?.();
    const taken = revision(root);
    if (taken === delivered) {
      settled = true;
      console.log(`[watch] ${change} — built; nothing to deliver`);
      return;
    }
    const outcome = await deliver();
    if (outcome.status === 'delivered') {
      settled = true;
      delivered = taken;
      console.log(`[watch] ${change} — delivered to the app`);
      return;
    }
    // An app that isn't running takes the build when it starts; one that refused it is asked again at the next save
    settled = outcome.status === 'not-running';
    delivered = undefined;
    console.warn(`[watch] ${change} — built, but the app did not reload (${outcome.detail})`);
  }

  const runs = coalescingRunner(async () => {
    let now: WatchedInputs;
    try {
      now = readWatchedInputs(root);
    } catch (error) {
      // A link to nothing, say. The watches there are see it repaired
      console.error(`[watch] ${errorMessage(error)}`);
      return;
    }
    const changed = changedPackInputs(built.hashes, now.hashes);
    // Otherwise the event was late or repeated, or a save changed nothing after a build that worked
    if (changed.length > 0 || (!settled && now.savedAt !== built.savedAt)) {
      built = now;
      settled = false;
      const change = changed.length > 0 ? named(changed) : 'saved again';
      try {
        await buildAndDeliver(change);
      } catch (error) {
        if (!signal.aborted) console.error(`[watch] ${change} — not delivered: ${errorMessage(error)}`);
      }
    }
    if (!signal.aborted) follow();
  });

  const changed = () => {
    if (!signal.aborted) runs.request();
  };
  const directories = createInputSubscriptions((directory, error) => {
    const refused = new Error(`Cannot watch pack input "${directory}": ${errorMessage(error)}`, { cause: error });
    void stop(refused);
    return refused;
  });
  const files = createFileWatches((message) => console.warn(message), options.platform);

  /**
   * Watches the files and folders there are now, and asks for another pass when a change may have been missed: the
   * inputs aren't the ones last built, or a folder's watch opened or closed, which on macOS loses what the others had
   * not delivered yet. That pass finds the same folders, so it asks for no further one.
   */
  function follow(): void {
    let missed = true;
    try {
      const moved = options.directoryWatches !== false && directories.hold(watchedDirectories(root, changed));
      files.hold(watchedFiles(root).map((file) => ({ file, receive: changed })));
      // Read once every watch is held, so a save is either in this reading or an event of one of them
      missed = moved || changedPackInputs(built.hashes, readWatchedInputs(root).hashes).length > 0;
    } catch {
      // A tree that can't be read keeps the watches it has, and the pass asked for here says what is wrong with it
    }
    if (missed) changed();
  }

  let stopping: Promise<void> | undefined;
  function stop(failure?: Error): Promise<void> {
    stopping ??= (async () => {
      stopped.abort(failure);
      directories.close();
      files.close();
      await runs.close();
      if (failure) ended.reject(failure);
      else ended.resolve();
    })();
    return stopping;
  }
  if (signal.aborted) void stop();
  else {
    options.signal?.addEventListener('abort', () => void stop(), { once: true });
    follow();
  }
  return { close: () => stop(), done: ended.promise };
}

/** `apack pack build --watch`: one build, then one after every change, until the process is told to stop */
export async function watchPackBuild(root: string, { onFirstBuild }: { onFirstBuild?: () => void } = {}): Promise<void> {
  await withBuildSignals(async (signal) => {
    const built = readWatchedInputs(root);
    await runPackBuild(root, DEVELOPMENT_BUILD, { signal });
    onFirstBuild?.();
    // The app boots on that build, so it is the one it has
    const watcher = startPackBuildWatcher(root, { signal, built, delivered: backendRevision(root) });
    console.log('[watch] Watching for changes; each one is built and handed to the app');
    try {
      await watcher.done;
    } finally {
      await watcher.close();
    }
    signal.throwIfAborted();
  });
}
