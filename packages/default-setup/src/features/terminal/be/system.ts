import * as path from 'path';
import { answered, type Read } from '@apackdev/state';
import { afterCommit } from '@apackdev/sdk/ears';
import { newId } from '#generated/ears.ts';
import { emitFlowEvent } from '#generated/events.ts';
import type { IdOf, SystemOf } from '@apackdev/sdk/define';
import { terminalQueries, terminalCommands } from './repository/index.ts';
import { services } from '@apackdev/sdk/services';
import { settingsOf } from '#generated/settings.ts';
import { state } from '#generated/state.ts';
import type { Contract } from './contract.ts';
import type { TerminalInfo, TerminalStatus } from './types.ts';
import type { Terminal } from '../entities.ts';
import {
  applyTerminalDbWrite,
  arrangeCursor,
  directoryFor,
  openTerminalSession,
  publishedTerminal,
  recordingFor,
  removeRecording,
  removeStrayRecordings,
  recordsTerminals,
  sanitizeTitle,
  shellFor,
  targetNamed,
  targetOf,
  TerminalTargetError,
  type OpenedRewind,
  type TerminalClose,
  type TerminalDbWrite,
  type TerminalRecord,
} from './sessions.ts';
import { submitFor } from './known-shells.ts';
import { cwdAsReported } from './osc-cwd.ts';
import { afterStatus, statusMoves } from './statuses.ts';
import type { TerminalEvent, TerminalRewind, TerminalSession } from '@apackdev/sdk/services';
import {
  createLogger,
  reportError,
  currentClient,
  onConnectionEnded,
  type ContractAsks,
  type IncomingOnlyEventsOf,
  type NormalizeAsks,
} from '@apackdev/sdk/events';

const logger = createLogger('terminal');

/** The surface the terminals are shown on, whose windows hear their news */
const surfaceId = 'code' as const;

interface TerminalRuntime {
  readonly restoreReady: Promise<void>;
  readonly openRestore: () => void;
  /** Live PTY broker session handles, by `session.id`. Cleared on teardown WITHOUT terminating shells. */
  readonly sessions: Map<string, TerminalSession>;
  /** View-only recording rewind handles, by `rewind.id`. Closed & cleared on teardown. */
  readonly rewinds: Map<string, TerminalRewind>;
  /** Coalesces concurrent `RESTART` asks for the same terminal within this instance. */
  readonly restarting: Map<string, Promise<TerminalInfo | null>>;
  /** Pending `dispatchStep` resolvers cancelled cleanly if the system stops before the internal step runs. */
  readonly pendingSteps: Set<() => void>;
  readonly isActive: () => boolean;
  readonly dispatch: (event: TerminalInternalEvent) => void;
  readonly listenersFor: (
    terminalId: string,
    opening: number,
  ) => {
    onEvent: (event: TerminalEvent) => void;
    onExit: (code: number | null) => void;
  };
}

let nextTerminalRuntimeId = 0;
const terminalRuntimes = new Map<string, TerminalRuntime>();

/**
 * Dispatches an internal event on `runtime` and resolves with the result produced inside the `@apackdev/state`
 * step transaction (whether the caller is inside the sync prologue of an ask/call or after an `await`).
 * Resolves with `undefined` if the runtime stops before the step runs.
 */
function dispatchStep<T>(runtime: TerminalRuntime, makeEvent: (done: (value: T) => void) => TerminalInternalEvent): Promise<T | undefined> {
  if (!runtime.isActive()) return Promise.resolve(undefined);
  return new Promise<T | undefined>((resolve) => {
    let settled = false;
    const finish = (value: T | undefined) => {
      if (settled) return;
      settled = true;
      runtime.pendingSteps.delete(cancel);
      resolve(value);
    };
    const cancel = () => finish(undefined);
    runtime.pendingSteps.add(cancel);
    runtime.dispatch(makeEvent((value) => finish(value)));
  });
}

/** Waits for terminal restoration, aborting immediately if the ask or system was cancelled. */
async function awaitRestore(restoreReady: Promise<void> | null, signal: AbortSignal): Promise<void> {
  if (signal.aborted) throw new Error('Cancelled');
  if (restoreReady) {
    await new Promise<void>((resolve) => {
      if (signal.aborted) {
        resolve();
        return;
      }
      const onAbort = () => resolve();
      signal.addEventListener('abort', onAbort, { once: true });
      void restoreReady.then(() => {
        signal.removeEventListener('abort', onAbort);
        resolve();
      });
    });
  }
  if (signal.aborted) throw new Error('Cancelled');
}

export interface TerminalSystemContext {
  runtimeId: string;
  /** Bells and notifications sent by this instance, which numbers each: unique within an instance, and from 1 after a restart. */
  signalCount: number;
  /** Monotonic per-instance shell-opening token; guards against stale exit callbacks after restart. */
  openings: number;
  /** Plain serializable metadata/lifecycle/status for every terminal owned by this instance. */
  terminals: Record<string, TerminalRecord>;
  /** Plain serializable client-ownership metadata for open recording rewinds. */
  rewinds: Record<string, { readonly client?: string }>;
}

/** What an ask is refused with, as the window that asked shows it */
const NOT_READY = "Terminals aren't ready yet. Try again in a moment.";
const NOT_OPEN = 'This terminal is no longer open';
const NOT_RUNNING = "This terminal isn't running";
const NOT_RECORDED = 'This terminal has no recording';

const failTerminal = (operation: string, error: unknown): void => {
  reportError({ error, title: 'Terminal error', source: 'terminal', operation });
};

type PersistResult = { readonly ok: true } | { readonly ok: false; readonly error: unknown };

type BeginRestartResult =
  | { readonly missing: true }
  | {
      readonly missing?: false;
      readonly opening: number;
      readonly previousSessionId?: string;
      readonly info: Omit<TerminalInfo, 'active' | 'exited'>;
      readonly resumes?: string;
      readonly status?: TerminalRecord['status'];
    };

type AttachRestartedResult = { readonly removed: true } | { readonly removed?: false; readonly shouldKeep: boolean };

type CommitRestartedResult =
  | { readonly ok: true; readonly published: TerminalInfo | null }
  | { readonly ok: false; readonly error: unknown };

