// The terminals there are and what is asked of them: which ones run, how every window is shown them, and which come back
// when the backend starts or a backup is restored. Each is a state of its own (`terminal.ts`), which holds its shell.
import * as path from 'node:path';
import { given, type Each, type Outcome, type Scope, type State } from '@apackdev/state';
import type { IdOf, SystemOf } from '@apackdev/sdk/define';
import {
  createLogger,
  currentClient,
  onConnectionEnded,
  reportError,
  type ContractAsks,
  type IncomingOnlyEventsOf,
  type NormalizeAsks,
} from '@apackdev/sdk/events';
import type { HostLifecycleEvents } from '@apackdev/sdk/framework';
import { services, type TerminalRewind } from '@apackdev/sdk/services';
import { errorMessage } from '@apackdev/sdk/utils/pure';
import { newId } from '#generated/ears.ts';
import { settingsOf } from '#generated/settings.ts';
import { state, type BackendNet } from '#generated/state.ts';
import type { Terminal } from '../entities.ts';
import { terminalSpokenOf } from '../terminal-name.ts';
import type { Contract } from './contract.ts';
import { terminalCommands, terminalQueries } from './repository/index.ts';
import {
  directoryFor,
  endUnclaimedSessions,
  recordingFor,
  recordsTerminals,
  removeStrayRecordings,
  sanitizeTitle,
  shellFor,
  targetNamed,
  targetSetting,
} from './sessions.ts';
import { inputFailed, publishedTerminal, rowFrom, terminalFrom, terminalState } from './terminal.ts';
import type { TerminalInfo } from './types.ts';

const logger = createLogger('terminal');

/** What an ask is refused with, as the window that asked shows it */
const NOT_OPEN = 'This terminal is no longer open';
const NOT_RUNNING = "This terminal isn't running";
const NOT_RECORDED = 'This terminal has no recording';

type RewindShape = { data: { rewind: TerminalRewind } };

/** A recording that a window looks back through: open for as long as it is among `rewinds` */
const rewindState: State<RewindShape, never, {}, 'rewind'> = state<RewindShape>()({
  data: { rewind: given },
  setup:
    ({ data: { rewind } }) =>
    () =>
      rewind.close().catch((error: unknown) => logger.error('Could not close a recording', { error })),
});

type TerminalsShape = {
  data: {
    /**
     * The terminals there are, as every window is shown them, by id: a state runs for each. `null` for one that has yet to
     * say how it is shown, in the step it begins in
     */
    terminals: Record<string, TerminalInfo | null>;
    /** By session, with the window that looks at each */
    rewinds: Record<string, { client: string | undefined; rewind: TerminalRewind }>;
  };
  starts: { terminal: Each<typeof terminalState>; rewind: Each<typeof rewindState> };
  internal:
    | { type: 'ADDED'; terminalId: IdOf }
    | { type: 'REWOUND'; client: string | undefined; rewind: TerminalRewind }
    | { type: 'WINDOW_GONE'; client: string };
  states: {
    /** The terminals that have a row and are not there come back: those of the run before, or of a backup that was restored */
    reading: {};
    /** Each is given its shell: `here`, those that run on this machine */
    restoring: { data: { here: readonly string[]; restored: PromiseWithResolvers<void> } };
    /** What belongs to none of them goes */
    tidying: {};
    ready: {};
  };
};

type TerminalsEvents =
  | IncomingOnlyEventsOf<Contract>
  | Contract['internal']
  | Extract<HostLifecycleEvents, { type: 'FEATURE_SETTINGS_UPDATED' | 'DATA_REPLACED' }>;
type TerminalsScope = Scope<TerminalsShape, '', TerminalsEvents, BackendNet>;

/** What a terminal answered. One that isn't there, or went before it answered, is no longer open */
function answerOf<T>(
  outcome: Outcome<T, { readonly kind: string; readonly message: string }>,
  refuse: (kind: 'not-found', message: string) => Error,
  gone = NOT_OPEN,
): T {
  if (outcome.ok) return outcome.value;
  const { kind, message } = outcome.failure;
  throw kind === 'unavailable' || kind === 'abandoned' ? refuse('not-found', gone) : new Error(message);
}

/** Without the terminals of the run before, a list of them is no list, and one of them may seem not to be there */
async function untilRestored({ snapshot, outside }: Pick<TerminalsScope, 'snapshot' | 'outside'>): Promise<void> {
  if (snapshot.at === 'restoring') await outside(() => snapshot.data.restored.promise);
}

