// services.terminal: terminal sessions, whose processes the broker owns rather than this one.
//
// **The app holds one broker and starts it on the first session**, not at boot: a run that opens no terminal should pay
// nothing for one, and a broker that failed to start must fail the thing that needed it rather than the boot.
//
// **The binary comes from the `@apackdev/terminal` package**, which answers for its own: a packaged app resolves it as it
// resolves every other dependency, and `APACK_TERMINAL_BINARY` overrides it for a build of your own.
//
// **A broker that dies is recovered by forgetting it.** Its connection closing ends every session on it for whoever holds
// one, and the next session starts a broker the way a first one does, rather than through a supervisor beside it. What
// bounds that is `START_ATTEMPTS`, counted over the binary a start was tried against.
import * as os from 'node:os';
import * as path from 'node:path';
import { randomBytes, hash } from 'node:crypto';
import { existsSync, linkSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { mkdir, readdir, stat } from 'node:fs/promises';
import { createRequire } from 'node:module';
import {
  BrokerError,
  PROTOCOL_VERSION,
  SubFlags,
  type BrokerSessionSource,
  type RecordingState,
  type SessionSummary,
  type SpawnSpec,
  type TerminalClient,
} from '@apackdev/terminal-view';
import type { EarsClock } from '@apackdev/sdk/ears';
import { createLogger } from '@apackdev/sdk/events';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { resolveAppEnvironment, withoutAppProcessEnv } from '@apackdev/sdk/utils';
import type {
  ProgramStatusRecord,
  TerminalEvent,
  TerminalListeners,
  TerminalRewind,
  TerminalService,
  TerminalSession,
  TerminalSessionOptions,
  TerminalSessions,
  TerminalSessionSummary,
  TerminalTarget,
} from '@apackdev/sdk/services';
import { isRelayKey, relayKey, serveRelay, type Relay } from '../broker/relay.ts';
import { findBroker, holdBrokerSessions, reachBroker, type BrokerConnection, type OwnBroker } from '../broker/connection.ts';
import { connectView, type TerminalViewConnection, type TerminalViewWindow } from '../broker/view.ts';

const logger = createLogger('terminal');

/** What the service's waits are counted on: the app's, which stands still while the computer sleeps */
type TerminalClock = Pick<EarsClock, 'after'>;

/**
 * The longest a Unix socket path may be, conservatively.
 *
 * `sockaddr_un.sun_path` is 104 bytes on macOS and the BSDs and 108 on Linux, and the whole path has to fit
 * — a limit that belongs to the address structure and not to the filesystem, so a path a `mkdir` is perfectly
 * happy with is one `bind` refuses. 100 leaves room for the terminator and for the shorter of the two.
 */
const SOCKET_PATH_MAX = 100;

/**
 * Where the broker's socket goes: a private directory in the temporary one, named for the data dir it serves.
 *
 * **Not beside the app's other runtime files, and the reason is a hard limit rather than a preference.** A data dir can
 * be deeper than a socket's path may be long: one under a long home directory, in a synced folder, or of a profile with a
 * long name. A broker asked to listen there exits with *local socket name length exceeds capacity of sun_path of
 * sockaddr_un*, so no terminal in the app would work, and nothing in that path is ours to shorten.
 *
 * So the name is derived instead: one broker per data dir is the rule, and a hash of the data dir says which
 * one without carrying its length. The directory is created 0700 — the socket lets whoever connects start a
 * shell, so it is not a thing to leave in a world-writable place — and the temporary directory is per-user on
 * macOS already. A path that still does not fit is refused here, naming the limit, rather than left to the
 * broker's `bind`.
 *
 * **The protocol's version is part of the name.** A broker runs on for as long as a session it was asked to keep does,
 * through an update of the app too, and one that speaks another version could be neither used nor replaced at its address.
 * Under a name of its own it is not met: it goes when what it keeps ends. The version is 1 until a release has users, so
 * until then two builds whose protocols differ do meet: end the terminals an older one keeps before you run the other.
 */
export function socketPath(platform: NodeJS.Platform = process.platform, dataDir = resolveAppEnvironment().userDataDir): string {
  const name = hash('sha256', dataDir, 'hex').slice(0, 12);
  // **Windows has no Unix socket here, it has a named pipe**, and the transport refuses a filesystem path
  // outright (*expected a named pipe path*). A pipe name is one flat namespace for the machine, so the data
  // dir's hash is what keeps one app's broker apart from another's, exactly as the directory does below.
  if (platform === 'win32') return `\\\\.\\pipe\\apack-terminal-${name}-${PROTOCOL_VERSION}`;

  const directory = path.join(os.tmpdir(), `apack-term-${name}`);
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const socket = path.join(directory, `broker-${PROTOCOL_VERSION}.sock`);
  if (Buffer.byteLength(socket) > SOCKET_PATH_MAX) {
    throw new Error(
      `The path of the terminal broker's socket is ${Buffer.byteLength(socket)} bytes long, and a Unix socket allows `
        + `${SOCKET_PATH_MAX}: ${socket}. Set TMPDIR to a folder with a shorter path.`,
    );
  }
  return socket;
}

/**
 * Where the socket in front of a terminal target is (`broker/relay.ts`): beside the app's own broker's,
 * named by the target's key.
 */
function relaySocketPath(key: string, platform: NodeJS.Platform = process.platform, dataDir = resolveAppEnvironment().userDataDir): string {
  const own = socketPath(platform, dataDir);
  if (platform === 'win32') return `${own}-r-${key}`;
  // Longer than the broker's own name, so held to the same limit for itself
  const socket = path.join(path.dirname(own), `r-${key}.sock`);
  if (Buffer.byteLength(socket) > SOCKET_PATH_MAX) {
    throw new Error(
      `The path of a terminal target's socket is ${Buffer.byteLength(socket)} bytes long, and a Unix socket allows `
        + `${SOCKET_PATH_MAX}: ${socket}. Set TMPDIR to a folder with a shorter path.`,
    );
  }
  return socket;
}

/**
 * The broker's binary, or absence.
 *
 * **Two answers: `APACK_TERMINAL_BINARY`, then the `@apackdev/terminal` package.** The package is asked rather
 * than a path derived, because the package is what knows — the binary's name differs by platform, `cargo`
 * writing `apack-terminal.exe` on Windows, and it sits beside that package's own file wherever Node
 * resolved it from.
 *
 * The override is how a contributor runs a build of their own — a debug broker, with its assertions and its
 * symbols — and is the reason there is no second path to guess at.
 */
export function findBrokerBinary(): string | undefined {
  const named = process.env.APACK_TERMINAL_BINARY;
  if (named) {
    if (existsSync(named)) return named;
    throw new Error(`APACK_TERMINAL_BINARY names ${named}, which does not exist`);
  }
  return packagedBrokerBinary();
}

/**
 * The broker's binary, refusing when there is none.
 *
 * Separate from `findBrokerBinary` because a caller that must have one wants the refusal, and a caller that
 * is asking *whether* there is one — the lifetime suite, which drives the real binary — cannot ask a
 * function that throws.
 */
function brokerBinary(): string {
  const found = findBrokerBinary();
  if (found) return found;
  throw new Error(
    `No terminal broker: @apackdev/terminal has no platform package installed for ${process.platform}-${process.arch}. `
      + 'Run `npm ci`, or set APACK_TERMINAL_BINARY to a build of your own',
  );
}

/**
 * The broker `@apackdev/terminal` installed, or absence.
 *
 * **A release build of the commit the lockfile pins**, not a build of anything here: the package's optional
 * dependency for this platform holds the binary, with ConPTY beside it on Windows, and the package answers its
 * path. npm installs the one platform package that matches and checks it against the lockfile's integrity.
 *
 * Resolved from `import.meta.url` rather than from a path of ours: this module is bundled into the API's
 * build, so its directory at runtime is `packages/server/dist`, and Node's lookup walks up from there to the
 * app's `node_modules`, in a checkout and in a packaged app alike.
 *
 * A package that isn't installed is an absence, and anything else it throws is a real failure worth
 * seeing rather than one more silent `undefined`.
 */
export function packagedBrokerBinary(): string | undefined {
  try {
    // Its runtime entry, loaded where the bundle runs rather than inlined, so the one function this reaches is said here
    const shipping = createRequire(import.meta.url)('@apackdev/terminal') as { brokerBinary(): string | undefined };
    return shipping.brokerBinary();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'MODULE_NOT_FOUND') return undefined;
    throw error;
  }
}

