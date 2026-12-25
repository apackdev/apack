// How this app comes to its terminal broker: where one listens, how one is started, and what shows that the one that
// answers is ours. What is said to it is `TerminalClient`'s, which comes with the broker from its own repository
// (`@apackdev/terminal-view`), so nothing of the protocol is written down here.
import { spawn, type ChildProcess } from 'node:child_process';
import { hash } from 'node:crypto';
import * as net from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';
import { BrokerError, DisconnectedError, TerminalClient, type ByteStream } from '@apackdev/terminal-view';
import { createLogger } from '@apackdev/sdk/events';

const logger = createLogger('broker');

/** The variable a broker is given its key in, which it takes out of its environment before any shell starts */
const BROKER_KEY_ENV = 'APACK_TERMINAL_AUTH_KEY';

/** What a broker exits with when another one has the address it was asked to listen at */
const BROKER_HELD_EXIT = 3;

/** How much of what a broker writes to stderr is kept, to say why it ended: a panic with its backtrace fits */
const STDERR_KEPT = 16 * 1024;

/**
 * How long coming to a broker may take, with starting it and its answer. One is there in tens of milliseconds, so this is
 * slack for a busy machine and the end of what has none: a broker that never listens, or takes a connection and says nothing.
 */
const BROKER_START_MS = 10_000;

/** The longest pause between two looks for a broker that was started */
const LONGEST_PAUSE_MS = 500;

export interface BrokerAddress {
  /** A Unix socket's path, or on Windows a named pipe's */
  readonly socket: string;
  /**
   * What this app's own broker is started with: each end of a connection shows the other that it has it. Left out for a
   * broker behind a target's command, which has no key of this app's.
   */
  readonly key?: string;
  /** In place of `BROKER_START_MS`: for a broker across a network, and for a case about the bound itself */
  readonly startMs?: number;
}

/** A broker on this machine, with what starts it */
export interface OwnBroker extends BrokerAddress {
  readonly binary: string;
  readonly env?: NodeJS.ProcessEnv;
}

/** A broker that has answered and proven itself */
export interface BrokerConnection {
  readonly client: TerminalClient;
  readonly socket: net.Socket;
}

/** A socket as `TerminalClient` takes one. It closes once what was written is out, the client's goodbye among it */
function streamOf(socket: net.Socket): ByteStream {
  const on = <T extends unknown[]>(event: 'data' | 'close', listener: (...args: T) => void) => {
    socket.on(event, listener);
    return () => void socket.off(event, listener);
  };
  return {
    write: (bytes) => void socket.write(bytes),
    onData: (listener) => on('data', listener),
    onClose: (listener) => on('close', () => listener()),
    close: () => void socket.destroySoon(),
  };
}