type BeginCloseResult = {
  readonly outcome: TerminalClose;
  readonly sessionId?: string;
  readonly unreachedTarget?: { readonly id: string; readonly label: string; readonly session: string };
};

type TerminalInternalEvent =
  | { type: 'ATTACH_RUNTIME'; runtimeId: string }
  | { type: 'CLIENT_DISCONNECTED'; client: string }
  | { type: 'BROKER_EVENT'; terminalId: string; event: TerminalEvent }
  | { type: 'BROKER_EXITED'; terminalId: string; opening: number; code: number | null }
  | { type: 'BROKER_CRASHED'; terminalId: string; code: number | null; failedSessionId?: string; unreached?: boolean }
  | { type: 'ALLOCATE_OPENING'; done: (opening: number) => void }
  | {
      type: 'COMMIT_CREATED';
      record: TerminalRecord;
      write: Extract<TerminalDbWrite, { kind: 'create' }>;
      onCommit: () => void;
      done: (result: PersistResult) => void;
    }
  | { type: 'BEGIN_RESTART'; terminalId: string; done: (result: BeginRestartResult) => void }
  | {
      type: 'ATTACH_RESTARTED';
      terminalId: string;
      sessionId: string;
      opening: number;
      done: (result: AttachRestartedResult) => void;
    }
  | {
      type: 'COMMIT_RESTARTED';
      terminalId: string;
      sessionId: string;
      pid: number | null;
      target?: TerminalInfo['target'];
      recorded: boolean;
      resumedKept?: boolean;
      resumes?: string;
      status?: TerminalRecord['status'];
      done: (result: CommitRestartedResult) => void;
    }
  | { type: 'BEGIN_CLOSE'; terminalId: string; done: (result: BeginCloseResult) => void }
  | { type: 'REMOVE_TERMINAL'; terminalId: string }
  | { type: 'COMMIT_RESTORED_TERMINAL'; record: TerminalRecord; write?: TerminalDbWrite }
  | { type: 'MARK_RESTORE_FAILED'; terminalId: IdOf }
  | { type: 'COMMIT_KEPT'; terminalId: string; kept: boolean }
  | { type: 'ADD_REWIND'; session: string; client?: string }
  | { type: 'REMOVE_REWIND'; session: string };

type TerminalShape = {
  data: TerminalSystemContext;
  internal: TerminalInternalEvent;
  calls: {
    writeInput: { readonly many: { readonly terminalId: string; readonly data: string; readonly terminalName: string } };
    closeRewind: { readonly many: string };
  };
  states: {
    booting: {};
    initializing: {};
    idle: {};
  };
};

/** Closes one recording rewind handle and forgets it from state data + runtime map. */
async function closeRewindHandle(runtime: TerminalRuntime, session: string): Promise<void> {
  const rewind = runtime.rewinds.get(session);
  runtime.rewinds.delete(session);
  if (runtime.isActive()) runtime.dispatch({ type: 'REMOVE_REWIND', session });
  await rewind?.close();
}

/** Takes up the session a persisted terminal had, answering whether it is still there to be */
async function adoptPersistedTerminal(runtime: TerminalRuntime, row: Terminal, session: string): Promise<boolean> {
  const opening = await dispatchStep<number>(runtime, (done) => ({ type: 'ALLOCATE_OPENING', done }));
  if (opening === undefined) return true;
  const taken = await services.terminal.adopt(session, runtime.listenersFor(row.id, opening));
  if (!runtime.isActive()) return true;
  if (!taken) {
    logger.info(`Session ${session} for terminal ${row.id} is gone; starting a shell instead`);
    return false;
  }
  await arrangeCursor(taken, settingsOf('code').get());
  if (!runtime.isActive()) return true;
  const shell = shellFor(row.shell);
  const record: TerminalRecord = {
    info: {
      id: row.id,
      title: row.title,
      customTitle: row.customTitle,
      pid: taken.pid,
      shell,
      generation: 1,
      cwd: directoryFor(row.cwd),
      submit: submitFor(shell),
      ...(taken.kept && { kept: true }),
      ...(row.recorded && { recorded: true }),
    },
    state: { kind: 'live', sessionId: taken.id, opening },
    status: {
      session,
      records: taken.statuses,
      seen: row.statusSeenSession === session ? (row.statusSeenChanged ?? 0) : 0,
    },
  };
  runtime.sessions.set(taken.id, taken);
  runtime.dispatch({ type: 'COMMIT_RESTORED_TERMINAL', record });
  logger.info(`Took up session ${session} again for terminal ${row.title} (${row.id}); its shell and its output survived`);
  return true;
}

