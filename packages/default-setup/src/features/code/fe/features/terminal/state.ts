import { effectScope, toRaw, watch } from 'vue';
import type { Read } from '@apackdev/state';
import { state, useSettings, type PackNet } from '#generated/fe.ts';
import type { TerminalInfo, TerminalNews, TerminalSettings } from '#features/terminal/be/types.ts';
import { nameOfTerminal } from '#features/terminal/terminal-name.ts';
import { terminalPool, viewSettingsOf } from '../../utils/terminal-pool.ts';
import { asksBeforeClosing, confirmClose } from './closing.ts';
import { needsLooking } from './status.ts';

/**
 * **The type the system publishes, not a window's copy of it**, which is why it is imported and re-exported
 * rather than declared here.
 */
export type { TerminalInfo };

type TerminalAsks = PackNet['systems']['terminal']['asks'];

/** How long a bell paints its terminal's flash (Phase 2, D7) */
export const BELL_FLASH_MS = 150;
/**
 * The window in which a bell is the same bell as one already accepted: a bell inside it changes nothing. Measured from the
 * accepted bell, so the flash (150 ms) is followed by the rest of the window (350 ms) before another bell is a new one.
 */
export const BELL_WINDOW_MS = 500;
/**
 * The window in which a terminal's system notification is not repeated, however often its program asks. It is its own
 * gate, separate from the flash's window: a bell that the flash ignores as the same bell can still be a notification of
 * its own once this has closed.
 */
export const NOTIFY_WINDOW_MS = 1000;

/**
 * What a terminal's program has said that is not on its screen, as its tab shows it.
 *
 * **A program's claims, drawn and never acted on**: a bell and a notification mark the tab until the
 * person looks at the terminal, progress is what the program last said of how far along it is, and
 * `title` is what it last named its terminal.
 */
export interface TerminalActivity {
  bell?: boolean;
  notification?: { title: string; body: string };
  progress?: { state: 'running' | 'error' | 'indeterminate' | 'paused'; percent: number | null };
  title?: string;
}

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

/** An ask of this window's that was not done, as the canvas tells it */
export interface TerminalAskFailure {
  message: string;
}

export interface CodeTerminalData {
  baseDirectory: string;
  /** The terminals' settings, once the window has them */
  settings: TerminalSettings | undefined;
  terminals: TerminalInfo[];
  /** By terminal, for the ones whose program has said something */
  activity: Record<string, TerminalActivity>;
  /** The recording this window is looking back through, when it is */
  rewind: TerminalRewindView | null;
  /**
   * The bells accepted and still inside their window, by terminal. `flashing` is the terminal's flash, which the view
   * paints; `quiet` is the rest of the window. Each entry is removed by a timer its accepted bell started.
   */
  bells: Record<string, 'flashing' | 'quiet'>;
  /**
   * The terminals a system notification was asked for within the last `NOTIFY_WINDOW_MS`, and what of. Each entry is
   * removed by a timer its notification started.
   */
  notifying: Record<string, 'bell' | 'message'>;
  /**
   * This window's asks that were not done, each held until the canvas has told the person.
   */
  failures: readonly TerminalAskFailure[];
}

export type CodeTerminalReport =
  /** Every terminal there is, whenever one came, went or is called something else */
  | { type: 'TERMINALS_CHANGED'; terminals: TerminalInfo[] }
  /** These are being closed, to which the person has agreed where they are asked */
  | { type: 'TERMINALS_CLOSING'; ids: readonly string[] }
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
  // The person was told of these failures, which stop being held: the canvas says so as it shows them
  | { type: 'terminal.FAILURES_TOLD'; told: readonly TerminalAskFailure[] }
  | { type: 'terminal.KEEP'; terminalId: string; kept: boolean }
  | { type: 'terminal.REWIND'; terminalId: string }
  | { type: 'terminal.REWIND_SEEK'; at: number }
  | { type: 'terminal.REWIND_CLOSE'; session: string };

