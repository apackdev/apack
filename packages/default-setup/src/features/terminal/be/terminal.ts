// One terminal, from its row until it is closed. It outlasts its shell: one that ended badly leaves it to be read and
// started again where it was.
//
// A shell's whole life is one piece of work (`running`), which starts it, passes on what it says and waits for its end.
// So nothing that a replaced or a closed shell still says can be taken for the next one's.
import * as path from 'node:path';
import { answered, given, type EventScope, type State, type Value } from '@apackdev/state';
import type { IdOf } from '@apackdev/sdk/define';
import { createLogger, reportError } from '@apackdev/sdk/events';
import type { ProgramStatusRecord, TerminalEvent, TerminalListeners, TerminalSession } from '@apackdev/sdk/services';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { emitFlowEvent } from '#generated/events.ts';
import { settingsOf } from '#generated/settings.ts';
import { state, type BackendNet } from '#generated/state.ts';
import type { Terminal } from '../entities.ts';
import { terminalSpokenOf } from '../terminal-name.ts';
import { submitFor } from './known-shells.ts';
import { cwdAsReported } from './osc-cwd.ts';
import { terminalCommands } from './repository/index.ts';
import {
  arrangeCursor,
  directoryFor,
  endSession,
  recordsTerminals,
  removeRecording,
  sanitizeTitle,
  shellFor,
  startShell,
  targetSetting,
} from './sessions.ts';
import { afterStatus, statusMoves, toldStatuses } from './statuses.ts';
import type { TerminalInfo } from './types.ts';

const logger = createLogger('terminal');

/** The surface the terminals are shown on, whose windows hear their news */
const SURFACE = 'code';

/** What the terminal is given a shell for: it was just made, the backend started again, or the person asked for another one */
type StartReason = 'created' | 'restored' | 'restarted';

/** A shell being started: settled once it runs, or with why it doesn't */
type Start = PromiseWithResolvers<string | undefined>;

/** What a terminal begins from, which is what its row says */
interface FromRow {
  id: IdOf;
  title: string;
  customTitle: string | undefined;
  shell: string;
  cwd: string;
  target: { id: string; label: string } | undefined;
  recorded: boolean;
  /** The session that may still run its shell, where nothing here holds it: the one its row names, or one whose end nobody saw */
  resumes: string | undefined;
  /** What the programs in `session` say they are doing, and how far into that the person has looked */
  status: { session: string | undefined; records: readonly ProgramStatusRecord[]; seen: number };
}

interface TerminalData extends FromRow {
  kept: boolean;
  /** Whether it has had a shell since the backend started */
  isReached: boolean;
  /** Its bells and notifications so far, by which each has a name of its own */
  signals: number;
}

type TerminalShape = {
  data: TerminalData;
  reports:
    /** It is shown differently now (`publishedTerminal`) */
    | { type: 'CHANGED' }
    /** It is closed, and nothing is left of it */
    | { type: 'CLOSED' };
  internal:
    | { type: 'START_SHELL'; reason: StartReason; start: Start }
    | { type: 'STARTED'; session: TerminalSession }
    | { type: 'SAID'; event: TerminalEvent }
    | { type: 'ENDED'; code: number | null; signal: string | null }
    | { type: 'KEPT'; kept: boolean }
    | { type: 'CLOSE_BEGAN' };
  states: {
    /** Without a shell: it has had none yet, or its last one is over, with `code` where it ended by itself */
    stopped: { data: { code: number | null } };
    running: {
      data: {
        reason: StartReason;
        start: Start;
        /** The shell it has had until now, which is ended first */
        replaces: TerminalSession | null;
      };
      states: { starting: {}; live: { data: { session: TerminalSession; command: string | undefined } } };
    };
    closing: {};
    closed: {};
  };
};

