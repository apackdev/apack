// What flows tell the person, for the app's list of what needs them: what a step of one says, and that one which started by
// itself failed. Each stays until they have looked at the run it came from.
import type { AttentionItem } from '@apackdev/sdk/define';
import { randomId } from '@apackdev/sdk/utils/pure';

export interface Notice {
  /** Its own, by which they are told of it once */
  id: string;
  title: string;
  text: string;
  /** When it came, in milliseconds since 1970 */
  since: number;
  /** The run it came from. A script that is tried by itself is in none */
  run?: string;
  /** What failed, where it tells of that */
  failed?: { flow: string; trigger: string };
}

/** The most there are: a flow that says something every minute has the oldest go */
const MOST = 50;

/** As much of a text as a list has room for. The run it came from has all of it */
const LONGEST = 300;

/** With one more. A flow that failed before is told of once, by what went wrong last */
export function withNotice(notices: readonly Notice[], said: Omit<Notice, 'id' | 'since'>): Notice[] {
  const { failed } = said;
  const at = failed ? notices.findIndex((one) => one.failed?.flow === failed.flow && one.failed.trigger === failed.trigger) : -1;
  const text = said.text.replace(/\s+/g, ' ').trim();
  const notice: Notice = {
    id: notices[at]?.id ?? randomId(),
    since: notices[at]?.since ?? Date.now(),
    ...said,
    text: text.length > LONGEST ? `${text.slice(0, LONGEST)}…` : text,
  };
  return at === -1 ? [...notices, notice].slice(-MOST) : notices.with(at, notice);
}

/** Without what came from a run the person has looked at or, for no run, what came from none */
export const withoutSeen = (notices: readonly Notice[], run: string | undefined): readonly Notice[] =>
  notices.some((notice) => notice.run === run) ? notices.filter((notice) => notice.run !== run) : notices;

/** A notice as the app lists it. Choosing it opens the run it came from, or else the list of them */
export const attentionItem = ({ id, title, text, since, run, failed }: Notice): AttentionItem => ({
  id,
  reason: failed ? 'error' : 'notice',
  title,
  ...(text && { detail: text }),
  since,
  open: { type: 'PAGE.GO', ...(run === undefined ? { name: 'runs', params: {} } : { name: 'Run', params: { id: run } }) },
});