type CodeTerminalShape = {
  data: CodeTerminalData;
  reports: CodeTerminalReport;
  internal: { type: 'SETTINGS_READ'; settings: TerminalSettings | undefined } | { type: 'CLOSE_AGREED'; ids: readonly string[] };
  arms: {
    bellFlash: 'each';
    bellWindow: 'each';
    notify: 'each';
  };
  calls: {
    list: 'single';
    create: { readonly many: CreateCallInput };
    confirmClose: { readonly single: { ids: readonly string[] } };
    close: { readonly many: TerminalAsks['CLOSE']['args'] };
    restart: { readonly many: TerminalAsks['RESTART']['args'] };
    rename: { readonly many: TerminalAsks['RENAME']['args'] };
    keep: { readonly many: TerminalAsks['KEEP']['args'] };
    rewind: { readonly many: TerminalAsks['REWIND']['args'] };
    seek: { readonly single: TerminalAsks['REWIND_SEEK']['args'] };
  };
};

const cut = (text: string, longest: number) => (text.length > longest ? `${text.slice(0, longest - 1)}…` : text);

/**
 * Asks the main process for a system notification, because a window's own `Notification` is refused while the window is
 * not focused, which is when one is asked for. `tag` says what it is of: the windows that were not in front each ask,
 * and it is shown once between them. A program may say more than the main process lets a notification hold, so its words
 * are cut to that.
 */
function showNotification(title: string, body: string, tag: string): void {
  void window.electronAPI?.notify?.show(cut(title, 200), cut(body, 1000), tag).catch(() => {});
}

function withFailure(failures: readonly Read<TerminalAskFailure>[], message: string): TerminalAskFailure[] {
  return [...failures, { message }];
}