/** Restores all persisted terminal rows into this `terminalSystem` instance. */
async function restoreAllTerminals(runtime: TerminalRuntime, readTerminals: () => Read<Record<string, TerminalRecord>>): Promise<void> {
  const persisted = terminalQueries.all();
  const codeSettings = settingsOf('code').get();

  for (const row of persisted) {
    if (!runtime.isActive()) return;
    if (Object.hasOwn(readTerminals(), row.id)) continue;
    try {
      const target = targetNamed(row.target, codeSettings);
      if (target) {
        const record: TerminalRecord = {
          info: {
            id: row.id,
            title: row.title,
            customTitle: row.customTitle,
            pid: null,
            shell: '',
            generation: 1,
            cwd: '',
            submit: submitFor(''),
            target: { id: target.id, label: target.label },
          },
          state: { kind: 'exited', code: null, unreached: true },
          ...(row.session !== undefined && { resumes: row.session }),
        };
        runtime.dispatch({ type: 'COMMIT_RESTORED_TERMINAL', record });
        continue;
      }
      if (row.session !== undefined && (await adoptPersistedTerminal(runtime, row, row.session))) continue;
      if (!runtime.isActive()) return;
      const opening = await dispatchStep<number>(runtime, (done) => ({ type: 'ALLOCATE_OPENING', done }));
      if (opening === undefined) return;
      const shell = shellFor(row.shell);
      const cwd = directoryFor(row.cwd);
      const session = await openTerminalSession(row.id, { shell, cwd }, true, codeSettings, runtime.listenersFor(row.id, opening));
      if (!runtime.isActive()) {
        void session.terminate().catch(() => {});
        return;
      }
      const info: TerminalRecord['info'] = {
        id: row.id,
        title: row.title,
        customTitle: row.customTitle,
        pid: session.pid,
        shell,
        generation: 1,
        cwd,
        submit: submitFor(shell),
        ...(session.recorded && { recorded: true }),
      };
      const record: TerminalRecord = {
        info,
        state: { kind: 'live', sessionId: session.id, opening },
      };
      runtime.sessions.set(session.id, session);
      runtime.dispatch({
        type: 'COMMIT_RESTORED_TERMINAL',
        record,
        write: { kind: 'recordSession', id: row.id, session: session.id, recorded: Boolean(session.recorded) },
      });
      logger.info(`Restored terminal ${row.title} (${row.id}) as a new shell (pid ${session.pid}); the previous process is gone`);
    } catch (error) {
      logger.error(`Failed to restore terminal ${row.id}`, { error });
      if (!runtime.isActive()) return;
      // A target that is no longer in the settings names nowhere to run, so there is no terminal to bring back
      if (error instanceof TerminalTargetError) {
        runtime.dispatch({ type: 'MARK_RESTORE_FAILED', terminalId: row.id });
        continue;
      }
      // Kept with no shell, as one on a target that has not been reached is: what failed may be no fault of the
      // terminal's (a broker that did not start fails every one of them), and restarting it is how to find out
      const shell = shellFor(row.shell);
      runtime.dispatch({
        type: 'COMMIT_RESTORED_TERMINAL',
        record: {
          info: {
            id: row.id,
            title: row.title,
            customTitle: row.customTitle,
            pid: null,
            shell,
            generation: 1,
            cwd: directoryFor(row.cwd),
            submit: submitFor(shell),
            ...(row.recorded && { recorded: true }),
          },
          state: { kind: 'exited', code: null, unreached: true },
          ...(row.session !== undefined && { resumes: row.session }),
        },
      });
    }
  }
}

/** Ends kept broker sessions on this machine that no restored terminal in this instance claimed. */
async function endUnclaimedKeptSessions(
  runtime: TerminalRuntime,
  readTerminals: () => Read<Record<string, TerminalRecord>>,
  signal: AbortSignal,
): Promise<void> {
  if (!runtime.isActive() || signal.aborted) return;
  const claimed = new Set<string>();
  for (const terminal of Object.values(readTerminals())) {
    const session = terminal.state.kind === 'exited' ? terminal.resumes : terminal.state.sessionId;
    if (session !== undefined) claimed.add(session);
  }
  const sessions = await services.terminal.sessions();
  for (const { id: session, kept } of sessions) {
    if (!runtime.isActive() || signal.aborted) return;
    if (!kept || claimed.has(session)) continue;
    try {
      const unclaimed = await services.terminal.adopt(session, { onExit() {} });
      if (!runtime.isActive() || signal.aborted) return;
      await unclaimed?.terminate();
      logger.info(`Ended session ${session}, which was left running and belongs to no terminal`);
    } catch (error) {
      logger.warn(`Could not end session ${session}, which belongs to no terminal`, { error });
    }
  }
}

/** Runs one restart of `terminalId` inside `runtime`, preserving id, tab placement, and transcript. */
async function restartTerminalOnce(runtime: TerminalRuntime, terminalId: string): Promise<TerminalInfo | null> {
  const begin = await dispatchStep<BeginRestartResult>(runtime, (done) => ({
    type: 'BEGIN_RESTART',
    terminalId,
    done,
  }));
  if (!begin || begin.missing) return null;

  if (begin.previousSessionId) {
    const prev = runtime.sessions.get(begin.previousSessionId);
    runtime.sessions.delete(begin.previousSessionId);
    if (prev) {
      await prev.terminate().catch((error: unknown) => logger.warn(`Could not end ${terminalId} before restarting it`, { error }));
    }
  }

  const { shell = '', cwd } = begin.info;
  const opening = begin.opening;
  let openedSession: TerminalSession | undefined;
  let attachedSessionId: string | undefined;
  let attachedWasResumed = false;
  try {
    const settings = settingsOf('code').get();
    const target = begin.info.target ? targetNamed(begin.info.target.id, settings) : undefined;
    const listeners = runtime.listenersFor(terminalId, opening);
    const broker = target ? services.terminal.at({ command: target.command }) : services.terminal;
    const resumed = begin.resumes === undefined ? null : await broker.adopt(begin.resumes, listeners);
    if (resumed) await arrangeCursor(resumed, settings);
    const session = resumed ?? (await openTerminalSession(terminalId, { shell, cwd, target }, true, settings, listeners));
    openedSession = session;
    attachedWasResumed = resumed !== null;

    if (!runtime.isActive()) {
      if (!resumed) await session.terminate().catch(() => {});
      return null;
    }

    runtime.sessions.set(session.id, session);
    const attached = await dispatchStep<AttachRestartedResult>(runtime, (done) => ({
      type: 'ATTACH_RESTARTED',
      terminalId,
      sessionId: session.id,
      opening,
      done,
    }));
    if (!attached || attached.removed) {
      runtime.sessions.delete(session.id);
      if (!resumed || attached?.removed) await session.terminate().catch(() => {});
      return null;
    }
    attachedSessionId = session.id;

    if (!resumed && attached.shouldKeep) {
      await session.keep(true).catch((error: unknown) => logger.warn(`Could not keep ${terminalId}'s new shell running`, { error }));
    }
    if (!runtime.isActive()) {
      runtime.sessions.delete(session.id);
      if (!resumed) await session.terminate().catch(() => {});
      return null;
    }

    const nextTarget = targetOf(target, session);
    const nextStatus = resumed && {
      session: session.id,
      records: resumed.statuses,
      seen: begin.status?.session === session.id ? begin.status.seen : 0,
    };
    const committed = await dispatchStep<CommitRestartedResult>(runtime, (done) => ({
      type: 'COMMIT_RESTARTED',
      terminalId,
      sessionId: session.id,
      pid: session.pid,
      ...(nextTarget.target ? { target: nextTarget.target } : {}),
      recorded: session.recorded ?? begin.info.recorded ?? false,
      ...(resumed?.kept ? { resumedKept: true } : {}),
      ...(target ? { resumes: session.id } : {}),
      ...(nextStatus ? { status: nextStatus } : {}),
      done,
    }));
    if (!committed) {
      runtime.sessions.delete(session.id);
      if (!resumed) await session.terminate().catch(() => {});
      return null;
    }
    if (!committed.ok) throw committed.error;
    return committed.published;
  } catch (error) {
    if (attachedSessionId !== undefined) {
      runtime.sessions.delete(attachedSessionId);
      if (!attachedWasResumed) {
        void openedSession?.terminate().catch(() => {});
      }
    }
    if (runtime.isActive()) {
      runtime.dispatch({
        type: 'BROKER_CRASHED',
        terminalId,
        code: null,
        ...(attachedSessionId !== undefined ? { failedSessionId: attachedSessionId } : {}),
        ...(attachedSessionId !== undefined && attachedWasResumed ? { unreached: true } : {}),
      });
    }
    throw error;
  }
}

