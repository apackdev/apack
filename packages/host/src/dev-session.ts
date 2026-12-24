/**
 * What a launcher publishes so something else can drive the app it holds.
 *
 * **An attachable app is one that published a debug port and said so**, and this is what it says it with:
 * `<dataDir>/session.json`. The name is the thing — a data dir already holds one *marker*
 * (`pack-dev-servers/<id>.json`) that means a Vite server for one pack, and calling this a second marker
 * would put two unrelated records under one word.
 *
 * **It is declared, never inferred.** A launcher writes one because it means its app to be driven, so
 * `apack pack test` writes none and a packaged build carries no port: there is no probing a port to find out,
 * and nothing treats the absence of a file as "try anyway".
 *
 * **The pid is the supervisor's, not the app's.** The supervisor is what wrote this file and what has to be
 * signalled: its own teardown closes the app it holds, so one `SIGTERM` ends both. Nothing goes the other
 * way — a supervisor does not exit when its Electron does — so signalling the app would free the data dir
 * and leave a watcher and a dev server running with nothing to serve. The app needs no pid here; it is
 * reached through `debugPort`.
 *
 * **It lives here rather than in the CLI because two launchers publish one**: the CLI's (`apack pack dev`,
 * `npm run dev:open`) and the loop `npm run dev` runs, which spawns Electron from `packages/main/vite.config.js`. The
 * `pack-dev-servers` marker is here for the same reason — a record about a running app's data dir, written
 * by whoever started it and read by whoever wants to reach it.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AppEnv } from '@apackdev/sdk/utils';
import { pollWhileWorking, type WorkReading } from '@apackdev/sdk/progress';
import { writePrivateFile } from './private-file.ts';
import { recordIsStale } from './process-liveness.ts';

/** Who started the app, which is the whole of what decides whether another tool may take it. */
const SESSION_STARTERS = ['dev', 'drive'] as const;
export type SessionStarter = (typeof SESSION_STARTERS)[number];

/**
 * The environment variable a launcher is told its own answer in.
 *
 * `dev` writes the file and cannot know who asked for it: run by a person it is `dev`, spawned by a
 * one-shot it is `drive`. Getting this wrong is silent — `dev` records `dev`, nothing is ever reclaimable,
 * and the developer's `npm run dev` refuses with a message blaming them — so the value is passed in rather
 * than guessed, and defaults to the honest answer for a command nobody told anything.
 */
export const STARTED_BY_ENV = 'APACK_SESSION_STARTED_BY';

export interface DevSession {
  readonly host: { readonly kind: 'source'; readonly root: string };
  readonly env: 'development';
  /** Chromium's `--remote-debugging-port`, as it reported it. Absent means the app is not attachable */
  readonly debugPort: number;
  /** Where the app's output went, which is what a failure to become attachable is explained from */
  readonly logPath?: string;
  readonly dataDir: string;
  /** The supervisor holding the app — what to signal, and whose liveness says the record is live */
  readonly supervisorPid: number;
  readonly startedBy: SessionStarter;
}

export const sessionFile = (dataDir: string): string => path.join(dataDir, 'session.json');

/**
 * The debug-port argument a launcher passes, or nothing — **the one gate between this design and an open
 * port on a user's app**, and one function because *two* launchers pass it (`packages/tools/src/commands/dev.ts`,
 * `packages/main/vite.config.js`).
 *
 * `--remote-debugging-port` is unauthenticated control of the window, and so of all that a window may ask the app.
 * What decides it is the environment the spawned app resolves, which a source run takes from `APACK_ENV`, and never
 * the bundle's `NODE_ENV`: `APACK_ENV=beta npm run dev` is a beta app built in development mode. `0` means Chromium
 * picks a free one, which is the only safe way to ask: a fixed port collides with whatever holds it and with a second
 * app.
 */
export function debugPortArgsFor(env: AppEnv): string[] {
  return env === 'development' ? ['--remote-debugging-port=0'] : [];
}

/**
 * Waits for a session to be published on a data dir, or says why none was.
 *
 * **Bounded by the launcher's work, not a window.** A cold spawn runs the packages' freshness check and
 * `apack pack build` before Electron starts, which on a busy machine takes as long as it takes; `work` reads the
 * launcher's process tree, and the wait gives up only once that tree has stopped working. `isAlive` is how the
 * caller says the launcher has gone: a child that exited is an error with a body, read quite differently from a
 * stall by whoever is waiting.
 */
export function waitForSession(
  dataDir: string,
  { work, isAlive = () => true, idleMs }: { work: WorkReading; isAlive?: () => boolean; idleMs?: number },
): Promise<DevSession> {
  return pollWhileWorking(
    () => {
      const session = readSession(dataDir);
      if (session !== undefined) return session;
      if (!isAlive()) throw new Error(`The app exited before it published ${sessionFile(dataDir)}.`);
      return undefined;
    },
    { work, idleMs, what: `No session appeared at ${sessionFile(dataDir)}: the app` },
  );
}

/**
 * How much older than `after` a `DevToolsActivePort` may be and still count as this launch's.
 *
 * Only for the clock: the caller takes `after` immediately before spawning, and the file is written after
 * that, so any slack is for a filesystem whose mtime is coarser than a millisecond. A stale file is the
 * previous run's and is minutes or days old, so nothing this small can admit one.
 */
const PORT_FILE_SLACK_MS = 2_000;