/**
 * The environment the broker is started with, and so the one every shell it spawns inherits.
 *
 * **This is where the app's identity stops**, and it is here because the spawn is: a strip of the pack's would have
 * no caller, and a user's shell would inherit all that the app sets on itself. `TERM` is not among what is added: the
 * broker is what interprets the terminal, and it tells each program so.
 */
export function brokerEnvironment(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  return {
    ...withoutAppProcessEnv(env),
    TERM_PROGRAM: 'apack',
    COLORTERM: 'truecolor',
  };
}

/**
 * Holds every terminal session open for as long as the calling process lives, and ends them when it dies.
 *
 * **Electron main calls this, and only Electron main.** A session has to outlive the API — restarting it
 * must not take a user's shells down — so the backstop has to be held by something that outlives the API,
 * and in the app that is the process whose lifetime *is* the app's. It is a hold and not a handler: the
 * descriptor closes on process death however the process died, so a crash reaps the shells as a clean quit
 * does.
 *
 * A process that never calls it loses nothing: the broker ends its sessions when the last client leaves,
 * which is what a dev run, a test and the CLI rely on.
 */
export function holdTerminalSessions(): Promise<{ close(): void }> {
  return holdBrokerSessions(ownBroker());
}

/** This app's own broker, and what starts it */
const ownBroker = (): OwnBroker => ({
  binary: brokerBinary(),
  socket: socketPath(),
  env: brokerEnvironment(),
  key: brokerKey(),
});

