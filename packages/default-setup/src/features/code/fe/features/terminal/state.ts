import { effectScope, toRaw, watch } from 'vue';
import type { Each, EventScope, Read } from '@apackdev/state';
import { notify } from '@apackdev/sdk/fe';
import { state, useSettings, type PackNet } from '#generated/fe.ts';
import type { TerminalInfo, TerminalNews, TerminalSettings } from '#features/terminal/be/types.ts';
import { nameOfTerminal } from '#features/terminal/terminal-name.ts';
import { terminalPool, viewSettingsOf } from '../../utils/terminal-pool.ts';
import { asksBeforeClosing, confirmClose } from './closing.ts';
import { signalsState } from './signals.ts';
import { needsLooking } from './status.ts';

/**
 * **The type the system publishes, not a window's copy of it**, which is why it is imported and re-exported
 * rather than declared here.
 */
export type { TerminalInfo };

type TerminalAsks = PackNet['systems']['terminal']['asks'];

/** A recording this window has open to look back through */
export interface TerminalRewindView {
  terminalId: string;
  /** What its view is drawn from */
  session: string;
  /** The moments it runs between, and the one it shows or is to show next, in milliseconds since the Unix epoch */
  first: number;
  last: number;
  at: number;
}

/** Terminals by their ids */
export type Terminals = Readonly<Record<string, TerminalInfo>>;

export interface CodeTerminalData {
  baseDirectory: string;
  /** The terminals' settings, once the window has them */
  settings: TerminalSettings | undefined;
  /** What the backend says of each, in the order they were made */
  terminals: Terminals;
  /** The recording this window is looking back through, when it is */
  rewind: TerminalRewindView | null;
}

/** Terminals to be closed */
interface Closing {
  ids: readonly string[];
  /** The one of them that somebody typed in as they asked for it */
  typedIn: string | null;
}

export type CodeTerminalReport =
  /** Every terminal there is, whenever one came, went or is no longer as it was */
  | { type: 'TERMINALS_CHANGED'; terminals: Terminals }
  /** These are being closed, to which the person has agreed where they are asked */
  | ({ type: 'TERMINALS_CLOSING' } & Closing)
  /** One this window asked for, and where it is to be shown: in a tab, and else below the panel */
  | { type: 'TERMINAL_CREATED_FOR_WINDOW'; terminalInfo: TerminalInfo; target: 'tab' | null };

type CreateCallInput = {
  args: TerminalAsks['CREATE']['args'];
  /** `'tab'` routes the created terminal to a canvas tab; otherwise it goes to the panel */
  target: 'tab' | null;
  /** A command to run in it once it exists */
  command: string | null;
  /** What gives it the keys as it is there (`terminalPool.askForKeys`). A script in the panel leaves them where they are */
  keys: number | null;
};

export type CodeTerminalEvent =
  /** The surface started over its folder: the panel asks for the running terminals */
  | { type: 'CODE_STARTED'; baseDirectory?: string }
  | { type: 'SYNC_BASE_DIRECTORY'; baseDirectory: string }
  | { type: 'terminal.CREATE'; title?: string; cwd?: string; target?: 'tab'; command?: string; on?: string }
  /** The one way in which a person closes terminals. They are asked before, where the settings say so */
  | { type: 'terminal.CLOSE'; ids: readonly string[] }
  | { type: 'terminal.RESTART'; terminalId: string }
  | { type: 'terminal.INPUT'; terminalId: string; data: string }
  /** Types a command into a terminal and has its shell run it */
  | { type: 'terminal.RUN'; terminalId: string; command: string }
  | { type: 'terminal.RENAME'; terminalId: string; customTitle: string }
  | { type: 'terminal.REFRESH_LIST' }
  | TerminalNews
  /** The person is looking at that terminal: what was waiting for them to is no longer */
  | { type: 'terminal.SEEN'; terminalId: string }
  | { type: 'terminal.KEEP'; terminalId: string; kept: boolean }
  | { type: 'terminal.REWIND'; terminalId: string }
  | { type: 'terminal.REWIND_SEEK'; at: number }
  | { type: 'terminal.REWIND_CLOSE'; session: string };