/**
 * The port Chromium chose for *this* launch, from the file it writes in the data dir.
 *
 * `--remote-debugging-port=0` means "pick a free one", which is the only safe way to ask: a fixed port is
 * a collision with whatever else is on it and with a second app. Chromium then writes `DevToolsActivePort`
 * — the port on the first line, a browser-target path on the second — so the number is read rather than
 * agreed. It appears a moment after launch, so this waits for it.
 *
 * **`after` is what makes it this launch's**, and it is not optional: Chromium does **not** remove the file when it
 * exits, so a data dir that ever had a development app in it has a port on disk for a browser that is gone, and a
 * session naming that one would have `drive` refuse an app that is running. A file not newer than `after` is "not
 * yet", exactly as an absent one is.
 */
export function readDevToolsPort(
  dataDir: string,
  { after, work, idleMs }: { after: number; work: WorkReading; idleMs?: number },
): Promise<number> {
  const file = path.join(dataDir, 'DevToolsActivePort');
  return pollWhileWorking(
    () => {
      // Absent is the ordinary case for the first few polls, and a half-written first line reads as NaN —
      // both are "not yet" rather than failures, so neither ends the wait
      try {
        if (fs.statSync(file).mtimeMs >= after - PORT_FILE_SLACK_MS) {
          const port = Number(fs.readFileSync(file, 'utf-8').split('\n')[0]);
          if (Number.isInteger(port) && port > 0) return port;
        }
      } catch {}
      return undefined;
    },
    { work, idleMs, pollMs: 50, what: `No debug port appeared at ${file}: the app` },
  );
}

/** What a launcher was told to record as its starter, or `dev` for one nobody told. */
export function startedByFromEnv(env: NodeJS.ProcessEnv = process.env): SessionStarter {
  const given = env[STARTED_BY_ENV];
  return SESSION_STARTERS.includes(given as SessionStarter) ? (given as SessionStarter) : 'dev';
}

/**
 * Publishes the session, and returns what removes it.
 *
 * Mode 0600 through `writePrivateFile`: the port is unauthenticated control of the renderer, which holds
 * a port to the backend, so it is discoverable by the user and by nothing else — the same posture the app's
 * own `api-runtime.json` has, and the same answer Chrome gives with `DevToolsActivePort`.
 */
export function publishSession(session: DevSession): () => void {
  const file = sessionFile(session.dataDir);
  writePrivateFile(file, JSON.stringify(session, null, 2) + '\n');
  return () => fs.rmSync(file, { force: true });
}

/**
 * Says a driver was here, by bumping the record's mtime.
 *
 * **The mtime is the record of when, and there is no field for it.** It is already what says the session is
 * live (`recordIsStale` bounds the pid by it), so a driver bumping it forward is saying the one thing it has
 * to say, and a supervisor deciding whether anything has attached reads it with one `stat`. A field would
 * mean rewriting the file — which is an atomic rename, a new inode, and a race with the supervisor's own
 * unpublish — to carry what the filesystem already carries.
 *
 * A session that has gone is not an error: the app it described was closed while this was being written,
 * and there is nothing left to keep alive.
 */
export function touchSession(dataDir: string): void {
  const now = new Date();
  try {
    fs.utimesSync(sessionFile(dataDir), now, now);
  } catch {}
}

/**
 * When something last attached to the session on a data dir, or `undefined` for no session.
 *
 * It is the publish time until a driver bumps it, which is the right start: an app nobody has ever asked
 * anything has been idle since it came up.
 */
export function lastAttachedAt(dataDir: string): number | undefined {
  try {
    return fs.statSync(sessionFile(dataDir)).mtimeMs;
  } catch {
    return undefined;
  }
}

/**
 * The live session on a data dir, or nothing.
 *
 * A file whose supervisor has gone is a miss rather than an error: a session file outlives the process that
 * wrote it whenever one is killed, and `recordIsStale` errs toward stale for exactly this — it never misses
 * a live holder, because inventing a dead one is what would take a running app's dir.
 *
 * Unreadable and malformed records are misses. A live record lacking host identity is refused,
 * so an older launcher cannot be mistaken for permission to attach or replace its app.
 */
export function readSession(dataDir: string): DevSession | undefined {
  const file = sessionFile(dataDir);
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, 'utf-8'));
  } catch {
    return undefined;
  }
  const session = parsed as Partial<DevSession> | null;
  if (session === null || typeof session !== 'object') return undefined;
  if (typeof session.debugPort !== 'number' || !Number.isInteger(session.debugPort) || session.debugPort < 1 || session.debugPort > 65_535)
    return undefined;
  if (typeof session.supervisorPid !== 'number' || !Number.isSafeInteger(session.supervisorPid) || session.supervisorPid < 1)
    return undefined;
  if (typeof session.dataDir !== 'string' || !SESSION_STARTERS.includes(session.startedBy as SessionStarter)) return undefined;
  if (recordIsStale(file, session.supervisorPid)) return undefined;
  if (
    session.env !== 'development'
    || session.host?.kind !== 'source'
    || typeof session.host.root !== 'string'
    || !path.isAbsolute(session.host.root)
  ) {
    throw new Error(
      `The live session at ${file} has no verifiable development host identity. Close it and restart its development launcher.`,
    );
  }
  if (path.resolve(session.dataDir) !== path.resolve(dataDir)) throw new Error(`Session storage identity mismatch at ${file}.`);
  return session as DevSession;
}