/** The 32 random bytes, in hexadecimal, that a broker key is */
const BROKER_KEY = /^[0-9a-f]{64}$/;

/**
 * The key this data dir's broker is started with and asked to prove, made the first time it is asked for.
 *
 * **Kept where only this user can read it**, in the app's own directory (`appDir`), which is what makes the
 * broker's answer to a challenge proof that it is this app's: another account has no way to the key, so a
 * process of theirs listening at the broker's address cannot answer. It is the same key for every broker this
 * data dir starts, because a kept session outlives the app that started its broker and the next app has to be
 * able to ask that broker the same question.
 *
 * **Made once, whoever gets there first.** Electron main and the API both start the broker and may both be
 * here at once, so a key is written to a file of its own and linked into place, which fails rather than
 * replaces when the other was first; each then reads the one that is there. A file there that is not a key is
 * refused rather than replaced, since replacing it would leave a running broker unable to prove itself.
 */
export function brokerKey(appDir = resolveAppEnvironment().appDir): string {
  const file = path.join(appDir, 'terminal-key');
  const read = (): string | undefined => {
    try {
      const key = readFileSync(file, 'utf8').trim();
      if (!BROKER_KEY.test(key))
        throw new Error(`${file} doesn't hold a valid key for the terminal broker. Delete the file and restart apack to create a new one.`);
      return key;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  };
  const found = read();
  if (found !== undefined) return found;
  mkdirSync(appDir, { recursive: true });
  const made = path.join(appDir, `.terminal-key-${process.pid}-${randomBytes(4).toString('hex')}`);
  writeFileSync(made, randomBytes(32).toString('hex'), { mode: 0o600, flag: 'wx' });
  try {
    linkSync(made, file);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
  } finally {
    rmSync(made, { force: true });
  }
  const key = read();
  if (key === undefined) throw new Error(`Couldn't create ${file}`);
  return key;
}

/**
 * Joins a window to a broker, to draw its sessions: this app's own, or the one of the target that `target` is the key of.
 *
 * **A target is named by its key and nothing else**, so a window can be pointed only at a socket this app made for one, and
 * never at a path of its own choosing.
 */
export async function connectTerminalView(target: string | undefined, window: TerminalViewWindow): Promise<TerminalViewConnection> {
  if (target === undefined) return connectView({ socket: socketPath(), key: brokerKey() }, window);
  if (!isRelayKey(target)) throw new Error(`${JSON.stringify(target)} names no terminal target`);
  return connectView({ socket: relaySocketPath(target), startMs: TARGET_GREETING_MS }, window);
}
export type { TerminalViewConnection, TerminalViewWindow };

/**
 * A session's id: its broker's number for it, which a view attaches to (`sessionNumber`, `@apackdev/sdk/fe`), and the
 * moment it began. Each broker counts from 1, so a number that was stored names a stranger's session in the next one.
 */
const sessionId = ({ id, createdMs }: Pick<SessionSummary, 'id' | 'createdMs'>): string => `${id}-${createdMs}`;

/** What was asked of a broker about a session, which is `undefined` where the session is gone */
const unlessGone = <T>(asked: Promise<T>): Promise<T | undefined> =>
  asked.catch((error: unknown) => {
    if (error instanceof BrokerError && error.code === 'noSuchSession') return undefined;
    throw error;
  });

/** A session that is attached to, for what it reports and nothing drawn */
interface Attachment {
  number: number;
  /** The stream of its events. There is none for a session that was over before: what it said is lost then, and how it ended */
  source: BrokerSessionSource | undefined;
  /** What its broker's list has of it, which is on none once it is over */
  summary: SessionSummary | undefined;
  /** What its programs say they are doing, as they had said it by then */
  statuses: readonly ProgramStatusRecord[];
}

/**
 * Attaches to a session. What a program said while nobody could hear it yet is in the list, and what it says from then on
 * comes on the stream: so the list is asked for once the attachment is there. Asked for together they may be answered the
 * other way round, since a broker holds back an attachment while it replays a recording, and not the list.
 *
 * `began` stands in for the moment the session began where it is over by then, and so on no list.
 */
async function attachTo(client: TerminalClient, number: number, began: number): Promise<Attachment> {
  const source = await unlessGone(client.attachSession(number, { flags: SubFlags.EVENTS }));
  const summary = (await client.listSessions()).find(({ id }) => id === number);
  // A session that a recording was brought back in has the last words of the shell before it too, from before it began
  const statuses = source?.initialStatuses.filter(({ sinceMs }) => sinceMs >= (summary?.createdMs ?? began)) ?? [];
  return { number, source, summary, statuses };
}

export type Theme = 'dark' | 'light';

/**
 * What a program goes by that wants to know whether its terminal is light or dark, as two numbers of the palette: the
 * text's and the ground's. The broker answers no question about colors, so this is how it learns, once, as it starts.
 */
const colorsToTell = (theme: Theme) => ({ COLORFGBG: theme === 'light' ? '0;15' : '15;0' });

/** Whether a session has a program, which a recording that is looked back through has not */
const isRunning = ({ alive, rewound }: SessionSummary): boolean => alive && !rewound;

/**
 * Starts a session's program, without its recording rather than not at all: the broker refuses the whole spawn over a
 * recording it can't read, or can't write.
 */
async function spawnSession(
  client: TerminalClient,
  { cols, rows, shell, args = [], env = {}, cwd, record, restore, marksKey }: TerminalSessionOptions,
  onThisMachine: boolean,
): Promise<{ session: number; pid: number | null; recorded: boolean; restored: boolean }> {
  const spec: SpawnSpec = {
    argv: shell === undefined ? [] : [shell, ...args],
    cwd: cwd ?? null,
    env: Object.entries(env),
    size: { cols, rows },
    // Until a window that draws it says how large a cell is
    cellPx: { width: 0, height: 0 },
    // The broker's own
    scrollbackLimit: 0,
    marksKey: marksKey ?? null,
    // Every window that shows it has room for all of it
    resizePolicy: 'minFit',
    recordDir: null,
    restoreFrom: null,
    // A program could have the broker open any file by naming it, also one that a file shown with `cat` names
    imageFiles: false,
    kept: false,
  };
  if (record !== undefined && onThisMachine) {
    restore &&= existsSync(record);
    // The broker makes the recording's own folder, and none above it. What can't be made it refuses, and says why
    await mkdir(path.dirname(record), { recursive: true }).catch(() => {});
  }
  const recordings = record === undefined ? [] : [...(restore ? [{ recordDir: record, restoreFrom: record }] : []), { recordDir: record }];
  for (const recording of recordings) {
    try {
      const spawned = await client.spawn({ ...spec, ...recording });
      return { ...spawned, recorded: true, restored: 'restoreFrom' in recording };
    } catch (error) {
      if (!(error instanceof BrokerError) || error.code !== 'pty') throw error;
      logger.warn(`A terminal can't be ${'restoreFrom' in recording ? 'restored from' : 'recorded in'} ${record}: ${error.message}`);
    }
  }
  return { ...(await client.spawn(spec)), recorded: false, restored: false };
}

/**
 * How long a status that names a program is held back for the broker to look at which program is in front.
 *
 * It is told once as it was written and once more when that is known, milliseconds later, and only the second telling says
 * that a program was named which isn't there. Where the look finds nothing, nothing is told again: so this is a clock.
 */
const PROGRAM_CHECK_MS = 1_000;

/** Whether this machine's broker can tell which program is in front of a terminal */
const CHECKS_PROGRAMS = process.platform !== 'win32';

/** Tells a session's events, with a status that names a program once the broker has looked at which one is in front */
function onceChecked(tell: (event: TerminalEvent) => void, clock: TerminalClock): (event: TerminalEvent) => void {
  /** What gives up waiting for the look at each status, by the status' id */
  const unchecked = new Map<string, () => void>();
  return (event) => {
    if (event.kind !== 'programStatus' && event.kind !== 'programStatusCleared') return tell(event);
    const id = event.kind === 'programStatus' ? event.record.id : event.id;
    unchecked.get(id)?.();
    unchecked.delete(id);
    if (event.kind === 'programStatusCleared' || event.record.app === null || event.record.confirmed !== 'unknown') return tell(event);
    const giveUp = clock.after(PROGRAM_CHECK_MS, () => {
      unchecked.delete(id);
      tell(event);
    });
    unchecked.set(id, giveUp);
  };
}

/**
 * Says in the log that a session's recording has a gap. Its owner isn't told: the broker goes on trying by itself, and
 * nothing an owner could do would bring back what the recording missed.
 */
function logRecording(id: string, state: RecordingState): void {
  if (state === 'failed') logger.warn(`The recording of terminal session ${id} can't be written. It misses what is printed until it can`);
  else if (state === 'active') logger.info(`The recording of terminal session ${id} is written again`);
}

/** A session as its owner holds it */
function expose(
  client: TerminalClient,
  { number, source, summary, statuses }: Attachment,
  known: Pick<TerminalSession, 'id' | 'pid' | 'target' | 'recorded' | 'restored' | 'kept' | 'statuses'>,
  { onEvent, onExit }: TerminalListeners,
  clock: TerminalClock,
  leaving: () => boolean,
): TerminalSession {
  let ended = false;
  let cursorSet = false;
  /** Nothing more is heard of the session: it has ended, or this process has left it */
  const over = Promise.withResolvers<void>();
  const end = (code: number | null, signal: string | null) => {
    if (ended) return;
    ended = true;
    over.resolve();
    onExit(code, signal);
  };
  const tell = (event: TerminalEvent) => {
    if (!ended) onEvent?.(event);
  };
  const told = CHECKS_PROGRAMS || known.target !== null ? onceChecked(tell, clock) : tell;
  // Its owner is still awaiting it, and has nowhere to put news before that. What comes meanwhile the stream keeps
  setImmediate(() => {
    if (!source) return end(null, null);
    // Of one that was restored these may be the shell's before it, which nothing tells from its own. They are told all the
    // same, a name that is empty too: what its own shell has said by now would never be heard else
    if (summary) {
      if (summary.title !== '' || known.restored) tell({ kind: 'title', title: summary.title });
      if (summary.cwd !== null) tell({ kind: 'cwdChanged', cwd: summary.cwd });
    }
    for (const record of statuses) if (!known.statuses.includes(record)) told({ kind: 'programStatus', record });
    source.subscribe({
      onFrame() {},
      onSearchMatches() {},
      onSearchDelta() {},
      onEvent(event) {
        if (event.kind === 'exited') end(event.exitCode, event.signal);
        else if (event.kind === 'recording') logRecording(known.id, event.state);
        else if (event.kind !== 'streamClosed') told(event);
        // The broker is gone and its sessions with it, unless it is this process that goes, which ends none
        else if (leaving()) over.resolve();
        else end(null, null);
      },
    });
  });
  return {
    ...known,
    async write(data) {
      if (source) client.sendPush(source.streamId, { kind: 'write', data: Buffer.from(data) });
    },
    async setCursorDefaults(style, blink) {
      // A cursor nobody has set is a block that blinks as programs say, which can't be said by setting it
      if (style === 'block' && blink === 'program' && !cursorSet) return;
      cursorSet = true;
      source?.setCursorDefaults(style, blink !== 'off');
    },
    keep: (kept) => client.keep(number, kept),
    async terminate() {
      // Answered as soon as its processes were told to end, while its recording is still being written
      await unlessGone(client.kill(number));
      await over.promise;
    },
  };
}

/** The file a recording begins with */
const FIRST_SEGMENT = 'seg-000001.apks';

/**
 * When the oldest moment a recording still holds was: when it was begun, for as long as its first segment is there. A
 * recording has a budget, and its oldest segments go once it is spent. The moment it begins with then is told by nobody,
 * and the file of the oldest segment left was made soon after it.
 */
async function firstRecorded(recording: string, createdMs: number): Promise<number> {
  const [oldest] = (await readdir(recording)).filter((file) => file.startsWith('seg-')).sort();
  if (oldest === undefined || oldest === FIRST_SEGMENT) return createdMs;
  const { birthtimeMs } = await stat(path.join(recording, oldest));
  return Math.max(createdMs, Math.round(birthtimeMs));
}

/** Opens a recording at its end, to be looked back through by the clock: the broker counts from the oldest moment it holds */
async function openRewind(client: TerminalClient, recording: string): Promise<TerminalRewind> {
  const { session, durationMs } = await client.rewind(recording, null);
  const opened = (await client.listSessions()).find(({ id }) => id === session);
  const createdMs = opened?.createdMs ?? 0;
  const first = await firstRecorded(recording, createdMs);
  return {
    id: sessionId({ id: session, createdMs }),
    first,
    last: first + durationMs,
    seek: async (at) => first + (await client.seek(session, Math.round(Math.max(0, Math.min(at - first, durationMs))))),
    close: async () => void (await unlessGone(client.kill(session))),
  };
}

/**
 * How many times a start may fail against one binary before the next session is refused with what that
 * failure said, rather than spawning another doomed process.
 *
 * Three, which is what the app's own supervisor allows its API process (`API_CONFIG.MAX_RESTART_ATTEMPTS`).
 * The number is derived from nothing, so it is the one this repo already chose rather than a second opinion.
 */
const START_ATTEMPTS = 3;

/**
 * What a start was attempted against: the binary's identity and the socket it would have bound.
 *
 * **This is what lets the budget below be forgiven without a timer or a reset hatch.** A contributor who
 * rebuilds the broker, or points `APACK_TERMINAL_BINARY` at another build, changes this key and gets a fresh
 * budget by doing the only thing that might fix it. A plain counter would go on refusing the build that is
 * right, and a cooldown would forgive a binary that is still broken, and so go back to spawning a process
 * that cannot start, slower.
 *
 * The binary's size and mtime rather than its bytes: this runs before every start, and a hash of an Electron-
 * sized binary on that path would cost more than the spawn it is deciding about.
 */
function startKey(binary: string, socket: string): string {
  let stamp = 'absent';
  try {
    const { size, mtimeMs } = statSync(binary);
    stamp = `${size}:${mtimeMs}`;
  } catch {
    // An unreadable binary is a key of its own: the start below fails and says so
  }
  return `${binary}@${stamp}->${socket}`;
}

/**
 * The sessions of one broker: the app's own, or one a target's command reaches.
 *
 * `reach` answers a connection to it, and is asked again after one has gone. `target` is what a window is told to draw the
 * sessions from: `null` for the app's own broker.
 */
function brokerSessions(
  target: string | null,
  { clock, theme }: Pick<TerminalServiceOptions, 'clock' | 'theme'>,
  reach: () => Promise<BrokerConnection>,
  own?: {
    /**
     * What a run of failed starts is counted against. The app's own broker fails to start because of its binary, which
     * stays broken until it is replaced. A target fails because a network or a container is not there, which ends by
     * itself: every start is tried, and each one that fails says why.
     */
    startKey(): string;
    /** The broker if it is running, for a question whose answer without one is known: none is started to be told nothing */
    find(): Promise<BrokerConnection | undefined>;
  },
) {
  let live: BrokerConnection | undefined;
  let starting: Promise<BrokerConnection> | undefined;
  let failing: { key: string; count: number; error: unknown } | undefined;
  let leaving = false;

  /** Keeps to a connection for as long as it is open. Of two that were made at once, one is enough */
  const keepTo = (reached: BrokerConnection): BrokerConnection => {
    if (live) {
      reached.client.close();
      return live;
    }
    if (!reached.socket.destroyed) {
      live = reached;
      reached.socket.once('close', () => (live = undefined));
    }
    return reached;
  };
  const running = (): Promise<BrokerConnection> => {
    if (live) return Promise.resolve(live);
    if (starting) return starting;
    const key = own?.startKey() ?? '';
    if (own && failing?.key === key && failing.count >= START_ATTEMPTS) return Promise.reject(failing.error);
    starting = reach()
      .then(
        (reached) => {
          failing = undefined;
          return keepTo(reached);
        },
        (error: unknown) => {
          failing = { key, count: failing?.key === key ? failing.count + 1 : 1, error };
          throw error;
        },
      )
      .finally(() => (starting = undefined));
    return starting;
  };
  const alreadyRunning = async (): Promise<BrokerConnection | undefined> => {
    if (live || starting || !own) return running();
    const found = await own.find();
    return found && keepTo(found);
  };

  return {
    async open(options: TerminalSessionOptions, listeners: TerminalListeners): Promise<TerminalSession> {
      const { client } = await running();
      const env = { ...colorsToTell(theme()), ...options.env };
      const { session: number, ...spawned } = await spawnSession(client, { ...options, env }, target === null);
      // Of a session that a recording was brought back in, and that is over already, nothing tells whose words it has
      const attached = await attachTo(client, number, spawned.restored ? Infinity : 0);
      // The id of one that is over already names nothing any more
      const id = sessionId({ id: number, createdMs: attached.summary?.createdMs ?? 0 });
      return expose(client, attached, { ...spawned, id, target, kept: false, statuses: [] }, listeners, clock, () => leaving);
    },
    async adopt(id: string, listeners: TerminalListeners): Promise<TerminalSession | null> {
      const { client } = await running();
      const found = (await client.listSessions()).find((session) => isRunning(session) && sessionId(session) === id);
      if (!found) return null;
      const attached = await attachTo(client, found.id, found.createdMs);
      if (!attached.source) return null;
      const { statuses } = attached;
      const known = { id, pid: found.pid, target, recorded: null, restored: false, kept: found.kept, statuses };
      return expose(client, attached, known, listeners, clock, () => leaving);
    },
    async sessions(): Promise<readonly TerminalSessionSummary[]> {
      const sessions = (await (await alreadyRunning())?.client.listSessions()) ?? [];
      return sessions
        .filter(isRunning)
        .map(({ id, createdMs, pid, size, kept, title, cwd }) => ({ id: sessionId({ id, createdMs }), pid, ...size, kept, title, cwd }));
    },
    async rewind(recording: string): Promise<TerminalRewind> {
      return openRewind((await running()).client, recording);
    },
    async shutdown() {
      leaving = true;
      (live ?? (await starting?.catch(() => undefined)))?.client.close();
    },
  };
}

/**
 * How long a target's broker has to answer a greeting.
 *
 * **A network wait, so it is sized as one.** The greeting crosses whatever the target's command is (`ssh` resolving a name
 * and negotiating keys, `docker exec` asking a daemon that is busy), and the time a broker on this machine is given is one
 * for a process this app just started beside itself. A command that cannot reach its target usually says so and exits, which
 * ends the wait at once with what it said; this bounds the one that neither answers nor exits, at about what `ssh` itself
 * gives a connection before it gives up.
 */
const TARGET_GREETING_MS = 60_000;

export interface TerminalServiceOptions {
  clock: TerminalClock;
  /** What the app's windows are drawn in now */
  theme: () => Theme;
  /** What replaces `TARGET_GREETING_MS` for a case about a target that never answers, whose subject is the bound */
  startMs?: number;
}

export function createTerminalService({ startMs = TARGET_GREETING_MS, ...app }: TerminalServiceOptions): TerminalService & {
  shutdown(): Promise<void>;
} {
  const { shutdown, ...own } = brokerSessions(null, app, () => reachBroker(ownBroker()), {
    startKey: () => startKey(brokerBinary(), socketPath()),
    find: () => findBroker({ socket: socketPath(), key: brokerKey() }),
  });
  /** A target's sessions and the socket in front of its command, by the target's key */
  const targets = new Map<string, { sessions: ReturnType<typeof brokerSessions>; relay: Promise<Relay> }>();

  /**
   * **A target is a broker reached through a command, behind a socket of this app's.** The socket is served for as long as
   * the service lives and the connection to the broker is made when a session is first asked for: a target nobody opens a
   * terminal on runs no command.
   */
  const at = (target: TerminalTarget): TerminalSessions => {
    const command = [...target.command];
    const key = relayKey(command);
    let known = targets.get(key);
    if (!known) {
      const socket = relaySocketPath(key);
      const relay = serveRelay(socket, command);
      // A socket that could not be served is asked for again by the next call, not remembered as a failure
      relay.catch(() => {
        if (targets.get(key)?.relay === relay) targets.delete(key);
      });
      const sessions = brokerSessions(key, app, async () => {
        const serving = await relay;
        // Connected to and never started: the broker is wherever the command reaches
        const failed = (error?: unknown) =>
          new Error(
            `Couldn't reach the terminal target: ${serving.lastFailure() || (error ? errorMessage(error) : 'it ended the connection')}`,
            {
              cause: error,
            },
          );
        const found = await findBroker({ socket, startMs }).catch((error: unknown) => {
          throw failed(error);
        });
        if (!found) throw failed();
        return found;
      });
      known = { sessions, relay };
      targets.set(key, known);
    }
    const { open, adopt, sessions } = known.sessions;
    return { open, adopt, sessions };
  };

  return {
    ...own,
    at,
    async shutdown() {
      // All at once: closing a target's relay ends its command, which is how one that hasn't answered yet is given up on
      await Promise.all([
        shutdown(),
        ...[...targets.values()].flatMap(({ sessions, relay }) => [
          sessions.shutdown(),
          relay.then(
            (serving) => serving.close(),
            () => {},
          ),
        ]),
      ]);
      targets.clear();
    },
  };
}