/** Does `work`, which ends with the signal it is given once the time for coming to a broker is over */
async function inTime<T>({ socket, startMs = BROKER_START_MS }: BrokerAddress, work: (late: AbortSignal) => Promise<T>): Promise<T> {
  const late = new AbortController();
  const timer = setTimeout(() => late.abort(), startMs);
  try {
    return await work(late.signal);
  } catch (error) {
    if (!late.signal.aborted) throw error;
    throw new Error(`The terminal broker at ${socket} didn't answer within ${startMs / 1000} s`, { cause: error });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Connects to a broker and greets it: `undefined` where nobody listens, or where whoever did was gone before it answered,
 * as a broker is that is just ending.
 *
 * **One that can't prove it has the key is told nothing.** An address says where a connection went and not to whom: on
 * Windows it is a name that any account may take before this app's broker does, and would then be sent every key typed.
 */
async function greet({ socket: address, key }: BrokerAddress, late: AbortSignal): Promise<BrokerConnection | undefined> {
  const socket = net.createConnection({ path: address, signal: late });
  // Whatever goes wrong with a socket closes it, which the client hears. An `error` nobody listens for ends the process
  socket.on('error', () => {});
  try {
    const client = await TerminalClient.connect(streamOf(socket), {
      clientName: 'apack',
      ...(key !== undefined && { authSecret: hash('sha256', key, 'buffer') }),
    });
    return { client, socket };
  } catch (error) {
    socket.destroy();
    if (error instanceof DisconnectedError && !late.aborted) return undefined;
    if (!(error instanceof BrokerError) || error.code !== 'unauthorized') throw error;
    if (key === undefined) throw new Error(`The terminal broker at ${address} asks for a key, and apack has none for it`, { cause: error });
    throw new Error(
      `The program that answered at ${address} couldn't prove that it's apack's terminal broker. Another account may be `
        + "using its address, or a broker started without apack's key is still running there.",
      { cause: error },
    );
  }
}

/** A broker this process has started, which may not listen yet */
interface StartedBroker {
  /** How it ended, once it has, with why as a sentence */
  readonly ended: Promise<{ readonly code: number | null; readonly why: string }>;
  /** Leaves it to itself, which is how it runs once it was found: this process may end before it */
  leave(): void;
  /** Ends one that was not found. Nobody else has a handle on it, and it may still take the address */
  kill(): void;
}

function start({ binary, socket, env = process.env, key }: OwnBroker): StartedBroker {
  // Detached: sessions outlive whoever started their broker, so it is in no group that a Ctrl-C reaches
  const broker: ChildProcess = spawn(binary, ['serve', '--socket', socket], {
    stdio: ['ignore', 'ignore', 'pipe'],
    env: key === undefined ? env : { ...env, [BROKER_KEY_ENV]: key },
    detached: true,
  });
  let said = '';
  broker.stderr?.setEncoding('utf8').on('data', (text: string) => {
    said = (said + text).slice(-STDERR_KEPT);
  });
  const ended = new Promise<{ code: number | null; why: string }>((resolve) => {
    broker.once('error', (error) => resolve({ code: null, why: `The terminal broker couldn't be started (${error.message})` }));
    // `close` and not `exit`: all it said has arrived by then
    broker.once('close', (code, signal) => {
      const words = said.trim();
      resolve({ code, why: `The terminal broker ended (${signal ?? `status ${code}`})${words && `: ${words}`}` });
    });
  });
  const release = () => {
    broker.unref();
    // A child's pipe keeps this process going by itself. It is a socket, which `stderr`'s type doesn't say
    (broker.stderr as net.Socket | null)?.unref();
  };
  return {
    ended,
    leave() {
      release();
      // One that nobody needs any more ends with 0, and one that found the address taken left it to the one that was found
      void ended.then(({ code, why }) => code !== 0 && code !== BROKER_HELD_EXIT && logger.warn(why));
    },
    kill() {
      if (broker.exitCode === null && broker.signalCode === null && broker.kill()) {
        logger.warn(`The terminal broker started as ${broker.pid} never answered, and was ended`);
      }
      release();
    },
  };
}

/** The broker at an address, or `undefined` where none is */
export const findBroker = (address: BrokerAddress): Promise<BrokerConnection | undefined> =>
  inTime(address, (late) => greet(address, late));

/**
 * The broker at an address, which is started if there is none.
 *
 * **One broker for a data dir, whoever gets there first.** In the app that is Electron's main process or the API, and in a
 * dev run, the command line or a test whoever wants a session. A broker holds its address for as long as it runs, so of
 * two that are started at once the second ends, and who started it finds the first.
 */
export const reachBroker = (broker: OwnBroker): Promise<BrokerConnection> =>
  inTime(broker, async (late) => {
    let started: StartedBroker | undefined;
    try {
      // Nothing says when a broker listens: it writes no line for it, and a pipe's name can't be watched. The one sign it
      // can give is to let go of its stderr (`--detached`), and that is where it says why it died. So it is looked for
      // again, soon at first and then less often
      for (let pause = 10; ; pause = Math.min(2 * pause, LONGEST_PAUSE_MS)) {
        const found = await greet(broker, late);
        if (found) {
          started?.leave();
          return found;
        }
        started ??= start(broker);
        const waited = sleep(pause, undefined, { signal: late });
        const end = await Promise.race([started.ended, waited]);
        if (end === undefined) continue;
        // Another has the address, and is about to listen there or about to leave it; or this one was found by somebody
        // else, who has gone again, and it with them
        if (end.code !== BROKER_HELD_EXIT && end.code !== 0) throw new Error(end.why);
        started = undefined;
        await waited;
      }
    } catch (error) {
      started?.kill();
      throw error;
    }
  });

/**
 * Keeps a broker's sessions running for as long as this process lives.
 *
 * They end with the last lease on their broker, and a lease ends with its connection, which the kernel closes however a
 * process ends: quit, crashed or killed. So there is no handler that has to run for the shells to go with the app.
 */
export async function holdBrokerSessions(broker: OwnBroker): Promise<{ close(): void }> {
  const { client, socket } = await reachBroker(broker);
  try {
    await client.acquireLease({ kind: 'brokerImmediate' });
  } catch (error) {
    socket.destroy();
    throw error;
  }
  // It follows its process's life and is no reason for it to go on
  socket.unref();
  return { close: () => client.close() };
}