type TerminalEvents =
  | { type: 'INPUT'; data: string }
  /** The person is looking at it */
  | { type: 'STATUS_SEEN' }
  /** A session keeps the cursor it was given until it is given another */
  | { type: 'SETTINGS_CHANGED' };

type TerminalAsks = {
  /** Gives it a shell in place of any it has, unless one is being started already. Answered once that one runs */
  START: { args: { reason: StartReason }; answer: TerminalInfo };
  /** Ends its shell and closes it, which is answered with whether the shell is known to have ended */
  CLOSE: { args: {}; answer: boolean };
  KEEP: { args: { kept: boolean }; answer: void; refuses: { invalid: {} } };
  RENAME: { args: { customTitle: string }; answer: void };
};

type RunningScope = EventScope<TerminalShape, 'running', TerminalEvents, BackendNet>;
type LiveScope = EventScope<TerminalShape, 'running.live', TerminalEvents, BackendNet>;

export const terminalFrom = (row: Terminal): FromRow => ({
  id: row.id,
  title: row.title,
  customTitle: row.customTitle,
  shell: row.shell,
  cwd: row.cwd,
  target: row.target === undefined ? undefined : { id: row.target, label: targetSetting(row.target)?.label ?? row.target },
  recorded: row.recorded ?? false,
  resumes: row.session,
  status: { session: row.statusSeenSession, records: [], seen: row.statusSeenChanged ?? 0 },
});

/** What its row says of a terminal as it is now, which it could begin from again (`terminalFrom`) */
export function rowFrom({ at, data }: Value<TerminalShape>) {
  const { id, title, customTitle, shell, cwd, target, recorded, resumes, status } = data;
  return {
    id,
    title,
    customTitle,
    shell,
    cwd,
    target: target?.id,
    recorded,
    session: at === 'running.live' ? data.session.id : resumes,
    ...(status.session !== undefined && { statusSeenSession: status.session, statusSeenChanged: status.seen }),
  };
}

/** The terminal as every window is shown it */
export function publishedTerminal({ at, data }: Value<TerminalShape>): TerminalInfo {
  const { id, title, customTitle, shell, cwd, target, recorded, kept, status, isReached } = data;
  const { session, command } = at === 'running.live' ? data : {};
  return {
    id,
    title,
    customTitle,
    shell,
    cwd,
    submit: submitFor(shell),
    pid: session?.pid ?? null,
    active: session !== undefined,
    ...(recorded && { recorded }),
    ...(kept && { kept }),
    ...(command !== undefined && { command }),
    ...(target && { target: { ...target, ...(session?.target && { key: session.target }) } }),
    ...(session
      ? { session: session.id }
      : { exited: { code: at === 'stopped' ? data.code : null, ...(!isReached && { unreached: true as const }) } }),
    ...(status.records.length > 0 && { statuses: toldStatuses(status.records, status.seen) }),
  };
}

/** Says that keystrokes went nowhere: they are told and not asked, so there is nobody to answer */
export function inputFailed(error: unknown): void {
  reportError({ error, title: "Couldn't send input to the terminal", source: 'terminal', operation: 'input' });
}

/** Ends the shell of a terminal that is being closed: the one it has, or one that may still run where nothing here holds it */
async function endShell({ at, data }: Value<TerminalShape>): Promise<void> {
  if (at === 'running.live') return data.session.terminate();
  // The one that is being started is ended by what starts it
  if (at === 'running.starting') await data.replaces?.terminate();
  if (data.resumes !== undefined) await endSession(data.resumes, data.target?.id);
}

/**
 * Ends a shell that its terminal has no use for any more: it was closed meanwhile, or couldn't take it. Nobody waits for
 * this one, so a person is told of one that may go on running
 */
const endUnused = (session: TerminalSession, terminal: TerminalData): Promise<void> =>
  session.terminate().catch((error: unknown) => {
    const userMessage = `The shell that was started for "${terminalSpokenOf(terminal)}" may still be running.`;
    reportError({ error, title: "Couldn't end a shell", userMessage, source: 'terminal', operation: 'end', entityId: terminal.id });
  });

