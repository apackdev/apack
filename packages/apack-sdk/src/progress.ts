// Whether another process still works, by the CPU its process tree adds and what it writes: what a wait for one is
// bounded by, instead of the clock. A busy machine makes a process slow and leaves it working, so a time limit ends
// healthy work for the load it ran under.
//
// For Node: processes are listed with `ps`, or with PowerShell on Windows. What starts the repository's checks imports
// this file by its path, since it runs before any package is built.
import { execFile, spawn, spawnSync, type ChildProcess, type ExecFileOptions } from 'node:child_process';
import * as fs from 'node:fs';

/** How long a process tree may add no CPU and write nothing before it counts as stalled, wherever one is watched */
export const IDLE_MS = 120_000;

/** What a party has to add to count as working. A process that only waits still runs its timers */
const WORK_MS = 1_000;

/** How many times `idleMs` a party may wait for the machine between two pieces of work: long, and not for ever */
const MACHINE_ALLOWANCE = 10;

/**
 * How many times its size a ceiling is under `APACK_CEILING=loose`, which the Linux test container sets: its virtual
 * machine counts the host's load as the guest's CPU, so a ceiling held to its size there fires on a busy host. Loosened
 * rather than lifted, because a ceiling is the one bound on a loop that spins, and says where it spun
 */
const LOOSE_CEILING_FACTOR = 10;

/** One process, as a listing of all of them has it */
export interface ListedProcess {
  readonly pid: number;
  readonly ppid: number;
  /** Its process group. Windows has none, and each process is its own there */
  readonly pgid: number;
  readonly cpuMs: number;
  /** When it was started, to the second, to be compared with others: since 1970, on Windows since 1601 */
  readonly startedAt: number;
  /** What `ps` says it does: `D` on Linux and `U` on macOS wait for a disk, `R` is ready to run, `S` sleeps. Empty on Windows */
  readonly state: string;
}

const WINDOWS = process.platform === 'win32';
const LISTING: readonly [string, readonly string[]] = WINDOWS
  ? [
      'powershell.exe',
      [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId) $($_.UserModeTime + $_.KernelModeTime) $(if ($_.CreationDate) { $_.CreationDate.ToFileTimeUtc() } else { 0 })" }',
      ],
    ]
  : ['ps', ['-A', '-o', 'pid=,ppid=,pgid=,time=,stat=,lstart=']];

/** `ps` writes a decimal point and a date in the user's own language otherwise */
const PS_OPTIONS = { maxBuffer: 64 * 1024 * 1024, windowsHide: true, env: { ...process.env, LC_ALL: 'C' } };

/** @internal The processes in what `LISTING` prints. Windows counts both the CPU and the start in units of 100ns */
export function _parseListing(text: string, windows = WINDOWS): ListedProcess[] {
  const row = windows
    ? /^\s*(\d+) (\d+) (\d+) (\d+)\s*$/
    : /^\s*(\d+)\s+(\d+)\s+(\d+)\s+(?:(\d+)-)?(?:(\d+):)?(\d+):([\d.]+)\s+(\S+)\s+(\S.*\d{4})\s*$/;
  return text.split('\n').flatMap((line): ListedProcess[] => {
    const [, pid, ppid, third, ...rest] = row.exec(line) ?? [];
    if (pid === undefined) return [];
    const ids = { pid: Number(pid), ppid: Number(ppid) };
    if (windows) return [{ ...ids, pgid: ids.pid, cpuMs: Number(third) / 1e4, startedAt: Number(rest[0]) / 1e4, state: '' }];
    const [days = 0, hours = 0, minutes = 0, seconds = 0] = rest.slice(0, 4).map((part) => Number(part ?? 0));
    const cpuMs = Math.round((((days * 24 + hours) * 60 + minutes) * 60 + seconds) * 1000);
    return [{ ...ids, pgid: Number(third), cpuMs, startedAt: Date.parse(rest[5]!), state: rest[4]! }];
  });
}

let listing: Promise<ListedProcess[] | undefined> | undefined;

/** @internal Every process of the machine, or nothing where they can't be listed. Who asks while one is taken gets that one */
export function _listProcesses(): Promise<ListedProcess[] | undefined> {
  return (listing ??= new Promise((resolve) => {
    execFile(LISTING[0], LISTING[1], PS_OPTIONS, (error, stdout) => {
      listing = undefined;
      resolve(error ? undefined : _parseListing(stdout));
    });
  }));
}

