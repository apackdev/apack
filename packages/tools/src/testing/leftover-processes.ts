// What a spec file left running. A process that outlives its file runs on after the suite, on every machine the suite
// runs on, and nothing says so: the run was green.
//
// Two kinds are out of the worker's reach when its file ends. One was detached: it is in a process group of its own, so
// that it outlives whoever started it. The other was orphaned: it is in the worker's group, and what started it, a git
// that ran a hook say, has ended. A child still attached to the worker is not judged: one that holds the worker's pipes
// ends with it, as a bundler's service does, and nothing tells that one from a child that will run on.
import { isMainThread } from 'node:worker_threads';
import {
  _describeProcesses,
  _listProcesses,
  _treeOf,
  pollWhileWorking,
  processWork,
  type ListedProcess,
  type WatchOptions,
} from '@apackdev/sdk/progress';

/** The processes of a listing that are out of the reach of `worker` and came from it, or from a file running beside its own */
export function leftoversIn(processes: readonly ListedProcess[], worker: number): ListedProcess[] {
  const byPid = new Map(processes.map((each) => [each.pid, each]));
  const own = byPid.get(worker);
  if (!own) return [];
  const tree = new Set(_treeOf(processes, worker));
  const inGroup = (pid: number) => byPid.get(pid)?.pgid === own.pgid;
  let run = own;
  while (inGroup(run.ppid)) run = byPid.get(run.ppid)!;
  return processes.filter((each) => {
    if (tree.has(each)) return each.pgid !== own.pgid;
    if (each.pgid !== own.pgid || inGroup(each.ppid)) return false;
    // What was there before the worker is the run it is part of. A listing dates a process to the second: of those the
    // worker shares its second with, what has the run's own parent was started along with it, in one pipeline
    return each.startedAt > own.startedAt || (each.startedAt === own.startedAt && each.ppid !== run.ppid);
  });
}

/** What this worker has already failed a file for, so that the next file in it is not */
const reported = ((globalThis as { [key: symbol]: Set<number> | undefined })[Symbol.for('apack.leftovers')] ??= new Set());

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Whether a process stays. One that was told to go is on its way, however slow the machine is, for as long as it works on that */
const stays = ({ pid }: ListedProcess, timers: WatchOptions['timers']): Promise<boolean> =>
  pollWhileWorking(() => (isRunning(pid) ? undefined : false), {
    what: 'It is still there',
    work: processWork(pid),
    idleMs: 5_000,
    ceilingMs: 10_000,
    timers,
  }).catch(() => true);

/** The processes this worker leaves behind, as `ps` prints them. Empty when there are none */
export async function leftBehind(timers: WatchOptions['timers']): Promise<string> {
  // Windows has no process groups, and in a pool of threads every file's processes are one process's
  if (process.platform === 'win32' || !isMainThread) return '';
  const left = leftoversIn((await _listProcesses()) ?? [], process.pid).filter(({ pid }) => !reported.has(pid));
  const staying = await Promise.all(left.map((each) => stays(each, timers)));
  const behind = left.filter((_process, at) => staying[at]);
  for (const { pid } of behind) reported.add(pid);
  return _describeProcesses(behind);
}
