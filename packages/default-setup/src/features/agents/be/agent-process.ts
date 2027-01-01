// The process an agent is: run once for what it prints, or talked to in lines of JSON for as long as it lives.
import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import { homedir } from 'node:os';
import type { Readable } from 'node:stream';
import { withoutAppProcessEnv } from '@apackdev/sdk/utils';
import { createLogger } from '@apackdev/sdk/events';
import { processWork, runProcess, workSignal, type WorkReading } from '@apackdev/sdk/progress';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { decodeNdjson, encodeNdjsonLine } from '#features/code/be/utils/ndjson.ts';
import { programOf, startOf, type AgentIdentity } from './programs.ts';
import { createStderrTail } from './stderr-tail.ts';

const logger = createLogger('agent-process');

/** Long enough for an agent told to end to write its session down, which it does as it ends */
const KILL_GRACE_MS = 10_000;

export interface AgentRunOptions {
  /** The folder it is to work in. Absent for what is about none, which is done in the user's own */
  cwd?: string;
  /** What the agent's environment has beside the user's own */
  env?: NodeJS.ProcessEnv;
}

/**
 * What an agent runs in: the user's own environment, without what the app set in it for itself. What the agent's tools
 * run inherits this too. The key is one the app's own process may have been given; an agent uses it before the user's
 * sign-in, and is refused with it.
 */
function environmentOf(env: NodeJS.ProcessEnv = {}): NodeJS.ProcessEnv {
  const { ANTHROPIC_API_KEY: _theAppsOwn, ...inherited } = withoutAppProcessEnv(process.env);
  return { ...inherited, ...env };
}

export interface AgentAsking extends AgentRunOptions {
  input?: string;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** The exit code by which it says no. What it printed is an answer then too */
  saysNoWith?: number;
  /** Finds why it failed in what it printed, for one that says it there. What it writes where an error belongs may be another thing */
  whyIn?: (printed: string) => string | undefined;
}

/** Runs the agent once, on `input` where it reads any, and gives what it printed. Rejects with what went wrong, in words for the user */
export async function runAgent(
  agent: AgentIdentity,
  args: readonly string[],
  { cwd = homedir(), env, input, signal, timeoutMs = 30_000, saysNoWith, whyIn }: AgentAsking = {},
): Promise<string> {
  const at = { program: programOf(agent), cwd };
  const { command, first } = startFor(agent, at);
  // The caller's clock, and the only one: the rest of its life is `runProcess`'s
  // oxlint-disable-next-line apack/clock -- a model is asked over the network, and nothing of the process says whether it answers
  const deadline = AbortSignal.timeout(timeoutMs);
  const outcome = await runProcess(command, [...first, ...args], {
    cwd,
    env: environmentOf(env),
    input,
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
  });
  if (outcome.ok) return outcome.stdout.trim();

  const { failure } = outcome;
  switch (failure.kind) {
    case 'not-started':
      throw notStarted(agent, at, failure.error);
    case 'exited': {
      const printed = failure.stdout.trim();
      if (failure.exitCode === saysNoWith && printed) return printed;
      throw new Error(describeEnd(agent, { ...failure, stderr: whyIn?.(printed) || failure.stderr.trim() || printed }));
    }
    // Whichever signal aborted first is the reason it was stopped for
    case 'aborted':
      if (failure.reason !== deadline.reason) throw failure.reason;
      throw new Error(`${agent.name} didn't answer within ${Math.round(timeoutMs / 1000)} seconds`);
    case 'refused':
      throw new Error(`${agent.name} was stopped: it ${failure.why}`);
  }
}

export interface ProcessEnd {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  stderr: string;
}

export interface AgentProcess {
  /** What it says, a value for each line, until it is gone */
  readonly lines: AsyncIterable<unknown>;
  /** How it ended, once it is gone and all it said has been read */
  readonly gone: Promise<ProcessEnd>;
  /** What it has worked so far, for a wait that lasts while it does (`answerWhileWorking`) */
  readonly work: WorkReading;
  /** Tells it something; false when it takes no more */
  write(message: object): boolean;
  /** Tells it that nothing more is coming, and waits for it to be gone: as long as it works, and no longer than that */
  close(): Promise<void>;
  /** Ends it once it does no work, though more may be coming, unless what this answers is called before */
  endUnlessWorking(): () => void;
  /** Tells it to end, and ends it when it has not in time */
  kill(): void;
}

export interface AgentStarting extends AgentRunOptions {
  /** Has it told to end as this aborts. One that has aborted already starts nothing */
  signal?: AbortSignal;
  killGraceMs?: number;
  idleMs?: number;
}