/** @internal The same for a caller that can't await */
export function _listProcessesSync(): ListedProcess[] | undefined {
  const { status, stdout } = spawnSync(LISTING[0], LISTING[1], { ...PS_OPTIONS, encoding: 'utf8' });
  return status === 0 ? _parseListing(stdout) : undefined;
}

/**
 * @internal The process tree of `leader`: it, what is in its group, and what any of those started, which may be in a
 * group of its own. Windows gives the id of a process that ended to a new one, so a process older than what its
 * parent's id names was started by another
 */
export function _treeOf(processes: readonly ListedProcess[], leader: number): ListedProcess[] {
  const tree = new Set(processes.filter(({ pid, pgid }) => pid === leader || pgid === leader));
  // A set goes on to what is added while it is gone through
  for (const parent of tree) {
    for (const each of processes) if (each.ppid === parent.pid && each.startedAt > parent.startedAt - 2_000) tree.add(each);
  }
  return [...tree];
}

/**
 * @internal What each of these processes is doing, as `ps` prints it, with its column heads: for a report of what one was
 * waiting for. In the state (`STAT`), `D` or `U` waits for a disk, `S` for an event, and `R` runs or waits for a processor.
 * Empty where none of them is there any more
 */
export function _describeProcesses(processes: readonly ListedProcess[]): Promise<string> {
  if (WINDOWS || processes.length === 0) return Promise.resolve('');
  const pids = processes.map(({ pid }) => pid).join(',');
  return new Promise((resolve) => {
    // It fails where one of them has gone, and still lists the others
    execFile('ps', ['-ww', '-o', 'pid,ppid,stat,time,wchan,args', '-p', pids], PS_OPTIONS, (_error, stdout) => {
      const lines = stdout.split('\n').filter((line) => line.trim() !== '');
      resolve(lines.length > 1 ? lines.map((line) => `  ${line.slice(0, 300)}\n`).join('') : '');
    });
  });
}

/** Whether a thread of a process waits for a disk, on Linux, where a process has the state of its first thread alone */
function threadWaitsForDisk(pid: number): boolean {
  try {
    return fs.readdirSync(`/proc/${pid}/task`).some((thread) => {
      const stat = fs.readFileSync(`/proc/${pid}/task/${thread}/stat`, 'utf8');
      // The state follows the name, which is in brackets and may hold anything
      return stat.startsWith(' D ', stat.lastIndexOf(')') + 1);
    });
  } catch {
    return false; // Another system, or it has ended
  }
}

/**
 * What a process waits for that is the machine's to give. On a slow disk a filesystem holds every process that touches
 * it while it writes, for minutes, and on a busy machine one that is ready to run gets no processor: neither has stopped
 */
function machineWait({ pid, state, cpuMs }: ListedProcess, spentBefore: number | undefined): string | undefined {
  if (/^[DU]/.test(state) || threadWaitsForDisk(pid)) return `pid ${pid} waited for a disk`;
  return state.startsWith('R') && cpuMs === spentBefore ? `pid ${pid} waited for a processor` : undefined;
}

/** What a party has done, as one reading has it */
export interface Work {
  /** The CPU it has spent, in milliseconds. From when it counts is the reading's own to say: what is compared is its growth */
  readonly ms: number;
  /** What it waits for that is the machine's to give, a disk or a processor. It does no work then and has not stopped */
  readonly heldBy?: string;
}

/** Reads what a party has done: nothing where that can't be read */
export type WorkReading = () => Promise<Work | undefined>;

/**
 * What a process tree does. Each process is counted by itself, so what one did before it ended stays counted. Of one
 * that has no pid, since it never started, nothing can be read. `list` is for a spec, which has processes of its own
 */
export function processWork(leader: number | undefined, list = _listProcesses): WorkReading {
  if (leader === undefined) return () => Promise.resolve(undefined);
  let before = new Map<number, number>();
  let ms = 0;
  return async () => {
    const processes = await list();
    if (!processes) return undefined;
    const tree = _treeOf(processes, leader);
    const heldBy = tree.map((each) => machineWait(each, before.get(each.pid))).find((wait) => wait !== undefined);
    for (const { pid, cpuMs } of tree) ms += Math.max(0, cpuMs - (before.get(pid) ?? 0));
    before = new Map(tree.map(({ pid, cpuMs }) => [pid, cpuMs]));
    return { ms, heldBy };
  };
}

