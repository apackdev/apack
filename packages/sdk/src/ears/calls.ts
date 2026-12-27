// What a stretch of work asks of a database: every read, every write made outside a unit, and every unit with the writes
// it held, each with the time it took and the code that made it. A development app counts its own, and a spec asserts
// what a read costs. Nothing is counted, and no stack is read, until counting is started.

/** What a counted call was. A unit holds the writes made in it */
export type CallKind = 'read' | 'write' | 'unit';

/** The calls that one piece of code made, of one kind */
export interface CallSite {
  /** The first three frames of the stack outside the data's own code, innermost first, joined by ` < `, each a file and line */
  site: string;
  kind: CallKind;
  /** Whether a watch made them, reading again after a commit */
  watch: boolean;
  calls: number;
  /** The writes they made: one each, and for a unit all that it held */
  writes: number;
  ms: number;
}

/** How often one watch read again */
export interface WatchCount {
  /** The watch's label */
  label: string;
  runs: number;
  ms: number;
}

/** What was counted since counting started */
export interface CallReport {
  /** Whether counting goes on */
  counting: boolean;
  /** From the start of counting to now, or to its end */
  elapsedMs: number;
  totals: Record<CallKind, { calls: number; writes: number; ms: number }> & { watchRuns: { calls: number; ms: number } };
  /** Those that took the most time first */
  sites: CallSite[];
  watches: WatchCount[];
}

export interface CallCounting {
  /** Starts from nothing */
  start(): void;
  report(): CallReport;
  /** Ends counting, and answers what was counted */
  stop(): CallReport;
}

/** What the data's operations tell of themselves */
export interface CallRecorder {
  call<T>(kind: CallKind, run: () => T): T;
  /** Runs a watch's read, every read in it its own */
  watch<T>(label: string, read: () => T): T;
}

/** The frames of the data's own code, which are no site */
const OWN_FRAMES = /\/(?:packages\/sdk|@apackdev\/sdk)\/(?:src|dist)\/ears\/|\/(?:@elmdb\/ears|elmdb)\//;
/** Where a path is cut: what comes before differs between two checkouts, and between two data folders */
const ROOTS = ['/packages/', '/node_modules/', '/packs/'];
const SITE_FRAMES = 3;
const STACK_DEPTH = 40;

/** Which code asks the database, as `CallSite.site` has it @internal */
export function _callSite(): string {
  const limit = Error.stackTraceLimit;
  Error.stackTraceLimit = STACK_DEPTH;
  const stack = new Error().stack ?? '';
  Error.stackTraceLimit = limit;
  const frames = stack.split('\n').flatMap((line) => {
    const found = /\(?([^\s()]+):(\d+):\d+\)?\s*$/.exec(line);
    if (!found) return [];
    const at = found[1]!.startsWith('file://') ? decodeURIComponent(new URL(found[1]!).pathname) : found[1]!;
    return OWN_FRAMES.test(at) ? [] : [`${at.slice(Math.max(...ROOTS.map((root) => at.lastIndexOf(root))) + 1)}:${found[2]}`];
  });
  return frames.slice(0, SITE_FRAMES).join(' < ') || 'unknown';
}

const byTime = (a: { ms: number }, b: { ms: number }) => b.ms - a.ms;

/** Counts one database's calls. A call made within another is part of it: a read in a unit counts, a read in a read doesn't */
export function createCallCounting(): { counting: CallCounting; recorder: CallRecorder } {
  let startedAt = 0;
  let stoppedAt: number | undefined = 0;
  let sites = new Map<string, CallSite>();
  let watches = new Map<string, WatchCount>();
  /** The unit that is open, whose writes are counted as its own */
  let unit: { writes: number } | undefined;
  let isInRead = false;
  let isInWatch = false;

  const isCounting = () => stoppedAt === undefined;

  const count = (kind: CallKind, ms: number, writes: number, site: string) => {
    const key = `${kind} ${isInWatch} ${site}`;
    let held = sites.get(key);
    if (!held) sites.set(key, (held = { site, kind, watch: isInWatch, calls: 0, writes: 0, ms: 0 }));
    held.calls += 1;
    held.writes += writes;
    held.ms += ms;
  };

  const report = (): CallReport => {
    const total = (kind: CallKind) => {
      const of = [...sites.values()].filter((site) => site.kind === kind);
      const sum = (what: 'calls' | 'writes' | 'ms') => of.reduce((all, site) => all + site[what], 0);
      return { calls: sum('calls'), writes: sum('writes'), ms: sum('ms') };
    };
    const ran = [...watches.values()];
    return {
      counting: isCounting(),
      elapsedMs: (stoppedAt ?? performance.now()) - startedAt,
      totals: {
        read: total('read'),
        write: total('write'),
        unit: total('unit'),
        watchRuns: { calls: ran.reduce((all, { runs }) => all + runs, 0), ms: ran.reduce((all, { ms }) => all + ms, 0) },
      },
      sites: [...sites.values()].map((site) => ({ ...site })).toSorted(byTime),
      watches: ran.map((watch) => ({ ...watch })).toSorted(byTime),
    };
  };

  return {
    counting: {
      start() {
        startedAt = performance.now();
        stoppedAt = undefined;
        sites = new Map();
        watches = new Map();
      },
      report,
      stop() {
        stoppedAt ??= performance.now();
        return report();
      },
    },
    recorder: {
      call(kind, run) {
        if (!isCounting() || (kind === 'read' && isInRead) || (kind === 'unit' && unit)) return run();
        if (kind === 'write' && unit) {
          unit.writes += 1;
          return run();
        }
        const site = _callSite();
        const own = { writes: kind === 'write' ? 1 : 0 };
        if (kind === 'unit') unit = own;
        if (kind === 'read') isInRead = true;
        const from = performance.now();
        try {
          return run();
        } finally {
          if (kind === 'unit') unit = undefined;
          if (kind === 'read') isInRead = false;
          // A unit that wrote nothing is no more than the reads in it
          if (kind !== 'unit' || own.writes > 0) count(kind, performance.now() - from, own.writes, site);
        }
      },
      watch(label, read) {
        if (!isCounting()) return read();
        const outer = isInWatch;
        isInWatch = true;
        const from = performance.now();
        try {
          return read();
        } finally {
          isInWatch = outer;
          let held = watches.get(label);
          if (!held) watches.set(label, (held = { label, runs: 0, ms: 0 }));
          held.runs += 1;
          held.ms += performance.now() - from;
        }
      },
    },
  };
}