export const terminalSystem: SystemOf<Contract, TerminalShape> = state<
  TerminalShape,
  IncomingOnlyEventsOf<Contract>,
  NormalizeAsks<ContractAsks<Contract>>
>()({
  data: {
    runtimeId: '',
    signalCount: 0,
    openings: 0,
    terminals: {},
    rewinds: {},
  },
  initial: 'booting',
  setup: ({ raise }) => {
    let active = true;
    const runtimeId = `terminal-runtime:${++nextTerminalRuntimeId}`;
    let openRestore!: () => void;
    const restoreReady = new Promise<void>((resolve) => {
      openRestore = resolve;
    });
    const sessions = new Map<string, TerminalSession>();
    const rewinds = new Map<string, TerminalRewind>();
    const restarting = new Map<string, Promise<TerminalInfo | null>>();
    const pendingSteps = new Set<() => void>();

    const dispatch = (event: TerminalInternalEvent) => {
      if (!active) return;
      raise(event);
    };

    const listenersFor = (terminalId: string, opening: number) => ({
      onEvent(event: TerminalEvent) {
        if (!active) return;
        raise({ type: 'BROKER_EVENT', terminalId, event });
      },
      onExit(code: number | null) {
        if (!active) return;
        raise({ type: 'BROKER_EXITED', terminalId, opening, code });
      },
    });

    const stopFollowingWindows = onConnectionEnded((client) => {
      if (!active) return;
      raise({ type: 'CLIENT_DISCONNECTED', client });
    });

    terminalRuntimes.set(runtimeId, {
      restoreReady,
      openRestore,
      sessions,
      rewinds,
      restarting,
      pendingSteps,
      isActive: () => active,
      dispatch,
      listenersFor,
    });
    raise({ type: 'ATTACH_RUNTIME', runtimeId });

    return () => {
      active = false;
      stopFollowingWindows();
      openRestore();
      const pending = Array.from(pendingSteps);
      pendingSteps.clear();
      for (const cancel of pending) cancel();
      // View-only recording rewinds belong to this instance and are closed; live PTY broker sessions are
      // intentionally NEVER terminated here so shells survive API/pack restarts.
      for (const rewind of rewinds.values()) {
        void rewind.close().catch(() => {});
      }
      rewinds.clear();
      sessions.clear();
      restarting.clear();
      terminalRuntimes.delete(runtimeId);
    };
  },
  calls: ({ many }) => ({
    writeInput: many({
      args: (input, data) => ({ ...input, runtimeId: data.runtimeId, state: data.terminals[input.terminalId]?.state }),
      work: async ({ terminalId, data, terminalName, runtimeId, state: shellState }) => {
        const runtime = terminalRuntimes.get(runtimeId);
        if (!runtime?.isActive()) return { found: true, terminalName };
        const session = shellState && shellState.kind !== 'exited' ? runtime.sessions.get(shellState.sessionId) : undefined;
        if (!session) return { found: false, terminalName };
        await session.write(data);
        return { found: true, terminalName, terminalId };
      },
      done: (outcome, { input }) => {
        if (!outcome.ok) {
          failTerminal('input', new Error(outcome.failure.message));
          return;
        }
        if (!outcome.value.found) {
          failTerminal('input', new Error(`${input.terminalName} isn't running`));
        }
      },
    }),
    closeRewind: many({
      args: (session, data) => ({ session, runtimeId: data.runtimeId }),
      work: async ({ session, runtimeId }) => {
        const runtime = terminalRuntimes.get(runtimeId);
        if (!runtime) return;
        await closeRewindHandle(runtime, session);
      },
      done: (outcome) => {
        if (!outcome.ok) logger.error('Could not close a recording', { error: outcome.failure.message });
      },
    }),
  }),
  internal: {
    // What a window that has gone was looking back through
    CLIENT_DISCONNECTED: ({ client }, { data, call }) => {
      for (const [session, meta] of Object.entries(data.rewinds)) {
        if (meta.client === client) call('closeRewind', session);
      }
    },
    ALLOCATE_OPENING: ({ done }, { data }) => {
      const opening = data.openings + 1;
      done(opening);
      return { data: { openings: opening } };
    },
    COMMIT_CREATED: ({ record, write, onCommit, done }, { data, broadcast }) => {
      try {
        applyTerminalDbWrite(write);
      } catch (error) {
        done({ ok: false, error });
        return;
      }
      broadcast(surfaceId, { type: 'terminal.CREATED', data: { terminalId: record.info.id } });
      afterCommit(() => {
        onCommit();
        done({ ok: true });
      });
      return {
        data: {
          terminals: { ...data.terminals, [record.info.id]: record },
        },
      };
    },
    BEGIN_RESTART: ({ terminalId, done }, { data }) => {
      const terminal = data.terminals[terminalId];
      if (!terminal || terminal.state.kind === 'closing' || (terminal.state.kind === 'exited' && terminal.state.closing)) {
        done({ missing: true });
        return;
      }
      const opening = data.openings + 1;
      done({
        opening,
        ...(terminal.state.kind !== 'exited' ? { previousSessionId: terminal.state.sessionId } : {}),
        info: terminal.info as Omit<TerminalInfo, 'active' | 'exited'>,
        ...(terminal.resumes !== undefined ? { resumes: terminal.resumes } : {}),
        ...(terminal.status !== undefined ? { status: terminal.status as TerminalRecord['status'] } : {}),
      });
      const updated: TerminalRecord = {
        ...(terminal as TerminalRecord),
        state: terminal.state.kind === 'exited' ? terminal.state : { kind: 'exited', code: null },
      };
      return {
        data: {
          openings: opening,
          terminals: { ...data.terminals, [terminalId]: updated },
        },
      };
    },
    ATTACH_RESTARTED: ({ terminalId, sessionId, opening, done }, { data }) => {
      const terminal = data.terminals[terminalId];
      if (!terminal || terminal.state.kind === 'closing' || (terminal.state.kind === 'exited' && terminal.state.closing)) {
        done({ removed: true });
        return;
      }
      done({ shouldKeep: Boolean(terminal.info.kept) });
      const updated: TerminalRecord = {
        ...(terminal as TerminalRecord),
        state: { kind: 'live', sessionId, opening },
      };
      return {
        data: {
          terminals: { ...data.terminals, [terminalId]: updated },
        },
      };
    },
    COMMIT_RESTARTED: ({ terminalId, sessionId, pid, target, recorded, resumedKept, resumes, status, done }, { data, broadcast }) => {
      const terminal = data.terminals[terminalId];
      if (!terminal || terminal.state.kind !== 'live' || terminal.state.sessionId !== sessionId) {
        done({ ok: true, published: null });
        return;
      }
      try {
        applyTerminalDbWrite({ kind: 'recordSession', id: terminalId as IdOf, session: sessionId, recorded });
      } catch (error) {
        done({ ok: false, error });
        return;
      }
      const { resumes: _prevResumes, status: said, ...rest } = terminal as TerminalRecord;
      const { recorded: _wasRecorded, target: _prevTarget, ...described } = terminal.info;
      const nextInfo: Omit<TerminalInfo, 'active' | 'exited'> = {
        ...described,
        pid,
        generation: terminal.info.generation + 1,
        ...(target ? { target } : {}),
        ...(recorded ? { recorded: true } : {}),
        ...(resumedKept ? { kept: true } : {}),
      };
      const updated: TerminalRecord = {
        ...rest,
        info: nextInfo,
        ...(resumes !== undefined ? { resumes } : {}),
        // The new shell may have said something by now; what the one before it said goes with that one
        ...(status !== undefined ? { status } : said?.session === sessionId ? { status: said } : {}),
      };
      const published = publishedTerminal(updated);
      broadcast(surfaceId, { type: 'terminal.RESTARTED', data: published });
      afterCommit(() => done({ ok: true, published }));
      return {
        data: {
          terminals: { ...data.terminals, [terminalId]: updated },
        },
      };
    },
    BEGIN_CLOSE: ({ terminalId, done }, { data, broadcast }) => {
      const terminal = data.terminals[terminalId];
      if (!terminal) {
        done({ outcome: 'unknown' });
        return;
      }
      if (terminal.state.kind === 'exited') {
        if (terminal.state.closing) {
          done({ outcome: 'closed' });
          return;
        }
        if (terminal.state.unreached && terminal.resumes !== undefined && terminal.info.target) {
          done({
            outcome: 'closed',
            unreachedTarget: {
              id: terminal.info.target.id,
              label: terminal.info.target.label,
              session: terminal.resumes,
            },
          });
          const updated: TerminalRecord = {
            ...(terminal as TerminalRecord),
            state: { ...terminal.state, closing: true },
          };
          return {
            data: {
              terminals: { ...data.terminals, [terminalId]: updated },
            },
          };
        }
        const nextTerminals = { ...data.terminals };
        delete nextTerminals[terminalId];
        void removeRecording(terminalId);
        applyTerminalDbWrite({ kind: 'markClosed', id: terminalId as IdOf });
        try {
          broadcast(surfaceId, { type: 'terminal.CLOSED', data: { terminalId } });
        } catch (error) {
          logger.error(`Error emitting CLOSED for ${terminalId}`, { error });
        }
        done({ outcome: 'closed' });
        return { data: { terminals: nextTerminals } };
      }

      if (terminal.state.kind === 'closing') {
        done({ outcome: 'closed' });
        return;
      }

      done({ outcome: 'ending', sessionId: terminal.state.sessionId });
      const updated: TerminalRecord = {
        ...(terminal as TerminalRecord),
        state: { kind: 'closing', sessionId: terminal.state.sessionId, opening: terminal.state.opening },
      };
      return {
        data: {
          terminals: { ...data.terminals, [terminalId]: updated },
        },
      };
    },
    REMOVE_TERMINAL: ({ terminalId }, { data, broadcast }) => {
      const terminal = data.terminals[terminalId];
      if (!terminal) return;
      if (terminal.state.kind !== 'exited') {
        terminalRuntimes.get(data.runtimeId)?.sessions.delete(terminal.state.sessionId);
      }
      const nextTerminals = { ...data.terminals };
      delete nextTerminals[terminalId];
      void removeRecording(terminalId);
      applyTerminalDbWrite({ kind: 'markClosed', id: terminalId as IdOf });
      try {
        broadcast(surfaceId, { type: 'terminal.CLOSED', data: { terminalId } });
      } catch (error) {
        logger.error(`Error emitting CLOSED for ${terminalId}`, { error });
      }
      return { data: { terminals: nextTerminals } };
    },
    COMMIT_RESTORED_TERMINAL: ({ record, write }, { data }) => {
      if (write) applyTerminalDbWrite(write);
      return {
        data: {
          terminals: { ...data.terminals, [record.info.id]: record },
        },
      };
    },
    MARK_RESTORE_FAILED: ({ terminalId }) => {
      applyTerminalDbWrite({ kind: 'markClosed', id: terminalId });
    },
    COMMIT_KEPT: ({ terminalId, kept }, { data, broadcast }) => {
      const terminal = data.terminals[terminalId];
      if (!terminal) return;
      const updated: TerminalRecord = {
        ...(terminal as TerminalRecord),
        info: { ...terminal.info, kept },
      };
      broadcast(surfaceId, { type: 'terminal.KEPT', data: { terminalId, kept } });
      return {
        data: {
          terminals: { ...data.terminals, [terminalId]: updated },
        },
      };
    },
    ADD_REWIND: ({ session, client }, { data }) => ({
      data: {
        rewinds: { ...data.rewinds, [session]: client !== undefined ? { client } : {} },
      },
    }),
    REMOVE_REWIND: ({ session }, { data }) => {
      if (!Object.hasOwn(data.rewinds, session)) return;
      const nextRewinds = { ...data.rewinds };
      delete nextRewinds[session];
      return { data: { rewinds: nextRewinds } };
    },
    BROKER_EXITED: ({ terminalId, opening, code }, { data, broadcast }) => {
      const terminal = data.terminals[terminalId];
      if (!terminal || terminal.state.kind === 'exited' || terminal.state.opening !== opening) return;
      const closing = terminal.state.kind === 'closing';
      terminalRuntimes.get(data.runtimeId)?.sessions.delete(terminal.state.sessionId);
      if (code === 0 || closing) {
        const nextTerminals = { ...data.terminals };
        delete nextTerminals[terminalId];
        void removeRecording(terminalId);
        applyTerminalDbWrite({ kind: 'markClosed', id: terminalId as IdOf });
        try {
          broadcast(surfaceId, { type: 'terminal.CLOSED', data: { terminalId } });
        } catch (error) {
          logger.error(`Error emitting CLOSED for ${terminalId}`, { error });
        }
        return { data: { terminals: nextTerminals } };
      }
      const updated: TerminalRecord = {
        ...(terminal as TerminalRecord),
        state: { kind: 'exited', code },
      };
      try {
        broadcast(surfaceId, { type: 'terminal.CRASHED', data: { terminalId, code } });
      } catch (error) {
        logger.error(`Error emitting CRASHED for ${terminalId}`, { error });
      }
      return {
        data: {
          terminals: { ...data.terminals, [terminalId]: updated },
        },
      };
    },
    BROKER_EVENT: ({ terminalId, event }, { data, broadcast, tell }) => {
      switch (event.kind) {
        case 'commandFinished':
          tell('code', { type: 'CHECK_FOR_EXTERNAL_CHANGES' });
          break;
        case 'cwdChanged': {
          const reported = cwdAsReported(event.cwd);
          const terminal = reported === undefined ? undefined : data.terminals[terminalId];
          if (!terminal || reported === undefined || reported === terminal.info.cwd) break;
          let newTitle: string | undefined;
          let nextTitle = terminal.info.title;
          if (!terminal.info.customTitle) {
            newTitle = path.basename(reported) || 'root';
            nextTitle = sanitizeTitle(newTitle);
          }
          terminalCommands.updateCwd(terminalId as IdOf, reported, newTitle);
          const updated: TerminalRecord = {
            ...(terminal as TerminalRecord),
            info: { ...terminal.info, cwd: reported, title: nextTitle },
          };
          broadcast(surfaceId, {
            type: 'terminal.CWD_CHANGED',
            data: { terminalId, cwd: reported, title: newTitle },
          });
          return {
            data: {
              terminals: { ...data.terminals, [terminalId]: updated },
            },
          };
        }
        case 'clipboard':
          if (settingsOf('code').get()?.terminalClipboardWrite === false) break;
          broadcast(surfaceId, { type: 'terminal.CLIPBOARD', data: { terminalId, text: event.data } });
          break;
        case 'bell': {
          const signalCount = data.signalCount + 1;
          broadcast(surfaceId, {
            type: 'terminal.BELL',
            data: { terminalId, bellId: `${terminalId}#${signalCount}` },
          });
          return { data: { signalCount } };
        }
        case 'notification': {
          const signalCount = data.signalCount + 1;
          broadcast(surfaceId, {
            type: 'terminal.NOTIFIED',
            data: { terminalId, notificationId: `${terminalId}#${signalCount}`, title: event.title, body: event.body },
          });
          return { data: { signalCount } };
        }
        case 'progress':
          broadcast(surfaceId, {
            type: 'terminal.PROGRESS',
            data: { terminalId, state: event.state, percent: event.percent },
          });
          break;
        case 'title':
          broadcast(surfaceId, { type: 'terminal.TITLED', data: { terminalId, title: event.title } });
          break;
        case 'programStatus':
        case 'programStatusCleared': {
          const terminal = data.terminals[terminalId];
          if (!terminal) break;
          const before = publishedTerminal(terminal).statuses ?? [];
          const session = terminal.state.kind === 'exited' ? terminal.status?.session : terminal.state.sessionId;
          if (session === undefined) break;
          const known = terminal.status?.session === session ? terminal.status : undefined;
          const updated: TerminalRecord = {
            ...(terminal as TerminalRecord),
            status: {
              session,
              records: afterStatus(known?.records ?? [], event),
              seen: known?.seen ?? 0,
            },
          };
          const after = publishedTerminal(updated).statuses ?? [];
          broadcast(surfaceId, { type: 'terminal.STATUS', data: { terminalId, statuses: after } });
          const { moves, leftWorking } = statusMoves(before, after);
          if (leftWorking) tell('code', { type: 'CHECK_FOR_EXTERNAL_CHANGES' });
          for (const { record, previous } of moves) {
            if (record.confirmed === 'mismatched') continue;
            emitFlowEvent('terminal.status', {
              terminalId,
              id: record.id,
              app: record.app,
              state: record.state,
              kind: record.kind,
              previous,
            });
          }
          return {
            data: {
              terminals: { ...data.terminals, [terminalId]: updated },
            },
          };
        }
        case 'commandStarted':
          break;
      }
    },
    BROKER_CRASHED: ({ terminalId, code, failedSessionId, unreached }, { data, broadcast }) => {
      try {
        broadcast(surfaceId, { type: 'terminal.CRASHED', data: { terminalId, code } });
      } catch (error) {
        logger.error(`Error emitting CRASHED for ${terminalId}`, { error });
      }
      if (failedSessionId === undefined) return;
      const terminal = data.terminals[terminalId];
      if (!terminal || terminal.state.kind !== 'live' || terminal.state.sessionId !== failedSessionId) return;
      const updated: TerminalRecord = {
        ...(terminal as TerminalRecord),
        state: { kind: 'exited', code, ...(unreached ? { unreached: true } : {}) },
      };
      return {
        data: {
          terminals: { ...data.terminals, [terminalId]: updated },
        },
      };
    },
  },
  on: {
    INPUT: ({ terminalId, data: text }, { data, call }) => {
      const terminalName = data.terminals[terminalId]?.info.title ?? 'Terminal';
      call('writeInput', { terminalId, data: text, terminalName });
    },

    SETTINGS_CHANGED: (_event, { data }) => {
      const runtime = terminalRuntimes.get(data.runtimeId);
      if (!runtime) return;
      const settings = settingsOf('code').get();
      for (const terminal of Object.values(data.terminals)) {
        if (terminal.state.kind !== 'live') continue;
        const session = runtime.sessions.get(terminal.state.sessionId);
        if (session) void arrangeCursor(session, settings);
      }
    },
  },
  answers: {
    CREATE: async (args, scope) => {
      const runtime = terminalRuntimes.get(scope.data.runtimeId);
      await awaitRestore(runtime?.restoreReady ?? null, scope.signal);
      if (!runtime?.isActive()) throw scope.refuse('not-ready', NOT_READY);

      const codeSettings = settingsOf('code').get();
      const maxTerminals = codeSettings?.maxTerminals ?? 0;
      if (maxTerminals > 0 && Object.keys(scope.data.terminals).length >= maxTerminals) {
        const open = `${maxTerminals} terminal${maxTerminals === 1 ? '' : 's'}`;
        throw scope.refuse('limit-reached', `You already have ${open} open. Close one, or raise the limit in Settings → Code.`);
      }

      const id = newId('Terminal');
      let target: ReturnType<typeof targetNamed>;
      try {
        target = targetNamed(args.target, codeSettings);
      } catch (error) {
        if (error instanceof TerminalTargetError) throw scope.refuse('invalid', error.message);
        throw error;
      }
      const shell = target ? '' : shellFor(args.shell);
      const cwd = target ? '' : directoryFor(args.cwd?.trim() ? args.cwd : undefined);
      const title = sanitizeTitle(args.title || (target ? target.label : path.basename(cwd)) || 'root');

      const opening = await dispatchStep<number>(runtime, (done) => ({ type: 'ALLOCATE_OPENING', done }));
      if (opening === undefined) throw scope.refuse('not-ready', NOT_READY);

      const session = await openTerminalSession(id, { shell, cwd, target }, false, codeSettings, runtime.listenersFor(id, opening));
      if (!runtime.isActive()) {
        void session.terminate().catch(() => {});
        throw scope.refuse('not-ready', NOT_READY);
      }

      const record: TerminalRecord = {
        info: {
          id,
          title,
          pid: session.pid,
          shell,
          cwd,
          generation: 1,
          submit: submitFor(shell),
          ...targetOf(target, session),
          ...(session.recorded && { recorded: true }),
        },
        state: { kind: 'live', sessionId: session.id, opening },
        ...(target && { resumes: session.id }),
      };

      const committed = await dispatchStep<PersistResult>(runtime, (done) => ({
        type: 'COMMIT_CREATED',
        record,
        write: {
          kind: 'create',
          args: { id, title, shell, cwd, session: session.id, recorded: Boolean(session.recorded), ...(target && { target: target.id }) },
        },
        onCommit: () => runtime.sessions.set(session.id, session),
        done,
      }));
      if (!committed || !committed.ok) {
        runtime.sessions.delete(session.id);
        void session.terminate().catch(() => {});
        if (committed && !committed.ok) throw committed.error;
        throw scope.refuse('not-ready', NOT_READY);
      }
      return publishedTerminal(record);
    },

    RESTART: async ({ terminalId }, scope) => {
      const runtime = terminalRuntimes.get(scope.data.runtimeId);
      await awaitRestore(runtime?.restoreReady ?? null, scope.signal);
      if (!runtime?.isActive()) throw scope.refuse('not-ready', NOT_READY);
      let underway = runtime.restarting.get(terminalId);
      if (!underway) {
        const started = restartTerminalOnce(runtime, terminalId).finally(() => {
          runtime.restarting.delete(terminalId);
        });
        runtime.restarting.set(terminalId, started);
        underway = started;
      }
      const info = await underway;
      if (!info) throw scope.refuse('not-found', NOT_OPEN);
    },

    CLOSE: async ({ terminalId }, scope) => {
      const runtime = terminalRuntimes.get(scope.data.runtimeId);
      await awaitRestore(runtime?.restoreReady ?? null, scope.signal);
      if (!runtime?.isActive()) throw scope.refuse('not-ready', NOT_READY);
      const terminalName = scope.data.terminals[terminalId]?.info.title ?? 'Terminal';

      const begin = await dispatchStep<BeginCloseResult>(runtime, (done) => ({
        type: 'BEGIN_CLOSE',
        terminalId,
        done,
      }));
      const outcome = begin?.outcome ?? 'unknown';
      if (outcome === 'unknown') throw scope.refuse('not-found', NOT_OPEN);

      if (begin?.unreachedTarget) {
        const { id: targetId, label, session } = begin.unreachedTarget;
        try {
          const target = targetNamed(targetId);
          const there = await services.terminal.at({ command: target!.command }).adopt(session, { onExit() {} });
          await there?.terminate();
        } catch (error) {
          logger.warn(`Could not end session ${session} on ${label}; it may still be running there`, { error });
        }
        if (runtime.isActive()) runtime.dispatch({ type: 'REMOVE_TERMINAL', terminalId });
        return;
      }

      if (outcome === 'closed') return;

      const session = begin?.sessionId ? runtime.sessions.get(begin.sessionId) : undefined;
      if (!session) {
        if (runtime.isActive()) runtime.dispatch({ type: 'REMOVE_TERMINAL', terminalId });
        return;
      }
      try {
        await session.terminate();
      } catch (error) {
        logger.error('Error killing terminal', { error });
        if (runtime.isActive()) runtime.dispatch({ type: 'REMOVE_TERMINAL', terminalId });
        throw scope.refuse('broker-refused', `${terminalName} is closed, but its shell couldn't be ended and may still be running.`);
      }
    },

    RENAME: ({ terminalId, customTitle }, { data, broadcast, refuse }) => {
      const terminal = data.terminals[terminalId];
      if (!terminal) throw refuse('not-found', NOT_OPEN);
      const sanitizedTitle = sanitizeTitle(customTitle);
      terminalCommands.rename(terminalId as IdOf, sanitizedTitle);
      broadcast(surfaceId, { type: 'terminal.RENAMED', data: { terminalId, customTitle } });
      const updated: TerminalRecord = {
        ...(terminal as TerminalRecord),
        info: { ...terminal.info, customTitle: sanitizedTitle },
      };
      return answered(undefined, {
        data: {
          terminals: { ...data.terminals, [terminalId]: updated },
        },
      });
    },

    LIST: async (_args, scope) => {
      await awaitRestore(terminalRuntimes.get(scope.data.runtimeId)?.restoreReady ?? null, scope.signal);
      return Object.values(scope.data.terminals).map(publishedTerminal);
    },

    GET: async ({ terminalId }, scope) => {
      await awaitRestore(terminalRuntimes.get(scope.data.runtimeId)?.restoreReady ?? null, scope.signal);
      const record = scope.data.terminals[terminalId];
      if (!record) throw scope.refuse('not-found', NOT_OPEN);
      return publishedTerminal(record);
    },

    KEEP: async ({ terminalId, kept }, scope) => {
      const runtime = terminalRuntimes.get(scope.data.runtimeId);
      await awaitRestore(runtime?.restoreReady ?? null, scope.signal);
      if (!runtime?.isActive()) throw scope.refuse('not-found', NOT_RUNNING);
      const terminal = scope.data.terminals[terminalId];
      if (!terminal || terminal.state.kind === 'exited') {
        throw scope.refuse('not-found', NOT_RUNNING);
      }
      if (kept && !recordsTerminals()) {
        throw scope.refuse('invalid', 'To keep a terminal running, turn on “Restore terminals on startup” in Settings → Code.');
      }
      const session = runtime.sessions.get(terminal.state.sessionId);
      if (!session) throw scope.refuse('not-found', NOT_RUNNING);
      await session.keep(kept);
      if (!runtime.isActive()) return;
      runtime.dispatch({ type: 'COMMIT_KEPT', terminalId, kept });
    },

    REWIND: async ({ terminalId }, scope) => {
      const client = currentClient();
      const runtime = terminalRuntimes.get(scope.data.runtimeId);
      await awaitRestore(runtime?.restoreReady ?? null, scope.signal);
      if (!runtime?.isActive()) throw scope.refuse('not-found', NOT_OPEN);
      const terminal = scope.data.terminals[terminalId];
      if (!terminal?.info.recorded) throw scope.refuse('not-found', NOT_RECORDED);

      if (client !== undefined) {
        for (const [session, meta] of Object.entries(scope.data.rewinds)) {
          if (meta.client === client) await closeRewindHandle(runtime, session).catch(() => {});
        }
      }
      const rewind = await services.terminal.rewind(recordingFor(terminalId));
      if (!runtime.isActive() || scope.signal.aborted) {
        void rewind.close().catch(() => {});
        throw scope.refuse('not-found', NOT_OPEN);
      }
      if (client !== undefined) {
        for (const [session, meta] of Object.entries(scope.data.rewinds)) {
          if (meta.client === client) await closeRewindHandle(runtime, session).catch(() => {});
        }
      }
      if (!runtime.isActive() || scope.signal.aborted) {
        void rewind.close().catch(() => {});
        throw scope.refuse('not-found', NOT_OPEN);
      }
      runtime.rewinds.set(rewind.id, rewind);
      runtime.dispatch({ type: 'ADD_REWIND', session: rewind.id, ...(client !== undefined ? { client } : {}) });
      const opened: OpenedRewind = { terminalId, session: rewind.id, first: rewind.first, last: rewind.last };
      return opened;
    },

    REWIND_SEEK: async ({ session, at }, scope) => {
      const runtime = terminalRuntimes.get(scope.data.runtimeId);
      await awaitRestore(runtime?.restoreReady ?? null, scope.signal);
      const rewind = runtime?.rewinds.get(session);
      const sought = rewind ? await rewind.seek(at) : null;
      return sought === null ? null : { session, at: sought };
    },
  },
  states: {
    booting: {
      internal: {
        ATTACH_RUNTIME: ({ runtimeId }) => ({
          at: 'initializing',
          data: { runtimeId },
        }),
      },
    },
    initializing: {
      run: async (scope) => {
        scope.defer(() => {
          if (scope.signal.aborted) terminalRuntimes.get(scope.data.runtimeId)?.openRestore();
        });
        const codeSettings = settingsOf('code').get();
        const runtime = terminalRuntimes.get(scope.data.runtimeId);
        if (codeSettings?.restoreTerminals === false) {
          logger.info('Terminal restoration disabled by settings');
        } else if (runtime) {
          await scope.outside(() => restoreAllTerminals(runtime, () => scope.data.terminals));
          logger.info('Terminal restoration complete');
        }
        if (runtime) {
          await scope.outside((signal) =>
            endUnclaimedKeptSessions(runtime, () => scope.data.terminals, signal).catch((error) => {
              logger.warn('Could not end unclaimed kept terminal sessions', { error });
            }),
          );
          // Every row, restored or not. No terminal is made before this ends, so none is missing from them
          const terminals = new Set<string>(terminalQueries.all().map(({ id }) => id));
          await scope.outside(() => removeStrayRecordings((id) => terminals.has(id)));
        }
        return { at: 'idle' };
      },
      failed: (error) => {
        reportError({
          error,
          title: "Couldn't restore terminals",
          source: 'terminal',
          operation: 'restore',
        });
        return { at: 'idle' };
      },
    },
    idle: {
      setup: ({ data }) => {
        terminalRuntimes.get(data.runtimeId)?.openRestore();
      },
      on: {
        STATUS_SEEN: ({ terminalId }, { data, broadcast }) => {
          const terminal = data.terminals[terminalId];
          const status = terminal?.status;
          if (!terminal || !status) return;
          const latest = Math.max(0, ...status.records.map((record) => record.changed));
          if (latest <= status.seen) return;
          const updated: TerminalRecord = {
            ...(terminal as TerminalRecord),
            status: { ...status, seen: latest },
          };
          terminalCommands.recordStatusSeen(terminalId as IdOf, status.session, latest);
          const statuses: TerminalStatus[] = publishedTerminal(updated).statuses ?? [];
          broadcast(surfaceId, { type: 'terminal.STATUS', data: { terminalId, statuses } });
          return {
            data: {
              terminals: { ...data.terminals, [terminalId]: updated },
            },
          };
        },
        REWIND_CLOSE: ({ session }, { call }) => {
          call('closeRewind', session);
        },
      },
    },
  },
});