export const terminalSystem: SystemOf<Contract, TerminalsShape> = state<
  TerminalsShape,
  TerminalsEvents,
  NormalizeAsks<ContractAsks<Contract>>
>()({
  data: { terminals: {}, rewinds: {} },
  starts: (start) => ({
    terminal: start(terminalState, { each: 'terminals', given: (id) => terminalFrom(terminalQueries.byId(id as IdOf)!) }),
    rewind: start(rewindState, { each: 'rewinds', given: (session, { rewinds }) => ({ rewind: rewinds[session]!.rewind }) }),
  }),
  initial: 'reading',
  setup: ({ raise }) => onConnectionEnded((client) => raise({ type: 'WINDOW_GONE', client })),
  internal: {
    ADDED: ({ terminalId }) => ({
      data: ({ terminals }) => {
        terminals[terminalId] = null;
      },
    }),
    // A window looks back through one at a time
    REWOUND: ({ client, rewind }, { data }) => {
      const others = Object.entries(data.rewinds).filter(([, open]) => client === undefined || open.client !== client);
      return { data: { rewinds: { ...Object.fromEntries(others), [rewind.id]: { client, rewind } } } };
    },
    WINDOW_GONE: ({ client }, { data }) => ({
      data: { rewinds: Object.fromEntries(Object.entries(data.rewinds).filter(([, open]) => open.client !== client)) },
    }),
  },
  on: {
    CHANGED: ({ from }, { read, child }) => {
      const terminal = read(child('terminal', from));
      if (!terminal) return;
      return {
        data: ({ terminals }) => {
          terminals[from] = publishedTerminal(terminal);
        },
      };
    },
    CLOSED: ({ from }) => ({
      data: ({ terminals }) => {
        delete terminals[from];
      },
    }),

    INPUT: ({ terminalId, data: text }, { data, tell, child }) => {
      if (data.terminals[terminalId]) tell(child('terminal', terminalId), { type: 'INPUT', data: text });
      else inputFailed(new Error(NOT_OPEN));
    },
    STATUS_SEEN: ({ terminalId }, { tell, child }) => tell(child('terminal', terminalId), { type: 'STATUS_SEEN' }),
    FEATURE_SETTINGS_UPDATED: (_event, { data, tell, child }) => {
      for (const id of Object.keys(data.terminals)) tell(child('terminal', id), { type: 'SETTINGS_CHANGED' });
    },
    REWIND_CLOSE: ({ session }) => ({
      data: ({ rewinds }) => {
        delete rewinds[session];
      },
    }),
    // A shell is a program of the person's, and no part of what was replaced: its terminal stays, and has its row again.
    // After a reset the app starts again, which ends them all
    DATA_REPLACED: ({ by }, { data, read, child }) => {
      if (by === 'reset') return;
      for (const id of Object.keys(data.terminals)) {
        const terminal = read(child('terminal', id));
        if (terminal) terminalCommands.putBack(rowFrom(terminal));
      }
      return { at: 'reading' };
    },
  },
  answers: {
    CREATE: async (args, { data, raise, ask, child, refuse }) => {
      const { max } = settingsOf('terminal').get();
      if (max > 0 && Object.keys(data.terminals).length >= max) {
        const open = `${max} terminal${max === 1 ? '' : 's'}`;
        throw refuse('limit-reached', `You already have ${open} open. Close one, or raise the limit in Settings → Terminal.`);
      }
      let target: ReturnType<typeof targetNamed>;
      try {
        target = targetNamed(args.target);
      } catch (error) {
        throw refuse('invalid', errorMessage(error));
      }
      const cwd = target ? '' : directoryFor(args.cwd?.trim() ? args.cwd : undefined);

      // Its row first: one that can't be written has no shell either
      const id = newId('Terminal');
      terminalCommands.create({
        id,
        title: sanitizeTitle(args.title || (target ? target.label : path.basename(cwd)) || 'root'),
        shell: target ? '' : shellFor(args.shell),
        cwd,
        ...(target && { target: target.id }),
      });
      raise({ type: 'ADDED', terminalId: id });
      const started = await ask(child('terminal', id), 'START', { reason: 'created' });
      if (started.ok) return started.value;
      await ask(child('terminal', id), 'CLOSE', {});
      throw new Error(started.failure.message);
    },

    RESTART: async ({ terminalId }, { ask, child, refuse }) => {
      answerOf(await ask(child('terminal', terminalId), 'START', { reason: 'restarted' }), refuse);
    },

    CLOSE: async ({ terminalId }, { data, ask, child, refuse }) => {
      const terminal = data.terminals[terminalId];
      if (!terminal) throw refuse('not-found', NOT_OPEN);
      if (answerOf(await ask(child('terminal', terminalId), 'CLOSE', {}), refuse)) return;
      const name = terminalSpokenOf(terminal);
      throw refuse('broker-refused', `"${name}" is closed, but its shell couldn't be ended and may still be running.`);
    },

    RENAME: async ({ terminalId, customTitle }, { ask, child, refuse }) => {
      answerOf(await ask(child('terminal', terminalId), 'RENAME', { customTitle }), refuse);
    },

    LIST: async (_args, scope) => {
      await untilRestored(scope);
      return Object.values(scope.data.terminals).filter((terminal) => terminal !== null);
    },

    GET: async ({ terminalId }, scope) => {
      await untilRestored(scope);
      const terminal = scope.data.terminals[terminalId];
      if (!terminal) throw scope.refuse('not-found', NOT_OPEN);
      return terminal;
    },

    KEEP: async ({ terminalId, kept }, scope) => {
      await untilRestored(scope);
      const { ask, child, refuse } = scope;
      const outcome = await ask(child('terminal', terminalId), 'KEEP', { kept });
      if (!outcome.ok && outcome.failure.kind === 'invalid') throw refuse('invalid', outcome.failure.message);
      answerOf(outcome, refuse, NOT_RUNNING);
    },

    REWIND: async ({ terminalId }, scope) => {
      const client = currentClient();
      await untilRestored(scope);
      if (!scope.data.terminals[terminalId]?.recorded) throw scope.refuse('not-found', NOT_RECORDED);
      const rewind = await scope.outside(() => services.terminal.rewind(recordingFor(terminalId)), {
        onCancel: (opened) => opened.close(),
      });
      scope.raise({ type: 'REWOUND', client, rewind });
      return { terminalId, session: rewind.id, first: rewind.first, last: rewind.last };
    },

    REWIND_SEEK: async ({ session, at }, { data, outside }) => {
      const open = data.rewinds[session];
      return open ? { session, at: await outside(() => open.rewind.seek(at)) } : null;
    },
  },
  states: {
    reading: {
      run: ({ data, broadcast }) => {
        if (!recordsTerminals()) return { at: 'tidying' };
        const rows = terminalQueries.all().filter(({ id }) => !(id in data.terminals));
        // One whose target has left the settings names nowhere to run, so there is no terminal to bring back
        const isLost = ({ target }: Terminal) => target !== undefined && !targetSetting(target);
        for (const { id } of rows.filter(isLost)) terminalCommands.markClosed(id);
        const found = rows.filter((row) => !isLost(row));
        for (const { id } of found) broadcast('code', { type: 'terminal.CREATED', data: { terminalId: id } });
        return {
          at: 'restoring',
          data: {
            terminals: { ...data.terminals, ...Object.fromEntries(found.map(({ id }) => [id, null])) },
            // Starting the app runs no command that a setting names: one on a target waits for the person
            here: found.filter(({ target }) => target === undefined).map(({ id }) => id),
            restored: Promise.withResolvers(),
          },
        };
      },
      // What was not read is not known to belong to nobody, so nothing is tidied up after it
      failed: (error) => {
        reportError({ error, title: "Couldn't restore terminals", source: 'terminal', operation: 'restore' });
        return { at: 'ready' };
      },
    },
    restoring: {
      data: { here: given, restored: given },
      // Those that could not be started say so themselves, and are there to be started again
      run: async ({ data, ask, child, defer }) => {
        defer(data.restored.resolve);
        await Promise.all(data.here.map((id) => ask(child('terminal', id), 'START', { reason: 'restored' })));
        return { at: 'tidying' };
      },
      failed: () => ({ at: 'tidying' }),
    },
    tidying: {
      run: async (scope) => {
        const isShown = (session: string) =>
          Object.keys(scope.data.terminals).some((id) => terminalQueries.byId(id as IdOf)?.session === session);
        await scope.outside((signal) => endUnclaimedSessions(isShown, signal));
        await scope.outside(() => removeStrayRecordings((id) => terminalQueries.byId(id as IdOf) !== undefined));
        return { at: 'ready' };
      },
      failed: (error) => {
        logger.error('Could not tidy up after the terminals of the last run', { error });
        return { at: 'ready' };
      },
    },
    ready: {},
  },
});