type CodeTerminalShape = {
  data: CodeTerminalData;
  reports: CodeTerminalReport;
  internal: { type: 'SETTINGS_READ'; settings: TerminalSettings | undefined } | ({ type: 'CLOSE_AGREED' } & Closing);
  starts: { signals: Each<typeof signalsState> };
  calls: {
    list: 'single';
    create: { readonly many: CreateCallInput };
    confirmClose: { readonly single: Closing };
    close: { readonly many: TerminalAsks['CLOSE']['args'] };
    restart: { readonly many: TerminalAsks['RESTART']['args'] };
    rename: { readonly many: TerminalAsks['RENAME']['args'] };
    keep: { readonly many: TerminalAsks['KEEP']['args'] };
    rewind: { readonly many: TerminalAsks['REWIND']['args'] };
    seek: { readonly single: TerminalAsks['REWIND_SEEK']['args'] };
  };
};

/** Says that what this window asked for was not done, which the backend answers to it alone */
function tellFailure(what: string, { message }: { message: string }): void {
  notify({ kind: 'error', title: `Couldn't ${what}`, text: message });
}

/** Takes what the backend says of a terminal now, which its view and the tabs hear of too */
function changed(
  terminalId: string,
  now: (before: Read<TerminalInfo>) => Read<TerminalInfo>,
  { data, report }: Pick<EventScope<CodeTerminalShape, '', CodeTerminalEvent, PackNet>, 'data' | 'report'>,
) {
  const before = data.terminals[terminalId];
  if (!before) return;
  const terminal = now(before);
  const terminals = { ...data.terminals, [terminalId]: terminal };
  terminalPool.describe(terminal);
  report({ type: 'TERMINALS_CHANGED', terminals });
  return { data: { terminals } };
}