function notStarted(error: unknown, { data, broadcast }: RunningScope) {
  logger.error(`Could not start a shell for terminal ${data.title} (${data.id})`, { error });
  data.start.resolve(errorMessage(error));
  if (data.reason === 'restarted') broadcast(SURFACE, { type: 'terminal.CRASHED', data: { terminalId: data.id, code: null } });
  return { at: 'stopped', data: { code: null } } as const;
}

/** The terminal goes along with its shell, and is called after where it is until the person names it */
function followShell(reported: string, { data, broadcast, report }: LiveScope) {
  const cwd = cwdAsReported(reported);
  if (cwd === undefined || cwd === data.cwd) return;
  const title = data.customTitle ? undefined : sanitizeTitle(path.basename(cwd) || 'root');
  terminalCommands.updateCwd(data.id, cwd, title);
  broadcast(SURFACE, { type: 'terminal.CWD_CHANGED', data: { terminalId: data.id, cwd, title } });
  report({ type: 'CHANGED' });
  return { data: { cwd, title: title ?? data.title } };
}

function takeStatus(
  event: Extract<TerminalEvent, { kind: 'programStatus' | 'programStatusCleared' }>,
  { data: { id: terminalId, status }, broadcast, tell, report }: LiveScope,
) {
  const records = afterStatus(status.records, event);
  broadcast(SURFACE, { type: 'terminal.STATUS', data: { terminalId, statuses: toldStatuses(records, status.seen) } });
  const { moves, leftWorking } = statusMoves(status.records, records);
  if (leftWorking) tell('code', { type: 'CHECK_FOR_EXTERNAL_CHANGES' });
  for (const { record, previous } of moves) {
    if (record.confirmed === 'mismatched') continue;
    const { id, app, state: now, kind } = record;
    emitFlowEvent('terminal.status', { terminalId, id, app, state: now, kind, previous });
  }
  report({ type: 'CHANGED' });
  return { data: { status: { ...status, records } } };
}

/** Passes on what a program did that is not on its screen */
function hear(event: TerminalEvent, scope: LiveScope) {
  const { data, broadcast, tell, report } = scope;
  const terminalId = data.id;
  switch (event.kind) {
    // A terminal is called after its folder, or as the person named it
    case 'title':
      return;
    case 'commandStarted':
      report({ type: 'CHANGED' });
      return { data: { command: event.record.command ?? '' } };
    case 'commandFinished':
      tell('code', { type: 'CHECK_FOR_EXTERNAL_CHANGES' });
      report({ type: 'CHANGED' });
      return { data: { command: undefined } };
    case 'cwdChanged':
      return followShell(event.cwd, scope);
    case 'programStatus':
    case 'programStatusCleared':
      return takeStatus(event, scope);
    case 'progress':
      return broadcast(SURFACE, { type: 'terminal.PROGRESS', data: { terminalId, state: event.state, percent: event.percent } });
    case 'clipboard':
      if (!settingsOf('terminal').get().clipboardWrite) return;
      return broadcast(SURFACE, { type: 'terminal.CLIPBOARD', data: { terminalId, text: event.data } });
    case 'bell':
    case 'notification': {
      const signals = data.signals + 1;
      const name = `${terminalId}#${signals}`;
      broadcast(
        SURFACE,
        event.kind === 'bell'
          ? { type: 'terminal.BELL', data: { terminalId, bellId: name } }
          : { type: 'terminal.NOTIFIED', data: { terminalId, notificationId: name, title: event.title, body: event.body } },
      );
      return { data: { signals } };
    }
  }
}