export const terminalState = state<CodeTerminalShape, CodeTerminalEvent>()({
  data: {
    baseDirectory: '',
    settings: undefined,
    terminals: [],
    activity: {},
    rewind: null,
    bells: {},
    notifying: {},
    failures: [],
  },
  arms: ({ each }) => ({
    bellFlash: each({
      after: BELL_FLASH_MS,
      expired: ({ key: terminalId, data }) => {
        if (data.bells[terminalId] !== 'flashing') return;
        return { data: { bells: { ...data.bells, [terminalId]: 'quiet' } } };
      },
    }),
    bellWindow: each({
      after: BELL_WINDOW_MS,
      expired: ({ key: terminalId, data }) => {
        if (!(terminalId in data.bells)) return;
        const { [terminalId]: _closed, ...bells } = data.bells;
        return { data: { bells } };
      },
    }),
    notify: each({
      after: NOTIFY_WINDOW_MS,
      expired: ({ key: terminalId, data }) => {
        if (!(terminalId in data.notifying)) return;
        const { [terminalId]: _closed, ...notifying } = data.notifying;
        return { data: { notifying } };
      },
    }),
  }),
  calls: ({ single, many }) => ({
    list: single('terminal', 'LIST', {
      done: (outcome, { data, report }) => {
        if (!outcome.ok) return { data: { failures: withFailure(data.failures, outcome.failure.message) } };
        const terminals = outcome.value;
        // A terminal keeps its id across a backend restart but not its process, so this is where a pool
        // entry learns the shell under it was replaced
        terminalPool.syncProcesses(terminals);
        report({ type: 'TERMINALS_CHANGED', terminals });
        return { data: { terminals } };
      },
    }),
    create: many('terminal', 'CREATE', {
      args: (input) => input.args,
      done: (outcome, { input, data, report, raise }) => {
        if (!outcome.ok) return { data: { failures: withFailure(data.failures, outcome.failure.message) } };
        const terminalInfo = outcome.value;
        const terminals = [...data.terminals.filter(({ id }) => id !== terminalInfo.id), terminalInfo];
        report({ type: 'TERMINALS_CHANGED', terminals });
        report({ type: 'TERMINAL_CREATED_FOR_WINDOW', terminalInfo, target: input.target });
        if (input.keys !== null) terminalPool.focus(terminalInfo.id, { asked: input.keys });
        if (input.command) raise({ type: 'terminal.RUN', terminalId: terminalInfo.id, command: input.command });
        return { data: { terminals } };
      },
    }),
    confirmClose: single({
      args: ({ ids }, { terminals }) => terminals.filter(({ id }) => ids.includes(id)).map(nameOfTerminal),
      work: (names) => confirmClose(...names),
      done: (outcome, { input: { ids }, raise }) => {
        if (outcome.ok && outcome.value) raise({ type: 'CLOSE_AGREED', ids });
      },
    }),
    close: many('terminal', 'CLOSE', {
      done: (outcome, { data }) => (outcome.ok ? undefined : { data: { failures: withFailure(data.failures, outcome.failure.message) } }),
    }),
    restart: many('terminal', 'RESTART', {
      done: (outcome, { data }) => (outcome.ok ? undefined : { data: { failures: withFailure(data.failures, outcome.failure.message) } }),
    }),
    rename: many('terminal', 'RENAME', {
      done: (outcome, { data }) => (outcome.ok ? undefined : { data: { failures: withFailure(data.failures, outcome.failure.message) } }),
    }),
    keep: many('terminal', 'KEEP', {
      done: (outcome, { data }) => (outcome.ok ? undefined : { data: { failures: withFailure(data.failures, outcome.failure.message) } }),
    }),
    // A window has one recording open: the backend closes the one before
    rewind: many('terminal', 'REWIND', {
      done: (outcome, { data, cancel }) => {
        if (!outcome.ok) return { data: { failures: withFailure(data.failures, outcome.failure.message) } };
        cancel('seek');
        return { data: { rewind: { ...outcome.value, at: outcome.value.last } } };
      },
    }),
    // One moment after another: each is a screen that is drawn up from the recording. Of those that the person passes over
    // while one is, the last is asked for next
    seek: single('terminal', 'REWIND_SEEK', {
      done: (outcome, { input, data, call }) => {
        if (!outcome.ok) return { data: { failures: withFailure(data.failures, outcome.failure.message) } };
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
    CLOSE_AGREED: ({ ids: agreed }, { data, call, report }) => {
      // One may have ended by itself before the answer
      const ids = agreed.filter((id) => data.terminals.some((terminal) => terminal.id === id));
      for (const terminalId of ids) call('close', { terminalId });
      report({ type: 'TERMINALS_CLOSING', ids });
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
      const ids = asked.filter((id) => data.terminals.some((terminal) => terminal.id === id));
      if (ids.length === 0) return;
      if (asksBeforeClosing(data.settings)) call('confirmClose', { ids });
      else raise({ type: 'CLOSE_AGREED', ids });
    },
    'terminal.RESTART': ({ terminalId }, { call }) => {
      if (terminalPool.isShown(terminalId)) terminalPool.focus(terminalId, { isStarting: true });
      call('restart', { terminalId });
    },
    'terminal.INPUT': ({ terminalId, data: inputData }, { tell }) => {
      tell('terminal', { type: 'INPUT', terminalId, data: inputData });
    },
    'terminal.RUN': ({ terminalId, command }, { data, tell }) => {
      const terminal = data.terminals.find(({ id }) => id === terminalId);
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
      const terminals = data.terminals.filter((t) => t.id !== terminalId);
      terminalPool.dispose(terminalId);
      report({ type: 'TERMINALS_CHANGED', terminals });
      const { [terminalId]: _gone, ...activity } = data.activity;
      return { data: { terminals, activity } };
    },
    'terminal.CRASHED': ({ data: { terminalId, code } }, { data }) => {
      const terminals = data.terminals.map((one) => (one.id === terminalId ? { ...one, active: false, exited: { code } } : one));
      const described = terminals.find((t) => t.id === terminalId);
      if (described) terminalPool.describe(described);
      return { data: { terminals } };
    },
    'terminal.RESTARTED': ({ data: restarted }, { data }) => {
      const terminals = data.terminals.map((one) => (one.id === restarted.id ? restarted : one));
      const described = terminals.find((t) => t.id === restarted.id);
      if (described) terminalPool.describe(described);
      // What the program before it said has gone with that program. The name may be the new one's already: a shell takes back
      // the one it finds as it starts, and a session that was taken up again tells its own before this
      const { title } = data.activity[restarted.id] ?? {};
      return { data: { terminals, activity: { ...data.activity, [restarted.id]: title === undefined ? {} : { title } } } };
    },
    'terminal.RENAMED': ({ data: { terminalId, customTitle } }, { data, report }) => {
      const terminals = data.terminals.map((t) => (t.id === terminalId ? { ...t, customTitle } : t));
      report({ type: 'TERMINALS_CHANGED', terminals });
      return { data: { terminals } };
    },
    'terminal.CWD_CHANGED': ({ data: { terminalId, cwd, title } }, { data, report }) => {
      const terminals = data.terminals.map((t) => {
        if (t.id !== terminalId) return t;
        const updated = { ...t, cwd };
        if (title) updated.title = title;
        return updated;
      });
      const described = terminals.find((t) => t.id === terminalId);
      if (described) terminalPool.describe(described);
      report({ type: 'TERMINALS_CHANGED', terminals });
      return { data: { terminals } };
    },
    'terminal.CLIPBOARD': ({ data: { text } }) => {
      void window.electronAPI?.clipboard.writeText(text).catch(() => false);
    },
    'terminal.BELL': ({ data: { terminalId, bellId } }, { data, arm }) => {
      const bell = data.settings?.bell;
      const before = data.activity[terminalId] ?? {};
      const activity = { ...data.activity, [terminalId]: { ...before, bell: true } };

      let bells: Record<string, 'flashing' | 'quiet'> | undefined;
      if (data.bells[terminalId] === undefined) {
        const flash = bell === 'flash' || bell === 'both';
        bells = { ...data.bells, [terminalId]: flash ? 'flashing' : 'quiet' };
        if (flash) arm('bellFlash', terminalId);
        arm('bellWindow', terminalId);
      }

      let notifying: CodeTerminalData['notifying'] | undefined;
      if (data.notifying[terminalId] === undefined && (bell === 'notify' || bell === 'both') && !document.hasFocus()) {
        notifying = { ...data.notifying, [terminalId]: 'bell' };
        arm('notify', terminalId);
        showNotification('Terminal', 'Rang the bell', bellId);
      }

      return {
        data: {
          activity,
          ...(bells ? { bells } : {}),
          ...(notifying ? { notifying } : {}),
        },
      };
    },
    'terminal.NOTIFIED': ({ data: { terminalId, notificationId, title, body } }, { data, arm }) => {
      const before = data.activity[terminalId] ?? {};
      const activity = { ...data.activity, [terminalId]: { ...before, notification: { title, body } } };
      // A bell just notified of holds back another bell, and not what the program says in words
      if (document.hasFocus() || data.notifying[terminalId] === 'message') return { data: { activity } };
      arm('notify', terminalId);
      showNotification(title || 'Terminal', body, notificationId);
      return { data: { activity, notifying: { ...data.notifying, [terminalId]: 'message' } } };
    },
    'terminal.PROGRESS': ({ data: { terminalId, state: progressState, percent } }, { data }) => {
      const before = data.activity[terminalId] ?? {};
      const { progress: _was, ...rest } = before;
      const after: TerminalActivity = progressState === 'none' ? rest : { ...rest, progress: { state: progressState, percent } };
      return { data: { activity: { ...data.activity, [terminalId]: after } } };
    },
    'terminal.TITLED': ({ data: { terminalId, title } }, { data }) => {
      const before = data.activity[terminalId] ?? {};
      const { title: _was, ...rest } = before;
      const after: TerminalActivity = title === '' ? rest : { ...rest, title };
      return { data: { activity: { ...data.activity, [terminalId]: after } } };
    },
    'terminal.STATUS': ({ data: { terminalId, statuses } }, { data }) => ({
      data: {
        terminals: data.terminals.map((t) => {
          if (t.id !== terminalId) return t;
          const { statuses: _were, ...rest } = t;
          return statuses.length ? { ...rest, statuses } : rest;
        }),
      },
    }),
    'terminal.SEEN': ({ terminalId }, { data, tell }) => {
      if (needsLooking(data.terminals.find((t) => t.id === terminalId)?.statuses)) {
        tell('terminal', { type: 'STATUS_SEEN', terminalId });
      }

      const before = data.activity[terminalId];
      if (!before?.bell && !before?.notification) return;
      const { bell: _bell, notification: _notification, ...rest } = before;
      return { data: { activity: { ...data.activity, [terminalId]: rest } } };
    },
    'terminal.FAILURES_TOLD': ({ told }, { data }) => ({
      data: { failures: data.failures.filter((failure) => !told.includes(failure)) },
    }),
    'terminal.KEEP': ({ terminalId, kept }, { call }) => {
      call('keep', { terminalId, kept });
    },
    'terminal.KEPT': ({ data: { terminalId, kept } }, { data }) => {
      const terminals = data.terminals.map((t) => (t.id === terminalId ? { ...t, kept } : t));
      const described = terminals.find((t) => t.id === terminalId);
      if (described) terminalPool.describe(described);
      return { data: { terminals } };
    },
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