/** Starts the agent as a process to talk to in lines of JSON. Rejects when it is not one that can be started */
export async function startAgent(
  agent: AgentIdentity,
  args: readonly string[],
  { cwd = homedir(), env, signal, killGraceMs = KILL_GRACE_MS, idleMs }: AgentStarting = {},
): Promise<AgentProcess> {
  signal?.throwIfAborted();
  const at = { program: programOf(agent), cwd };
  const { command, first } = startFor(agent, at);
  const child = spawn(command, [...first, ...args], {
    cwd,
    env: environmentOf(env),
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const gone = new Promise<ProcessEnd>((resolve) => {
    child.once('close', (exitCode, signal) => resolve({ exitCode, signal, stderr: stderr.text() }));
  });

  // What it writes there is kept for how it ended, and it may write for as long as a conversation lasts
  const stderr = createStderrTail();
  child.stderr.on('data', (chunk: Buffer) => stderr.append(chunk));
  // A process that ends while it is being written to. That it is gone is heard from the process
  child.stdin.on('error', (error) => logger.debug('an agent took no more', { agent: agent.id, error: error.message }));

  const pid = await new Promise<number>((resolve, reject) => {
    child.once('spawn', () => resolve(child.pid!));
    child.once('error', (error) => reject(notStarted(agent, at, error)));
  });
  child.on('error', (error) => logger.warn('an agent could not be signalled', { agent: agent.id, pid, error: error.message }));

  let grace: NodeJS.Timeout | undefined;
  const kill = () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    child.kill('SIGTERM');
    grace ??= setTimeout(() => {
      logger.warn('an agent did not end when it was told to', { agent: agent.id, pid });
      child.kill('SIGKILL');
    }, killGraceMs).unref();
  };
  child.once('exit', () => {
    clearTimeout(grace);
    signal?.removeEventListener('abort', kill);
    closeOnceRead([child.stdout, child.stderr]);
  });
  signal?.addEventListener('abort', kill);
  if (signal?.aborted) kill();

  const work = processWork(pid);
  const endUnlessWorking = () => {
    const watch = workSignal({ work, idleMs });
    watch.signal.addEventListener('abort', kill, { once: true });
    return watch.stop;
  };
  const close = async () => {
    child.stdin.end();
    const callOff = endUnlessWorking();
    await gone;
    callOff();
  };
  let closing: Promise<void> | undefined;
  return {
    lines: valuesOf(agent, child.stdout),
    gone,
    work,
    write(message) {
      if (!child.stdin.writable) return false;
      child.stdin.write(encodeNdjsonLine(message));
      return true;
    },
    close: () => (closing ??= close()),
    endUnlessWorking,
    kill,
  };
}

/** What a process that ended without being asked to is told of as */
export function describeEnd({ name }: AgentIdentity, { exitCode, signal, stderr }: ProcessEnd): string {
  const how = signal ? `was stopped by ${signal}` : `ended with exit code ${exitCode}`;
  const said = stderr.trim().slice(-500);
  return `${name} ${how}${said ? `: ${said}` : ''}`;
}

/** An agent whose program is not there, or can not be run */
export class AgentNotFound extends Error {
  /** Where it was looked for, for a screen that says itself what can be done about it */
  readonly where: string;

  constructor({ name, program: { install } }: AgentIdentity, program: string, cause: Error) {
    const where = `${name} wasn't found at "${program}"`;
    super(`${where}. Install it with \`${install}\`, or set its program in Settings → Agents.`, { cause });
    this.where = where;
  }
}

/** What an agent is, as it is started, and where */
interface StartedAt {
  program: string;
  cwd: string;
}

function startFor(agent: AgentIdentity, at: StartedAt): ReturnType<typeof startOf> {
  try {
    return startOf(at.program);
  } catch (error) {
    throw notStarted(agent, at, error as Error);
  }
}

function notStarted(agent: AgentIdentity, at: StartedAt, error: Error): Error {
  const { code } = error as NodeJS.ErrnoException;
  // A folder that is gone reads as the program not being there
  if (!fs.existsSync(at.cwd)) return new Error(`The folder ${at.cwd} no longer exists`, { cause: error });
  return code === 'ENOENT' || code === 'EACCES' ? new AgentNotFound(agent, at.program, error) : error;
}

/**
 * Has `hear` take each line an agent says, until it is gone. One that it fails on, as it may on what another version of the
 * agent writes, is noted and passed over: a line is no reason to lose all that comes after it.
 */
export async function hearLines<Line>(
  agent: AgentIdentity,
  { lines }: Pick<AgentProcess, 'lines'>,
  hear: (line: Line) => void,
): Promise<void> {
  for await (const line of lines) {
    try {
      hear(line as Line);
    } catch (error) {
      logger.warn('a line of an agent could not be read', {
        agent: agent.id,
        line: JSON.stringify(line).slice(0, 200),
        error: errorMessage(error),
      });
    }
  }
}

/** The values of a stream of JSON lines. A line that is none is noted and passed over */
async function* valuesOf(agent: AgentIdentity, output: Readable): AsyncGenerator<unknown> {
  for await (const line of decodeNdjson(output)) {
    if (line.ok) yield line.value;
    else logger.warn('an agent wrote a line that is no JSON', { agent: agent.id, line: line.raw.slice(0, 200) });
  }
}

/**
 * Closes the outputs of a process that has ended, once what it wrote has been read. A program it started may have
 * been given them too, and holds them open for as long as it runs: a server left in the background, say. All the
 * process wrote was there to be read as it ended, so a turn of the event loop that waits for more and is brought none
 * has read it. Such a turn comes at once even while another program goes on writing: it takes less time than a write.
 */
function closeOnceRead(outputs: (Readable & { bytesRead?: number })[]): void {
  /** What had been read by the last turn, where that turn left nothing for the reader to take */
  let lastRead: number | undefined;
  const check = (): void => {
    // Its reader is at something else, and more is brought only once that is taken
    if (outputs.some((output) => output.readableLength > 0)) {
      lastRead = undefined;
      setTimeout(check, 20);
      return;
    }
    const read = outputs.reduce((total, output) => total + (output.bytesRead ?? 0), 0);
    if (read === lastRead) {
      for (const output of outputs) output.destroy();
      return;
    }
    lastRead = read;
    setImmediate(check);
  };
  setImmediate(check);
}
