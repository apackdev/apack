// What a terminal's programs say they are doing (OSC 7501): which of it the terminal is marked with, and in what words.
// And what became of a terminal that has no shell any more.
import type { Read } from '@apackdev/state';
import type { TerminalInfo, TerminalStatus } from '#features/terminal/be/types.ts';

/** What matters most to somebody glancing at a terminal comes first */
const BY_URGENCY: readonly TerminalStatus['state'][] = ['blocked', 'error', 'done', 'working', 'idle'];

/**
 * The one record a terminal is marked with, of all that its programs say. What finished or failed is over once the person
 * has looked at the terminal, and what waits for them goes on waiting
 */
export function statusToShow(statuses: readonly TerminalStatus[] = []): TerminalStatus | undefined {
  const current = statuses.filter(({ state, seen }) => !seen || (state !== 'done' && state !== 'error'));
  return current.toSorted((a, b) => BY_URGENCY.indexOf(a.state) - BY_URGENCY.indexOf(b.state))[0];
}

/** Whether something here waits for the person, finished or failed, and they haven't looked at the terminal since */
export const needsLooking = (statuses: readonly TerminalStatus[] = []): boolean =>
  statuses.some(({ state, seen }) => state !== 'working' && state !== 'idle' && !seen);

const DOES: Record<Exclude<TerminalStatus['state'], 'blocked'>, string> = {
  idle: 'Idle',
  working: 'Working',
  done: 'Finished',
  error: 'Failed',
};
const NEEDS: Record<NonNullable<TerminalStatus['kind']>, string> = {
  permission: 'Needs your permission',
  question: 'Has a question',
  auth: 'Needs you to sign in',
};

/** What a record says, in a few words */
export function statusSays({ state, kind }: Pick<TerminalStatus, 'state' | 'kind'>): string {
  if (state !== 'blocked') return DOES[state];
  return kind ? NEEDS[kind] : 'Waiting for you';
}

/** How long it has been so: `4 min`, `2 h`, `3 d`, and `now` under a minute, since a page reads the time only twice in one */
export function waited(sinceMs: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - sinceMs) / 1000));
  if (seconds < 60) return 'now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min`;
  if (seconds < 86400) return `${Math.floor(seconds / 3600)} h`;
  return `${Math.floor(seconds / 86400)} d`;
}

/** All there is to say of a record, for its mark */
export function statusTitle(record: TerminalStatus, now: number): string {
  const said = [record.app, statusSays(record), record.title, record.message].filter(Boolean).join(' · ');
  const progress = record.progress === null ? '' : `, ${record.progress}% done`;
  const since = waited(record.sinceMs, now);
  const unconfirmed = record.confirmed === 'mismatched' ? ' — from a different program than the one running now' : '';
  return `${said}${progress}${since === 'now' ? '' : `, for ${since}`}${unconfirmed}`;
}

/** Why nothing new appears in a terminal, and what helps. Nothing while its shell runs */
export function whatBecameOf({ exited, target }: Read<Pick<TerminalInfo, 'exited' | 'target'>>): string | undefined {
  if (!exited) return undefined;
  if (!exited.unreached) {
    // Nothing says how one without a code ended: by a signal, or out of sight
    const ended = exited.code === null ? 'The shell ended, or the connection to it was lost' : `The shell exited with code ${exited.code}`;
    return `${ended}. Restart the terminal to use it again.`;
  }
  return target
    ? `Not connected to ${target.label}. Restart the terminal to connect.`
    : "Couldn't start the shell. Restart the terminal to try again.";
}
