// What a terminal's program says beside its screen: a state for each terminal, for as long as there is one
import type { TerminalNews } from '#features/terminal/be/types.ts';
import { state } from '#generated/fe.ts';

/** How long a bell paints its terminal */
export const BELL_FLASH_MS = 150;
/** How long a bell is the same as the one before, and paints nothing. The flash is over well before, so that two are told apart */
export const BELL_WINDOW_MS = 500;
/**
 * How long a terminal's system notification is not repeated, however often its program asks. A bell that paints nothing can
 * be notified of all the same, once this is over.
 */
export const NOTIFY_WINDOW_MS = 1000;

type Said<T extends TerminalNews['type']> = Omit<Extract<TerminalNews, { type: T }>['data'], 'terminalId'>;

/** **A program's claims, drawn and never acted on**: anything that writes to a terminal can make them */
export interface TerminalSignals {
  /** It rang since the person last looked at it */
  hasRung: boolean;
  /** What it said in words since then, the last of it */
  message: { title: string; body: string } | null;
  /** How far along it last said that it is */
  progress: { state: Exclude<Said<'terminal.PROGRESS'>['state'], 'none'>; percent: number | null } | null;
  /** What this window last had a system notification shown for */
  notifiedOf: 'bell' | 'message' | null;
}

type SignalsEvent =
  /** A bell, with what the settings have it do. `name` is the terminal's, by which a system notification calls it */
  | ({ type: 'BELL'; name: string; flashes: boolean; notifies: boolean } & Said<'terminal.BELL'>)
  | ({ type: 'NOTIFIED'; name: string } & Said<'terminal.NOTIFIED'>)
  | ({ type: 'PROGRESS' } & Said<'terminal.PROGRESS'>)
  /** The person looks at the terminal */
  | { type: 'SEEN' }
  /** Another shell runs in it, and what the program before said has gone with that one */
  | { type: 'RESTARTED' };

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

const NOTHING_SAID: TerminalSignals = { hasRung: false, message: null, progress: null, notifiedOf: null };

/** `armed.flash` is the terminal's flash, which its host paints */
export const signalsState = state<
  { data: TerminalSignals; arms: { flash: 'single'; sameBell: 'single'; notified: 'single' } },
  SignalsEvent
>()({
  data: NOTHING_SAID,
  arms: ({ single }) => ({
    flash: single({ after: BELL_FLASH_MS, expired: () => {} }),
    sameBell: single({ after: BELL_WINDOW_MS, expired: () => {} }),
    notified: single({ after: NOTIFY_WINDOW_MS, expired: () => {} }),
  }),
  on: {
    BELL: ({ bellId, name, flashes, notifies }, { snapshot: { armed }, arm }) => {
      if (!armed.sameBell) {
        arm('sameBell');
        if (flashes) arm('flash');
      }
      if (!notifies || armed.notified || document.hasFocus()) return { data: { hasRung: true } };
      arm('notified');
      showNotification(name, 'Rang the bell', bellId);
      return { data: { hasRung: true, notifiedOf: 'bell' } };
    },
    NOTIFIED: ({ notificationId, name, title, body }, { snapshot: { armed }, data, arm }) => {
      const message = { title, body };
      // A bell just notified of holds back another bell, and not what the program says in words
      if (document.hasFocus() || (armed.notified && data.notifiedOf === 'message')) return { data: { message } };
      arm('notified');
      showNotification(title || name, body, notificationId);
      return { data: { message, notifiedOf: 'message' } };
    },
    PROGRESS: ({ state: at, percent }) => ({ data: { progress: at === 'none' ? null : { state: at, percent } } }),
    SEEN: () => ({ data: { hasRung: false, message: null } }),
    RESTARTED: () => ({ data: { hasRung: false, message: null, progress: null } }),
  },
});