/** What a party is watched by */
export interface WatchOptions {
  readonly work: WorkReading;
  /** How long it may do nothing: `IDLE_MS` without it */
  readonly idleMs?: number;
  /** The CPU it may spend from its first reading on, which only a loop that spins reaches. No limit without it */
  readonly ceilingMs?: number;
  /** The timers to use where the process's own may be faked */
  readonly timers?: Pick<typeof globalThis, 'setInterval' | 'clearInterval' | 'setTimeout'>;
}

/** A running watch */
export interface Watch {
  /** The party wrote something, which is work too */
  output(): void;
  /** Ends the watch. Done once the reading being taken is: until then a process that lists processes may run */
  stop(): Promise<void>;
}

const seconds = (ms: number): string => `${Math.round(ms / 100) / 10}s`;

/**
 * Watches what another party does, and says when to give up on it: once it has done nothing for `idleMs`, or has spent
 * `ceilingMs` of CPU.
 *
 * `onRefused` is told why, once, as the end of a sentence about the party: "did no work for 120s".
 *
 * Nothing here reads the clock. It is asked every few seconds, and has stalled once it was found to do nothing as many
 * times in a row as `idleMs` holds. So the time in which nobody could look doesn't count: a laptop that slept, or a
 * process whose own work kept this timer from running. A reading that finds it waiting for the machine is not counted
 * either, up to `MACHINE_ALLOWANCE` times `idleMs`.
 */
export function watchWork(options: WatchOptions & { readonly onRefused: (why: string) => void }): Watch {
  const { work, onRefused, idleMs = IDLE_MS, ceilingMs, timers = globalThis } = options;
  const limitMs = (ceilingMs ?? Infinity) * (process.env.APACK_CEILING === 'loose' ? LOOSE_CEILING_FACTOR : 1);
  const everyMs = Math.min(5_000, idleMs / 4);
  const looks = Math.ceil(idleMs / everyMs);
  /** What the last reading said, what was spent since the first one, and how much of that when it last counted as working */
  let last: number | undefined;
  let spent = 0;
  let counted = 0;
  let quiet = 0;
  let held = 0;
  let heldBy = '';
  let stopped = false;
  let reading: Promise<void> | undefined;

  const worked = () => {
    counted = spent;
    quiet = held = 0;
  };
  const stop = async () => {
    stopped = true;
    timers.clearInterval(timer);
    await reading;
  };
  const refuse = (why: string) => {
    void stop();
    onRefused(why);
  };
  const judge = (wait: string | undefined) => {
    if (spent >= limitMs) refuse(`spent ${seconds(spent)} of CPU, and ${seconds(limitMs)} is its limit`);
    else if (spent - counted >= WORK_MS) worked();
    else if (wait !== undefined && held < looks * MACHINE_ALLOWANCE) {
      held++;
      heldBy = wait;
    } else if (++quiet >= looks) {
      refuse(
        `did no work for ${seconds(idleMs)}${held > 0 ? `, besides ${seconds(held * everyMs)} of waiting for the machine (${heldBy})` : ''}`,
      );
    }
  };
  const timer = timers.setInterval(() => {
    // One that is not back by now is the machine's doing too
    if (reading) return judge('its processes were not listed');
    reading = work()
      .catch(() => undefined)
      .then((found) => {
        reading = undefined;
        if (stopped) return;
        // One that starts again from nothing is another process in the party's place
        if (found) spent += Math.max(0, found.ms - (last ?? found.ms));
        last = found?.ms ?? last;
        judge(found?.heldBy);
      });
  }, everyMs);
  // In a browser's DOM, which a spec may have in place of Node's globals, a timer is a number
  (timer as { unref?: () => void }).unref?.();
  return { output: worked, stop };
}

/** Waits for another party to answer for as long as it works, however late that is. `what` begins the sentence that says it didn't */
export async function answerWhileWorking<T>(
  answer: Promise<T>,
  { what, ...options }: WatchOptions & { readonly what: string },
): Promise<T> {
  let watch: Watch | undefined;
  const refused = new Promise<never>((_resolve, reject) => {
    watch = watchWork({ ...options, onRefused: (why) => reject(new Error(`${what} did not answer, and ${why}`)) });
  });
  try {
    return await Promise.race([answer, refused]);
  } finally {
    void watch?.stop();
  }
}

