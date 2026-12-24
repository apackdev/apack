// What needs the person, from every feature that says so (`attention` of its definition): the one list of the window, how
// one goes through it, and what the system tells of it while they are in another app.
import type { AttentionItem, AttentionReason } from '@apackdev/sdk/define';
import type { _AttentionNotice } from '@apackdev/sdk/fe';
import type { AppSettings } from '@apackdev/sdk/types';
import { opening } from './palette/handlers.ts';
import type { ShellHandlers } from './shell-scope.ts';
import type { AttentionListed, ShellCatalog, ShellContext, ShellOptions } from './types.ts';

export interface WindowAttention extends AttentionItem {
  /** Its name in the whole window */
  readonly key: string;
  /** The feature it is from, by its ref */
  readonly from: string;
}

/** Whether it waits for the person. The others only want to be seen */
export const isWaiting = ({ reason }: AttentionItem): boolean => !['done', 'error', 'notice'].includes(reason);

/** A notice has only its own words */
const SAYS: Record<Exclude<AttentionReason, 'notice'>, string> = {
  permission: 'Needs permission',
  question: 'Has a question',
  auth: 'Needs you to sign in',
  waiting: 'Waiting for you',
  error: 'Failed',
  done: 'Finished',
};

/** What an item is about, in one line of plain text: why it is there, and its own words */
export const describeAttention = ({ reason, detail }: AttentionItem): string =>
  [reason !== 'notice' && SAYS[reason], detail].filter(Boolean).join(': ');

const urgency = (item: AttentionItem): number => (isWaiting(item) ? 0 : item.reason === 'error' ? 1 : 2);

/**
 * The list once `from` has these. A person goes through it in its order: what waits, then what failed, then the rest, the
 * longest first
 */
export const withAttention = (list: readonly WindowAttention[], from: string, items: readonly AttentionItem[]): WindowAttention[] =>
  [...list.filter((item) => item.from !== from), ...items.map((item) => ({ ...item, from, key: `${from}/${item.id}` }))].sort(
    (a, b) => urgency(a) - urgency(b) || a.since - b.since || a.key.localeCompare(b.key),
  );

/** The one to go to next: the first, or the one after `last`, where the person was, while that still needs them */
export const nextAttention = (list: readonly WindowAttention[], last: string | null): WindowAttention | undefined =>
  list[(list.findIndex(({ key }) => key === last) + 1) % list.length];

/** The features that list something */
const listing = (catalog: ShellCatalog) => catalog.offers().filter(({ hasAttention }) => hasAttention);

/** What is left of the list when other packs run: one that left takes its own along */
export function attentionLeft(
  { attention, attentionProblems }: Pick<ShellContext, 'attention' | 'attentionProblems'>,
  catalog: ShellCatalog,
): Pick<ShellContext, 'attention' | 'attentionProblems'> {
  const features = new Set<string>(listing(catalog).map(({ ref }) => ref));
  return {
    attention: attention.filter(({ from }) => features.has(from)),
    attentionProblems: Object.fromEntries(Object.entries(attentionProblems).filter(([from]) => features.has(from))),
  };
}

export const attentionHandlers = {
  ATTENTION_LISTED: ({ from, label, update }, { data, raise }) => {
    if (!update.ok) {
      const problem = `Couldn’t check ${label}: ${update.error}`;
      return { data: { attentionProblems: { ...data.attentionProblems, [from]: problem } } };
    }
    const { [from]: _over, ...attentionProblems } = data.attentionProblems;
    const attention = withAttention(data.attention, from, update.value);
    if (!data.wantedAttention?.startsWith(`${from}/`)) return { data: { attention, attentionProblems } };
    // It is there now, or was settled before the person could go to it
    if (attention.some(({ key }) => key === data.wantedAttention)) raise({ type: 'OPEN_ATTENTION', key: data.wantedAttention });
    return { data: { attention, attentionProblems, wantedAttention: null } };
  },

  // Only its feature settles it: it stays in the list until that says that it is over
  OPEN_ATTENTION: ({ key }, { data, raise }) => {
    const item = data.attention.find((each) => each.key === key);
    if (!item) return { data: { wantedAttention: key } };
    raise(opening(item.from, item));
    return { data: { lastAttention: key } };
  },

  OPEN_NEXT_ATTENTION: (_event, { data, raise }) => {
    const next = nextAttention(data.attention, data.lastAttention);
    if (next) raise({ type: 'OPEN_ATTENTION', key: next.key });
  },
} satisfies ShellHandlers;

/** Follows what each feature lists, for as long as its pack runs */
export function followAttention(
  { catalog, client }: Pick<ShellOptions, 'catalog' | 'client'>,
  heard: (listed: AttentionListed) => void,
): () => void {
  const following = new Map<string, () => void>();
  const follow = () => {
    const features = listing(catalog);
    for (const [from, stop] of following) {
      if (features.some(({ ref }) => ref === from)) continue;
      stop();
      following.delete(from);
    }
    for (const { ref: from, label } of features) {
      if (following.has(from)) continue;
      const stop = client.watchView({ ref: from, view: 'attention', args: {} }, (update) =>
        heard({ type: 'ATTENTION_LISTED', from, label, update: update as AttentionListed['update'] }),
      );
      following.set(from, stop);
    }
  };
  follow();
  const stopCatalog = catalog.subscribe(follow);
  return () => {
    stopCatalog();
    for (const stop of following.values()) stop();
  };
}

/** What the system tells of the list, as the app's settings say: a notification for each, and how many wait on the app's icon */
export const attentionOutside = (
  attention: readonly WindowAttention[],
  { notifications, dockBadge }: AppSettings['attention'],
): [notices: _AttentionNotice[], waiting: number] => [
  notifications ? attention.map((item) => ({ key: item.key, title: item.title, body: describeAttention(item) })) : [],
  dockBadge ? attention.filter(isWaiting).length : 0,
];