/** What a start makes of the terminal. What its row names may be gone by now: the shell from this machine, or the folder */
const starting = (reason: StartReason, start: Start, data: TerminalData, replaces: TerminalSession | null) =>
  ({
    at: 'running',
    data: {
      reason,
      start,
      replaces,
      ...(!data.target && { shell: shellFor(data.shell), cwd: directoryFor(data.cwd) }),
      ...(replaces && { resumes: undefined }),
    },
  }) as const;

export const terminalState: State<TerminalShape, TerminalEvents, TerminalAsks, keyof FromRow> = state<
  TerminalShape,
  TerminalEvents,
  TerminalAsks
>()({
  data: {
    id: given,
    title: given,
    customTitle: given,
    shell: given,
    cwd: given,
    target: given,
    recorded: given,
    resumes: given,
    status: given,
    kept: false,
    isReached: false,
    signals: 0,
  },
  initial: 'stopped',
  on: {
    INPUT: (_event, { data }) => inputFailed(new Error(`"${terminalSpokenOf(data)}" isn't running`)),

    STATUS_SEEN: (_event, { data: { id: terminalId, status }, broadcast, report }) => {
      const seen = Math.max(0, ...status.records.map(({ changed }) => changed));
      if (seen <= status.seen || status.session === undefined) return;
      terminalCommands.recordStatusSeen(terminalId, status.session, seen);
      broadcast(SURFACE, { type: 'terminal.STATUS', data: { terminalId, statuses: toldStatuses(status.records, seen) } });
      report({ type: 'CHANGED' });
      return { data: { status: { ...status, seen } } };
    },
  },
  internal: {
    CLOSE_BEGAN: () => ({ at: 'closing' }),
  },
  answers: {
    START: async ({ reason }, scope) => {
      const { snapshot, raise, outside } = scope;
      const isStarting = snapshot.at === 'running.starting';
      const start: Start = isStarting ? snapshot.data.start : Promise.withResolvers();
      if (!isStarting) raise({ type: 'START_SHELL', reason, start });
      const problem = await outside(() => start.promise);
      if (problem !== undefined) throw new Error(problem);
      return publishedTerminal(scope.snapshot);
    },

    CLOSE: async (_args, { snapshot, raise }) => {
      raise({ type: 'CLOSE_BEGAN' });
      // Awaited by itself and not through the scope, so that it is closed when whoever asked has left too
      const hasEnded = await endShell(snapshot).then(
        () => true,
        (error: unknown) => {
          logger.error(`Could not end the shell of terminal ${snapshot.data.title} (${snapshot.data.id})`, { error });
          return false;
        },
      );
      return answered(hasEnded, { at: 'closed' });
    },

    RENAME: ({ customTitle: name }, { data: { id }, broadcast, report }) => {
      const customTitle = sanitizeTitle(name);
      terminalCommands.rename(id, customTitle);
      broadcast(SURFACE, { type: 'terminal.RENAMED', data: { terminalId: id, customTitle } });
      report({ type: 'CHANGED' });
      return answered(undefined, { data: { customTitle } });
    },
  },
  states: {
    stopped: {
      data: { code: null },
      setup: ({ report }) => report({ type: 'CHANGED' }),
      internal: {
        START_SHELL: ({ reason, start }, { data }) => starting(reason, start, data, null),
      },
    },

    running: {
      data: { reason: given, start: given, replaces: given },
      initial: 'starting',
      run: async ({ data, raise, outside }) => {
        const { replaces } = data;
        if (replaces) {
          await outside(() =>
            replaces.terminate().catch((error: unknown) => logger.warn(`Could not end ${data.id} before restarting it`, { error })),
          );
        }
        const { code, signal } = await outside(async (left) => {
          const end = Promise.withResolvers<{ code: number | null; signal: string | null }>();
          const listeners: TerminalListeners = {
            onEvent: (event) => raise({ type: 'SAID', event }),
            onExit: (endCode, endSignal) => end.resolve({ code: endCode, signal: endSignal }),
          };
          const session = await startShell(data, data.reason !== 'created', listeners, left);
          // Told before anything the shell says, nothing being waited for in between
          raise({ type: 'STARTED', session });
          // Closed meanwhile, or its row can't be written, or the backend stops. One that ran before is ended by what closes
          // the terminal, or goes on
          if (left.aborted && session.id !== data.resumes) await endUnused(session, data);
          return end.promise;
        });
        raise({ type: 'ENDED', code, signal });
      },
      failed: notStarted,
      states: {
        starting: {
          setup: ({ report }) => report({ type: 'CHANGED' }),
          internal: {
            STARTED: ({ session }, { data: { resumes, recorded, kept, status } }) => ({
              at: 'running.live',
              data: {
                session,
                command: undefined,
                isReached: true,
                recorded: session.recorded ?? recorded,
                kept: session.id === resumes ? session.kept : kept,
                status: { session: session.id, records: session.statuses, seen: status.session === session.id ? status.seen : 0 },
              },
            }),
          },
        },

        live: {
          data: { session: given, command: given },
          setup: ({ data, snapshot, raise, broadcast, report }) => {
            const { id, session, reason } = data;
            // The row of one that was taken up names it already
            if (session.id !== data.resumes) terminalCommands.recordSession(id, session.id, data.recorded);
            void arrangeCursor(session);
            if (data.kept && !session.kept) {
              session.keep(true).catch((error: unknown) => {
                logger.warn(`Could not keep the new shell of ${id} running`, { error });
                raise({ type: 'KEPT', kept: false });
              });
            }
            report({ type: 'CHANGED' });
            if (reason === 'created') broadcast(SURFACE, { type: 'terminal.CREATED', data: { terminalId: id } });
            if (reason === 'restarted') broadcast(SURFACE, { type: 'terminal.RESTARTED', data: publishedTerminal(snapshot) });
            data.start.resolve(undefined);
          },
          failed: notStarted,
          on: {
            INPUT: ({ data: text }, { data }) => void data.session.write(text).catch(inputFailed),
            SETTINGS_CHANGED: (_event, { data }) => void arrangeCursor(data.session),
          },
          internal: {
            START_SHELL: ({ reason, start }, { data }) => starting(reason, start, data, data.session),
            SAID: ({ event }, scope) => hear(event, scope),
            ENDED: ({ code, signal }, { data, broadcast }) => {
              if (code === 0) return { at: 'closed' };
              broadcast(SURFACE, { type: 'terminal.CRASHED', data: { terminalId: data.id, code } });
              return { at: 'stopped', data: { code, resumes: code === null && signal === null ? data.session.id : undefined } };
            },
            KEPT: ({ kept }, { data, broadcast, report }) => {
              broadcast(SURFACE, { type: 'terminal.KEPT', data: { terminalId: data.id, kept } });
              report({ type: 'CHANGED' });
              return { data: { kept } };
            },
          },
          answers: {
            KEEP: async ({ kept }, { data, raise, refuse }) => {
              if (kept && !recordsTerminals()) {
                throw refuse('invalid', 'To keep a terminal running, turn on “Restore terminals on startup” in Settings → Terminal.');
              }
              // Awaited by itself and not through the scope, so that every window is told when the one that asked has left
              await data.session.keep(kept);
              raise({ type: 'KEPT', kept });
            },
          },
        },
      },
    },

    closing: {
      setup: ({ report }) => report({ type: 'CHANGED' }),
      // Whoever asked first is told whether its shell has ended
      answers: { CLOSE: () => true },
    },

    closed: {
      setup: ({ data: { id }, broadcast, report }) => {
        try {
          terminalCommands.markClosed(id);
        } catch (error) {
          logger.error(`Could not close ${id}`, { error });
        }
        void removeRecording(id);
        broadcast(SURFACE, { type: 'terminal.CLOSED', data: { terminalId: id } });
        report({ type: 'CLOSED' });
      },
    },
  },
});