/**
 * Asks `probe` until it finds something, for as long as the party that will make it works: a file another process writes,
 * a port it opens. `what` begins the sentence that says why it was given up on: "No port appeared: the app"
 */
export async function pollWhileWorking<T>(
  probe: () => T | undefined | Promise<T | undefined>,
  { what, pollMs = 100, ...options }: WatchOptions & { readonly what: string; readonly pollMs?: number },
): Promise<T> {
  const { timers = globalThis } = options;
  let refused: Error | undefined;
  const onRefused = (why: string) => (refused = new Error(`${what} ${why}`));
  const watch = watchWork({ ...options, onRefused });
  try {
    for (;;) {
      const found = await probe();
      if (found !== undefined) return found;
      if (refused) throw refused;
      await new Promise((resolve) => {
        timers.setTimeout(resolve, pollMs);
      });
    }
  } finally {
    void watch.stop();
  }
}

/** An `AbortSignal` that aborts once a party has stopped working, for work that is handed a signal. `stop` once it is done */
export function workSignal(options: WatchOptions): { signal: AbortSignal; stop(): void } {
  const controller = new AbortController();
  const watch = watchWork({ ...options, onRefused: (why) => controller.abort(new Error(`The work ${why}`)) });
  return { signal: controller.signal, stop: () => void watch.stop() };
}

/** `execFile`'s options, with `timeout` the CPU its process tree may spend, in milliseconds */
export type ExecFileWhileWorkingOptions = ExecFileOptions & { readonly encoding?: BufferEncoding };

/**
 * `promisify(execFile)`, bounded by what the process does and not by the clock: it is ended once its tree has done
 * nothing for `IDLE_MS`, or has spent `timeout` of CPU.
 */
export function execFileWhileWorking(
  file: string,
  args: readonly string[],
  { timeout, signal, ...options }: ExecFileWhileWorkingOptions = {},
): Promise<{ stdout: string; stderr: string }> & { child: ChildProcess } {
  const ended = new AbortController();
  let why: string | undefined;
  let watch: Watch | undefined;
  const { promise, resolve, reject } = Promise.withResolvers<{ stdout: string; stderr: string }>();
  const child = execFile(
    file,
    args,
    {
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
      ...options,
      signal: signal ? AbortSignal.any([signal, ended.signal]) : ended.signal,
    },
    (error, stdout, stderr) => {
      void watch?.stop();
      if (!error) return resolve({ stdout, stderr });
      if (why !== undefined) error.message = `${file} ${args.join(' ')} was ended: it ${why}\n${error.message}`;
      reject(Object.assign(error, { stdout, stderr }));
    },
  );
  if (child.pid !== undefined) {
    const onRefused = (reason: string) => {
      why = reason;
      ended.abort(new Error(reason));
    };
    watch = watchWork({ work: processWork(child.pid), ceilingMs: timeout, onRefused });
    for (const stream of [child.stdout, child.stderr]) stream?.on('data', watch.output);
  }
  return Object.assign(promise, { child });
}

/** Why a process `runProcess` ran did not end with exit code 0. Each carries what the process wrote before it ended */
export type ProcessFailure =
  /** It never ran: the file is missing or not executable (`error.code` is `ENOENT` or `EACCES`), or the system refused it */
  | { readonly kind: 'not-started'; readonly error: NodeJS.ErrnoException }
  /** It ran and ended by itself, with another exit code or on a signal nobody here sent */
  | {
      readonly kind: 'exited';
      readonly exitCode: number | null;
      readonly signal: NodeJS.Signals | null;
      readonly stdout: string;
      readonly stderr: string;
    }
  /** The caller's signal aborted, with that signal's reason: an `AbortSignal.timeout` aborts with a `TimeoutError` */
  | { readonly kind: 'aborted'; readonly reason: unknown; readonly stdout: string; readonly stderr: string }
  /** It stopped working, or spent its CPU: `why` is the end of a sentence about it, as `watchWork` says it */
  | { readonly kind: 'refused'; readonly why: string; readonly stdout: string; readonly stderr: string };

/** How a process `runProcess` ran ended: its output, or the one reason it has none to trust */
export type ProcessOutcome =
  | { readonly ok: true; readonly stdout: string; readonly stderr: string }
  | { readonly ok: false; readonly failure: ProcessFailure };