export const terminalState = state<CodeTerminalShape, CodeTerminalEvent>()({
  data: {
    baseDirectory: '',
    settings: undefined,
    terminals: {},
    rewind: null,
  },
  starts: (start) => ({ signals: start(signalsState, { each: 'terminals', given: () => ({}) }) }),
  calls: ({ single, many }) => ({
    list: single('terminal', 'LIST', {
      done: (outcome, { report }) => {
        if (!outcome.ok) return tellFailure('load the terminals', outcome.failure);
        // A terminal keeps its id across a backend restart but not its process, so this is where a pool
        // entry learns the shell under it was replaced
        terminalPool.syncProcesses(outcome.value);
        const terminals = Object.fromEntries(outcome.value.map((terminal) => [terminal.id, terminal]));
        report({ type: 'TERMINALS_CHANGED', terminals });
        return { data: { terminals } };
      },
    }),
    create: many('terminal', 'CREATE', {
      args: (input) => input.args,
      done: (outcome, { input, data, report, raise }) => {
        if (!outcome.ok) return tellFailure('open a terminal', outcome.failure);
        const terminalInfo = outcome.value;
        const terminals = { ...data.terminals, [terminalInfo.id]: terminalInfo };
        report({ type: 'TERMINALS_CHANGED', terminals });
        report({ type: 'TERMINAL_CREATED_FOR_WINDOW', terminalInfo, target: input.target });
        if (input.keys !== null) terminalPool.focus(terminalInfo.id, { asked: input.keys });
        if (input.command) raise({ type: 'terminal.RUN', terminalId: terminalInfo.id, command: input.command });
        return { data: { terminals } };
      },
    }),
    confirmClose: single({
      args: ({ ids }, { terminals }) => ids.map((id) => nameOfTerminal(terminals[id]!)),
      work: (names) => confirmClose(...names),
      done: (outcome, { input, raise }) => {
        if (outcome.ok && outcome.value) raise({ type: 'CLOSE_AGREED', ...input });
      },
    }),
    close: many('terminal', 'CLOSE', {
      done: (outcome) => {
        // The terminal itself went then
        if (!outcome.ok) tellFailure(outcome.failure.kind === 'broker-refused' ? 'end a shell' : 'close the terminal', outcome.failure);
      },
    }),
    restart: many('terminal', 'RESTART', {
      done: (outcome) => {
        if (!outcome.ok) tellFailure('restart the terminal', outcome.failure);
      },
    }),
    rename: many('terminal', 'RENAME', {
      done: (outcome) => {
        if (!outcome.ok) tellFailure('rename the terminal', outcome.failure);
      },
    }),
    keep: many('terminal', 'KEEP', {
      done: (outcome, { input }) => {
        if (!outcome.ok)
          tellFailure(input.kept ? 'keep the terminal running' : 'set the terminal to stop when apack quits', outcome.failure);
      },
    }),
    // A window has one recording open: the backend closes the one before
    rewind: many('terminal', 'REWIND', {
      done: (outcome, { cancel }) => {
        if (!outcome.ok) return tellFailure('open the recording', outcome.failure);
        cancel('seek');
        return { data: { rewind: { ...outcome.value, at: outcome.value.last } } };
      },
    }),
    // One moment after another: each is a screen that is drawn up from the recording. Of those that the person passes over
    // while one is, the last is asked for next
    seek: single('terminal', 'REWIND_SEEK', {
      done: (outcome, { input, data, call }) => {
        if (!outcome.ok) return tellFailure('go to this time in the recording', outcome.failure);
        if (!data.rewind) return;
        if (data.rewind.at !== input.at) {
          call('seek', { session: data.rewind.session, at: data.rewind.at });
          return;
        }
        return outcome.value ? { data: { rewind: { ...data.rewind, at: outcome.value.at } } } : undefined;
      },
    }),
  }),
  // The settings are those of the feature `terminal`, which has no surface that the window would tell of a change
  setup: ({ raise }) => {
    const following = effectScope(true);
    following.run(() => {
      const { value: settings } = useSettings('terminal');
      watch(settings, (now) => raise({ type: 'SETTINGS_READ', settings: toRaw(now) }), { immediate: true, flush: 'sync' });
    });
    return () => following.stop();
  },
  internal: {
    // The views of the terminals are pooled for the whole window
    SETTINGS_READ: ({ settings }) => {
      terminalPool.setCopyOnSelect(settings?.copyOnSelect === true);
      terminalPool.setViewSettings(viewSettingsOf(settings));
      return { data: { settings } };
    },
    CLOSE_AGREED: ({ ids: agreed, typedIn }, { data, call, report }) => {
      // One may have ended by itself before the answer
      const ids = agreed.filter((id) => id in data.terminals);
      for (const terminalId of ids) call('close', { terminalId });
      report({ type: 'TERMINALS_CLOSING', ids, typedIn });
    },
  },
  on: {
    CODE_STARTED: (event, { cancel, call }) => {
      cancel('list');
      call('list');
      if (event.baseDirectory !== undefined) return { data: { baseDirectory: event.baseDirectory } };
    },
    SYNC_BASE_DIRECTORY: ({ baseDirectory }) => ({ data: { baseDirectory } }),
    'terminal.CREATE': (ev, { data, call }) => {
      const baseDir = data.baseDirectory;
      call('create', {
        args: {
          title: ev.title,
          // `on` is one of the settings' targets: somewhere else, where this machine's directory names nothing
          ...(ev.on === undefined ? { cwd: ev.cwd || (baseDir && baseDir.trim() ? baseDir : undefined) } : { target: ev.on }),
        },
        target: ev.target ?? null,
        command: ev.command ?? null,
        keys: ev.target === 'tab' || !ev.command ? terminalPool.askForKeys() : null,
      });
    },
    'terminal.CLOSE': ({ ids: asked }, { data, call, raise }) => {
      const ids = asked.filter((id) => id in data.terminals);
      if (ids.length === 0) return;
      // The question takes the keys from it
      const closing = { ids, typedIn: ids.find((id) => terminalPool.isTypedIn(id)) ?? null };
      if (asksBeforeClosing(data.settings)) call('confirmClose', closing);
      else raise({ type: 'CLOSE_AGREED', ...closing });
    },
    'terminal.RESTART': ({ terminalId }, { call }) => {
      if (terminalPool.isShown(terminalId)) terminalPool.focus(terminalId, { isStarting: true });
      call('restart', { terminalId });
    },
    'terminal.INPUT': ({ terminalId, data: inputData }, { tell }) => {
      tell('terminal', { type: 'INPUT', terminalId, data: inputData });
    },
    'terminal.RUN': ({ terminalId, command }, { data, tell }) => {
      const terminal = data.terminals[terminalId];
      if (terminal) tell('terminal', { type: 'INPUT', terminalId, data: command + terminal.submit });
    },
    'terminal.RENAME': ({ terminalId, customTitle }, { call }) => {
      call('rename', { terminalId, customTitle });
    },
    'terminal.REFRESH_LIST': (_event, { cancel, call }) => {
      cancel('list');
      call('list');
    },
    // News: a terminal exists in some window. Ask for the list again; nothing else happens.
    'terminal.CREATED': (_event, { cancel, call }) => {
      cancel('list');
      call('list');
    },
    'terminal.CLOSED': ({ data: { terminalId } }, { data, report }) => {
      const { [terminalId]: _closed, ...terminals } = data.terminals;
      terminalPool.dispose(terminalId);
      report({ type: 'TERMINALS_CHANGED', terminals });
      return { data: { terminals } };
    },
    'terminal.CRASHED': ({ data: { terminalId, code } }, scope) =>
      changed(terminalId, (terminal) => ({ ...terminal, active: false, exited: { code } }), scope),
    'terminal.RESTARTED': ({ data: restarted }, scope) => {
      scope.tell(scope.child('signals', restarted.id), { type: 'RESTARTED' });
      return changed(restarted.id, () => restarted, scope);
    },
    'terminal.RENAMED': ({ data: { terminalId, customTitle } }, scope) =>
      changed(terminalId, (terminal) => ({ ...terminal, customTitle }), scope),
    'terminal.CWD_CHANGED': ({ data: { terminalId, cwd, title } }, scope) =>
      changed(terminalId, (terminal) => ({ ...terminal, cwd, title: title || terminal.title }), scope),
    'terminal.CLIPBOARD': ({ data: { text } }) => {
      void window.electronAPI?.clipboard.writeText(text).catch(() => false);
    },
    'terminal.BELL': ({ data: { terminalId, bellId } }, { data: { settings, terminals }, tell, child }) => {
      const terminal = terminals[terminalId];
      if (!terminal) return;
      const does = settings?.bell;
      const [flashes, notifies] = [does === 'flash' || does === 'both', does === 'notify' || does === 'both'];
      tell(child('signals', terminalId), { type: 'BELL', bellId, name: nameOfTerminal(terminal), flashes, notifies });
    },
    'terminal.NOTIFIED': ({ data: { terminalId, ...said } }, { data, tell, child }) => {
      const terminal = data.terminals[terminalId];
      if (terminal) tell(child('signals', terminalId), { type: 'NOTIFIED', name: nameOfTerminal(terminal), ...said });
    },
    'terminal.PROGRESS': ({ data: { terminalId, ...said } }, { tell, child }) => {
      tell(child('signals', terminalId), { type: 'PROGRESS', ...said });
    },
    'terminal.STATUS': ({ data: { terminalId, statuses } }, scope) => changed(terminalId, (terminal) => ({ ...terminal, statuses }), scope),
    'terminal.SEEN': ({ terminalId }, { data, tell, child }) => {
      if (needsLooking(data.terminals[terminalId]?.statuses)) tell('terminal', { type: 'STATUS_SEEN', terminalId });
      tell(child('signals', terminalId), { type: 'SEEN' });
    },
    'terminal.KEEP': ({ terminalId, kept }, { call }) => {
      call('keep', { terminalId, kept });
    },
    'terminal.KEPT': ({ data: { terminalId, kept } }, scope) => changed(terminalId, (terminal) => ({ ...terminal, kept }), scope),
    'terminal.REWIND': ({ terminalId }, { call }) => {
      call('rewind', { terminalId });
    },
    'terminal.REWIND_SEEK': ({ at }, { data, call }) => {
      if (!data.rewind) return;
      call('seek', { session: data.rewind.session, at });
      return { data: { rewind: { ...data.rewind, at } } };
    },
    'terminal.REWIND_CLOSE': ({ session }, { data, tell, cancel }) => {
      if (data.rewind?.session !== session) return;
      cancel('seek');
      tell('terminal', { type: 'REWIND_CLOSE', session });
      return { data: { rewind: null } };
    },
  },
});
