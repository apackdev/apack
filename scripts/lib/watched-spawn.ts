// Runs a command to its end, bounded by what it does and never by the clock.
//
// - It is ended when its process tree has used no CPU and written nothing for `IDLE_MS`, and the output then says
//   what each process was waiting on. A command that is only slow, on a busy machine or a slow disk, is waited for.
// - It is ended when its tree has spent `CEILING_CPU_MS`, which only a loop that spins reaches.
// - It leads a process group of its own, and the group ends with it: `npm run x` is a shell that starts node that
//   starts workers, and killing the first alone leaves the rest running. An interrupt here ends every group too.
// - A command that exits and leaves something running has failed, and the output names what it left.
//
// `APACK_WATCHDOG=off` lifts both bounds, for a run someone has paused in a debugger.
import { execFile, spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as sleep } from 'node:timers/promises';
import { describeRefusal, describeTree, processWork, watchWork } from '../../packages/apack-sdk/src/progress.ts';

/** The CPU one command's process tree may spend: one hour, several times what the largest suite does */
const CEILING_CPU_MS = 3_600_000;

/**
 * How long a group gets to end by itself, once its leader has exited or it was asked to: a worker that ends after its
 * pool, a test runner closing the app it drives. Waited out only when something does not end
 */
const GRACE_MS = 5_000;

export interface Outcome {
  readonly code: number;
  readonly seconds: number;
  /** The CPU its process tree was seen to spend: a process too short to be seen is not in it */
  readonly cpuSeconds: number;
}

export interface WatchedOptions {
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
  /** Takes the output as it comes, with what is said here about the command's end. Left out, it goes to this process's own */
  readonly output?: (text: string | Buffer) => void;
  /** How long it may do nothing, for a spec: `IDLE_MS` without it */
  readonly idleMs?: number;
}

/** The process groups started here that have not ended, each by the pid of its leader */
const groups = new Set<number>();
/** The signal that told this process to end */
let endingBy: NodeJS.Signals | undefined;

/** Signals a whole group, and answers whether there was any of it left. Windows has no groups: the leader alone */
function signalGroup(leader: number, signal: NodeJS.Signals | 0): boolean {
  try {
    process.kill(process.platform === 'win32' ? leader : -leader, signal);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

const signalGroups = (signal: NodeJS.Signals) => groups.forEach((leader) => signalGroup(leader, signal));

/** Ends this process by the signal it was sent, so whatever waits on it reads an interrupt and not a failure */
function endByItsSignal(): void {
  signalGroups('SIGKILL');
  process.removeAllListeners(endingBy!);
  process.kill(process.pid, endingBy!);
}

/** Ends every group when this process ends. An interrupt asks them first */
let groupsEndHere = (): void => {
  groupsEndHere = () => {};
  process.on('exit', () => signalGroups('SIGKILL'));
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      if (endingBy) return;
      endingBy = signal;
      signalGroups('SIGTERM');
      setTimeout(endByItsSignal, GRACE_MS);
    });
  }
};

/** Whether what is left of a group whose leader has exited ends by itself */
async function groupEnds(leader: number): Promise<boolean> {
  if (process.platform === 'win32') return true;
  for (let waited = 0; signalGroup(leader, 0); waited += 50) {
    if (waited >= GRACE_MS) return false;
    await sleep(50);
  }
  return true;
}

/** What still runs of a group, a line each */
async function describeGroup(leader: number): Promise<string> {
  const listing = await new Promise<string>((resolve) => {
    execFile('ps', ['-A', '-o', 'pgid=,pid=,command='], { maxBuffer: 64 * 1024 * 1024 }, (_error, stdout) => resolve(stdout));
  });
  const members = listing.split('\n').filter((line) => Number(line.trim().split(/\s+/)[0]) === leader);
  return members
    .map(
      (line) =>
        `  pid ${line
          .trim()
          .replace(/^\d+\s+/, '')
          .slice(0, 300)}\n`,
    )
    .join('');
}

/** Runs a program with its arguments, or a string as a shell's command line, as npm runs a script */
export async function runWatched(command: string | readonly [string, ...string[]], options: WatchedOptions = {}): Promise<Outcome> {
  const { cwd, env, output, idleMs } = options;
  const say = output ?? ((text) => process.stderr.write(text));
  const [file, ...args] = typeof command === 'string' ? [command] : command;
  const startedAt = Date.now();
  groupsEndHere();
  const pipe = output ? 'pipe' : 'inherit';
  const child = spawn(file!, args, { cwd, env, detached: true, shell: typeof command === 'string', stdio: ['ignore', pipe, pipe] });
  const leader = child.pid;
  if (leader === undefined) {
    const [error] = (await once(child, 'error')) as [Error];
    say(`${error.message}\n`);
    return { code: 127, seconds: 0, cpuSeconds: 0 };
  }
  groups.add(leader);
  const closed = once(child, 'close');

  let refused = false;
  const watch =
    process.env.APACK_WATCHDOG === 'off'
      ? undefined
      : watchWork({
          work: processWork(leader),
          idleMs,
          watchesOutput: true,
          ceilingMs: CEILING_CPU_MS,
          onRefused: async (refusal) => {
            refused = true;
            say(`\n[ended] it ${describeRefusal(refusal)}\n`);
            // Read before any of it is ended: a disk that does not answer and an event that never came look alike from here
            if (refusal.kind === 'stalled') say((await describeTree(leader)) ?? '');
            signalGroup(leader, 'SIGTERM');
            setTimeout(() => signalGroup(leader, 'SIGKILL'), GRACE_MS).unref();
          },
        });
  for (const stream of [child.stdout, child.stderr]) {
    stream?.on('data', (chunk: Buffer) => {
      watch?.output();
      say(chunk);
    });
  }

  const [exitCode] = (await once(child, 'exit')) as [number | null];
  watch?.stop();
  const leftRunning = !(await groupEnds(leader)) && !refused && !endingBy;
  if (leftRunning) say(`\n[failed] it exited and left this running, which is now killed:\n${await describeGroup(leader)}`);
  signalGroup(leader, 'SIGKILL');
  await closed;
  groups.delete(leader);
  if (endingBy) {
    // Nobody is to be told that the command failed: this process ends by the signal it was sent
    if (groups.size === 0) endByItsSignal();
    await new Promise(() => {});
  }
  return {
    code: refused || leftRunning ? exitCode || 1 : (exitCode ?? 1),
    seconds: (Date.now() - startedAt) / 1000,
    cpuSeconds: (watch?.spentMs() ?? 0) / 1000,
  };
}