export interface RunProcessOptions {
  readonly cwd?: string;
  /** The child's whole environment. This process's own when left out */
  readonly env?: NodeJS.ProcessEnv;
  /** Written to the child's stdin, which is then closed. Left out, stdin is closed empty */
  readonly input?: string;
  /**
   * Ends the run when it aborts. The one place a clock comes in, and only when the caller brings one
   * (`AbortSignal.timeout`): for a child whose work is a wait on a network, which no reading of its CPU describes
   */
  readonly signal?: AbortSignal;
  /** The CPU its process tree may spend, which only a loop that spins reaches. No limit when left out */
  readonly cpuMs?: number;
  /** How long the tree may add no CPU and write nothing before it is ended: `IDLE_MS` when left out */
  readonly idleMs?: number;
}

/** How long a child that was asked to stop may do nothing before it is killed, and the CPU it may spend on stopping */
const STOP_IDLE_MS = 5_000;
const STOP_CPU_MS = 10_000;

/**
 * Runs one process to its end and says how it ended, as a value: nothing is thrown for one that failed.
 *
 * - It is killed when its tree does nothing for `idleMs` or spends `cpuMs`, never for being slow on a busy machine.
 * - When the caller's `signal` aborts it is asked to end, and killed once it does nothing about that.
 * - It is gone when the promise settles, however it ended. A process it started and left running is not followed.
 */
export function runProcess(file: string, args: readonly string[], options: RunProcessOptions = {}): Promise<ProcessOutcome> {
  const { cwd, env, input, signal, cpuMs, idleMs = IDLE_MS } = options;
  return new Promise<ProcessOutcome>((resolve) => {
    const fail = (failure: ProcessFailure) => resolve({ ok: false, failure });
    if (signal?.aborted) return fail({ kind: 'aborted', reason: signal.reason, stdout: '', stderr: '' });
    let child: ChildProcess;
    try {
      child = spawn(file, args, { cwd, env, stdio: 'pipe', windowsHide: true });
    } catch (error) {
      return fail({ kind: 'not-started', error: error as NodeJS.ErrnoException });
    }
    const { pid } = child;
    if (pid === undefined) return void child.once('error', (error) => fail({ kind: 'not-started', error }));

    /** Why it was ended from here, once it was: what the exit that follows is reported as */
    let ended: { readonly kind: 'aborted'; readonly reason: unknown } | { readonly kind: 'refused'; readonly why: string } | undefined;
    let watch = watchWork({
      work: processWork(pid),
      idleMs,
      ceilingMs: cpuMs,
      onRefused: (why) => {
        ended = { kind: 'refused', why };
        child.kill('SIGKILL');
      },
    });
    const stop = () => {
      ended ??= { kind: 'aborted', reason: signal?.reason };
      child.kill('SIGTERM');
      void watch.stop();
      // One that cleans up is waited for, and one that ignores the request does nothing
      const bounds = { idleMs: Math.min(STOP_IDLE_MS, idleMs), ceilingMs: STOP_CPU_MS };
      watch = watchWork({ work: processWork(pid), ...bounds, onRefused: () => child.kill('SIGKILL') });
    };
    signal?.addEventListener('abort', stop, { once: true });

    const written = [child.stdout, child.stderr].map((stream) => {
      const chunks: Buffer[] = [];
      stream?.on('data', (chunk: Buffer) => {
        chunks.push(chunk);
        watch.output();
      });
      return () => Buffer.concat(chunks).toString('utf8');
    });
    // A signal that could not be delivered, and a write to a child that ended without reading its input: its end is still waited for
    child.on('error', () => undefined);
    child.stdin?.on('error', () => undefined);
    // `close` waits for the pipes too, which a process the child left running holds open
    child.on('exit', () => {
      if (ended) for (const stream of [child.stdout, child.stderr]) stream?.destroy();
    });
    child.on('close', (exitCode, exitSignal) => {
      void watch.stop();
      signal?.removeEventListener('abort', stop);
      const [stdout, stderr] = [written[0]!(), written[1]!()];
      if (ended) fail({ ...ended, stdout, stderr });
      else if (exitCode === 0) resolve({ ok: true, stdout, stderr });
      else fail({ kind: 'exited', exitCode, signal: exitSignal, stdout, stderr });
    });
    child.stdin?.end(input);
  });
}
