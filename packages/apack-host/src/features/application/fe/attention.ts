// What needs the person, from every feature that says so (`attention` of its definition), as the one list of the window.
import type { AttentionItem } from '@apackdev/sdk/define';

export interface WindowAttention extends AttentionItem {
  /** Its name in the whole window */
  readonly key: string;
  /** The feature it is from, by its ref */
  readonly from: string;
}

/** Whether it waits for the person. The others have ended, and only want to be seen */
export const isWaiting = ({ reason }: AttentionItem): boolean => reason !== 'done' && reason !== 'error';

const urgency = (item: AttentionItem): number => (isWaiting(item) ? 0 : item.reason === 'error' ? 1 : 2);

/** The window's list. A person goes through it in its order: what waits, then what failed, then what is done, the longest first */
export function createAttention({
  changed,
  tell,
}: {
  changed(items: readonly WindowAttention[]): void;
  /** Tells the person of an item, once: whether it has to be shown is for whoever knows if they are looking */
  tell(item: WindowAttention): void;
}) {
  const byFeature = new Map<string, readonly AttentionItem[]>();
  const told = new Set<string>();
  let items: readonly WindowAttention[] = [];
  /** Where the person went last, for the next one to be another */
  let last: string | undefined;

  return {
    items: () => items,

    /** What a feature lists now. With nothing, what it listed goes: its pack left, or the connection did */
    update(from: string, listed: readonly AttentionItem[] | undefined): void {
      if (listed) byFeature.set(from, listed);
      else byFeature.delete(from);
      items = [...byFeature]
        .flatMap(([from, listed]) => listed.map((item): WindowAttention => ({ ...item, from, key: `${from}/${item.id}` })))
        .sort((a, b) => urgency(a) - urgency(b) || a.since - b.since || a.key.localeCompare(b.key));
      changed(items);
      for (const item of items) {
        if (told.has(item.key)) continue;
        told.add(item.key);
        tell(item);
      }
    },

    /** The item a person goes to. It stays in the list until its feature says it is over, and the next one is counted from it */
    open(key: string): WindowAttention | undefined {
      last = key;
      return items.find((item) => item.key === key);
    },

    /** The one to go to next: the first, or the one after where the person was last while that still needs them */
    next: (): WindowAttention | undefined => items[(items.findIndex(({ key }) => key === last) + 1) % items.length],
  };
}
