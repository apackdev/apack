// The broker, stood in for: one double every backend terminal spec opens its sessions through.
//
// **One, so that being faithful is done once.** The real broker's kill is a signal and an exit follows it, so a
// double whose `terminate` ends no shell leaves the service's own "was this a close or a crash?" decision
// unexercised, and no case in this directory could catch an exit from a replaced session, or a close read as a
// crash.
//
// A case records what it cares about by reading the slice it wants off the returned object; nothing is per-spec
// except which slice it reads.
import { mockService } from '@apackdev/tools/testing/harness';
import type {
  ProgramStatusRecord,
  TerminalCommand,
  TerminalCursorBlink,
  TerminalCursorStyle,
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

export interface OpenedSession {
  id: string;
  /** The command of the target it was opened on, or `null` for this machine */
  target: readonly string[] | null;
  pid: number;
  /** What the service was opened with, whole, so a case reads the field it is about */
  options: TerminalSessionOptions;
}

export interface RecordingBroker {
  readonly opened: readonly OpenedSession[];
  readonly written: ReadonlyArray<{ id: string; data: string }>;
  /** The sessions `terminate()` was called on, in order */
  readonly terminated: readonly string[];
  /** Each cursor default sent (`SetCursorDefaults`), in order, with the session it was sent to */
  readonly cursors: ReadonlyArray<{ id: string; style: TerminalCursorStyle; blink: TerminalCursorBlink }>;
  /**
   * Ends the shell under a session as the OS would.
   *
   * **The status is the whole of the decision**, because only the status says whether the user meant it:
   * `exit`, `logout` and Ctrl-D all end a shell with 0, and a segfault, an OOM kill and a failing `set -e`
   * script do not.
   */
  endShell(id: string, code: number | null, signal?: string | null): void;
  /** The session's program did something that is not on its screen, which its holder is told as it happens */
  happens(id: string, event: TerminalEvent): void;
  /** This and no more is what the session's programs say they are doing now: its holder is told of each record, and of each that went */
  programsSay(id: string, records: readonly ProgramStatusRecord[]): void;
  /** The sessions the broker still has: opened and not yet ended */
  readonly live: readonly string[];
  /** The sessions `adopt()` was asked for, in order, whether or not the broker still had them */
  readonly adopted: readonly string[];
  /** Refuses the nth open (1-based), as a broker that would not start */
  refuseOpen(nth: number, why?: string): void;
  /** The connection to the session goes, so nobody here hears of its end: it goes on running, for whoever takes it up */
  losesConnection(id: string): void;
  /** The nth shell opened (1-based) ends as soon as its holder can hear of it */
  endAtOnce(nth: number, code: number): void;
  /** Makes every target unreachable, or reachable again: each ask of one is refused with `why` and counted */
  targetsUnreachable(why: string | undefined): void;
  /** How many times a target was asked for anything while it could not be reached */
  readonly refusedByTarget: number;
  /** Refuses to look for the nth session it is asked to take up (1-based), as a broker that answers too late does */
  refuseAdopt(nth: number, why?: string): void;
  /** The session's shell reports that a command began, or that the one it started has ended */
  reportsCommandStarted(id: string): void;
  reportsCommandFinished(id: string): void;
  /**
   * Refuses to end a session, as a broker that has gone or lost the socket does.
   *
   * **The refusal matters because no exit follows it.** A `terminate` that rejects ends nothing and
   * reports nothing, so whatever the service does about the terminal it is closing, it does without a
   * second chance — there is no later `onExit` to finish the job.
   */
  refuseTerminate(id: string, why?: string): void;
  /** Refuses to keep any session from now on, as a broker that has gone does */
  refuseKeep(why?: string): void;
  /** The sessions asked to outlive the app, as `keep()` last left each */
  readonly kept: readonly string[];
  /** The recordings opened to be looked back through, with every moment each was asked to show */
  readonly rewound: ReadonlyArray<{ id: string; recording: string; sought: number[]; closed: boolean }>;
  /** Says a recording does not exist, so opening it is refused */
  refuseRewind(why?: string): void;
}

/** The broker is another process: what it answers is there in a later turn, after what a new session's holder is told first */
const answer = () => new Promise((resolve) => setImmediate(resolve));

/** A command as a shell with a key reports it: when it begins, and when it has succeeded */
const STARTED: TerminalCommand = {
  id: 2,
  command: 'make',
  cwd: null,
  startedMs: 1_700_000_000_000,
  finishedMs: null,
  outcome: { kind: 'running' },
};
const FINISHED: TerminalCommand = { ...STARTED, cwd: '/tmp', finishedMs: 1_700_000_001_000, outcome: { kind: 'exited', code: 0 } };

/**
 * Installs the double. `pidBase` only keeps one spec's pids apart from another's in a failure message; no
 * behaviour reads a pid, which is the service's own rule — nothing addresses a session by it.
 */
export function recordingBroker({
  pidBase = 1000,
  beforeOpen,
  beforeAdopt,
  beforeKeep,
  saidFirst = [],
}: {
  pidBase?: number;
  beforeOpen?: () => Promise<void> | void;
  beforeAdopt?: () => Promise<void> | void;
  beforeKeep?: () => Promise<void> | void;
  /** What each program does before anybody can hear it: its holder is told in the turn after it was given the session */
  saidFirst?: readonly TerminalEvent[];
} = {}): RecordingBroker {
  const opened: OpenedSession[] = [];
  const written: Array<{ id: string; data: string }> = [];
  const terminated: string[] = [];
  const cursors: Array<{ id: string; style: TerminalCursorStyle; blink: TerminalCursorBlink }> = [];
  const listening = new Map<string, TerminalListeners>();
  const refusals = new Map<number, string>();
  const endingAtOnce = new Map<number, number>();
  const refusedAdoptions = new Map<number, string>();
  const refusedTerminations = new Map<string, string>();
  const statuses = new Map<string, readonly ProgramStatusRecord[]>();
  const live = new Set<string>();
  const kept = new Set<string>();
  const rewound: Array<{ id: string; recording: string; sought: number[]; closed: boolean }> = [];
  let rewindRefusal: string | undefined;
  let keepRefusal: string | undefined;
  let unreachable: string | undefined;
  let refusedByTarget = 0;
  /** Refuses as a target that cannot be reached does, where one cannot be and this is an ask of one */
  const reach = (target: readonly string[] | null): void => {
    if (target === null || unreachable === undefined) return;
    refusedByTarget += 1;
    throw new Error(unreachable);
  };
  const adopted: string[] = [];
  let next = 0;

  /**
   * One session handle for both routes, because what a holder may do with a session does not depend on how
   * it came to hold it — and because this file's own history is six copies that drifted.
   */
  const handle = (id: string, target: readonly string[] | null, asked?: TerminalSessionOptions): TerminalSession => ({
    id,
    // As the host answers: recorded where a recording was asked for, and unsaid for one taken up again
    recorded: asked === undefined ? null : asked.record !== undefined,
    restored: asked?.restore === true && asked.record !== undefined,
    kept: kept.has(id),
    statuses: statuses.get(id) ?? [],
    // As the host names a target to a window: by a key made from its command
    target: target === null ? null : `key:${target.join(' ')}`,
    pid: opened.find((one) => one.id === id)?.pid ?? null,
    write: async (data: string) => {
      written.push({ id, data });
    },
    setCursorDefaults: async (style: TerminalCursorStyle, blink: TerminalCursorBlink) => {
      cursors.push({ id, style, blink });
    },
    keep: async (keeping: boolean) => {
      if (beforeKeep) await beforeKeep();
      if (keepRefusal !== undefined) throw new Error(keepRefusal);
      if (keeping) kept.add(id);
      else kept.delete(id);
      await answer();
    },
    // **A signal, as the broker's kill is**, and a signal is not an exit code: the end is reported by the
    // signal's name with no code at all. A double answering a number here would let the service decide a
    // close by reading the code, so a case would pass while the app marked every closed terminal crashed
    terminate: async () => {
      const refusal = refusedTerminations.get(id);
      // Nothing is recorded and no exit is delivered: a refused kill ended nothing, and the caller has
      // only this rejection to act on
      if (refusal !== undefined) throw new Error(refusal);
      terminated.push(id);
      live.delete(id);
      listening.get(id)?.onExit(null, 'SIGHUP');
    },
  });

  /** The sessions of one broker: this machine's, or the one a target's command reaches */
  const sessionsOf = (target: readonly string[] | null): TerminalSessions => ({
    open: async (options, listeners) => {
      if (beforeOpen) await beforeOpen();
      reach(target);
      next += 1;
      const refusal = refusals.get(next);
      if (refusal !== undefined) throw new Error(refusal);
      const id = `broker-${next}`;
      listening.set(id, listeners);
      live.add(id);
      opened.push({ id, target, pid: pidBase + next, options });
      const code = endingAtOnce.get(next);
      setImmediate(() => {
        saidFirst.forEach((event) => happens(id, event));
        if (code !== undefined) endShell(id, code);
      });
      return handle(id, target, options);
    },

    /**
     * Takes up a session the broker still has, as a restarted service does.
     *
     * **Answers `null` for an id it does not know**, which is the case that matters: a full app restart ends every
     * session, so a stored id is stale far more often than not, and a double that answered for any id would
     * let the fall-back to a fresh shell go untested.
     */
    adopt: async (id, listeners) => {
      if (beforeAdopt) await beforeAdopt();
      reach(target);
      adopted.push(id);
      const refusal = refusedAdoptions.get(adopted.length);
      if (refusal !== undefined) throw new Error(refusal);
      if (!live.has(id)) return null;
      listening.set(id, listeners);
      return handle(id, target);
    },

    sessions: async (): Promise<TerminalSessionSummary[]> =>
      (reach(target), [...live]).map((id) => ({
        id,
        pid: opened.find((one) => one.id === id)?.pid ?? null,
        cols: 80,
        rows: 24,
        kept: kept.has(id),
        title: '',
        cwd: null,
      })),
  });

  const service: TerminalService = {
    ...sessionsOf(null),
    rewind: async (recording): Promise<TerminalRewind> => {
      if (rewindRefusal !== undefined) throw new Error(rewindRefusal);
      const entry = { id: `rewind-${rewound.length + 1}`, recording, sought: [] as number[], closed: false };
      rewound.push(entry);
      return {
        id: entry.id,
        first: 1_000,
        last: 9_000,
        // Held to what the recording covers, as the broker holds it
        seek: async (at: number) => {
          const shown = Math.min(9_000, Math.max(1_000, at));
          entry.sought.push(shown);
          return shown;
        },
        close: async () => {
          entry.closed = true;
        },
      };
    },
    at: (to: TerminalTarget) => sessionsOf(to.command),
  };

  mockService('terminal', service);

  const listenersFor = (id: string): TerminalListeners => {
    const found = listening.get(id);
    if (!found) throw new Error(`no session ${id} was opened; these were: ${opened.map((o) => o.id).join(', ') || 'none'}`);
    return found;
  };
  const happens = (id: string, event: TerminalEvent): void => {
    // The broker holds what a session's programs say they are doing, and answers it to whoever takes the session up after
    if (event.kind === 'programStatus' || event.kind === 'programStatusCleared') {
      const changed = event.kind === 'programStatus' ? event.record.id : event.id;
      const others = (statuses.get(id) ?? []).filter((one) => one.id !== changed);
      statuses.set(id, event.kind === 'programStatus' ? [...others, event.record] : others);
    }
    listenersFor(id).onEvent?.(event);
  };
  const endShell = (id: string, code: number | null, signal: string | null = null): void => {
    // The broker forgets a session as it exits, which is what makes its id refuse an adoption afterwards
    live.delete(id);
    listenersFor(id).onExit(code, signal);
  };
  return {
    opened,
    written,
    terminated,
    adopted,
    cursors,
    rewound,
    get kept() {
      return [...kept];
    },
    refuseRewind: (why = 'there is no recording to look back through') => {
      rewindRefusal = why;
    },
    get live() {
      return [...live];
    },
    endShell,
    happens,
    programsSay: (id, records) => {
      const gone = (statuses.get(id) ?? []).filter((before) => !records.some((record) => record.id === before.id));
      for (const record of records) happens(id, { kind: 'programStatus', record });
      for (const before of gone) happens(id, { kind: 'programStatusCleared', id: before.id });
    },
    refuseOpen: (nth, why = 'the broker would not start') => {
      refusals.set(nth, why);
    },
    losesConnection: (id) => listenersFor(id).onExit(null, null),
    endAtOnce: (nth, code) => {
      endingAtOnce.set(nth, code);
    },
    refuseKeep: (why = 'the broker did not answer') => {
      keepRefusal = why;
    },
    targetsUnreachable: (why) => {
      unreachable = why;
    },
    get refusedByTarget() {
      return refusedByTarget;
    },
    refuseTerminate: (id, why = 'the broker would not end the session') => {
      refusedTerminations.set(id, why);
    },
    refuseAdopt: (nth, why = 'the broker did not answer') => {
      refusedAdoptions.set(nth, why);
    },
    reportsCommandStarted: (id) => happens(id, { kind: 'commandStarted', record: STARTED }),
    reportsCommandFinished: (id) => happens(id, { kind: 'commandFinished', record: FINISHED }),
  };
}
